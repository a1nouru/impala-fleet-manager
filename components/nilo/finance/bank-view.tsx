"use client";

import { useCallback, useEffect, useState, type ReactNode } from "react";
import { ArrowLeft, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useTranslation } from "@/hooks/useTranslation";
import { lineOpen, type BankLine } from "@/lib/nilo/bank-match";
import { fileUrl, kz, nilo, type NiloMe } from "@/lib/nilo/client";
import { refKey } from "@/lib/nilo/expenses";
import type { BankStatementDetail, BankStatementSummary, OpenExpense } from "@/lib/nilo/finance-api";
import { Loading } from "../loading";
import { fail, link, tap } from "../ui";
import BankLinkDialog from "./bank-link-dialog";
import BankUploadDialog from "./bank-upload-dialog";
import ExpenseDialog from "./expense-dialog";

export default function BankView({ me }: { me: NiloMe }) {
  const { t } = useTranslation("nilo");
  const [statements, setStatements] = useState<BankStatementSummary[] | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);

  const load = useCallback(() => nilo<BankStatementSummary[]>("bank_statements").then(setStatements, fail), []);
  useEffect(() => {
    load();
  }, [load]);

  if (openId)
    return (
      <StatementAudit
        id={openId}
        me={me}
        onBack={() => {
          setOpenId(null);
          load();
        }}
      />
    );
  if (!statements) return <Loading />;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="max-w-prose text-sm text-muted-foreground">{t("finance.bank.hint")}</p>
        {me.isApprover && (
          <Button className={`${tap} w-full sm:w-auto`} onClick={() => setUploading(true)}>
            <Upload className="h-4 w-4" /> {t("finance.bank.upload")}
          </Button>
        )}
      </div>
      {statements.length === 0 && <p className="text-sm text-muted-foreground">{t("finance.bank.empty")}</p>}
      {statements.map((s) => (
        <Card key={s.id}>
          <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-2 space-y-0 px-4 pb-2 sm:px-6">
            <div className="min-w-0">
              <CardTitle className="text-base">
                {s.period_start} → {s.period_end}
              </CardTitle>
              <p className="break-words text-xs text-muted-foreground">
                {[s.bank, s.account_no].filter(Boolean).join(" · ")}
              </p>
            </div>
            <Button variant="outline" className={tap} onClick={() => setOpenId(s.id)}>
              {t("finance.bank.open")}
            </Button>
          </CardHeader>
          <CardContent className="px-4 sm:px-6">
            <Piles totals={s.totals} />
          </CardContent>
        </Card>
      ))}
      {uploading && (
        <BankUploadDialog
          onClose={() => setUploading(false)}
          onSaved={(id) => {
            setUploading(false);
            setOpenId(id);
          }}
        />
      )}
    </div>
  );
}

function Piles({ totals }: { totals: BankStatementSummary["totals"] }) {
  const { t } = useTranslation("nilo");
  const pile = (key: keyof typeof totals, bad: boolean) => (
    <div>
      <dt className="text-xs text-muted-foreground">{t(`finance.bank.pile.${key}`)}</dt>
      <dd className={`text-base font-semibold tabular-nums ${bad && totals[key] > 0 ? "text-red-700" : ""}`}>{kz(totals[key])}</dd>
    </div>
  );
  return (
    <dl className="grid gap-3 sm:grid-cols-3">
      {pile("matched", false)}
      {pile("unexplained", true)}
      {pile("notOnBank", true)}
    </dl>
  );
}

function Section({ title, count, children }: { title: string; count: number; children: ReactNode }) {
  return (
    <Card>
      <CardHeader className="px-4 pb-2 sm:px-6">
        <CardTitle className="text-base">
          {title} · {count}
        </CardTitle>
      </CardHeader>
      <CardContent className="px-4 sm:px-6">
        <ul className="divide-y">{children}</ul>
      </CardContent>
    </Card>
  );
}

