// /api/nilo handlers for Nilo's own money: expenses, bank statements and the analysis.
// The rules live in expenses.ts, bank-match.ts and finance.ts; this gathers rows and stores results.
import { randomUUID } from "node:crypto";
import {
  HttpError,
  approverOnly,
  documentPages,
  isDay,
  loadLog,
  must,
  optionalPages,
  pageAll,
  readDocument,
  safeName,
  sha256,
  type Handler,
} from "./api";
import { BANK_OCR_SYSTEM, bankOcrSchema, type BankOcr } from "./bank-ocr";
import {
  audit,
  autoMatch,
  balanceCheck,
  expenseOpen,
  linkError,
  type Audit,
  type BankLine,
  type Match,
} from "./bank-match";
import {
  MANUAL_CATEGORIES,
  canChange,
  unifyExpenses,
  type Expense,
  type ExpenseRef,
  type ExpenseRow,
  type PurchaseRow,
} from "./expenses";
import {
  bankSummary,
  monthIncome,
  pnl,
  receivables,
  type BankSummary,
  type IssuedStatement,
  type Pnl,
} from "./finance";
import { buildStatement, type Company } from "./ledger";
import type { NiloSession } from "./server";
import { MARKUP_RATE, luandaDay, monthRange, previousMonth } from "./statement-doc";

export type OpenExpense = Expense & { open: number };
export type StoredMatch = Match & { id: string; matchedBy: string };
export type BankStatementRow = {
  id: string;
  bank: string | null;
  account_no: string;
  period_start: string;
  period_end: string;
  opening_balance: number | null;
  closing_balance: number | null;
  file_path: string;
  uploaded_by: string;
  created_at: string;
};
export type BankStatementSummary = BankStatementRow & { totals: Audit["totals"]; unexplained: number };
export type BankStatementDetail = {
  statement: BankStatementRow;
  lines: BankLine[];
  matches: StoredMatch[];
  audit: Audit;
  check: ReturnType<typeof balanceCheck>;
};
export type FinanceReport = {
  pnl: Pnl;
  trend: { month: string; income: number; expenses: number; profit: number }[];
  receivables: ReturnType<typeof receivables>;
  // Bank-paid expenses of the month no bank payment covers. Only meaningful when `covered`.
  unpaid: { total: number; count: number; covered: boolean };
  stockValue: number;
  bank: BankSummary | null;
};
export type ExpenseInput = {
  id?: string;
  date: string;
  category: string;
  description: string;
  amount: number;
  paidFrom: "bank" | "cash";
  // Paths of already-stored files to keep when editing.
  keepFiles?: string[];
};

const COMPANIES: Company[] = ["royal", "impala"];

async function loadExpenses(s: NiloSession): Promise<Expense[]> {
  const [rows, purchases] = await Promise.all([
    pageAll<ExpenseRow>((from, to) => s.db.from("nilo_expenses").select("*").order("id").range(from, to)),
    pageAll<PurchaseRow>((from, to) =>
      s.db
        .from("nilo_invoices")
        .select(
          "id, origin, status, supplier, invoice_no, invoice_date, total, file_path, paid_from, uploaded_by, created_at, lines:nilo_invoice_lines(quantity, unit_cost)",
        )
        .eq("origin", "upload")
        .eq("status", "approved")
        .order("id")
        .range(from, to)
        .returns<PurchaseRow[]>(),
    ),
  ]);
  return unifyExpenses(rows, purchases);
}

// ponytail: every match is read on each call; filter by statement once there are thousands.
async function loadMatches(s: NiloSession): Promise<StoredMatch[]> {
  type Row = { id: string; bank_line_id: string; expense_kind: ExpenseRef["kind"]; expense_id: string; amount: number; matched_by: string };
  const rows = await pageAll<Row>((from, to) =>
    s.db.from("nilo_bank_matches").select("*").order("created_at").order("id").range(from, to).returns<Row[]>(),
  );
  return rows.map((r) => ({
    id: r.id,
    lineId: r.bank_line_id,
    ref: { kind: r.expense_kind, id: r.expense_id },
    amount: Number(r.amount),
    matchedBy: r.matched_by,
  }));
}

