"use client";

import { useState } from "react";
import { Loader2, Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useTranslation } from "@/hooks/useTranslation";
import { balanceCheck } from "@/lib/nilo/bank-match";
import type { BankOcr } from "@/lib/nilo/bank-ocr";
import { kz, nilo } from "@/lib/nilo/client";
import { fail, shrink, tap } from "../ui";

// Every field is text while it is being corrected; numbers are parsed on save.
type Head = Record<"bank" | "account_no" | "period_start" | "period_end" | "opening_balance" | "closing_balance", string>;
type Line = { date: string; description: string; amount: string; direction: "debit" | "credit" };

const text = (v: string | number | null) => (v === null ? "" : String(v));
const number = (v: string) => (v.trim() === "" || Number.isNaN(Number(v)) ? null : Number(v));

export default function BankUploadDialog({ onClose, onSaved }: { onClose: () => void; onSaved: (id: string) => void }) {
  const { t } = useTranslation("nilo");
  const [files, setFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState<"reading" | "saving" | null>(null);
  const [head, setHead] = useState<Head | null>(null);
  const [lines, setLines] = useState<Line[]>([]);

  const form = () => {
    const body = new FormData();
    files.forEach((f) => body.append("files", f));
    return body;
  };

  const read = async () => {
    setBusy("reading");
    try {
      const out = await nilo<BankOcr>("bank_ocr", { method: "POST", body: form() });
      setHead({
        bank: text(out.bank),
        account_no: text(out.account_no),
        period_start: text(out.period_start),
        period_end: text(out.period_end),
        opening_balance: text(out.opening_balance),
        closing_balance: text(out.closing_balance),
      });
      setLines(out.lines.map((l) => ({ date: l.date, description: l.description, amount: String(l.amount), direction: l.direction })));
    } catch (e) {
      fail(e);
    } finally {
      setBusy(null);
    }
  };

  const save = async () => {
    if (!head) return;
    setBusy("saving");
    try {
      const meta: BankOcr = {
        bank: head.bank || null,
        account_no: head.account_no || null,
        period_start: head.period_start || null,
        period_end: head.period_end || null,
        opening_balance: number(head.opening_balance),
        closing_balance: number(head.closing_balance),
        lines: lines.map((l) => ({ ...l, amount: Number(l.amount), balance: null })),
      };
      const body = form();
      body.append("meta", JSON.stringify(meta));
      onSaved((await nilo<{ id: string }>("bank_statement", { method: "POST", body })).id);
    } catch (e) {
      fail(e);
    } finally {
      setBusy(null);
    }
  };

  const setLine = (i: number, patch: Partial<Line>) => setLines((ls) => ls.map((l, j) => (j === i ? { ...l, ...patch } : l)));
  const check =
    head &&
    balanceCheck(
      number(head.opening_balance),
      number(head.closing_balance),
      lines.map((l) => ({ amount: Number(l.amount) || 0, direction: l.direction })),
    );
  const ready =
    head?.account_no && head.period_start && head.period_end && lines.length > 0 && lines.every((l) => l.date && Number(l.amount) > 0);
  const field = (key: keyof Head, type = "text") => (
    <div className="space-y-1.5">
      <Label htmlFor={`nilo-bank-${key}`}>{t(`finance.bank.${key}`)}</Label>
      <Input
        id={`nilo-bank-${key}`}
        className={tap}
        type={type}
        inputMode={type === "number" ? "decimal" : undefined}
        value={head?.[key] ?? ""}
        onChange={(e) => setHead((h) => h && { ...h, [key]: e.target.value })}
      />
    </div>
  );

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[92dvh] gap-4 overflow-y-auto sm:max-w-3xl" onInteractOutside={(e) => e.preventDefault()}>
        <DialogHeader>
          <DialogTitle>{t("finance.bank.upload")}</DialogTitle>
        </DialogHeader>

        <div className="space-y-1.5">
          <Label htmlFor="nilo-bank-files">{t("finance.bank.pages")}</Label>
          <Input
            id="nilo-bank-files"
            className={tap}
            type="file"
            multiple
            accept="image/*,application/pdf"
            onChange={async (e) => setFiles(await Promise.all([...(e.target.files ?? [])].map(shrink)))}
          />
          <Button className={tap} disabled={files.length === 0 || busy !== null} onClick={read}>
            {busy === "reading" && <Loader2 className="h-4 w-4 animate-spin" />}
            {t(busy === "reading" ? "finance.bank.reading" : head ? "finance.bank.readAgain" : "finance.bank.read")}
          </Button>
        </div>

        {head && (
          <>
            <p className="text-sm text-muted-foreground">{t("finance.bank.reviewHint")}</p>
            <div className="grid gap-3 sm:grid-cols-2">
              {field("bank")}
              {field("account_no")}
              {field("period_start", "date")}
              {field("period_end", "date")}
              {field("opening_balance", "number")}
              {field("closing_balance", "number")}
            </div>

            {check && (
              <p
                role="status"
                className={`rounded-md border p-3 text-sm ${check.ok ? "border-emerald-200 bg-emerald-50 text-emerald-900" : "border-red-300 bg-red-50 text-red-900"}`}
              >
                {check.ok ? t("finance.bank.checkOk") : t("finance.bank.checkBad", { expected: kz(check.expected) })}
              </p>
            )}

            <div className="space-y-2">
              <Label>{t("finance.bank.lines", { count: lines.length })}</Label>
              {lines.map((l, i) => (
                <div key={i} className="grid grid-cols-[1fr_auto] gap-2 border-b pb-2 sm:grid-cols-[9rem_1fr_8rem_7rem_auto] sm:border-0 sm:pb-0">
                  <Input className={tap} type="date" aria-label={t("finance.expenses.date")} value={l.date} onChange={(e) => setLine(i, { date: e.target.value })} />
                  <Input
                    className={`${tap} max-sm:order-3 max-sm:col-span-2`}
                    aria-label={t("finance.expenses.what")}
                    value={l.description}
                    onChange={(e) => setLine(i, { description: e.target.value })}
                  />
                  <Input
                    className={`${tap} max-sm:order-4`}
                    type="number"
                    inputMode="decimal"
                    min="0"
                    aria-label={t("finance.expenses.amount")}
                    value={l.amount}
                    onChange={(e) => setLine(i, { amount: e.target.value })}
                  />
                  <select
                    className={`${tap} rounded-md border border-input bg-background px-2 text-sm max-sm:order-5`}
                    aria-label={t("finance.bank.direction")}
                    value={l.direction}
                    onChange={(e) => setLine(i, { direction: e.target.value as Line["direction"] })}
                  >
                    <option value="debit">{t("finance.bank.debit")}</option>
                    <option value="credit">{t("finance.bank.credit")}</option>
                  </select>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="size-11 max-sm:order-2 sm:size-9"
                    aria-label={t("finance.bank.removeLine")}
                    onClick={() => setLines((ls) => ls.filter((_, j) => j !== i))}
                  >
                    <X className="h-4 w-4" />
                  </Button>
                </div>
              ))}
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="max-sm:h-11"
                onClick={() => setLines((ls) => [...ls, { date: head.period_end, description: "", amount: "", direction: "debit" }])}
              >
                <Plus className="h-4 w-4" /> {t("finance.bank.addLine")}
              </Button>
            </div>
          </>
        )}

        <DialogFooter className="gap-2">
          <Button variant="outline" className={tap} onClick={onClose}>
            {t("cancel")}
          </Button>
          <Button className={tap} disabled={!ready || busy !== null} onClick={save}>
            {busy === "saving" && <Loader2 className="h-4 w-4 animate-spin" />} {t("finance.bank.save")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
