import { test } from "node:test";
import assert from "node:assert/strict";
import type { Expense } from "./expenses.ts";
import { bankSummary, monthIncome, pnl, receivables, type IssuedStatement } from "./finance.ts";

const NOV = { from: "2026-10-31T23:00:00.000Z", to: "2026-11-30T23:00:00.000Z" };

const stmt = (over: Partial<IssuedStatement> = {}): IssuedStatement => ({
  company: "royal",
  statementNo: "NILO-RE-202611",
  from: NOV.from,
  to: NOV.to,
  total: 1290,
  status: "issued",
  issuedAt: "2026-12-01T08:00:00Z",
  ...over,
});

const exp = (date: string, category: Expense["category"], amount: number): Expense => ({
  ref: { kind: "manual", id: `${date}-${category}-${amount}` },
  date,
  category,
  description: "",
  amount,
  paidFrom: "bank",
  files: [],
  createdBy: "a@nilo.ao",
  createdAt: `${date}T09:00:00Z`,
});

test("not issued: margin is the markup on parts", () => {
  assert.deepEqual(monthIncome("royal", 1000, NOV, [], 0.3), {
    company: "royal",
    parts: 1000,
    margin: 300,
    total: 1300,
    issued: false,
  });
});

test("issued for exactly that month: the frozen total wins", () => {
  // The database writes the same instant with a different spelling.
  const s = stmt({ from: "2026-10-31T23:00:00+00:00", to: "2026-11-30T23:00:00+00:00" });
  assert.deepEqual(monthIncome("royal", 1000, NOV, [s], 0.3), {
    company: "royal",
    parts: 1000,
    margin: 290,
    total: 1290,
    issued: true,
  });
});

test("a month inside the old lump statement was billed without margin", () => {
  const lump = stmt({ from: null, to: "2026-12-02T10:00:00Z", total: 8_000_000 });
  assert.deepEqual(monthIncome("royal", 1000, NOV, [lump], 0.3), {
    company: "royal",
    parts: 1000,
    margin: 0,
    total: 1000,
    issued: true,
  });
});

test("another company's statement is ignored", () => {
  assert.equal(monthIncome("royal", 1000, NOV, [stmt({ company: "impala" })], 0.3).issued, false);
});

test("pnl sets the month's income against its expenses by category", () => {
  const income = [monthIncome("royal", 1000, NOV, [], 0.3), monthIncome("impala", 2000, NOV, [], 0.3)];
  const p = pnl("2026-11", income, [
    exp("2026-11-28", "stock_purchases", 1000),
    exp("2026-11-05", "salaries", 500),
    exp("2026-11-25", "salaries", 250),
    exp("2026-12-01", "rent", 9999),
  ]);
  assert.equal(p.incomeTotal, 3900);
  assert.equal(p.expenseTotal, 1750);
  assert.equal(p.profit, 2150);
  assert.deepEqual(p.expenses.map((e) => [e.category, e.amount]), [["stock_purchases", 1000], ["salaries", 750]]);
  assert.equal(p.expenses[1].share.toFixed(4), "0.4286");
  assert.equal(p.profitShare?.toFixed(4), "0.5513");
});

test("pnl with no income has no profit share", () => {
  const p = pnl("2026-11", [], [exp("2026-11-05", "rent", 100)]);
  assert.equal(p.profit, -100);
  assert.equal(p.profitShare, null);
});

test("receivables are the issued, unpaid statements, oldest first", () => {
  const out = receivables(
    [
      stmt({ statementNo: "newer", issuedAt: "2026-12-01T08:00:00Z", total: 50 }),
      stmt({ statementNo: "paid", status: "paid" }),
      stmt({ statementNo: "older", company: "impala", issuedAt: "2026-11-01T08:00:00Z", total: 70 }),
    ],
    "2026-12-04T09:00:00Z",
  );
  assert.deepEqual(out, [
    { company: "impala", statementNo: "older", total: 70, days: 33 },
    { company: "royal", statementNo: "newer", total: 50, days: 3 },
  ]);
});

test("bankSummary totals money in and out", () => {
  const out = bankSummary({ opening_balance: 1000, closing_balance: 1400 }, [
    { amount: 500, direction: "credit" },
    { amount: 200, direction: "credit" },
    { amount: 300, direction: "debit" },
  ]);
  assert.deepEqual(out, { opening: 1000, moneyIn: 700, moneyOut: 300, closing: 1400 });
});