function StatementAudit({ id, me, onBack }: { id: string; me: NiloMe; onBack: () => void }) {
  const { t } = useTranslation("nilo");
  const [detail, setDetail] = useState<BankStatementDetail | null>(null);
  const [expenses, setExpenses] = useState<OpenExpense[]>([]);
  const [linking, setLinking] = useState<BankLine | null>(null);
  const [adding, setAdding] = useState<BankLine | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(
    () =>
      Promise.all([
        nilo<BankStatementDetail>(`bank_statement?id=${id}`),
        nilo<{ expenses: OpenExpense[] }>("expenses"),
      ]).then(([d, e]) => {
        setDetail(d);
        setExpenses(e.expenses);
        return e.expenses;
      }),
    [id],
  );
  useEffect(() => {
    load().catch(fail);
  }, [load]);

  if (!detail) return <Loading />;
  const { statement, audit, matches, check } = detail;
  const label = (c: string) => t(`finance.categories.${c}`);
  const expenseOf = new Map(expenses.map((e) => [refKey(e.ref), e]));

  const act = async (run: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await run();
      await load();
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <Button variant="outline" className={tap} onClick={onBack}>
          <ArrowLeft className="h-4 w-4" /> {t("finance.bank.back")}
        </Button>
        <h3 className="text-base font-semibold">
          {statement.period_start} → {statement.period_end}
        </h3>
        <a className={link} href={fileUrl("nilo-bank", statement.file_path)} target="_blank" rel="noreferrer">
          {t("finance.bank.file")}
        </a>
        {me.isApprover && (
          <Button
            variant="outline"
            className={`${tap} sm:ml-auto`}
            disabled={busy}
            onClick={() => act(() => nilo("bank_rematch", { json: { statementId: id } }))}
          >
            {t("finance.bank.rematch")}
          </Button>
        )}
      </div>
      {check && !check.ok && (
        <p role="status" className="rounded-md border border-red-300 bg-red-50 p-3 text-sm text-red-900">
          {t("finance.bank.checkBad", { expected: kz(check.expected) })}
        </p>
      )}
      <Card>
        <CardContent className="px-4 pt-4 sm:px-6 sm:pt-6">
          <Piles totals={audit.totals} />
        </CardContent>
      </Card>

      <Section title={t("finance.bank.pile.unexplained")} count={audit.unexplained.length}>
        {audit.unexplained.map((l) => (
          <li key={l.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 py-2 text-sm">
            <span className="min-w-0 flex-1">
              {l.date} · {l.description}
            </span>
            <span className="font-semibold tabular-nums">{kz(lineOpen(l, matches))}</span>
            {me.isApprover && (
              <span className="flex gap-2 max-sm:w-full">
                <Button size="sm" variant="outline" className="max-sm:h-11 max-sm:flex-1" onClick={() => setLinking(l)}>
                  {t("finance.bank.link")}
                </Button>
                <Button size="sm" variant="outline" className="max-sm:h-11 max-sm:flex-1" onClick={() => setAdding(l)}>
                  {t("finance.expenses.add")}
                </Button>
              </span>
            )}
          </li>
        ))}
      </Section>

      <Section title={t("finance.bank.pile.notOnBank")} count={audit.notOnBank.length}>
        {audit.notOnBank.map((e) => (
          <li key={refKey(e.ref)} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2 text-sm">
            <span className="min-w-0 flex-1">
              {e.date} · <span className="font-medium">{label(e.category)}</span> · {e.description.split("\n")[0]}
            </span>
            <span className="font-semibold tabular-nums">{kz(expenseOf.get(refKey(e.ref))?.open ?? e.amount)}</span>
          </li>
        ))}
      </Section>

      <Section title={t("finance.bank.pile.matched")} count={audit.matched.length}>
        {audit.matched.map((l) => (
          <li key={l.id} className="space-y-1 py-2 text-sm">
            <div className="flex flex-wrap items-center gap-x-3">
              <span className="min-w-0 flex-1">
                {l.date} · {l.description}
              </span>
              <span className="font-semibold tabular-nums">{kz(l.amount)}</span>
            </div>
            {matches
              .filter((m) => m.lineId === l.id)
              .map((m) => {
                const e = expenseOf.get(refKey(m.ref));
                return (
                  <div key={m.id} className="flex flex-wrap items-center gap-x-3 pl-4 text-muted-foreground">
                    <span className="min-w-0 flex-1">
                      ↳ {e ? `${label(e.category)} · ${e.date} · ${e.description.split("\n")[0]}` : t("finance.bank.removedExpense")} ·{" "}
                      {kz(m.amount)} · {m.matchedBy === "auto" ? t("finance.bank.auto") : m.matchedBy}
                    </span>
                    {me.isApprover && (
                      <Button
                        size="sm"
                        variant="ghost"
                        className="max-sm:h-11"
                        disabled={busy}
                        onClick={() => act(() => nilo("bank_unmatch", { json: { matchId: m.id } }))}
                      >
                        {t("finance.bank.unlink")}
                      </Button>
                    )}
                  </div>
                );
              })}
          </li>
        ))}
      </Section>

      {linking && (
        <BankLinkDialog
          line={linking}
          open={lineOpen(linking, matches)}
          expenses={expenses}
          onClose={() => setLinking(null)}
          onSaved={() => {
            setLinking(null);
            load().catch(fail);
          }}
        />
      )}
      {adding && (
        <ExpenseDialog
          draft={{ date: adding.date, amount: lineOpen(adding, matches), description: adding.description }}
          onClose={() => setAdding(null)}
          onSaved={(expenseId) => {
            const line = adding;
            setAdding(null);
            // The saved amount may differ from the payment; link what both sides allow.
            act(async () => {
              const saved = (await load()).find((e) => e.ref.kind === "manual" && e.ref.id === expenseId);
              if (!saved || saved.paidFrom !== "bank") return;
              await nilo("bank_match", {
                json: { lineId: line.id, links: [{ ref: saved.ref, amount: Math.min(saved.open, lineOpen(line, matches)) }] },
              });
            });
          }}
        />
      )}
    </div>
  );
}
