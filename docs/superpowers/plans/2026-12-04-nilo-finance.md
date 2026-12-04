# Nilo Finance Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give Nilo Garage an expense list, a bank statement audit and a financial analysis screen, inside the existing Nilo screen of both fleet apps.

**Architecture:** Three pure modules in `lib/nilo` (unified expenses, bank matching, finance figures) hold every rule and are tested with `node:test`. The existing `/api/nilo/[action]` route gathers rows from the Nilo Supabase project and calls them. One new **Finance** tab renders three views.

**Tech Stack:** Next.js app router, Supabase service-role client, Anthropic SDK (`beta.messages.parse` + zod/v4), recharts, shadcn UI, `node --test --experimental-strip-types`.

**Spec:** `docs/superpowers/specs/2026-12-04-nilo-finance-design.md`

## Global Constraints

- Nilo tables: RLS on, no policies, `revoke all ... from anon, authenticated`. Server-only access.
- Company comes from `NILO_COMPANY`, never from the browser.
- Approver-only: bank upload, match, unmatch, rematch, void someone else's expense, mark a purchase as cash.
- Money is compared in whole cents (`Math.round(n * 100)`), never as floats.
- Expense dates are Luanda calendar dates (`yyyy-MM-dd`); months come from `monthRange` / `luandaDay`.
- Tests: `node --test --experimental-strip-types lib/nilo/*.test.ts`. Test files import with the `.ts` extension and no `@/` alias.
- `npm run build:local` must pass before any push (repo CLAUDE.md).
- Every changed file is copied to `impala-fleet-manager` in the last task.
- Comments only for a non-obvious why.

## Review Focus

1. Amounts that differ only by float noise (85000 vs 85000.00, 0.1+0.2 sums) must match. Tested in Task 2.
2. Two expenses with the same amount equally near a bank line (two equal salaries on one day) must NOT be auto-matched. Tested in Task 2.
3. A part payment: one invoice paid by two bank lines, and one bank line paying two expenses, must reach "matched" only when fully covered. Tested in Task 2.
4. A purchase with a null invoice total, a pending invoice, a legacy invoice and a voided expense must each be counted correctly (sum of lines / excluded / excluded / excluded). Tested in Task 1.
5. A month billed inside the old lump statement (issued without margin) must not show a 30% margin. Tested in Task 3.

## File Structure

| File | Responsibility |
|---|---|
| `nilo/migrations/0006_finance.sql` | Tables, buckets, the `paid_from` column on invoices |
| `lib/nilo/expenses.ts` (+test) | Category list, unified `Expense`, purchases as expenses, who may change one |
| `lib/nilo/bank-match.ts` (+test) | Open amounts, auto-match, link validation, the three audit piles, balance check |
| `lib/nilo/finance.ts` (+test) | Month income, profit and loss, receivables, bank summary |
| `lib/nilo/bank-ocr.ts` | zod schema and prompt for reading a bank statement |
| `app/api/nilo/[action]/route.ts` | New reads and writes |
| `lib/nilo/client.ts` | Wire types, wider `fileUrl` bucket union |
| `components/nilo/finance/finance-tab.tsx` | View switcher (Overview, Expenses, Bank) |
| `components/nilo/finance/expenses-view.tsx` | List, filters, add/edit dialog |
| `components/nilo/finance/bank-view.tsx` | Upload + review, statement list, audit piles, link dialog |
| `components/nilo/finance/overview-view.tsx` | Analysis cards, chart, print |
| `components/nilo/nilo-inventory.tsx` | Fifth tab |
| `public/locales/{en,pt}/nilo.json` | Strings under `finance` |

---

### Task 1: Schema and unified expenses

**Files:** Create `nilo/migrations/0006_finance.sql`, `lib/nilo/expenses.ts`, `lib/nilo/expenses.test.ts`.

**Interfaces — Produces:**

