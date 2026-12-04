import { describe, expect, it } from "vitest";
import type { BankDeposit } from "@/services/financialService";
import { depositSlipStatus, groupReportsByDeposit } from "./coverage";

const deposit = (id: string, slip_verification?: unknown) =>
  ({ id, slip_verification }) as BankDeposit;

describe("groupReportsByDeposit", () => {
  it("puts uncovered reports first, then one group per deposit", () => {
    const a = deposit("a");
    const b = deposit("b");
    const byReport = new Map([["r1", a], ["r3", b], ["r4", a]]);
    const groups = groupReportsByDeposit(
      ["r1", "r2", "r3", "r4"].map((id) => ({ id })),
      byReport
    );
    expect(groups.map((g) => [g.deposit?.id ?? null, g.reports.map((r) => r.id)])).toEqual([
      [null, ["r2"]],
      ["a", ["r1", "r4"]],
      ["b", ["r3"]],
    ]);
  });

  it("omits the uncovered group when every report is covered", () => {
    const a = deposit("a");
    const groups = groupReportsByDeposit([{ id: "r1" }], new Map([["r1", a]]));
    expect(groups).toEqual([{ deposit: a, reports: [{ id: "r1" }] }]);
  });
});

describe("depositSlipStatus", () => {
  it("falls back to totalsMatch on legacy verifications and flags missing ones", () => {
    expect(depositSlipStatus(deposit("a"))).toBe("no_verification");
    expect(depositSlipStatus(deposit("a", { totalsMatch: true }))).toBe("verified");
    expect(depositSlipStatus(deposit("a", { totalsMatch: false }))).toBe("unverified");
    expect(depositSlipStatus(deposit("a", { status: "verified_with_expenses" }))).toBe("verified_with_expenses");
  });
});
