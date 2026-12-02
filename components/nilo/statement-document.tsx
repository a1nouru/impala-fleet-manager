"use client";

import { kz } from "@/lib/nilo/client";
import { coveredDays, type StatementDoc } from "@/lib/nilo/statement-doc";
import { useTranslation } from "@/hooks/useTranslation";

const COMPANY = { royal: "Royal Express", impala: "Impala Express" };

const day = (iso: string) =>
  new Date(iso.length === 10 ? `${iso}T00:00:00Z` : iso).toLocaleDateString("pt-AO", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });

const num = (n: number) => n.toLocaleString("pt-AO", { maximumFractionDigits: 3 });

const label = "font-mono text-[10px] uppercase tracking-[0.16em] text-gray-500";

// A month's statement, bank-statement style. Same component on screen and on paper: real
// text, rows never split across printed pages.
// `onRemove` (screen only, statements not issued yet) offers taking a part off the job it was
// wrongly entered on.
export function StatementDocument({
  doc,
  onRemove,
}: {
  doc: StatementDoc;
  onRemove?: (itemName: string, job: { recordId: string; plate: string }) => void;
}) {
  const { t } = useTranslation("nilo");
  const a = doc.account;
  const { first, last } = coveredDays(doc.from, doc.to);
  const period = `${first ? day(first) : "…"} – ${day(last)}`;
  // Statements issued before the monthly format have no purchase list.
  const lines = doc.lines ?? [];

  return (
    <article className="mx-auto w-full max-w-[182mm] bg-white text-[13px] text-gray-900 print:text-[9.5pt]">
      <style>{`@page { size: A4; margin: 14mm 12mm } .nilo-keep { break-inside: avoid } .nilo-head { break-after: avoid }`}</style>

      <header className="flex flex-wrap items-start justify-between gap-3 border-b-2 border-gray-900 pb-3">
        <div>
          <div className="text-lg font-bold tracking-tight">NILO GARAGE</div>
          <div className={label}>{t("doc.issuer")}</div>
        </div>
        <div className="text-right">
          <div className="text-base font-semibold">{t("doc.title")}</div>
          {doc.statementNo && <div className="font-mono text-sm">{doc.statementNo}</div>}
          {doc.provisional && (
            <div className="mt-1 inline-block rounded border border-amber-500 px-2 py-0.5 text-[11px] font-medium text-amber-700">
              {t("doc.provisional")}
            </div>
          )}
        </div>
      </header>

      <section className="nilo-keep mt-4 grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-4">
        <Field k={t("doc.billedTo")} v={COMPANY[doc.company]} strong />
        <Field k={t("doc.period")} v={period} />
        <Field k={t("doc.issued")} v={doc.issuedAt ? day(doc.issuedAt) : t("doc.notIssued")} />
        <Field k={t("doc.due")} v={day(doc.dueDate)} strong />
      </section>

      <section className="nilo-keep mt-5 rounded-md border border-gray-300">
        <div className={`${label} border-b border-gray-300 bg-gray-50 px-3 py-2`}>{t("doc.accountSummary")}</div>
        <dl className="divide-y divide-gray-200">
          <Row k={t("doc.previousBalance")} v={kz(a.previousBalance)} />
          <Row k={t("doc.charges")} v={`+ ${kz(a.charges)}`} />
          <Row k={t("doc.credits")} v={`− ${kz(a.credits)}`} />
          {/* Statements issued before the margin existed have none. */}
          {a.markupRate !== undefined && (
            <Row k={t("doc.markup", { percent: Math.round(a.markupRate * 100) })} v={`+ ${kz(a.markup)}`} />
          )}
          <div className="flex items-center justify-between gap-3 bg-gray-900 px-3 py-3 text-white">
            <dt className="font-semibold">{doc.provisional ? t("doc.dueSoFar") : t("doc.amountDue")}</dt>
            <dd className="text-lg font-bold tabular-nums">{kz(a.amountDue)}</dd>
          </div>
        </dl>
      </section>
      {doc.provisional && <p className="mt-2 text-xs text-gray-600">{t("doc.provisionalNote")}</p>}

      <h2 className={`${label} mt-6 border-b border-gray-300 pb-1`}>{t("doc.purchases", { period })}</h2>
      {lines.length === 0 && <p className="py-4 text-sm text-gray-500">{t("statements.nothingYet")}</p>}
      {lines.length > 0 && (
        <table className="mt-1 w-full border-collapse">
          <thead className="text-left text-xs text-gray-500">
            <tr>
              <th className="py-1.5 pr-2 font-medium">{t("doc.date")}</th>
              <th className="py-1.5 pr-2 font-medium">{t("doc.item")}</th>
              <th className="py-1.5 pr-2 text-right font-medium">{t("doc.qty")}</th>
              <th className="hidden py-1.5 pr-2 text-right font-medium sm:table-cell print:table-cell">{t("doc.unitPrice")}</th>
              <th className="py-1.5 text-right font-medium">{t("doc.amount")}</th>
            </tr>
          </thead>
          <tbody>
            {lines.map((l) => (
              <tr
                key={[l.date, l.itemName, l.unitPrice, l.quantity].join("|")}
                className={`nilo-keep border-t border-gray-200 align-top ${l.quantity < 0 ? "text-green-700" : ""}`}
              >
                <td className="whitespace-nowrap py-1.5 pr-2 tabular-nums">{day(l.date)}</td>
                <td className="py-1.5 pr-2 break-words">
                  {l.itemName}
                  {l.quantity < 0 && ` (${t("doc.returned")})`}
                  <span className="block text-[11px] text-gray-500 sm:hidden print:hidden">× {kz(l.unitPrice)}</span>
                  {onRemove && doc.provisional && l.quantity > 0 && (
                    <details className="text-xs text-gray-500 print:hidden">
                      <summary className="cursor-pointer py-1 underline">{t("doc.mistake")}</summary>
                      <ul className="pb-1">
                        {l.jobs.map(
                          (j) =>
                            j.recordId && (
                              <li key={j.recordId} className="flex items-center justify-between gap-3 py-1">
                                <span>
                                  <span className="font-mono">{j.plate || "—"}</span> · {num(j.quantity)}
                                </span>
                                <button
                                  type="button"
                                  className="min-h-8 rounded border border-red-300 px-2 text-red-700"
                                  onClick={() => onRemove(l.itemName, { recordId: j.recordId as string, plate: j.plate })}
                                >
                                  {t("doc.remove")}
                                </button>
                              </li>
                            ),
                        )}
                      </ul>
                    </details>
                  )}
                </td>
                <td className="py-1.5 pr-2 text-right tabular-nums">{num(l.quantity)}</td>
                <td className="hidden py-1.5 pr-2 text-right tabular-nums sm:table-cell print:table-cell">{kz(l.unitPrice)}</td>
                <td className="py-1.5 text-right tabular-nums">{kz(l.amount)}</td>
              </tr>
            ))}
            <tr className="border-t-2 border-gray-900 font-semibold">
              <td className="py-1.5" colSpan={3}>
                {t("doc.total")}
              </td>
              <td className="hidden sm:table-cell print:table-cell" />
              <td className="py-1.5 text-right tabular-nums">{kz(a.charges - a.credits)}</td>
            </tr>
          </tbody>
        </table>
      )}

      {(a.unpaid.length > 0 || a.paymentsReceived.length > 0) && (
        <section className="nilo-keep mt-8 grid gap-4 sm:grid-cols-2">
          {a.unpaid.length > 0 && (
            <div>
              <h2 className={`${label} border-b border-gray-300 pb-1`}>{t("doc.unpaid")}</h2>
              {a.unpaid.map((u) => (
                <div key={u.statementNo} className="flex justify-between py-1 text-sm">
                  <span className="font-mono">{u.statementNo}</span>
                  <span className="tabular-nums">{kz(u.total)}</span>
                </div>
              ))}
            </div>
          )}
          {a.paymentsReceived.length > 0 && (
            <div>
              <h2 className={`${label} border-b border-gray-300 pb-1`}>{t("doc.payments")}</h2>
              {a.paymentsReceived.map((p) => (
                <div key={p.statementNo} className="flex justify-between py-1 text-sm">
                  <span>
                    <span className="font-mono">{p.statementNo}</span> · {day(p.paidAt)}
                  </span>
                  <span className="tabular-nums">{kz(p.total)}</span>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      <footer className="nilo-keep mt-8 border-t-2 border-gray-900 pt-3 text-xs text-gray-700">
        <p className="font-semibold">{t("doc.payBy", { date: day(doc.dueDate), amount: kz(a.amountDue) })}</p>
        <p className="mt-1">{t("doc.reference", { ref: doc.statementNo })}</p>
        <p className="mt-1 text-gray-500">{t("doc.pricing")}</p>
      </footer>
    </article>
  );
}

function Field({ k, v, strong }: { k: string; v: string; strong?: boolean }) {
  return (
    <div>
      <div className={label}>{k}</div>
      <div className={strong ? "font-semibold" : ""}>{v}</div>
    </div>
  );
}

function Row({ k, v }: { k: string; v: string }) {
  return (
    <div className="flex items-center justify-between gap-3 px-3 py-2">
      <dt>{k}</dt>
      <dd className="tabular-nums">{v}</dd>
    </div>
  );
}