```ts
export const MANUAL_CATEGORIES = ["salaries","rent","utilities","tools_equipment","transport_fuel",
  "taxes_fees","bank_charges","communications","premises_repairs","other"] as const;
export const CATEGORIES = [...MANUAL_CATEGORIES, "stock_purchases"] as const;
export type Category = (typeof CATEGORIES)[number];
export type ExpenseRef = { kind: "manual" | "purchase"; id: string };
export const refKey = (r: ExpenseRef) => `${r.kind}:${r.id}`;
export type ExpenseFile = { bucket: "nilo-expenses" | "nilo-invoices"; path: string; name: string };
export type Expense = { ref: ExpenseRef; date: string; category: Category; description: string;
  amount: number; paidFrom: "bank" | "cash"; files: ExpenseFile[]; createdBy: string; createdAt: string };
export type ExpenseRow = { id: string; expense_date: string; category: string; description: string | null;
  amount: number | string; paid_from: "bank" | "cash"; files: { path: string; name: string }[];
  created_by: string; created_at: string; voided_at: string | null };
export type PurchaseRow = { id: string; origin: string; status: string; supplier: string | null;
  invoice_no: string | null; invoice_date: string; total: number | string | null; file_path: string | null;
  paid_from: "bank" | "cash" | null; uploaded_by: string; created_at: string;
  lines: { quantity: number | string; unit_cost: number | string }[] };
export function unifyExpenses(rows: ExpenseRow[], purchases: PurchaseRow[]): Expense[]; // newest date first
export function canChange(e: { createdBy: string; createdAt: string }, who: { email: string; isApprover: boolean }, now: string): boolean;
```

Migration `0006_finance.sql` (tables per the spec; names fixed here):
- `nilo_expenses(id, expense_date date, category text check in MANUAL_CATEGORIES, description text, amount numeric(14,2) check > 0, paid_from text check in ('bank','cash') default 'bank', files jsonb default '[]', created_by text, source_company text check, created_at, voided_at timestamptz, voided_by text)`
- `alter table nilo_invoices add column paid_from text check (paid_from in ('bank','cash'))`
- `nilo_bank_statements(id, bank text, account_no text not null, period_start date, period_end date, check start <= end, opening_balance numeric(14,2), closing_balance numeric(14,2), file_path text not null, file_sha256 text not null unique, ocr_raw jsonb, uploaded_by text, created_at)`
- `nilo_bank_lines(id uuid, statement_id fk on delete cascade, line_no int, tx_date date, description text, amount numeric(14,2) check > 0, direction text check in ('debit','credit'), balance numeric(14,2), unique (statement_id, line_no))`
- `nilo_bank_matches(id uuid, bank_line_id fk, expense_kind text check in ('manual','purchase'), expense_id uuid, amount numeric(14,2) check > 0, matched_by text, created_at, unique (bank_line_id, expense_kind, expense_id))`
- RLS + revoke loop over the four new tables; buckets `nilo-expenses`, `nilo-bank` (private).

- [ ] **Step 1: Write failing tests** in `lib/nilo/expenses.test.ts`:
  - `manual row becomes an expense`: row `{amount:"85000.00", category:"salaries", files:[{path:"a/b.pdf",name:"b.pdf"}]}` → `amount === 85000`, `ref = {kind:"manual"}`, file bucket `nilo-expenses`.
  - `voided expense is left out`.
  - `approved upload invoice is a stock_purchases expense`: supplier `"SINOLUBRI"`, invoice_no `"FT 1/2"`, total `"120000"` → description `"SINOLUBRI · FT 1/2"`, category `stock_purchases`, paidFrom `"bank"` when `paid_from` null, file `{bucket:"nilo-invoices", path:file_path}`.
  - `null total falls back to the sum of lines`: lines `[{quantity:2, unit_cost:1500.5},{quantity:1,unit_cost:999}]` → `4000`.
  - `pending and legacy invoices are not expenses`: `status:"pending_approval"` and `origin:"legacy"` and `origin:"stocktake"` → none.
  - `purchase marked cash is cash`.
  - `newest date first`.
  - `canChange`: creator same Luanda day → true; creator next day → false; other user same day → false; approver any day → true. Use `createdAt:"2026-12-04T22:30:00Z"` (Luanda 23:30 on the 4th) with `now:"2026-12-04T23:30:00Z"` (Luanda 00:30 on the 5th) → false.