// Every expense and every bank link: what each finance figure is worked out from.
const loadBooks = async (s: NiloSession) => {
  const [expenses, matches] = await Promise.all([loadExpenses(s), loadMatches(s)]);
  return { expenses, matches };
};

type LineRow = { id: string; statement_id: string; tx_date: string; description: string; amount: number; direction: BankLine["direction"] };

const toLine = (r: LineRow): BankLine => ({
  id: r.id,
  date: r.tx_date,
  description: r.description,
  amount: Number(r.amount),
  direction: r.direction,
});

const loadLines = (s: NiloSession, statementIds: string[]) =>
  statementIds.length === 0
    ? Promise.resolve([] as LineRow[])
    : pageAll<LineRow>((from, to) =>
        s.db
          .from("nilo_bank_lines")
          .select("id, statement_id, tx_date, description, amount, direction")
          .in("statement_id", statementIds)
          .order("statement_id")
          .order("line_no")
          .range(from, to)
          .returns<LineRow[]>(),
      );

const numeric = (r: BankStatementRow): BankStatementRow => ({
  ...r,
  opening_balance: r.opening_balance === null ? null : Number(r.opening_balance),
  closing_balance: r.closing_balance === null ? null : Number(r.closing_balance),
});

const loadStatements = async (s: NiloSession) =>
  (
    must(
      await s.db.from("nilo_bank_statements").select("*").order("period_end", { ascending: false }).returns<BankStatementRow[]>(),
    ) ?? []
  ).map(numeric);

const matchRows = (matches: Match[], matchedBy: string) =>
  matches.map((m) => ({
    bank_line_id: m.lineId,
    expense_kind: m.ref.kind,
    expense_id: m.ref.id,
    amount: m.amount,
    matched_by: matchedBy,
  }));

// Auto-matches a statement's still-unlinked payments. Returns how many links it added.
async function rematch(s: NiloSession, statementId: string): Promise<number> {
  const [lines, { expenses, matches }] = await Promise.all([loadLines(s, [statementId]), loadBooks(s)]);
  const added = autoMatch(lines.map(toLine), expenses, matches);
  if (added.length > 0) must(await s.db.from("nilo_bank_matches").insert(matchRows(added, "auto")));
  return added.length;
}

const isMatched = async (s: NiloSession, ref: ExpenseRef) =>
  ((
    await s.db
      .from("nilo_bank_matches")
      .select("id", { count: "exact", head: true })
      .eq("expense_kind", ref.kind)
      .eq("expense_id", ref.id)
  ).count ?? 0) > 0;

// The stored expense, once it is established that this user may change it now.
async function changeable(s: NiloSession, id: string): Promise<ExpenseRow> {
  const row = must(await s.db.from("nilo_expenses").select("*").eq("id", id).maybeSingle()) as ExpenseRow | null;
  if (!row || row.voided_at !== null) throw new HttpError(404, "Expense not found");
  if (!canChange({ createdBy: row.created_by, createdAt: row.created_at }, s, new Date().toISOString()))
    throw new HttpError(403, "Only an approver can change an expense after the day it was logged");
  if (await isMatched(s, { kind: "manual", id })) throw new HttpError(409, "Unlink it from the bank statement first");
  return row;
}

const monthDays = (month: string) => {
  const [y, m] = month.split("-").map(Number);
  return { first: `${month}-01`, last: new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10) };
};

// The twelve months ending with `month`, oldest first.
const yearTo = (month: string) => {
  const [y, m] = month.split("-").map(Number);
  return Array.from({ length: 12 }, (_, i) => new Date(Date.UTC(y, m - 12 + i, 1)).toISOString().slice(0, 7));
};

