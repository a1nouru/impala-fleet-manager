import { test } from "node:test";
import assert from "node:assert/strict";
import { canChange, unifyExpenses, type ExpenseRow, type PurchaseRow } from "./expenses.ts";

const row = (over: Partial<ExpenseRow> = {}): ExpenseRow => ({
  id: "e1",
  expense_date: "2026-12-01",
  category: "salaries",
  description: "November pay",
  amount: "85000.00",
  paid_from: "bank",
  files: [{ path: "royal/x/b.pdf", name: "b.pdf" }],
  created_by: "a@nilo.ao",
  created_at: "2026-12-01T09:00:00Z",
  voided_at: null,
  ...over,
});

const purchase = (over: Partial<PurchaseRow> = {}): PurchaseRow => ({
  id: "i1",
  origin: "upload",
  status: "approved",
  supplier: "SINOLUBRI",
  invoice_no: "FT 1/2",
  invoice_date: "2026-11-20",
  total: "120000",
  file_path: "royal/abc/",
  paid_from: null,
  uploaded_by: "b@nilo.ao",
  created_at: "2026-11-20T10:00:00Z",
  lines: [],
  ...over,
});

test("manual row becomes an expense", () => {
  const [e] = unifyExpenses([row()], []);
  assert.deepEqual(e.ref, { kind: "manual", id: "e1" });
  assert.equal(e.amount, 85000);
  assert.equal(e.category, "salaries");
  assert.deepEqual(e.files, [{ bucket: "nilo-expenses", path: "royal/x/b.pdf", name: "b.pdf" }]);
});

test("voided expense is left out", () => {
  assert.deepEqual(unifyExpenses([row({ voided_at: "2026-12-02T00:00:00Z" })], []), []);
});

test("approved upload invoice is a stock_purchases expense", () => {
  const [e] = unifyExpenses([], [purchase()]);
  assert.deepEqual(e.ref, { kind: "purchase", id: "i1" });
  assert.equal(e.category, "stock_purchases");
  assert.equal(e.description, "SINOLUBRI · FT 1/2");
  assert.equal(e.date, "2026-11-20");
  assert.equal(e.amount, 120000);
  assert.equal(e.paidFrom, "bank");
  assert.deepEqual(e.files, [{ bucket: "nilo-invoices", path: "royal/abc/", name: "FT 1/2" }]);
});

test("null total falls back to the sum of lines", () => {
  const [e] = unifyExpenses([], [
    purchase({ total: null, lines: [{ quantity: 2, unit_cost: 1500.5 }, { quantity: "1", unit_cost: "999" }] }),
  ]);
  assert.equal(e.amount, 4000);
});

test("pending and legacy invoices are not expenses", () => {
  const out = unifyExpenses([], [
    purchase({ status: "pending_approval" }),
    purchase({ origin: "legacy" }),
    purchase({ origin: "stocktake" }),
  ]);
  assert.deepEqual(out, []);
});

test("purchase marked cash is cash", () => {
  assert.equal(unifyExpenses([], [purchase({ paid_from: "cash" })])[0].paidFrom, "cash");
});

test("newest date first", () => {
  const out = unifyExpenses([row({ id: "old", expense_date: "2026-11-01" }), row({ id: "new" })], [purchase()]);
  assert.deepEqual(out.map((e) => e.ref.id), ["new", "i1", "old"]);
});

test("the creator can change an expense on the Luanda day it was logged", () => {
  const e = { createdBy: "a@nilo.ao", createdAt: "2026-12-04T09:00:00Z" };
  assert.equal(canChange(e, { email: "A@nilo.ao", isApprover: false }, "2026-12-04T20:00:00Z"), true);
});

test("the creator cannot change it once the Luanda day has turned", () => {
  const e = { createdBy: "a@nilo.ao", createdAt: "2026-12-04T22:30:00Z" };
  assert.equal(canChange(e, { email: "a@nilo.ao", isApprover: false }, "2026-12-04T23:30:00Z"), false);
});

test("someone else cannot change it, an approver always can", () => {
  const e = { createdBy: "a@nilo.ao", createdAt: "2026-12-01T09:00:00Z" };
  assert.equal(canChange(e, { email: "c@nilo.ao", isApprover: false }, "2026-12-01T10:00:00Z"), false);
  assert.equal(canChange(e, { email: "c@nilo.ao", isApprover: true }, "2026-12-09T10:00:00Z"), true);
});
