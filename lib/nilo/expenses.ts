// What Nilo spends. Running costs are typed in (nilo_expenses); stock purchases are read from
// the approved supplier invoices, never copied, so a purchase cannot be counted twice.
// Pure: the API gathers rows, the UI renders the result.

// The categories a person can pick. Also the nilo_expenses.category check in 0006_finance.sql.
export const MANUAL_CATEGORIES = [
  "salaries",
  "rent",
  "utilities",
  "tools_equipment",
  "transport_fuel",
  "taxes_fees",
  "bank_charges",
  "communications",
  "premises_repairs",
  "other",
] as const;
export const CATEGORIES = [...MANUAL_CATEGORIES, "stock_purchases"] as const;
export type Category = (typeof CATEGORIES)[number];

export type ExpenseRef = { kind: "manual" | "purchase"; id: string };
export const refKey = (r: ExpenseRef) => `${r.kind}:${r.id}`;

export type ExpenseFile = { bucket: "nilo-expenses" | "nilo-invoices"; path: string; name: string };

export type Expense = {
  ref: ExpenseRef;
  // Luanda calendar date, yyyy-MM-dd.
  date: string;
  category: Category;
  description: string;
  amount: number;
  paidFrom: "bank" | "cash";
  files: ExpenseFile[];
  createdBy: string;
  createdAt: string;
};

export type ExpenseRow = {
  id: string;
  expense_date: string;
  category: string;
  description: string | null;
  amount: number | string;
  paid_from: "bank" | "cash";
  files: { path: string; name: string }[];
  created_by: string;
  created_at: string;
  voided_at: string | null;
};

export type PurchaseRow = {
  id: string;
  origin: string;
  status: string;
  supplier: string | null;
  invoice_no: string | null;
  invoice_date: string;
  total: number | string | null;
  file_path: string | null;
  paid_from: "bank" | "cash" | null;
  uploaded_by: string;
  created_at: string;
  lines: { quantity: number | string; unit_cost: number | string }[];
};

const cents = (n: number) => Math.round(n * 100) / 100;

// Legacy and stock-take invoices are opening stock the companies had already paid for, not
// Nilo's spending.
const isExpense = (p: PurchaseRow) => p.origin === "upload" && p.status === "approved";

const fromPurchase = (p: PurchaseRow): Expense => ({
  ref: { kind: "purchase", id: p.id },
  date: p.invoice_date,
  category: "stock_purchases",
  description: [p.supplier, p.invoice_no].filter(Boolean).join(" · "),
  amount: cents(
    p.total === null
      ? p.lines.reduce((n, l) => n + Number(l.quantity) * Number(l.unit_cost), 0)
      : Number(p.total),
  ),
  paidFrom: p.paid_from ?? "bank",
  files: p.file_path ? [{ bucket: "nilo-invoices", path: p.file_path, name: p.invoice_no ?? "invoice" }] : [],
  createdBy: p.uploaded_by,
  createdAt: p.created_at,
});

const fromRow = (r: ExpenseRow): Expense => ({
  ref: { kind: "manual", id: r.id },
  date: r.expense_date,
  category: r.category as Category,
  description: r.description ?? "",
  amount: Number(r.amount),
  paidFrom: r.paid_from,
  files: r.files.map((f) => ({ bucket: "nilo-expenses", ...f })),
  createdBy: r.created_by,
  createdAt: r.created_at,
});

export function unifyExpenses(rows: ExpenseRow[], purchases: PurchaseRow[]): Expense[] {
  return [...rows.filter((r) => r.voided_at === null).map(fromRow), ...purchases.filter(isExpense).map(fromPurchase)].sort(
    (a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt),
  );
}

// Angola is UTC+1 all year. Kept local so this module has no runtime imports under Node.
const luandaDay = (iso: string) => new Date(Date.parse(iso) + 3_600_000).toISOString().slice(0, 10);

// Like company expenses: the person who logged it may fix it that day; later only an approver.
export const canChange = (
  e: { createdBy: string; createdAt: string },
  who: { email: string; isApprover: boolean },
  now: string,
) =>
  who.isApprover ||
  (e.createdBy.toLowerCase() === who.email.toLowerCase() && luandaDay(e.createdAt) === luandaDay(now));