export const FINANCE_READS: Record<string, Handler> = {
  expenses: async (s): Promise<{ expenses: OpenExpense[] }> => {
    const { expenses, matches } = await loadBooks(s);
    return { expenses: expenses.map((e) => ({ ...e, open: expenseOpen(e, matches) })) };
  },

  bank_statements: async (s): Promise<BankStatementSummary[]> => {
    const statements = await loadStatements(s);
    const [lines, { expenses, matches }] = await Promise.all([loadLines(s, statements.map((st) => st.id)), loadBooks(s)]);
    return statements.map((st) => {
      const a = audit(
        lines.filter((l) => l.statement_id === st.id).map(toLine),
        expenses,
        matches,
        { from: st.period_start, to: st.period_end },
      );
      return { ...st, totals: a.totals, unexplained: a.unexplained.length };
    });
  },

  bank_statement: async (s, req): Promise<BankStatementDetail> => {
    const row = must(
      await s.db.from("nilo_bank_statements").select("*").eq("id", req.nextUrl.searchParams.get("id") ?? "").maybeSingle(),
    ) as BankStatementRow | null;
    if (!row) throw new HttpError(404, "Statement not found");
    const statement = numeric(row);
    const [lineRows, { expenses, matches }] = await Promise.all([loadLines(s, [statement.id]), loadBooks(s)]);
    const lines = lineRows.map(toLine);
    const ids = new Set(lines.map((l) => l.id));
    return {
      statement,
      lines,
      matches: matches.filter((m) => ids.has(m.lineId)),
      audit: audit(lines, expenses, matches, { from: statement.period_start, to: statement.period_end }),
      check: balanceCheck(statement.opening_balance, statement.closing_balance, lines),
    };
  },

  finance: async (s, req): Promise<FinanceReport> => {
    const now = new Date().toISOString();
    const month = req.nextUrl.searchParams.get("month") ?? previousMonth(now);
    if (!monthRange(month)) throw new HttpError(400, "Pick a month");
    const { first, last } = monthDays(month);

    type StatementRow = {
      statement_no: string;
      company: Company;
      period_start: string | null;
      period_end: string;
      total: number;
      status: "issued" | "paid";
      issued_at: string;
    };
    const [{ expenses, matches }, statementRows, logs, stock, bankStatements] = await Promise.all([
      loadBooks(s),
      s.db
        .from("nilo_statements")
        .select("statement_no, company, period_start, period_end, total, status, issued_at")
        .returns<StatementRow[]>()
        .then(must),
      Promise.all(COMPANIES.map((c) => loadLog(s, c))),
      pageAll<{ available: number; avg_cost: number | null }>((from, to) =>
        s.db.from("nilo_stock").select("available, avg_cost").order("item_id").range(from, to),
      ),
      loadStatements(s),
    ]);
    const statements: IssuedStatement[] = (statementRows ?? []).map((r) => ({
      company: r.company,
      statementNo: r.statement_no,
      from: r.period_start,
      to: r.period_end,
      total: Number(r.total),
      status: r.status,
      issuedAt: r.issued_at,
    }));

    const pnlOf = (m: string) => {
      const range = monthRange(m) as { from: string; to: string };
      const income = COMPANIES.map((company, i) => {
        const issued = statements.filter((st) => st.company === company);
        const net = buildStatement(company, range, logs[i].units, logs[i].movements, issued).total;
        return monthIncome(company, net, range, statements, MARKUP_RATE);
      });
      return pnl(m, income, expenses);
    };
    const year = yearTo(month).map(pnlOf);

    const owed = audit([], expenses, matches, { from: first, to: last });
    const inMonth = bankStatements.filter((b) => b.period_start <= last && b.period_end >= first).reverse();
    const bankLines = (await loadLines(s, inMonth.map((b) => b.id))).map(toLine);

    return {
      pnl: year[year.length - 1],
      trend: year.map((p) => ({ month: p.month, income: p.incomeTotal, expenses: p.expenseTotal, profit: p.profit })),
      receivables: receivables(statements, now),
      unpaid: { total: owed.totals.notOnBank, count: owed.notOnBank.length, covered: inMonth.length > 0 },
      stockValue: stock.reduce((n, r) => n + Number(r.available) * Number(r.avg_cost ?? 0), 0),
      bank:
        inMonth.length === 0
          ? null
          : bankSummary(
              { opening_balance: inMonth[0].opening_balance, closing_balance: inMonth[inMonth.length - 1].closing_balance },
              bankLines,
            ),
    };
  },
};

