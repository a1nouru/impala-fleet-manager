import type { BankDeposit } from "@/services/financialService";
import type { VerificationStatus } from "./verify";

export type DepositSlipStatus = VerificationStatus | "no_verification";

// Deposits logged before the two-pass check carry no `status`, only `totalsMatch`.
export const depositSlipStatus = (d: BankDeposit): DepositSlipStatus => {
  const sv = d.slip_verification;
  if (!sv) return "no_verification";
  return sv.status ?? (sv.totalsMatch ? "verified" : "unverified");
};

export interface CoverageGroup<R> {
  deposit: BankDeposit | null; // null = not covered by any deposit
  reports: R[];
}

// Splits a date's reports by the deposit covering each one, uncovered first.
export function groupReportsByDeposit<R extends { id: string }>(
  reports: R[],
  depositByReport: Map<string, BankDeposit>
): CoverageGroup<R>[] {
  const groups = new Map<BankDeposit | null, R[]>([[null, []]]);
  for (const r of reports) {
    const deposit = depositByReport.get(r.id) ?? null;
    const bucket = groups.get(deposit);
    if (bucket) bucket.push(r);
    else groups.set(deposit, [r]);
  }
  return [...groups]
    .filter(([, rs]) => rs.length > 0)
    .map(([deposit, rs]) => ({ deposit, reports: rs }));
}
