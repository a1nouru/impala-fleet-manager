import { test } from "node:test";
import assert from "node:assert/strict";
import { buildStatement, type Movement, type Unit } from "./ledger.ts";
import { buildStatementDoc, coveredDays, dueDate, monthRange, previousMonth, statementNo } from "./statement-doc.ts";

const tyre: Unit = { id: "t", code: "NILO-000001", itemName: "Pneu Roadking", unitCost: 200000, containerSize: null };
const tyre2: Unit = { ...tyre, id: "t2", code: "NILO-000002" };
const oil: Unit = { id: "o", code: "NILO-000009", itemName: "Óleo 15W40", unitCost: 50000, containerSize: 20 };
const mv = (unitId: string, type: Movement["type"], quantity: number, plate: string, recordId: string, at: string): Movement => ({
  unitId, type, quantity, company: "royal", vehiclePlate: plate, recordId, at,
});

const log = [
  mv("t", "consume", 1, "LDA-1", "job-a", "2026-11-03T12:00:00Z"),
  mv("t2", "consume", 1, "LDA-2", "job-d", "2026-11-03T15:00:00Z"),
  mv("o", "consume", 4, "LDA-1", "job-a", "2026-11-03T12:00:00Z"),
  mv("o", "consume", 2, "LDA-2", "job-c", "2026-11-05T12:00:00Z"),
  mv("o", "receive", 1, "LDA-2", "job-c", "2026-11-06T12:00:00Z"),
];
const NOV = monthRange("2026-11")!;
const st = buildStatement("royal", NOV, [tyre, tyre2, oil], log);

test("a month runs from its first to its last day in Luanda time (UTC+1)", () => {
  assert.deepEqual(NOV, { from: "2026-10-31T23:00:00.000Z", to: "2026-11-30T23:00:00.000Z" });
  assert.deepEqual(monthRange("2026-12"), { from: "2026-11-30T23:00:00.000Z", to: "2026-12-31T23:00:00.000Z" });
  assert.equal(monthRange("2026-13"), null);
  assert.equal(monthRange("2026-11-01"), null);
});

test("the statement month is the last one that fully ended, in Luanda time", () => {
  assert.equal(previousMonth("2026-12-02T14:44:00Z"), "2026-11");
  assert.equal(previousMonth("2027-01-15T10:00:00Z"), "2026-12");
  assert.equal(previousMonth("2026-11-30T23:30:00Z"), "2026-11");
});

test("the same part on the same day at the same price is one dated line, whatever the vehicle", () => {
  const doc = buildStatementDoc(st, [], null);
  assert.deepEqual(doc.lines, [
    { date: "2026-11-03", itemName: "Óleo 15W40", quantity: 4, unitPrice: 2500, amount: 10000, jobs: [{ recordId: "job-a", plate: "LDA-1", quantity: 4 }] },
    {
      date: "2026-11-03", itemName: "Pneu Roadking", quantity: 2, unitPrice: 200000, amount: 400000,
      jobs: [{ recordId: "job-a", plate: "LDA-1", quantity: 1 }, { recordId: "job-d", plate: "LDA-2", quantity: 1 }],
    },
    { date: "2026-11-05", itemName: "Óleo 15W40", quantity: 1, unitPrice: 2500, amount: 2500, jobs: [{ recordId: "job-c", plate: "LDA-2", quantity: 1 }] },
  ]);
});

test("a part returned before its month is issued just comes off the list", () => {
  const doc = buildStatementDoc(st, [], null);
  assert.deepEqual([doc.account.charges, doc.account.credits], [412500, 0]);
});

test("Nilo's 30% margin is added on the period's net parts, not on earlier balances", () => {
  const doc = buildStatementDoc(st, [
    { statementNo: "NILO-RE-202610", from: null, issuedAt: "2026-11-01T08:00:00Z", to: NOV.from, total: 100000, status: "issued", paidAt: null },
  ], null);
  assert.deepEqual(
    [doc.account.markup, doc.account.total, doc.account.previousBalance, doc.account.amountDue],
    [123750, 536250, 100000, 636250],
  );
});