- [ ] **Step 2: Run** `node --test --experimental-strip-types lib/nilo/expenses.test.ts`. Expected: FAIL, cannot find module `./expenses.ts`.
- [ ] **Step 3: Implement** `lib/nilo/expenses.ts` with the signatures above. `canChange` uses `luandaDay` (copy the one-line offset locally, as `statement-doc.ts` does, to stay import-free under Node).
- [ ] **Step 4: Run** the same command. Expected: all pass.
- [ ] **Step 5: Write** `nilo/migrations/0006_finance.sql`.
- [ ] **Step 6: Commit** `feat(nilo): expense model and finance schema`.

### Task 2: Bank matching

**Files:** Create `lib/nilo/bank-match.ts`, `lib/nilo/bank-match.test.ts`.

**Interfaces — Consumes:** `Expense`, `ExpenseRef`, `refKey` from Task 1 (type-only import plus a local `refKey` if Node cannot resolve the runtime import; follow `statement-doc.ts`).

**Produces:**

```ts
export const MATCH_WINDOW_DAYS = 3;
export type BankLine = { id: string; date: string; description: string; amount: number; direction: "debit" | "credit" };
export type Match = { lineId: string; ref: ExpenseRef; amount: number };
export function expenseOpen(e: Expense, matches: Match[]): number;      // amount − matched, cents-exact
export function lineOpen(l: BankLine, matches: Match[]): number;
export function autoMatch(lines: BankLine[], expenses: Expense[], matches: Match[]): Match[]; // only the new ones
export function linkError(line: BankLine, expenses: Expense[], matches: Match[], proposed: { ref: ExpenseRef; amount: number }[]): string | null;
export type Audit = { matched: BankLine[]; unexplained: BankLine[]; notOnBank: Expense[];
  totals: { matched: number; unexplained: number; notOnBank: number } };
export function audit(lines: BankLine[], expenses: Expense[], matches: Match[], period: { from: string; to: string }): Audit;
export function balanceCheck(opening: number | null, closing: number | null, lines: Pick<BankLine, "amount" | "direction">[]): { ok: boolean; expected: number } | null;
```

Algorithm for `autoMatch` (the tests do not fully determine it): take debit lines with nothing matched, oldest first. Candidates are bank-paid expenses whose open amount equals the line amount in cents and whose date is within `MATCH_WINDOW_DAYS`. Pick the single nearest by date; if two share the nearest distance, skip the line. A picked expense is consumed for later lines in the same run.

`audit`: a debit line is `matched` when `lineOpen` is 0, else `unexplained` (totals use the open part for unexplained and the matched part for matched). `notOnBank` = bank-paid expenses dated within `[from, to]` inclusive with `expenseOpen > 0`; total = open amounts. Credits are in none of the piles.

- [ ] **Step 1: Write failing tests**:
  - `equal amount within 3 days matches` (line 2026-11-10 85000, expense 2026-11-08 85000).
  - `4 days apart does not match`.
  - `float noise still matches`: line `0.1 + 0.2`, expense `0.3`.
  - `nearest date wins` (expenses on the 9th and the 12th, line on the 10th → the 9th).
  - `a tie is left for a person` (two 85000 salaries on the 10th, one line on the 10th → `[]`).
  - `two equal salaries, two lines`: still `[]` for both (each line ties).
  - `cash and credit lines are ignored`.
  - `rerun adds nothing`: `autoMatch(lines, exps, autoMatch(lines, exps, []))` → `[]`.
  - `an expense is used once`: two 5000 lines (10th, 11th), one 5000 expense on the 10th → one match, to the line on the 10th.
  - `part payments`: invoice 100000, lines 60000 + 40000 linked by hand → `expenseOpen` 0, both lines `matched`, `notOnBank` empty.
  - `one line, two expenses`: line 30000, expenses 10000 + 20000 → `linkError` null; proposing 10000 + 25000 → error mentioning the line; proposing 15000 on the 10000 expense → error mentioning the expense; amount 0 → error.
  - `audit piles and totals`: one matched 85000, one unexplained 410, one bank-paid expense 95 in period unmatched, one outside the period ignored, one cash ignored.
  - `balanceCheck`: opening 1000, credit 500, debit 300, closing 1200 → `{ok:true, expected:1200}`; closing 1250 → `ok:false`; opening null → `null`.
