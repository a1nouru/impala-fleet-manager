"use client";

import { useEffect, useState, type ReactNode } from "react";
import { Printer } from "lucide-react";
import { Bar, CartesianGrid, ComposedChart, Legend, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { useTranslation } from "@/hooks/useTranslation";
import { kz, nilo } from "@/lib/nilo/client";
import type { FinanceReport } from "@/lib/nilo/finance-api";
import { previousMonth } from "@/lib/nilo/statement-doc";
import { Loading } from "../loading";
import { fail, tap } from "../ui";

const COMPANY = { royal: "Royal Express", impala: "Impala" };
const compact = (n: number) => n.toLocaleString("en-US", { notation: "compact", maximumFractionDigits: 1 });
const percent = (share: number | null) => (share === null ? "—" : `${(share * 100).toFixed(1)}%`);

function Figure({ label, value, note, tone }: { label: string; value: string; note?: ReactNode; tone?: "good" | "bad" }) {
  return (
    <Card>
      <CardContent className="px-4 py-4 sm:px-6">
        <p className="text-xs text-muted-foreground">{label}</p>
        <p className={`text-xl font-semibold tabular-nums ${tone === "bad" ? "text-red-700" : tone === "good" ? "text-emerald-700" : ""}`}>
          {value}
        </p>
        {note && <p className="mt-1 text-xs text-muted-foreground">{note}</p>}
      </CardContent>
    </Card>
  );
}

function Row({ label, value, strong, indent }: { label: ReactNode; value: string; strong?: boolean; indent?: boolean }) {
  return (
    <div className={`flex items-baseline justify-between gap-3 py-1.5 text-sm ${strong ? "border-t font-semibold" : ""} ${indent ? "pl-4" : ""}`}>
      <span className="min-w-0">{label}</span>
      <span className="shrink-0 tabular-nums">{value}</span>
    </div>
  );
}

export default function OverviewView() {
  const { t } = useTranslation("nilo");
  const [month, setMonth] = useState(() => previousMonth(new Date().toISOString()));
  const [report, setReport] = useState<FinanceReport | null>(null);

  useEffect(() => {
    setReport(null);
    nilo<FinanceReport>(`finance?month=${month}`).then(setReport, fail);
  }, [month]);

  const head = (
    <div className="flex flex-wrap items-center justify-between gap-2 print:hidden">
      <Input
        className={`${tap} w-full sm:w-48`}
        type="month"
        aria-label={t("statements.month")}
        value={month}
        onChange={(e) => e.target.value && setMonth(e.target.value)}
      />
      <Button variant="outline" className={`${tap} w-full sm:w-auto`} disabled={!report} onClick={() => window.print()}>
        <Printer className="h-4 w-4" /> {t("finance.overview.print")}
      </Button>
    </div>
  );
  if (!report)
    return (
      <div className="space-y-4">
        {head}
        <Loading />
      </div>
    );

  const { pnl, trend, receivables, unpaid, stockValue, bank } = report;
  const owed = receivables.reduce((n, r) => n + r.total, 0);

  return (
    <div className="space-y-4">
      {head}
      <div id="nilo-finance-report" className="space-y-4">
        <h3 className="hidden text-lg font-semibold print:block">
          Nilo Garage · {t("finance.overview.title")} · {month}
        </h3>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 print:grid-cols-4">
          <Figure label={t("finance.overview.income")} value={kz(pnl.incomeTotal)} />
          <Figure label={t("finance.overview.expenses")} value={kz(pnl.expenseTotal)} />
          <Figure
            label={t("finance.overview.profit")}
            value={kz(pnl.profit)}
            tone={pnl.profit < 0 ? "bad" : "good"}
            note={t("finance.overview.ofIncome", { share: percent(pnl.profitShare) })}
          />
          <Figure label={t("finance.overview.stock")} value={kz(stockValue)} note={t("finance.overview.stockNote")} />
        </div>

        <div className="grid gap-4 lg:grid-cols-2 print:grid-cols-2">
          <Card>
            <CardHeader className="px-4 pb-2 sm:px-6">
              <CardTitle className="text-base">{t("finance.overview.pnl")}</CardTitle>
            </CardHeader>
            <CardContent className="px-4 sm:px-6">
              <Row label={t("finance.overview.income")} value={kz(pnl.incomeTotal)} strong />
              {pnl.income.map((i) => (
                <div key={i.company}>
                  <Row
                    indent
                    label={
                      <>
                        {COMPANY[i.company]} {!i.issued && <Badge variant="outline">{t("finance.overview.notIssued")}</Badge>}
                      </>
                    }
                    value={kz(i.total)}
                  />
                  <p className="pl-4 text-xs text-muted-foreground">
                    {t("finance.overview.partsAndMargin", { parts: kz(i.parts), margin: kz(i.margin) })}
                  </p>
                </div>
              ))}
              <div className="mt-3">
                <Row label={t("finance.overview.expenses")} value={kz(pnl.expenseTotal)} strong />
              </div>
              {pnl.expenses.map((e) => (
                <Row
                  key={e.category}
                  indent
                  label={
                    <>
                      {t(`finance.categories.${e.category}`)} <span className="text-muted-foreground">· {percent(e.share)}</span>
                    </>
                  }
                  value={kz(e.amount)}
                />
              ))}
              {pnl.expenses.length === 0 && <p className="pl-4 text-sm text-muted-foreground">{t("finance.overview.noExpenses")}</p>}
              <div className="mt-3">
                <Row label={`${t("finance.overview.profit")} · ${percent(pnl.profitShare)}`} value={kz(pnl.profit)} strong />
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="px-4 pb-2 sm:px-6">
              <CardTitle className="text-base">{t("finance.overview.trend")}</CardTitle>
            </CardHeader>
            <CardContent className="h-72 px-1 sm:px-4">
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={trend} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} />
                  <XAxis dataKey="month" tickFormatter={(m: string) => m.slice(5)} tick={{ fill: "#6B7280", fontSize: 12 }} />
                  <YAxis tickFormatter={compact} tick={{ fill: "#6B7280", fontSize: 12 }} width={44} />
                  <Tooltip formatter={(v: number) => kz(v)} />
                  <Legend />
                  <Bar dataKey="income" name={t("finance.overview.income")} fill="#2563EB" isAnimationActive={false} />
                  <Bar dataKey="expenses" name={t("finance.overview.expenses")} fill="#F59E0B" isAnimationActive={false} />
                  <Line dataKey="profit" name={t("finance.overview.profit")} stroke="#111827" strokeWidth={2} dot={{ r: 3 }} isAnimationActive={false} />
                </ComposedChart>
              </ResponsiveContainer>
            </CardContent>
          </Card>
        </div>

        <div className="grid gap-4 lg:grid-cols-3 print:grid-cols-3">
          <Card>
            <CardHeader className="px-4 pb-2 sm:px-6">
              <CardTitle className="text-base">{t("finance.overview.owedToNilo")}</CardTitle>
            </CardHeader>
            <CardContent className="px-4 sm:px-6">
              {receivables.map((r) => (
                <Row
                  key={r.statementNo}
                  label={
                    <>
                      {r.statementNo} <span className="text-muted-foreground">· {t("finance.overview.days", { count: r.days })}</span>
                    </>
                  }
                  value={kz(r.total)}
                />
              ))}
              {receivables.length === 0 && <p className="text-sm text-muted-foreground">{t("finance.overview.nothingOwed")}</p>}
              {receivables.length > 0 && <Row label={t("finance.overview.totalOwed")} value={kz(owed)} strong />}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="px-4 pb-2 sm:px-6">
              <CardTitle className="text-base">{t("finance.overview.notPaidYet")}</CardTitle>
            </CardHeader>
            <CardContent className="px-4 sm:px-6">
              {unpaid.covered ? (
                <>
                  <p className="text-xl font-semibold tabular-nums">{kz(unpaid.total)}</p>
                  <p className="mt-1 text-xs text-muted-foreground">{t("finance.overview.notPaidNote", { count: unpaid.count })}</p>
                </>
              ) : (
                <p className="text-sm text-muted-foreground">{t("finance.overview.noBankStatement")}</p>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="px-4 pb-2 sm:px-6">
              <CardTitle className="text-base">{t("finance.overview.bank")}</CardTitle>
            </CardHeader>
            <CardContent className="px-4 sm:px-6">
              {bank ? (
                <>
                  <Row label={t("finance.bank.opening_balance")} value={bank.opening === null ? "—" : kz(bank.opening)} />
                  <Row label={t("finance.overview.moneyIn")} value={kz(bank.moneyIn)} />
                  <Row label={t("finance.overview.moneyOut")} value={kz(bank.moneyOut)} />
                  <Row label={t("finance.bank.closing_balance")} value={bank.closing === null ? "—" : kz(bank.closing)} strong />
                </>
              ) : (
                <p className="text-sm text-muted-foreground">{t("finance.overview.noBankStatement")}</p>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
