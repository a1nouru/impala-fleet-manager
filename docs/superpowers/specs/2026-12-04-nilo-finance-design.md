# Nilo Garage finance: expenses, bank audit, financial analysis

Date: 2026-12-04. Status: awaiting approval.

## Intent

Nilo Garage is to be run as its own company. Today the system only knows what Nilo buys
(supplier invoices) and what it bills (monthly statements to Royal Express and Impala). It
cannot say what Nilo spends on running itself, whether it makes money, or whether the money
leaving the bank is accounted for. This adds the three missing pieces: an expense list, a
bank statement audit, and a financial analysis screen.

## Goals

1. Record Nilo's running costs (salaries, rent and so on) the way Company Expenses does.
2. Count every supplier purchase as a Nilo expense, with no double entry.
3. Upload bank statements, read them by OCR, and tie every payment to an expense.
4. Show Nilo's finances as a company: profit and loss, where the money goes, who owes Nilo,
   what Nilo has not paid, stock value, cash in the bank.

## Non-goals

- Income other than the monthly statements (parts at cost plus the 30% margin).
- Matching money coming IN on the bank statement to paid statements. Credits are saved and
  totalled, not matched. Statements already carry their own payment proof.
- Payroll (who is paid what). Salaries are expense entries.
- Tax filing, depreciation, double-entry bookkeeping.

## Anti-goals

- A purchase must never be counted twice (once as an invoice, once as a typed expense).
- A bank match must never be lost or silently changed. It is the audit record.
- Nothing here may change what Royal Express or Impala are billed.

## Constraints

- Lives in the Nilo Supabase project (`xuggdtzfsptidaqjpqxg`), reached only through
  `/api/nilo/[action]` with the service role. RLS on, no policies, like every Nilo table.
- Both fleet apps are mirrored. Every file ships to both repos. One migration, applied once.
- OCR uses the same Claude call as invoice reading (`ocr` action: PDF or images, zod/v4 schema).
- Months are Luanda months (`monthRange` in `lib/nilo/statement-doc.ts`).
- Phone layout follows the existing Nilo helpers (`components/nilo/ui.ts`).

## Approaches considered

| | How | Trade-off |
|---|---|---|
| A. One list, purchases shown live (chosen) | Typed expenses in their own table. Approved purchases are read from the invoices and shown in the same list. Bank statements and lines are saved and linked. | No double entry, permanent audit trail. More to build. |
| B. Copy purchases into the expense table | Approving an invoice inserts an expense row. | Simpler reads, but the copy drifts when an invoice is corrected. |
| C. Bank check on screen only | Upload, match, show, save nothing. | Fast, but no audit record. |

The user picked A on 2026-12-04.

## Decided by the user

- Expense categories are a fixed list, searchable. Salaries is one.
- Purchases are expenses.
- Bank statements are uploaded for audit and read by OCR. Expenses on the statement should
  match the recorded expenses.

## Design

### Where it lives

One new tab, **Finance**, beside Stock, Purchases, Scan and Statements. Inside it three
views: **Overview**, **Expenses**, **Bank**. (Builder's call on the switcher. Seven top-level
tabs do not fit a phone.)

### Expense

The data shape everything else reads is one unified expense:

```ts
type Expense = {
  ref: { kind: "manual" | "purchase"; id: string };
  date: string;            // yyyy-MM-dd
  category: Category;
  description: string;
  amount: number;          // Kz
  paidFrom: "bank" | "cash";
  files: { path: string; name: string }[];
};
```

- `manual` rows come from a new table `nilo_expenses`.
- `purchase` rows are every `nilo_invoices` row with `origin = 'upload'` and
  `status = 'approved'`: date = invoice date, amount = invoice total (sum of lines when the
  total is null), category = `stock_purchases`, description = supplier and invoice number,
  file = the invoice. Legacy and stocktake invoices are opening stock, not Nilo spending,
  and are left out.

Categories (one constant, the single source for the DB check, the picker and the labels):
`salaries`, `rent`, `utilities` (electricity and water), `tools_equipment`,
`transport_fuel`, `taxes_fees`, `bank_charges`, `communications`, `premises_repairs`,
`other`, and `stock_purchases` (automatic only, never pickable).

`nilo_expenses`: id, expense_date, category (check against the list, not
`stock_purchases`), description, amount (> 0), paid_from, files jsonb, created_by,
source_company, created_at, voided_at, voided_by. Receipts go to a new private bucket
`nilo-expenses`.

Line items reuse `lib/expense-items.ts` exactly as Company Expenses does.

Rules:
- Anyone with Nilo access adds an expense. A receipt is required unless "no receipt" is ticked.
- Edit and remove: the creator on the same Luanda day, or an approver at any time.
- Remove is a void (kept, hidden, excluded from totals), not a delete.
- An expense matched to a bank line cannot be edited or voided until it is unlinked.
- `paid_from` on a purchase: bank by default. An approver can mark a purchase as paid in
  cash (new nullable column on `nilo_invoices`).