- [ ] **Step 2: Run** `node --test --experimental-strip-types lib/nilo/bank-match.test.ts`. Expected: FAIL, module not found.
- [ ] **Step 3: Implement** `lib/nilo/bank-match.ts`.
- [ ] **Step 4: Run.** Expected: all pass.
- [ ] **Step 5: Commit** `feat(nilo): bank line matching`.

### Task 3: Finance figures

**Files:** Create `lib/nilo/finance.ts`, `lib/nilo/finance.test.ts`.

**Interfaces — Consumes:** `Expense`, `Category`, `CATEGORIES` (Task 1); `Company` type from `ledger.ts`; `MARKUP_RATE` value is passed in as an argument (keeps the module import-free).

**Produces:**

```ts
export type IssuedStatement = { company: Company; statementNo: string; from: string | null; to: string;
  total: number; status: "issued" | "paid"; issuedAt: string };
export type MonthIncome = { company: Company; parts: number; margin: number; total: number; issued: boolean };
export function monthIncome(company: Company, netParts: number, range: { from: string; to: string },
  statements: IssuedStatement[], markupRate: number): MonthIncome;
export type Pnl = { month: string; income: MonthIncome[]; incomeTotal: number;
  expenses: { category: Category; amount: number; share: number }[]; expenseTotal: number;
  profit: number; profitShare: number | null };
export function pnl(month: string, income: MonthIncome[], expenses: Expense[]): Pnl;
export function receivables(statements: IssuedStatement[], now: string):
  { company: Company; statementNo: string; total: number; days: number }[];
export function bankSummary(s: { opening_balance: number | null; closing_balance: number | null },
  lines: { amount: number; direction: "debit" | "credit" }[]): { opening: number | null; moneyIn: number; moneyOut: number; closing: number | null };
```

`monthIncome` rule: a statement whose range equals the month exactly → `total` = its frozen total, `margin = total − netParts`, `issued: true`. Otherwise, a statement whose range contains the whole month (the old lump) → `margin 0`, `total = netParts`, `issued: true`. Otherwise `margin = netParts × markupRate`, `issued: false`. `pnl` takes expenses whose `date` starts with `month`, groups by category in `CATEGORIES` order, drops zero categories, `share` = amount / expenseTotal, `profitShare` = profit / incomeTotal or null when income is 0.

- [ ] **Step 1: Write failing tests**:
  - `not issued: margin is 30% of parts` (parts 1000 → margin 300, total 1300, issued false).
  - `issued for exactly that month: frozen total wins` (parts 1000, statement total 1290 → margin 290, issued true).
  - `month inside the lump statement has no margin` (statement from null to 2026-12-02T…; month Nov → margin 0, total 1000, issued true).
  - `another company's statement is ignored`.
  - `pnl`: income totals 1300 + 2600; expenses in month: salaries 500 + 250, stock_purchases 1000, one in another month ignored → expenseTotal 1750, profit 2150, salaries share ≈ 0.4286, order salaries before stock_purchases, `profitShare` ≈ 0.5513.
  - `pnl with no income: profitShare is null`.
  - `receivables`: only `issued` (not `paid`), `days` = whole days from `issuedAt` to `now`, oldest first.
  - `bankSummary`: credits 500 + 200, debit 300 → moneyIn 700, moneyOut 300.
