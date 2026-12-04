// Ties the payments on a bank statement to Nilo's expenses. A match says "this much of this
// payment paid this expense", so one payment can cover several expenses and one expense can
// be paid in parts. Pure: the API stores the matches, this decides them.
import type { Expense, ExpenseRef } from "./expenses";

export const MATCH_WINDOW_DAYS = 3;

export type BankLine = {
  id: string;
  // yyyy-MM-dd as printed on the statement.
  date: string;
  description: string;
  amount: number;
  direction: "debit" | "credit";
};

export type Match = { lineId: string; ref: ExpenseRef; amount: number };

// Money is compared in whole cents: 0.1 + 0.2 must equal 0.3.
const cents = (n: number) => Math.round(n * 100);
const kz = (c: number) => c / 100;
// Same as expenses.ts refKey; local because the tests run this file under Node directly,
// which cannot resolve an extensionless runtime import.
const key = (r: ExpenseRef) => `${r.kind}:${r.id}`;
const daysApart = (a: string, b: string) => Math.abs(Date.parse(a) - Date.parse(b)) / 86_400_000;

const matchedCents = (matches: Match[], mine: (m: Match) => boolean) =>
  matches.filter(mine).reduce((n, m) => n + cents(m.amount), 0);

const expenseOpenCents = (e: Expense, matches: Match[]) =>
  cents(e.amount) - matchedCents(matches, (m) => key(m.ref) === key(e.ref));
const lineOpenCents = (l: BankLine, matches: Match[]) => cents(l.amount) - matchedCents(matches, (m) => m.lineId === l.id);

export const expenseOpen = (e: Expense, matches: Match[]) => kz(expenseOpenCents(e, matches));
export const lineOpen = (l: BankLine, matches: Match[]) => kz(lineOpenCents(l, matches));

// New matches for payments nothing is linked to yet. A payment matches the one bank-paid
// expense with exactly its amount still open and the nearest date within the window; when two
// are equally near (two equal salaries on one day) it is left for a person.
export function autoMatch(lines: BankLine[], expenses: Expense[], matches: Match[]): Match[] {
  const added: Match[] = [];
  const all = () => [...matches, ...added];
  const untouched = lines
    .filter((l) => l.direction === "debit" && !matches.some((m) => m.lineId === l.id))
    .sort((a, b) => a.date.localeCompare(b.date));
  for (const l of untouched) {
    const near = expenses
      .filter(
        (e) =>
          e.paidFrom === "bank" &&
          expenseOpenCents(e, all()) === cents(l.amount) &&
          daysApart(e.date, l.date) <= MATCH_WINDOW_DAYS,
      )
      .sort((a, b) => daysApart(a.date, l.date) - daysApart(b.date, l.date));
    if (near.length === 0) continue;
    if (near.length > 1 && daysApart(near[0].date, l.date) === daysApart(near[1].date, l.date)) continue;
    added.push({ lineId: l.id, ref: near[0].ref, amount: l.amount });
  }
  return added;
}

// Why a hand-made link cannot be saved, or null when it can.
export function linkError(
  line: BankLine,
  expenses: Expense[],
  matches: Match[],
  proposed: { ref: ExpenseRef; amount: number }[],
): string | null {
  if (proposed.length === 0) return "Pick at least one expense";
  if (proposed.some((p) => !(cents(p.amount) > 0))) return "Every linked amount must be above zero";
  for (const p of proposed) {
    const e = expenses.find((x) => key(x.ref) === key(p.ref));
    if (!e) return "That expense no longer exists";
    const asked = proposed.filter((q) => key(q.ref) === key(p.ref)).reduce((n, q) => n + cents(q.amount), 0);
    if (asked > expenseOpenCents(e, matches)) return `More than the expense "${e.description}" still has unpaid`;
  }
  if (proposed.reduce((n, p) => n + cents(p.amount), 0) > lineOpenCents(line, matches))
    return "More than this payment has left to explain";
  return null;
}

export type Audit = {
  // Payments fully explained by expenses.
  matched: BankLine[];
  // Payments with money no expense explains.
  unexplained: BankLine[];
  // Bank-paid expenses dated in the period that no payment (fully) covers.
  notOnBank: Expense[];
  totals: { matched: number; unexplained: number; notOnBank: number };
};

export function audit(
  lines: BankLine[],
  expenses: Expense[],
  matches: Match[],
  period: { from: string; to: string },
): Audit {
  const debits = lines.filter((l) => l.direction === "debit");
  const notOnBank = expenses.filter(
    (e) => e.paidFrom === "bank" && e.date >= period.from && e.date <= period.to && expenseOpenCents(e, matches) > 0,
  );
  const open = debits.reduce((n, l) => n + lineOpenCents(l, matches), 0);
  return {
    matched: debits.filter((l) => lineOpenCents(l, matches) === 0),
    unexplained: debits.filter((l) => lineOpenCents(l, matches) !== 0),
    notOnBank,
    totals: {
      matched: kz(debits.reduce((n, l) => n + cents(l.amount), 0) - open),
      unexplained: kz(open),
      notOnBank: kz(notOnBank.reduce((n, e) => n + expenseOpenCents(e, matches), 0)),
    },
  };
}

// Does opening + money in − money out give the printed closing balance? Null when the
// statement shows no balances. A miss means a line was misread, so it is shown, not blocked.
export function balanceCheck(
  opening: number | null,
  closing: number | null,
  lines: Pick<BankLine, "amount" | "direction">[],
): { ok: boolean; expected: number } | null {
  if (opening === null || closing === null) return null;
  const expected = lines.reduce((n, l) => n + (l.direction === "credit" ? 1 : -1) * cents(l.amount), cents(opening));
  return { ok: expected === cents(closing), expected: kz(expected) };
}