export const FINANCE_WRITES: Record<string, Handler> = {
  // Adds a running cost, or edits one (meta.id). Receipts are optional.
  expense: async (s, req) => {
    const form = await req.formData();
    const meta = JSON.parse(String(form.get("meta"))) as ExpenseInput;
    const amount = Number(meta.amount);
    if (!(MANUAL_CATEGORIES as readonly string[]).includes(meta.category)) throw new HttpError(400, "Pick a category from the list");
    if (!Number.isFinite(amount) || amount <= 0) throw new HttpError(400, "Enter an amount above zero");
    if (!isDay(meta.date) || meta.date > luandaDay(new Date().toISOString()))
      throw new HttpError(400, "Pick a date that is not in the future");
    if (meta.paidFrom !== "bank" && meta.paidFrom !== "cash") throw new HttpError(400, "Say whether it was paid from the bank or in cash");

    const existing = meta.id ? await changeable(s, meta.id) : null;
    const files = optionalPages(form, "receipt");
    const folder = `${s.company}/${randomUUID()}`;
    const stored = (existing?.files ?? []).filter((f) => meta.keepFiles?.includes(f.path));
    for (const f of files) {
      const path = `${folder}/${safeName(f)}`;
      must(await s.db.storage.from("nilo-expenses").upload(path, f, { contentType: f.type }));
      stored.push({ path, name: f.name });
    }
    const fields = {
      expense_date: meta.date,
      category: meta.category,
      description: meta.description?.trim() || null,
      amount,
      paid_from: meta.paidFrom,
      files: stored,
    };
    const saved = must(
      existing
        ? await s.db.from("nilo_expenses").update(fields).eq("id", existing.id).select("id").single()
        : await s.db
            .from("nilo_expenses")
            .insert({ ...fields, created_by: s.email, source_company: s.company })
            .select("id")
            .single(),
    ) as { id: string };
    return { id: saved.id };
  },

  // Removing keeps the record: an audit must be able to see what was once claimed.
  expense_void: async (s, req) => {
    const { id } = (await req.json()) as { id: string };
    await changeable(s, id);
    must(await s.db.from("nilo_expenses").update({ voided_at: new Date().toISOString(), voided_by: s.email }).eq("id", id));
    return { ok: true };
  },

  purchase_paid_from: async (s, req) => {
    approverOnly(s);
    const { invoiceId, paidFrom } = (await req.json()) as { invoiceId: string; paidFrom: "bank" | "cash" };
    if (paidFrom !== "bank" && paidFrom !== "cash") throw new HttpError(400, "bank or cash");
    if (paidFrom === "cash" && (await isMatched(s, { kind: "purchase", id: invoiceId })))
      throw new HttpError(409, "Unlink it from the bank statement first");
    must(await s.db.from("nilo_invoices").update({ paid_from: paidFrom }).eq("id", invoiceId));
    return { ok: true };
  },

  // Reads statement pages with Claude. Writes nothing; the dialog shows the result for review.
  bank_ocr: async (s, req): Promise<BankOcr> => {
    approverOnly(s);
    return readDocument(documentPages(await req.formData(), "bank statement"), {
      noun: "bank statement",
      system: BANK_OCR_SYSTEM,
      schema: bankOcrSchema,
      ask: "Transcribe this bank statement.",
    });
  },

  // Saves a reviewed statement with its lines, then links the payments it can.
  bank_statement: async (s, req) => {
    approverOnly(s);
    const form = await req.formData();
    const files = documentPages(form, "bank statement");
    const meta = JSON.parse(String(form.get("meta"))) as BankOcr;
    const account = meta.account_no?.trim();
    if (!account) throw new HttpError(400, "Enter the account number");
    if (!isDay(meta.period_start) || !isDay(meta.period_end) || meta.period_start > meta.period_end)
      throw new HttpError(400, "Enter the period the statement covers");
    if (!meta.lines?.length) throw new HttpError(400, "The statement has no transactions");
    for (const [i, l] of meta.lines.entries()) {
      if (!isDay(l.date) || !(Number(l.amount) > 0) || (l.direction !== "debit" && l.direction !== "credit"))
        throw new HttpError(400, `Line ${i + 1} needs a date, an amount above zero and a direction`);
    }

    const hash = await sha256(files);
    const sameFile = must(await s.db.from("nilo_bank_statements").select("id").eq("file_sha256", hash).maybeSingle());
    if (sameFile) throw new HttpError(409, "This statement file was already uploaded");
    // The same payments under a second upload would each ask for an expense twice.
    const overlapping = must(
      await s.db
        .from("nilo_bank_statements")
        .select("period_start, period_end")
        .eq("account_no", account)
        .lte("period_start", meta.period_end)
        .gte("period_end", meta.period_start)
        .limit(1),
    ) as { period_start: string; period_end: string }[];
    if (overlapping.length > 0)
      throw new HttpError(
        409,
        `A statement for this account already covers ${overlapping[0].period_start} to ${overlapping[0].period_end}`,
      );

    const path = `${randomUUID()}/`;
    for (const [i, f] of files.entries())
      must(
        await s.db.storage
          .from("nilo-bank")
          .upload(`${path}${String(i + 1).padStart(2, "0")}-${safeName(f)}`, f, { contentType: f.type }),
      );
    const statement = must(
      await s.db
        .from("nilo_bank_statements")
        .insert({
          bank: meta.bank?.trim() || null,
          account_no: account,
          period_start: meta.period_start,
          period_end: meta.period_end,
          opening_balance: meta.opening_balance,
          closing_balance: meta.closing_balance,
          file_path: path,
          file_sha256: hash,
          ocr_raw: meta,
          uploaded_by: s.email,
        })
        .select("id")
        .single(),
    ) as { id: string };
    const lines = await s.db.from("nilo_bank_lines").insert(
      meta.lines.map((l, i) => ({
        statement_id: statement.id,
        line_no: i + 1,
        tx_date: l.date,
        description: l.description ?? "",
        amount: l.amount,
        direction: l.direction,
        balance: l.balance,
      })),
    );
    if (lines.error) {
      // A statement without its lines would block a second attempt as "already uploaded".
      await s.db.from("nilo_bank_statements").delete().eq("id", statement.id);
      throw new HttpError(400, lines.error.message);
    }
    return { id: statement.id, autoMatched: await rematch(s, statement.id) };
  },

  bank_rematch: async (s, req) => {
    approverOnly(s);
    const { statementId } = (await req.json()) as { statementId: string };
    return { added: await rematch(s, statementId) };
  },

  // Links one payment to the expenses it paid, by hand.
  bank_match: async (s, req) => {
    approverOnly(s);
    const { lineId, links } = (await req.json()) as { lineId: string; links: { ref: ExpenseRef; amount: number }[] };
    const row = must(
      await s.db
        .from("nilo_bank_lines")
        .select("id, statement_id, tx_date, description, amount, direction")
        .eq("id", lineId)
        .maybeSingle(),
    ) as LineRow | null;
    if (!row || row.direction !== "debit") throw new HttpError(404, "Payment not found");
    const { expenses, matches } = await loadBooks(s);
    const problem = linkError(toLine(row), expenses, matches, links ?? []);
    if (problem) throw new HttpError(400, problem);
    must(await s.db.from("nilo_bank_matches").insert(matchRows(links.map((l) => ({ lineId, ...l })), s.email)));
    return { ok: true };
  },

  bank_unmatch: async (s, req) => {
    approverOnly(s);
    const { matchId } = (await req.json()) as { matchId: string };
    must(await s.db.from("nilo_bank_matches").delete().eq("id", matchId));
    return { ok: true };
  },
};