- [ ] **Step 2: Run** `node --test --experimental-strip-types lib/nilo/finance.test.ts`. Expected: FAIL, module not found.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** all Nilo tests `node --test --experimental-strip-types lib/nilo/*.test.ts`. Expected: all pass.
- [ ] **Step 5: Commit** `feat(nilo): profit and loss figures`.

### Task 4: API

**Files:** Create `lib/nilo/bank-ocr.ts`. Modify `app/api/nilo/[action]/route.ts`, `lib/nilo/client.ts`.

**Interfaces — Consumes:** everything from Tasks 1–3.

**Produces (wire contract, added to `client.ts` as types):**

| Action | Method | Input | Output |
|---|---|---|---|
| `expenses` | GET | – | `{ expenses: (Expense & { open: number })[] }` (all, newest first; `open` = unmatched amount) |
| `expense` | POST form | `meta` JSON `{ id?, date, category, description, amount, paidFrom, keepFiles?: string[] }`, `files[]` | `{ id }` |
| `expense_void` | POST json | `{ id }` | `{ ok }` |
| `purchase_paid_from` | POST json | `{ invoiceId, paidFrom }` | `{ ok }` |
| `bank_ocr` | POST form | `files[]` | `BankOcr` |
| `bank_statement` | POST form | `meta` JSON = reviewed `BankOcr`, `files[]` | `{ id, autoMatched: number }` |
| `bank_statements` | GET | – | statement rows + per-statement counts |
| `bank_statement` | GET | `?id=` | `{ statement, lines, matches, audit, check }` |
| `bank_match` | POST json | `{ lineId, links: { ref, amount }[] }` | `{ ok }` |
| `bank_unmatch` | POST json | `{ matchId }` | `{ ok }` |
| `bank_rematch` | POST json | `{ statementId }` | `{ added: number }` |
| `finance` | GET | `?month=yyyy-MM` | `{ pnl, trend: { month, income, expenses, profit }[], receivables, unpaid: { total, count, covered: boolean }, stockValue, bank: BankSummary | null }` |

Rules the handlers enforce:
- `expense`: category in `MANUAL_CATEGORIES`, amount > 0, date not in the future; edit requires `canChange`, the row not voided, and no match on it (409 "Unlink it from the bank first"). Files upload to `nilo-expenses/<company>/<uuid>/<safeName>`.
- `expense_void`: same guards; sets `voided_at`, `voided_by`.
- `bank_statement` POST: approver; refuse same sha256 (409) and an overlapping period for the same `account_no` (409 naming the saved statement); insert statement + lines; run `autoMatch` over ALL unmatched debit lines of that statement against all expenses; insert matches with `matched_by: "auto"`.
- `bank_match`: approver; `linkError` must be null.
- `finance`: income for each company needs that company's movement log. Split `statementFor` into `loadLog(s, company)` (the paged read) and the existing `buildStatement` call so twelve months reuse one read per company.
- `file` action accepts `nilo-expenses` and `nilo-bank`.

`lib/nilo/bank-ocr.ts`: `bankOcrSchema` (zod/v4): `bank`, `account_no`, `period_start`, `period_end`, `opening_balance`, `closing_balance` (all nullable), `lines: { date, description, amount (positive), direction: "debit"|"credit", balance (nullable) }[]`; `BANK_OCR_SYSTEM` prompt (Angolan number format, one line per transaction, debit = money leaving, never invent, keep order). The handler reuses the invoice OCR call shape; extract the shared Claude call into one local helper `readWithClaude(files, system, schema, trailingText)` used by both `ocr` and `bank_ocr`.

- [ ] **Step 1:** Write `lib/nilo/bank-ocr.ts`.
- [ ] **Step 2:** Refactor `statementFor` → `loadLog` + build; run `node --test --experimental-strip-types lib/nilo/*.test.ts`. Expected: all pass (no behaviour change).
- [ ] **Step 3:** Add the reads and writes above and the client types.
- [ ] **Step 4:** `npx tsc --noEmit -p .` Expected: no errors in `app/api/nilo`, `lib/nilo`.
- [ ] **Step 5: Commit** `feat(nilo): finance API`.

