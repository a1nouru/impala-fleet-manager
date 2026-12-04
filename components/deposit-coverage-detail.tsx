"use client";

import { format, parseISO } from "date-fns";
import type { BankDeposit, DailyReport } from "@/services/financialService";
import { useTranslation } from "@/hooks/useTranslation";
import { cn } from "@/lib/utils";
import { depositSlipStatus, groupReportsByDeposit, type DepositSlipStatus } from "@/lib/bank-slip/coverage";

const STATUS: Record<DepositSlipStatus, { labelKey: string; className: string }> = {
  verified: { labelKey: "depositBadge.verified", className: "text-green-700" },
  verified_with_expenses: { labelKey: "depositBadge.withExpenses", className: "text-amber-700" },
  unverified: { labelKey: "depositBadge.notMatched", className: "text-red-700" },
  no_verification: { labelKey: "depositBadge.noVerification", className: "text-gray-500" },
};

interface Props {
  reports: DailyReport[];
  depositByReport: Map<string, BankDeposit>;
  netOf: (report: DailyReport) => number;
  formatCurrency: (value: number) => string;
}

// Per-date breakdown shown under the deposit badge: which reports each
// deposit covers, and which are still waiting for one.
export function DepositCoverageDetail({ reports, depositByReport, netOf, formatCurrency }: Props) {
  const { t } = useTranslation("financials");
  const sum = (rs: DailyReport[]) => rs.reduce((total, r) => total + netOf(r), 0);
  const groups = groupReportsByDeposit(reports, depositByReport);
  const coveredNet = sum(groups.filter((g) => g.deposit).flatMap((g) => g.reports));

  return (
    <div className="mt-2 max-h-80 w-72 space-y-2 overflow-y-auto border-t pt-2 text-xs">
      <div className="flex justify-between gap-3 font-medium">
        <span>{t("depositBadge.detailDeposited")}</span>
        <span className="tabular-nums">
          {formatCurrency(coveredNet)} / {formatCurrency(sum(reports))}
        </span>
      </div>
      {groups.map(({ deposit, reports: groupReports }) => {
        const status = deposit && STATUS[depositSlipStatus(deposit)];
        return (
          <div key={deposit?.id ?? "uncovered"} className="space-y-0.5">
            <div className="flex justify-between gap-3 font-semibold">
              {deposit ? (
                <span>
                  {deposit.bank_name} · {format(parseISO(deposit.deposit_date), "MMM d")}
                </span>
              ) : (
                <span className="text-amber-700">
                  {t("depositBadge.detailUncovered", { count: groupReports.length })}
                </span>
              )}
              <span className="tabular-nums">{formatCurrency(deposit ? deposit.amount : sum(groupReports))}</span>
            </div>
            {status && <div className={cn("font-medium", status.className)}>{t(status.labelKey)}</div>}
            {groupReports.map((r) => (
              <div key={r.id} className="flex justify-between gap-3 text-muted-foreground">
                <span>{r.vehicles?.plate ?? "—"}</span>
                <span className="tabular-nums">{formatCurrency(netOf(r))}</span>
              </div>
            ))}
          </div>
        );
      })}
    </div>
  );
}
