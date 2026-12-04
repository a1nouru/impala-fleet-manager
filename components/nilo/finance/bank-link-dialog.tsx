"use client";

import { useState } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useTranslation } from "@/hooks/useTranslation";
import type { BankLine } from "@/lib/nilo/bank-match";
import { kz, nilo } from "@/lib/nilo/client";
import { refKey } from "@/lib/nilo/expenses";
import type { OpenExpense } from "@/lib/nilo/finance-api";
import { fail, tap } from "../ui";

const daysFrom = (date: string, e: OpenExpense) => Math.abs(Date.parse(e.date) - Date.parse(date));

// Links one bank payment to the expenses it paid. `open` is what the payment still has unexplained.
export default function BankLinkDialog({
  line,
  open,
  expenses,
  onClose,
  onSaved,
}: {
  line: BankLine;
  open: number;
  expenses: OpenExpense[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const { t } = useTranslation("nilo");
  const [search, setSearch] = useState("");
  // Chosen expenses and how much of this payment went to each.
  const [picked, setPicked] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  const label = (c: string) => t(`finance.categories.${c}`);
  const needle = search.trim().toLowerCase();
  const candidates = expenses
    .filter((e) => e.paidFrom === "bank" && e.open > 0)
    .filter((e) => !needle || `${label(e.category)} ${e.description} ${e.amount}`.toLowerCase().includes(needle))
    .sort((a, b) => daysFrom(line.date, a) - daysFrom(line.date, b));
  const linked = Object.values(picked).reduce((n, v) => n + (Number(v) || 0), 0);
  const left = Math.round((open - linked) * 100) / 100;

  const toggle = (e: OpenExpense) =>
    setPicked((p) => {
      const key = refKey(e.ref);
      if (key in p) return Object.fromEntries(Object.entries(p).filter(([k]) => k !== key));
      return { ...p, [key]: String(Math.min(e.open, Math.max(left, 0))) };
    });

  const save = async () => {
    setSaving(true);
    try {
      const links = expenses.filter((e) => refKey(e.ref) in picked).map((e) => ({ ref: e.ref, amount: Number(picked[refKey(e.ref)]) }));
      await nilo("bank_match", { json: { lineId: line.id, links } });
      onSaved();
    } catch (e) {
      fail(e);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[92dvh] gap-4 overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{t("finance.bank.linkTitle")}</DialogTitle>
        </DialogHeader>
        <p className="text-sm">
          {line.date} · {line.description} · <span className="font-semibold tabular-nums">{kz(open)}</span>
        </p>
        <Input className={tap} placeholder={t("finance.expenses.search")} value={search} onChange={(e) => setSearch(e.target.value)} />
        <ul className="divide-y">
          {candidates.map((e) => {
            const key = refKey(e.ref);
            return (
              <li key={key} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
                <label className="flex min-h-11 min-w-0 flex-1 items-center gap-3 text-sm">
                  <input type="checkbox" className="size-4 shrink-0" checked={key in picked} onChange={() => toggle(e)} />
                  <span className="min-w-0">
                    <span className="font-medium">{label(e.category)}</span> · {e.date}
                    <span className="block truncate text-muted-foreground">{e.description.split("\n")[0]}</span>
                  </span>
                </label>
                {key in picked ? (
                  <Input
                    className={`${tap} w-36`}
                    type="number"
                    inputMode="decimal"
                    min="0"
                    aria-label={t("finance.bank.linkAmount")}
                    value={picked[key]}
                    onChange={(ev) => setPicked((p) => ({ ...p, [key]: ev.target.value }))}
                  />
                ) : (
                  <span className="text-sm tabular-nums">{kz(e.open)}</span>
                )}
              </li>
            );
          })}
        </ul>
        {candidates.length === 0 && <p className="text-sm text-muted-foreground">{t("finance.bank.noCandidates")}</p>}
        <DialogFooter className="items-center gap-2">
          <p className={`mr-auto text-sm ${left < 0 ? "text-red-700" : "text-muted-foreground"}`}>{t("finance.bank.leftToExplain", { amount: kz(left) })}</p>
          <Button variant="outline" className={tap} onClick={onClose}>
            {t("cancel")}
          </Button>
          <Button className={tap} disabled={linked <= 0 || left < 0 || saving} onClick={save}>
            {saving && <Loader2 className="h-4 w-4 animate-spin" />} {t("finance.bank.link")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