### Task 5: Expenses view

**Files:** Create `components/nilo/finance/finance-tab.tsx`, `components/nilo/finance/expenses-view.tsx`. Modify `components/nilo/nilo-inventory.tsx`, both `nilo.json`.

- [ ] **Step 1:** `finance-tab.tsx`: three-button segmented switcher (`overview`, `expenses`, `bank`), default `overview`; takes `me: NiloMe | null`.
- [ ] **Step 2:** `expenses-view.tsx`, behaviour copied from `app/dashboard/financials/company-expenses/page.tsx`: date range (default this month), category filter, search over category label + description, 20 per page, total footer, files via `fileUrl`. Add/edit dialog: date, category as a search-and-pick over `MANUAL_CATEGORIES` labels, line items via `lib/expense-items.ts`, amount, paid from bank/cash, receipts or "no receipt". Purchase rows read-only with a link to the invoice file; approvers get a bank/cash toggle on them. Badge per row: matched (`open === 0` and bank), not on bank yet, cash. Edit/void buttons only when `canChange` and `open === amount`.
- [ ] **Step 3:** Add the `finance` tab to `nilo-inventory.tsx` (grid becomes 5 columns) and strings to both locale files.
- [ ] **Step 4:** `npx tsc --noEmit -p .` Expected: clean.
- [ ] **Step 5: Commit** `feat(nilo): expenses list`.

### Task 6: Bank view

**Files:** Create `components/nilo/finance/bank-view.tsx`. Modify locales.

- [ ] **Step 1:** Statement list (period, bank, account, counts per pile). Approvers see "Upload statement": pick PDF/photos (reuse `shrink` by exporting it from `new-purchase-dialog.tsx`), call `bank_ocr`, show an editable review table with the balance check line (green/red), then save.
- [ ] **Step 2:** Statement detail: the three piles from `audit` with counts and totals as in the spec sketch; each unexplained line has **Link** (pick expenses with open amounts, amounts prefilled to fill the line) and **Add expense** (opens the Task 5 dialog prefilled, then links); each matched line lists its matches with **Unlink**; "Match again" button calls `bank_rematch`; link to the statement file.
- [ ] **Step 3:** `npx tsc --noEmit -p .` Expected: clean.
- [ ] **Step 4: Commit** `feat(nilo): bank statement audit`.

### Task 7: Overview

**Files:** Create `components/nilo/finance/overview-view.tsx`. Modify locales.

- [ ] **Step 1:** Month picker (`<input type="month">`, default `previousMonth(now)`), then: profit and loss table (income per company: parts, margin, "not issued yet" tag; expenses by category with share; profit and profit %), 12-month recharts bar chart (income, expenses, profit), owed to Nilo, not yet paid by Nilo (with "no bank statement for this month" note when `covered` is false), stock on hand, bank summary.
- [ ] **Step 2:** Print: a "Print / PDF" button calling `window.print()` with a print-only wrapper id scoped like the statement's print rule in `app/globals.css`.
- [ ] **Step 3:** `npx tsc --noEmit -p .` Expected: clean.
- [ ] **Step 4: Commit** `feat(nilo): financial overview`.

### Task 8: Ship

- [ ] **Step 1:** Apply `0006_finance.sql` to the Nilo project (`xuggdtzfsptidaqjpqxg`). Verify the four tables and two buckets exist.
- [ ] **Step 2:** `npm run build:local`. Expected: build succeeds.
- [ ] **Step 3:** Run the app locally and check on the real screen: Finance tab renders, purchases appear as expenses, add + void an expense, overview numbers equal a hand SQL sum for one month. Remove the test rows.
- [ ] **Step 4:** Copy every changed file to an `impala-fleet-manager` worktree on a `feat/nilo-finance` branch; run the Nilo tests and the build there.
- [ ] **Step 5:** Thermo-nuclear code quality review on the diff; apply fixes; rerun tests and build.