The Expenses view copies the Company Expenses screen: date range, category filter, search
over category and description, 20 per page, total footer, receipt viewer, add and edit
dialogs. The category field is a search-and-pick over the fixed list. Purchase rows are
read-only with a link to the invoice. Each row shows a bank badge: matched, not on bank
yet, or cash.

### Bank statements

Tables:
- `nilo_bank_statements`: id, bank, account_no, period_start, period_end, opening_balance,
  closing_balance, file_path, file_sha256 (unique), ocr_raw, uploaded_by, created_at.
- `nilo_bank_lines`: id, statement_id, line_no, tx_date, description, amount (> 0),
  direction (`debit` | `credit`), balance.
- `nilo_bank_matches`: id, bank_line_id, expense_kind, expense_id, amount, matched_by
  (`auto` or an email), created_at.

Files go to a new private bucket `nilo-bank`. Upload and matching are approver-only.

Flow:
1. Approver uploads a PDF or photos. Claude returns bank, account, period, opening and
   closing balance, and every line (date, description, amount, direction, running balance).
2. A review table shows the lines, editable, with one check: opening + credits − debits =
   closing. A failed check is shown in red and does not block saving.
3. Save stores the statement and lines, then runs auto-match.
4. The same file (sha256) is refused. A statement whose period overlaps a saved one for the
   same account is refused with a clear message.

Matching is a pure function in `lib/nilo/bank-match.ts`:
- Only debit lines and only `paidFrom = "bank"` expenses that are not voided and still have
  an unmatched amount.
- A line matches an expense when the amounts are equal and the dates are within 3 days
  (`MATCH_WINDOW_DAYS`).
- Exactly one candidate: match. Several: take the nearest date. A tie is left for a person.
- It only ever adds matches for unmatched lines, so running it again is safe.

By hand, on any unmatched debit line:
- **Link** to one or more expenses, each with an amount (covers one payment for several
  expenses, and an invoice paid in parts across lines).
- **Add expense** from the line, prefilled with date, amount and description, and linked.
- **Unlink** removes a match. Matches are otherwise never edited.

The Bank view lists statements and, for one statement, three piles with counts and totals:

```
Bank statement · November 2026 · 41 payments
 ✓ Matched              36    9,120,000 Kz
 ! On bank, no expense   3      410,000 Kz   → add expense / link
 ! Expense, not on bank  2       95,000 Kz   → mark as cash / wait
```

"Expense, not on bank" = bank-paid expenses dated inside the statement period with an
unmatched amount.

### Overview (financial analysis)

A month picker (default: last full month) plus a 12-month trend. All figures come from one
pure function in `lib/nilo/finance.ts` fed by statements, expenses and bank lines.

- **Profit and loss** for the month: income per company split into parts and margin, then
  expenses by category, then net profit and profit as a share of income. Income for a month
  is that month's statement total, from the issued statement when there is one and computed
  the same way when there is not (labelled "not issued yet").
- **Trend**: income, expenses and profit per month, 12 months.
- **Where the money goes**: expenses by category for the month, with the share of each.
- **Owed to Nilo**: issued, unpaid statements per company with days outstanding.
- **Not yet paid by Nilo**: bank-paid expenses with no bank match. Reliable only for months
  that have a bank statement uploaded, and labelled so.
- **Stock on hand**: value of available stock at cost, shown beside profit because
  purchases are expensed when bought.
- **Bank**: for months with a statement, opening balance, money in, money out, closing balance.
- **Print**: an A4 print view like the monthly statement, for sharing as a PDF.

### API

New actions on the existing route, same `READS` / `WRITES` tables:
reads `expenses`, `finance`, `bank_statements`, `bank_statement`;
writes `expense`, `expense_void`, `purchase_paid_from`, `bank_ocr`, `bank_statement`,
`bank_match`, `bank_unmatch`, `bank_rematch`. The `file` action accepts the two new buckets.

## Calls made here, not by the user

1. Everyone with Nilo access can see and add expenses and see the Overview. Only approvers
   upload bank statements, match, void other people's expenses, or mark a purchase as cash.
2. The category list above.
3. Match rule: equal amount, dates within 3 days.
4. Expenses have a "paid from: bank or cash" field so cash payments do not show as missing
   from the bank.
5. Legacy and stocktake invoices are not expenses.
6. One Finance tab with three views.
7. Removing an expense voids it and keeps the record.
8. Income is counted in the month the parts were taken, not the month the statement is paid.

## Left to the builder

- Component split and the view switcher inside the Finance tab.
- Chart components (reuse what the app's Reports page already uses).
- The OCR prompt and schema for bank statements, modelled on `lib/nilo/invoice-ocr.ts`.
- Very long statements: split pages across calls if one call cannot hold them.
- English and Portuguese strings in `public/locales/*/nilo.json`.

## Checks

Pure logic gets `node --test` files next to it, like the rest of `lib/nilo`:
`bank-match` (single match, nearest date, tie left alone, part payments, cash and voided
ignored, rerun adds nothing) and `finance` (month P&L, issued versus not issued income,
voided excluded, purchase counted once).
