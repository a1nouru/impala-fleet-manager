"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useTranslation } from "@/hooks/useTranslation";
import { nilo, type StockRow } from "@/lib/nilo/client";
import { qty } from "./ui";

// A barcode Nilo has never seen (a tyre's own label): asks which part it is and ties it to
// one shelf unit of that part, so the part never needs a second, NILO label.
export default function TagPrompt({
  barcode,
  onTagged,
  onCancel,
}: {
  barcode: string;
  onTagged: (partName: string) => void;
  onCancel: () => void;
}) {
  const { t } = useTranslation("nilo");
  const [parts, setParts] = useState<StockRow[]>([]);
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const part = parts.find((p) => p.name === name);

  useEffect(() => {
    nilo<StockRow[]>("stock").then(
      (rows) => setParts(rows.filter((p) => Number(p.available) > 0)),
      (e) => setError(e.message),
    );
  }, []);

  const save = async () => {
    if (!part) return;
    try {
      await nilo("tag", { json: { barcode, itemId: part.item_id } });
      onTagged(part.name);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  // A div, not a form: it also sits inside the maintenance job form.
  return (
    <div className="space-y-2 rounded-md border border-amber-300 bg-amber-50 p-3">
      <p className="text-sm">
        <span className="font-mono font-semibold">{barcode}</span> · {t("scan.whichPart")}
      </p>
      <Input
        list={`nilo-tag-${barcode}`}
        autoFocus
        value={name}
        onChange={(e) => setName(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== "Enter") return;
          e.preventDefault();
          save();
        }}
        placeholder={t("scan.partPlaceholder")}
        className="h-11"
      />
      <datalist id={`nilo-tag-${barcode}`}>
        {parts.map((p) => (
          <option key={p.item_id} value={p.name}>
            {qty(p.available, p.measure_unit)}
          </option>
        ))}
      </datalist>
      {error && <p className="text-xs text-red-700 break-words">{error}</p>}
      <div className="flex gap-2">
        <Button type="button" className="h-11 sm:h-9" disabled={!part} onClick={save}>
          {t("scan.save")}
        </Button>
        <Button type="button" variant="outline" className="h-11 sm:h-9" onClick={onCancel}>
          {t("scan.cancel")}
        </Button>
      </div>
    </div>
  );
}