test("a part returned after its month was issued is a credit on the next statement", () => {
  const novIssued = { ...NOV, issuedAt: "2026-12-01T08:00:00Z" };
  const late = [...log, mv("t", "receive", 1, "LDA-1", "job-a", "2026-12-03T10:00:00+00:00")];
  const build = (month: string) =>
    buildStatementDoc(buildStatement("royal", monthRange(month)!, [tyre, tyre2, oil], late, [novIssued]), [], null);
  assert.equal(build("2026-11").account.charges, 412500);
  assert.deepEqual(
    build("2026-12").lines.map((l) => [l.date, l.itemName, l.quantity, l.amount]),
    [["2026-12-03", "Pneu Roadking", -1, -200000]],
  );
  // Returned before the issue instead: gone from November, nothing in December.
  const early = { ...NOV, issuedAt: "2026-12-04T08:00:00Z" };
  const doc = (month: string) =>
    buildStatementDoc(buildStatement("royal", monthRange(month)!, [tyre, tyre2, oil], late, [early]), [], null);
  assert.deepEqual([doc("2026-11").account.charges, doc("2026-12").lines.length], [212500, 0]);
});

test("a statement not issued yet is provisional, unnumbered, and due 15 days after the month ends", () => {
  const doc = buildStatementDoc(st, [], null);
  assert.deepEqual([doc.provisional, doc.statementNo, doc.dueDate], [true, null, "2026-12-15"]);
});

test("only unpaid statements of earlier periods carry into the amount due; payments made in the month are listed", () => {
  const doc = buildStatementDoc(st, [
    { statementNo: "NILO-RE-202609", from: null, issuedAt: "2026-01-01T00:00:00Z", to: "2026-09-30T23:00:00Z", total: 100000, status: "paid", paidAt: "2026-11-02T10:00:00Z" },
    { statementNo: "NILO-RE-202608", from: null, issuedAt: "2026-01-01T00:00:00Z", to: "2026-08-31T23:00:00Z", total: 50000, status: "paid", paidAt: "2026-10-25T10:00:00Z" },
    { statementNo: "NILO-RE-202610", from: null, issuedAt: "2026-01-01T00:00:00Z", to: "2026-10-31T23:00:00+00:00", total: 300000, status: "issued", paidAt: null },
    { statementNo: "NILO-RE-202612", from: null, issuedAt: "2026-01-01T00:00:00Z", to: "2026-12-31T23:00:00Z", total: 999, status: "issued", paidAt: null },
  ], { issuedAt: "2026-12-02T09:00:00Z", statementNo: "NILO-RE-202611" });
  assert.equal(doc.account.previousBalance, 300000);
  assert.equal(doc.account.amountDue, 836250);
  assert.deepEqual(doc.account.paymentsReceived.map((p) => p.statementNo), ["NILO-RE-202609"]);
  assert.deepEqual([doc.provisional, doc.statementNo, doc.dueDate], [false, "NILO-RE-202611", "2026-12-17"]);
});

test("statement numbers carry the company and the month; due 15 days later", () => {
  assert.equal(statementNo("royal", "2026-11"), "NILO-RE-202611");
  assert.equal(statementNo("impala", "2026-12"), "NILO-IM-202612");
  assert.equal(dueDate("2026-12-20T08:00:00Z"), "2027-01-04");
});

test("a range shows its first and last covered day, not the exclusive end", () => {
  assert.deepEqual(coveredDays(NOV.from, NOV.to), { first: "2026-11-01", last: "2026-11-30" });
  assert.deepEqual(coveredDays(null, "2026-12-02T14:44:18.657+00:00"), { first: null, last: "2026-12-02" });
});
