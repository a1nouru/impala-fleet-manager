import { test } from "node:test";
import assert from "node:assert/strict";
import type { Expense } from "./expenses.ts";
import { audit, autoMatch, balanceCheck, expenseOpen, lineOpen, linkError, type BankLine, type Match } from "./bank-match.ts";

const exp = (id: string, date: string, amount: number, over: Partial<Expense> = {}): Expense => ({
  ref: { kind: "manual", id },
  date,
  category: "salaries",
  description: id,
  amount,
  paidFrom: "bank",
  files: [],
  createdBy: "a@nilo.ao",
  createdAt: `${date}T09:00:00Z`,
  ...over,
});

const line = (id: string, date: string, amount: number, direction: BankLine["direction"] = "debit"): BankLine => ({
  id,
  date,
  description: id,
  amount,
  direction,
});

const link = (lineId: string, id: string, amount: number): Match => ({ lineId, ref: { kind: "manual", id }, amount });

test("equal amount within 3 days matches", () => {
  const out = autoMatch([line("l1", "2026-11-10", 85000)], [exp("e1", "2026-11-08", 85000)], []);
  assert.deepEqual(out, [link("l1", "e1", 85000)]);
});

test("4 days apart does not match", () => {
  assert.deepEqual(autoMatch([line("l1", "2026-11-10", 85000)], [exp("e1", "2026-11-06", 85000)], []), []);
});

test("a different amount does not match", () => {
  assert.deepEqual(autoMatch([line("l1", "2026-11-10", 85000)], [exp("e1", "2026-11-10", 85001)], []), []);
});

test("float noise still matches", () => {
  const out = autoMatch([line("l1", "2026-11-10", 0.1 + 0.2)], [exp("e1", "2026-11-10", 0.3)], []);
  assert.equal(out.length, 1);
});

test("nearest date wins", () => {
  const out = autoMatch(
    [line("l1", "2026-11-10", 5000)],
    [exp("far", "2026-11-12", 5000), exp("near", "2026-11-09", 5000)],
    [],
  );
  assert.deepEqual(out.map((m) => m.ref.id), ["near"]);
});

test("a tie is left for a person", () => {
  const salaries = [exp("ana", "2026-11-10", 85000), exp("rui", "2026-11-10", 85000)];
  assert.deepEqual(autoMatch([line("l1", "2026-11-10", 85000)], salaries, []), []);
  assert.deepEqual(
    autoMatch([line("l1", "2026-11-10", 85000), line("l2", "2026-11-10", 85000)], salaries, []),
    [],
  );
});

test("cash expenses and credit lines are ignored", () => {
  assert.deepEqual(
    autoMatch([line("l1", "2026-11-10", 5000)], [exp("e1", "2026-11-10", 5000, { paidFrom: "cash" })], []),
    [],
  );
  assert.deepEqual(autoMatch([line("l1", "2026-11-10", 5000, "credit")], [exp("e1", "2026-11-10", 5000)], []), []);
});

test("rerun adds nothing", () => {
  const lines = [line("l1", "2026-11-10", 5000)];
  const exps = [exp("e1", "2026-11-10", 5000)];
  assert.deepEqual(autoMatch(lines, exps, autoMatch(lines, exps, [])), []);
});

test("an expense is used once", () => {
  const out = autoMatch(
    [line("later", "2026-11-11", 5000), line("first", "2026-11-10", 5000)],
    [exp("e1", "2026-11-10", 5000)],
    [],
  );
  assert.deepEqual(out, [link("first", "e1", 5000)]);
});

test("an invoice paid in two parts is matched only when fully covered", () => {
  const invoice = exp("inv", "2026-11-10", 100000);
  const lines = [line("l1", "2026-11-11", 60000), line("l2", "2026-11-20", 40000)];
  const period = { from: "2026-11-01", to: "2026-11-30" };
  const half = [link("l1", "inv", 60000)];
  assert.equal(expenseOpen(invoice, half), 40000);
  assert.deepEqual(audit(lines, [invoice], half, period).notOnBank.map((e) => e.ref.id), ["inv"]);
  const full = [...half, link("l2", "inv", 40000)];
  assert.equal(expenseOpen(invoice, full), 0);
  const a = audit(lines, [invoice], full, period);
  assert.deepEqual(a.matched.map((l) => l.id), ["l1", "l2"]);
  assert.deepEqual(a.notOnBank, []);
});

test("one bank line can pay two expenses, but not more than either side has open", () => {
  const l = line("l1", "2026-11-10", 30000);
  const exps = [exp("a", "2026-11-10", 10000), exp("b", "2026-11-10", 20000), exp("big", "2026-11-10", 90000)];
  const ref = (id: string) => ({ kind: "manual" as const, id });
  assert.equal(linkError(l, exps, [], [{ ref: ref("a"), amount: 10000 }, { ref: ref("b"), amount: 20000 }]), null);
  assert.match(linkError(l, exps, [], [{ ref: ref("a"), amount: 10000 }, { ref: ref("big"), amount: 25000 }]) ?? "", /payment/);
  assert.match(linkError(l, exps, [], [{ ref: ref("a"), amount: 15000 }]) ?? "", /expense/);
  assert.match(linkError(l, exps, [], [{ ref: ref("a"), amount: 0 }]) ?? "", /amount/);
  assert.match(linkError(l, exps, [], [{ ref: ref("gone"), amount: 5 }]) ?? "", /expense/);
  assert.match(linkError(l, exps, [], []) ?? "", /expense/);
  assert.equal(lineOpen(l, [link("l1", "a", 10000)]), 20000);
});

test("audit sorts payments and expenses into three piles with totals", () => {
  const lines = [
    line("paid", "2026-11-10", 85000),
    line("mystery", "2026-11-12", 410),
    line("income", "2026-11-13", 999999, "credit"),
  ];
  const exps = [
    exp("salary", "2026-11-10", 85000),
    exp("unpaid", "2026-11-15", 95),
    exp("december", "2026-12-01", 70),
    exp("cash", "2026-11-15", 60, { paidFrom: "cash" }),
  ];
  const a = audit(lines, exps, [link("paid", "salary", 85000)], { from: "2026-11-01", to: "2026-11-30" });
  assert.deepEqual(a.matched.map((l) => l.id), ["paid"]);
  assert.deepEqual(a.unexplained.map((l) => l.id), ["mystery"]);
  assert.deepEqual(a.notOnBank.map((e) => e.ref.id), ["unpaid"]);
  assert.deepEqual(a.totals, { matched: 85000, unexplained: 410, notOnBank: 95 });
});

test("balanceCheck adds the lines up against the closing balance", () => {
  const lines = [
    { amount: 500, direction: "credit" as const },
    { amount: 300, direction: "debit" as const },
  ];
  assert.deepEqual(balanceCheck(1000, 1200, lines), { ok: true, expected: 1200 });
  assert.deepEqual(balanceCheck(1000, 1250, lines), { ok: false, expected: 1200 });
  assert.equal(balanceCheck(null, 1200, lines), null);
});
