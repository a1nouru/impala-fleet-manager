"use client";

import { useCallback, useEffect, useState } from "react";
import { ChevronLeft, ChevronRight, Plus } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useTranslation } from "@/hooks/useTranslation";
import { fileUrl, kz, nilo, type NiloMe } from "@/lib/nilo/client";
import { CATEGORIES, canChange, refKey } from "@/lib/nilo/expenses";
import type { OpenExpense } from "@/lib/nilo/finance-api";
import { luandaDay } from "@/lib/nilo/statement-doc";
import { Loading } from "../loading";
import { fail, link, stack, tap } from "../ui";
import ExpenseDialog, { type ExpenseDraft } from "./expense-dialog";

const PER_PAGE = 20;

// Where an expense stands against the bank statements.
const bankState = (e: OpenExpense) =>
  e.paidFrom === "cash" ? "cash" : e.open === 0 ? "matched" : e.open < e.amount ? "partPaid" : "notOnBank";

export default function ExpensesView({ me }: { me: NiloMe }) {
  const { t } = useTranslation("nilo");
  const today = luandaDay(new Date().toISOString());
  const [expenses, setExpenses] = useState<OpenExpense[] | null>(null);
  const [from, setFrom] = useState(`${today.slice(0, 7)}-01`);
  const [to, setTo] = useState(today);
  const [category, setCategory] = useState("all");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(0);
  const [draft, setDraft] = useState<ExpenseDraft | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(
    () => nilo<{ expenses: OpenExpense[] }>("expenses").then((r) => setExpenses(r.expenses), fail),
    [],
  );
  useEffect(() => {
    load();
  }, [load]);
  useEffect(() => setPage(0), [from, to, category, search]);

  if (!expenses) return <Loading />;

  const label = (c: string) => t(`finance.categories.${c}`);
  const needle = search.trim().toLowerCase();
  const shown = expenses.filter(
    (e) =>
      e.date >= from &&
      e.date <= to &&
      (category === "all" || e.category === category) &&
      (!needle || label(e.category).toLowerCase().includes(needle) || e.description.toLowerCase().includes(needle)),
  );
  const pages = Math.max(1, Math.ceil(shown.length / PER_PAGE));
  const total = shown.reduce((n, e) => n + e.amount, 0);

  const act = async (id: string, run: () => Promise<unknown>) => {
    setBusy(id);
    try {
      await run();
      await load();
    } catch (e) {
      fail(e);
    } finally {
      setBusy(null);
    }
  };

  return (
    <Card>
      <CardHeader className="grid gap-2 space-y-0 px-4 sm:grid-cols-2 sm:px-6 lg:grid-cols-[auto_auto_auto_1fr_auto]">
        <Input className={tap} type="date" aria-label={t("finance.expenses.from")} value={from} max={to} onChange={(e) => setFrom(e.target.value)} />
        <Input className={tap} type="date" aria-label={t("finance.expenses.to")} value={to} min={from} onChange={(e) => setTo(e.target.value)} />
        <select
          className={`${tap} rounded-md border border-input bg-background px-3 text-sm`}
          aria-label={t("finance.expenses.category")}
          value={category}
          onChange={(e) => setCategory(e.target.value)}
        >
          <option value="all">{t("finance.expenses.allCategories")}</option>
          {CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {label(c)}
            </option>
          ))}
        </select>
        <Input className={tap} placeholder={t("finance.expenses.search")} value={search} onChange={(e) => setSearch(e.target.value)} />
        <Button className={tap} onClick={() => setDraft({})}>
          <Plus className="h-4 w-4" /> {t("finance.expenses.add")}
        </Button>
      </CardHeader>
      <CardContent className="px-4 sm:px-6">
        {shown.length === 0 ? (
          <p className="py-6 text-sm text-muted-foreground">{t("finance.expenses.empty")}</p>
        ) : (
          <Table stack={false} className={stack.table}>
            <TableHeader className={stack.head}>
              <TableRow>
                <TableHead>{t("finance.expenses.category")}</TableHead>
                <TableHead>{t("finance.expenses.date")}</TableHead>
                <TableHead>{t("finance.expenses.what")}</TableHead>
                <TableHead>{t("finance.expenses.bank")}</TableHead>
                <TableHead className="text-right">{t("finance.expenses.amount")}</TableHead>
                <TableHead />
              </TableRow>
            </TableHeader>
            <TableBody className={stack.table}>
              {shown.slice(page * PER_PAGE, (page + 1) * PER_PAGE).map((e) => {
                const id = refKey(e.ref);
                const state = bankState(e);
                const untouched = e.open === e.amount;
                return (
                  <TableRow key={id} className={stack.row}>
                    <TableCell className={`${stack.title} font-medium`}>{label(e.category)}</TableCell>
                    <TableCell className={stack.cell} data-label={t("finance.expenses.date")}>
                      {e.date}
                    </TableCell>
                    <TableCell className={`${stack.cell} whitespace-pre-line`} data-label={t("finance.expenses.what")}>
                      <div>
                        {e.description}
                        {e.files.map((f) => (
                          <a key={f.path} className={`${link} ml-2`} href={fileUrl(f.bucket, f.path)} target="_blank" rel="noreferrer">
                            {e.ref.kind === "purchase" ? t("purchases.file") : f.name}
                          </a>
                        ))}
                      </div>
                    </TableCell>
                    <TableCell className={stack.cell} data-label={t("finance.expenses.bank")}>
                      <Badge variant={state === "matched" ? "secondary" : state === "cash" ? "outline" : "destructive"}>
                        {t(`finance.bankState.${state}`)}
                      </Badge>
                    </TableCell>
                    <TableCell className={`${stack.cell} text-right tabular-nums`} data-label={t("finance.expenses.amount")}>
                      {kz(e.amount)}
                    </TableCell>
                    <TableCell className={`${stack.action} text-right`}>
                      {e.ref.kind === "manual" && untouched && canChange(e, me, new Date().toISOString()) && (
                        <div className="flex gap-2 sm:justify-end">
                          <Button size="sm" variant="outline" className="max-sm:h-11 max-sm:flex-1" onClick={() => setDraft({ ...e, id: e.ref.id })}>
                            {t("finance.expenses.editShort")}
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            className="max-sm:h-11 max-sm:flex-1"
                            disabled={busy === id}
                            onClick={() =>
                              window.confirm(t("finance.expenses.confirmRemove")) &&
                              act(id, () => nilo("expense_void", { json: { id: e.ref.id } }))
                            }
                          >
                            {t("finance.expenses.remove")}
                          </Button>
                        </div>
                      )}
                      {e.ref.kind === "purchase" && untouched && me.isApprover && (
                        <Button
                          size="sm"
                          variant="outline"
                          className="max-sm:h-11 max-sm:w-full"
                          disabled={busy === id}
                          onClick={() =>
                            act(id, () =>
                              nilo("purchase_paid_from", {
                                json: { invoiceId: e.ref.id, paidFrom: e.paidFrom === "cash" ? "bank" : "cash" },
                              }),
                            )
                          }
                        >
                          {t(e.paidFrom === "cash" ? "finance.expenses.markBank" : "finance.expenses.markCash")}
                        </Button>
                      )}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
            <TableFooter className="max-sm:block">
              <TableRow className="max-sm:flex max-sm:justify-between">
                <TableCell colSpan={4} className="font-medium">
                  {t("finance.expenses.total", { count: shown.length })}
                </TableCell>
                <TableCell className="text-right font-semibold tabular-nums">{kz(total)}</TableCell>
                <TableCell className="max-sm:hidden" />
              </TableRow>
            </TableFooter>
          </Table>
        )}
        {pages > 1 && (
          <div className="mt-3 flex items-center justify-end gap-2 text-sm">
            <Button
              variant="outline"
              size="icon"
              className="size-11 sm:size-9"
              aria-label={t("finance.expenses.previous")}
              disabled={page === 0}
              onClick={() => setPage(page - 1)}
            >
              <ChevronLeft className="h-4 w-4" />
            </Button>
            {page + 1} / {pages}
            <Button
              variant="outline"
              size="icon"
              className="size-11 sm:size-9"
              aria-label={t("finance.expenses.next")}
              disabled={page >= pages - 1}
              onClick={() => setPage(page + 1)}
            >
              <ChevronRight className="h-4 w-4" />
            </Button>
          </div>
        )}
      </CardContent>
      {draft && (
        <ExpenseDialog
          draft={draft}
          onClose={() => setDraft(null)}
          onSaved={() => {
            setDraft(null);
            load();
          }}
        />
      )}
    </Card>
  );
}
