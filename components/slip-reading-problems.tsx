"use client";

import { AlertTriangle } from "lucide-react";
import { useTranslation } from "@/hooks/useTranslation";
import type { SlipProblem, SlipReading } from "@/lib/bank-slip/reading";

// Tells the accountant exactly what can't be seen on which slip. Shown instead
// of the verification, because an incomplete reading can't be compared.
export function SlipReadingProblems({ problems }: { problems: SlipProblem[] }) {
  const { t } = useTranslation("financials");
  if (problems.length === 0) return null;

  const name = (slip: SlipReading) => {
    const type = {
      deposito: t("slipVerification.typeDeposito"),
      fecho_tpa: t("slipVerification.typeFechoTpa"),
      transferencia: t("slipVerification.typeTransferencia"),
      other: t("slipVerification.typeOther"),
    }[slip.slip_type];
    return slip.amount > 0
      ? `${type} · ${slip.amount.toLocaleString("en-US", { style: "currency", currency: "AOA" })}`
      : type;
  };

  const text = (p: SlipProblem) => {
    switch (p.kind) {
      case "missing": {
        const fields = p.fields.map((f) => t(`slipReading.field_${f}`)).join(", ");
        return t("slipReading.missing", { slip: name(p.slip), fields });
      }
      case "unknown_plates":
        return t("slipReading.unknownPlates", { slip: name(p.slip), plates: p.plates.join(", ") });
      case "unreadable_page":
        return t("slipReading.unreadablePage", { page: p.page });
      case "nothing_read":
        return t("slipReading.nothingRead");
    }
  };

  return (
    <div role="alert" className="space-y-2 rounded-md border border-red-300 bg-red-50 p-3 text-sm text-red-800">
      <div className="flex items-center gap-2 font-semibold">
        <AlertTriangle className="h-4 w-4 flex-shrink-0" />
        {t("slipReading.title")}
      </div>
      <ul className="list-disc space-y-1 pl-5 text-xs">
        {problems.map((p, i) => (
          <li key={i} className="break-words">
            {text(p)} <span className="text-red-700/70">({p.source_file})</span>
          </li>
        ))}
      </ul>
      <p className="text-xs">{t("slipReading.howToFix")}</p>
    </div>
  );
}
