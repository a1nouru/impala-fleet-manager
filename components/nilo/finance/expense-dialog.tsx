"use client";

import { useState } from "react";
import { Loader2, Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useTranslation } from "@/hooks/useTranslation";
import { emptyItem, parseItems, serializeItems, sumItems, type ExpenseItem } from "@/lib/expense-items";
import { nilo } from "@/lib/nilo/client";
import { MANUAL_CATEGORIES, type Expense } from "@/lib/nilo/expenses";
import type { ExpenseInput } from "@/lib/nilo/finance-api";
import { luandaDay } from "@/lib/nilo/statement-doc";
import { fail, shrink, tap } from "../ui";

// What the dialog starts from: an expense being edited, or values taken from a bank payment.
export type ExpenseDraft = Partial<Pick<Expense, "date" | "category" | "description" | "amount" | "paidFrom" | "files">> & {
  id?: string;
};

export default function ExpenseDialog({
  draft,
  onClose,
  onSaved,
}: {
  draft: ExpenseDraft;
  onClose: () => void;
  onSaved: (id: string) => void;
}) {
  const { t } = useTranslation("nilo");
  const [date, setDate] = useState(draft.date ?? luandaDay(new Date().toISOString()));
  const [category, setCategory] = useState<string>(draft.category ?? "");
  const [query, setQuery] = useState("");
  const [items, setItems] = useState<ExpenseItem[]>(() => {
    const parsed = parseItems(draft.description);
    return parsed.length ? parsed : [emptyItem()];
  });
  const [amount, setAmount] = useState(draft.amount ? String(draft.amount) : "");
  const [paidFrom, setPaidFrom] = useState<"bank" | "cash">(draft.paidFrom ?? "bank");
  const [kept, setKept] = useState(draft.files ?? []);
  const [files, setFiles] = useState<File[]>([]);
  // An expense being edited that was saved without a receipt has already said so.
  const [noReceipt, setNoReceipt] = useState(Boolean(draft.id) && !draft.files?.length);
  const [saving, setSaving] = useState(false);

  const label = (c: string) => t(`finance.categories.${c}`);
  const shown = MANUAL_CATEGORIES.filter((c) => label(c).toLowerCase().includes(query.trim().toLowerCase()));
  // Priced lines set the amount; a single unpriced line is just a note.
  const itemsTotal = sumItems(items);
  const total = itemsTotal > 0 ? itemsTotal : Number(amount);
  const setItem = (i: number, patch: Partial<ExpenseItem>) => setItems((prev) => prev.map((it, j) => (j === i ? { ...it, ...patch } : it)));
  const ready = date && category && total > 0 && (kept.length + files.length > 0 || noReceipt);

  const save = async () => {
    setSaving(true);
    try {
      const meta: ExpenseInput = {
        id: draft.id,
        date,
        category,
        description: serializeItems(items),
        amount: total,
        paidFrom,
        keepFiles: kept.map((f) => f.path),
      };
      const body = new FormData();
      body.append("meta", JSON.stringify(meta));
      files.forEach((f) => body.append("files", f));
      onSaved((await nilo<{ id: string }>("expense", { method: "POST", body })).id);
    } catch (e) {
      fail(e);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[92dvh] gap-4 overflow-y-auto sm:max-w-xl" onInteractOutside={(e) => e.preventDefault()}>
        <DialogHeader>
          <DialogTitle>{t(draft.id ? "finance.expenses.edit" : "finance.expenses.add")}</DialogTitle>
        </DialogHeader>

        <div className="space-y-1.5">
          <Label htmlFor="nilo-exp-date">{t("finance.expenses.date")}</Label>
          <Input id="nilo-exp-date" type="date" className={tap} value={date} max={luandaDay(new Date().toISOString())} onChange={(e) => setDate(e.target.value)} />
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="nilo-exp-category">{t("finance.expenses.category")}</Label>
          <Input
            id="nilo-exp-category"
            className={tap}
            placeholder={t("finance.expenses.searchCategory")}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={t("finance.expenses.category")}>
            {shown.map((c) => (
              <Button
                key={c}
                type="button"
                role="radio"
                aria-checked={c === category}
                size="sm"
                variant={c === category ? "default" : "outline"}
                className="max-sm:h-11"
                onClick={() => setCategory(c)}
              >
                {label(c)}
              </Button>
            ))}
            {shown.length === 0 && <p className="text-sm text-muted-foreground">{t("finance.expenses.noCategory")}</p>}
          </div>
        </div>

        <div className="space-y-1.5">
          <Label>{t("finance.expenses.items")}</Label>
          {items.map((it, i) => (
            <div key={i} className="flex gap-2">
              <Input
                className={`${tap} min-w-0 flex-1`}
                placeholder={t("finance.expenses.itemWhat")}
                value={it.description}
                onChange={(e) => setItem(i, { description: e.target.value })}
              />
              <Input
                className={`${tap} w-32`}
                type="number"
                inputMode="decimal"
                min="0"
                placeholder="Kz"
                value={it.amount}
                onChange={(e) => setItem(i, { amount: e.target.value })}
              />
              {items.length > 1 && (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="size-11 shrink-0 sm:size-9"
                  aria-label={t("finance.expenses.removeItem")}
                  onClick={() => setItems((prev) => prev.filter((_, j) => j !== i))}
                >
                  <X className="h-4 w-4" />
                </Button>
              )}
            </div>
          ))}
          <Button type="button" variant="outline" size="sm" className="max-sm:h-11" onClick={() => setItems((prev) => [...prev, emptyItem()])}>
            <Plus className="h-4 w-4" /> {t("finance.expenses.addItem")}
          </Button>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="nilo-exp-amount">{t("finance.expenses.amount")}</Label>
            <Input
              id="nilo-exp-amount"
              className={tap}
              type="number"
              inputMode="decimal"
              min="0"
              disabled={itemsTotal > 0}
              value={itemsTotal > 0 ? String(itemsTotal) : amount}
              onChange={(e) => setAmount(e.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label>{t("finance.expenses.paidFrom")}</Label>
            <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label={t("finance.expenses.paidFrom")}>
              {(["bank", "cash"] as const).map((p) => (
                <Button
                  key={p}
                  type="button"
                  role="radio"
                  aria-checked={p === paidFrom}
                  variant={p === paidFrom ? "default" : "outline"}
                  className={tap}
                  onClick={() => setPaidFrom(p)}
                >
                  {t(`finance.paid.${p}`)}
                </Button>
              ))}
            </div>
          </div>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="nilo-exp-files">{t("finance.expenses.receipts")}</Label>
          {kept.map((f) => (
            <div key={f.path} className="flex items-center justify-between gap-2 text-sm">
              <span className="min-w-0 truncate">{f.name}</span>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="size-11 shrink-0 sm:size-9"
                aria-label={t("finance.expenses.removeFile")}
                onClick={() => setKept((prev) => prev.filter((k) => k.path !== f.path))}
              >
                <X className="h-4 w-4" />
              </Button>
            </div>
          ))}
          <Input
            id="nilo-exp-files"
            className={tap}
            type="file"
            multiple
            accept="image/*,application/pdf"
            onChange={async (e) => setFiles(await Promise.all([...(e.target.files ?? [])].map(shrink)))}
          />
          {kept.length + files.length === 0 && (
            <label className="flex min-h-11 items-center gap-2 text-sm sm:min-h-0">
              <input type="checkbox" className="size-4" checked={noReceipt} onChange={(e) => setNoReceipt(e.target.checked)} />
              {t("finance.expenses.noReceipt")}
            </label>
          )}
        </div>

        <DialogFooter className="gap-2">
          <Button variant="outline" className={tap} onClick={onClose}>
            {t("cancel")}
          </Button>
          <Button className={tap} disabled={!ready || saving} onClick={save}>
            {saving && <Loader2 className="h-4 w-4 animate-spin" />} {t("finance.expenses.save")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
