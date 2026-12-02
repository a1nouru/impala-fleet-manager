// The statement Nilo sends each company, like a bank statement: one per calendar month, an
// account summary, then a dated list of what was taken (item, count, unit price).
// Pure: the API gathers inputs, the UI renders it.
import type { Company, Issued, Range, Statement } from "./ledger";

// Same rule as the ledger's; kept local so this module stays type-only on ledger (the tests
// run it under Node directly, which cannot resolve an extensionless runtime import).
const inRange = (range: Range, at: string) =>
  (range.from === null || Date.parse(at) >= Date.parse(range.from)) && Date.parse(at) < Date.parse(range.to);

// Angola is UTC+1 all year, so months and days are cut one hour ahead of UTC.
const LUANDA_OFFSET_MS = 3_600_000;
export const luandaDay = (iso: string) => new Date(Date.parse(iso) + LUANDA_OFFSET_MS).toISOString().slice(0, 10);

// First and last day a [from, to) range covers. `to` is exclusive, so the last day is the one before it.
export const coveredDays = (from: string | null, to: string) => ({
  first: from && luandaDay(from),
  last: luandaDay(new Date(Date.parse(to) - 1).toISOString()),
});

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

// "2026-11" → [1 Nov 00:00, 1 Dec 00:00) Luanda time. Null when it is not a month.
export function monthRange(month: string): { from: string; to: string } | null {
  if (!MONTH.test(month)) return null;
  const [y, m] = month.split("-").map(Number);
  const at = (monthIndex: number) => new Date(Date.UTC(y, monthIndex, 1) - LUANDA_OFFSET_MS).toISOString();
  return { from: at(m - 1), to: at(m) };
}

// The last month that has fully ended: the one a statement is normally for.
export const previousMonth = (now: string) => {
  const [y, m] = luandaDay(now).split("-").map(Number);
  return new Date(Date.UTC(y, m - 2, 1)).toISOString().slice(0, 7);
};

// An earlier issued statement of the same company.
export type PriorStatement = Issued & {
  statementNo: string;
  total: number;
  status: "issued" | "paid";
  paidAt: string | null;
};

// Everything of one item taken on one day at one price. Negative quantity = returned (credit).
// `jobs` says which maintenance jobs it went into, so one entered by mistake can be removed.
export type DocLine = {
  date: string;
  itemName: string;
  quantity: number;
  unitPrice: number;
  amount: number;
  jobs: { recordId: string | null; plate: string; quantity: number }[];
};

export type StatementDoc = {
  company: Company;
  // Covered range [from, to).
  from: string | null;
  to: string;
  // null while provisional (not yet issued).
  statementNo: string | null;
  provisional: boolean;
  issuedAt: string | null;
  dueDate: string;
  account: {
    previousBalance: number;
    unpaid: { statementNo: string; to: string; total: number }[];
    paymentsReceived: { statementNo: string; paidAt: string; total: number }[];
    charges: number;
    credits: number;
    // Nilo's margin on this period's net parts, and the period's total with it.
    markupRate: number;
    markup: number;
    total: number;
    amountDue: number;
  };
  lines: DocLine[];
};

const cents = (n: number) => Math.round(n * 100) / 100;
const sum = (xs: number[]) => cents(xs.reduce((a, b) => a + b, 0));

// NILO-RE-202611: company and the month covered.
export const statementNo = (company: Company, month: string) =>
  `NILO-${company === "royal" ? "RE" : "IM"}-${month.replace("-", "")}`;

// Nilo's profit: added on top of the period's net parts spend.
export const MARKUP_RATE = 0.3;

// Payment is due 15 days after the statement date.
export const PAYMENT_DAYS = 15;
export const dueDate = (at: string) =>
  new Date(Date.parse(at.slice(0, 10)) + PAYMENT_DAYS * 86_400_000).toISOString().slice(0, 10);

export function buildStatementDoc(
  st: Statement,
  prior: PriorStatement[],
  issue: { issuedAt: string; statementNo: string } | null,
): StatementDoc {
  const grouped = new Map<string, DocLine>();
  for (const l of st.lines) {
    const date = luandaDay(l.at);
    const key = [date, l.itemName, l.unitPrice, Math.sign(l.quantity)].join("|");
    const g = grouped.get(key) ?? { date, itemName: l.itemName, quantity: 0, unitPrice: l.unitPrice, amount: 0, jobs: [] };
    const job = g.jobs.find((j) => j.recordId === l.recordId && j.plate === l.vehiclePlate);
    if (job) job.quantity += l.quantity;
    else g.jobs.push({ recordId: l.recordId, plate: l.vehiclePlate, quantity: l.quantity });
    g.quantity += l.quantity;
    g.amount = cents(g.amount + l.amount);
    grouped.set(key, g);
  }
  const lines = [...grouped.values()].sort(
    (a, b) => a.date.localeCompare(b.date) || a.itemName.localeCompare(b.itemName),
  );

  // Only statements for earlier periods carry forward as a balance.
  const unpaid = prior.filter(
    (p) => p.status === "issued" && st.from !== null && Date.parse(p.to) <= Date.parse(st.from),
  );
  const charges = sum(lines.filter((l) => l.amount > 0).map((l) => l.amount));
  const credits = sum(lines.filter((l) => l.amount < 0).map((l) => -l.amount));
  const previousBalance = sum(unpaid.map((p) => p.total));
  const markup = cents((charges - credits) * MARKUP_RATE);
  const total = cents(charges - credits + markup);

  return {
    company: st.company,
    from: st.from,
    to: st.to,
    statementNo: issue?.statementNo ?? null,
    provisional: issue === null,
    issuedAt: issue?.issuedAt ?? null,
    dueDate: dueDate(issue?.issuedAt ?? st.to),
    account: {
      previousBalance,
      unpaid: unpaid.map(({ statementNo, to, total }) => ({ statementNo, to, total })),
      paymentsReceived: prior
        .filter((p) => p.status === "paid" && p.paidAt !== null && inRange(st, p.paidAt))
        .map((p) => ({ statementNo: p.statementNo, paidAt: p.paidAt as string, total: p.total })),
      charges,
      credits,
      markupRate: MARKUP_RATE,
      markup,
      total,
      amountDue: cents(previousBalance + total),
    },
    lines,
  };
}
