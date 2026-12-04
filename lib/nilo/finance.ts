// Nilo's figures as a company: what it billed, what it spent, what is left.
// Income is the monthly statements (parts at cost plus Nilo's margin), counted in the month
// the parts were taken. Purchases are expensed when bought, so a month with a big stock order
// shows a loss while the parts sit on the shelf; the screen shows stock value beside profit.
// Pure: the API gathers the rows.
import type { Category, Expense } from "./expenses";
import type { Company } from "./ledger";

const cents = (n: number) => Math.round(n * 100) / 100;
const sum = (xs: number[]) => cents(xs.reduce((a, b) => a + b, 0));

export type IssuedStatement = {
  company: Company;
  statementNo: string;
  // Covered range [from, to), ISO instants. from is null on the first statement.
  from: string | null;
  to: string;
  total: number;
  status: "issued" | "paid";
  issuedAt: string;
};

export type MonthIncome = { company: Company; parts: number; margin: number; total: number; issued: boolean };

// What Nilo earned from one company in one month. `netParts` is the month's parts taken at
// cost, less returns.
export function monthIncome(
  company: Company,
  netParts: number,
  range: { from: string; to: string },
  statements: IssuedStatement[],
  markupRate: number,
): MonthIncome {
  const [from, to] = [Date.parse(range.from), Date.parse(range.to)];
  const mine = statements.filter((s) => s.company === company);
  const exact = mine.find((s) => s.from !== null && Date.parse(s.from) === from && Date.parse(s.to) === to);
  if (exact) return { company, parts: netParts, margin: cents(exact.total - netParts), total: exact.total, issued: true };
  // Statements issued before the margin existed cover more than a month and billed parts only.
  const lump = mine.some((s) => (s.from === null || Date.parse(s.from) <= from) && Date.parse(s.to) >= to);
  const margin = lump ? 0 : cents(netParts * markupRate);
  return { company, parts: netParts, margin, total: cents(netParts + margin), issued: lump };
}

export type Pnl = {
  // yyyy-MM
  month: string;
  income: MonthIncome[];
  incomeTotal: number;
  // Largest first. share is of all expenses.
  expenses: { category: Category; amount: number; share: number }[];
  expenseTotal: number;
  profit: number;
  // Profit as a share of income; null when nothing was billed.
  profitShare: number | null;
};

export function pnl(month: string, income: MonthIncome[], expenses: Expense[]): Pnl {
  const byCategory = new Map<Category, number>();
  for (const e of expenses) {
    if (e.date.startsWith(month)) byCategory.set(e.category, cents((byCategory.get(e.category) ?? 0) + e.amount));
  }
  const expenseTotal = sum([...byCategory.values()]);
  const incomeTotal = sum(income.map((i) => i.total));
  const profit = cents(incomeTotal - expenseTotal);
  return {
    month,
    income,
    incomeTotal,
    expenses: [...byCategory]
      .map(([category, amount]) => ({ category, amount, share: amount / expenseTotal }))
      .sort((a, b) => b.amount - a.amount),
    expenseTotal,
    profit,
    profitShare: incomeTotal === 0 ? null : profit / incomeTotal,
  };
}

// Statements sent and not yet paid, oldest first, with how long each has been waiting.
export const receivables = (statements: IssuedStatement[], now: string) =>
  statements
    .filter((s) => s.status === "issued")
    .sort((a, b) => Date.parse(a.issuedAt) - Date.parse(b.issuedAt))
    .map((s) => ({
      company: s.company,
      statementNo: s.statementNo,
      total: s.total,
      days: Math.floor((Date.parse(now) - Date.parse(s.issuedAt)) / 86_400_000),
    }));

export type BankSummary = { opening: number | null; moneyIn: number; moneyOut: number; closing: number | null };

export const bankSummary = (
  s: { opening_balance: number | null; closing_balance: number | null },
  lines: { amount: number; direction: "debit" | "credit" }[],
): BankSummary => ({
  opening: s.opening_balance,
  moneyIn: sum(lines.filter((l) => l.direction === "credit").map((l) => l.amount)),
  moneyOut: sum(lines.filter((l) => l.direction === "debit").map((l) => l.amount)),
  closing: s.closing_balance,
});
