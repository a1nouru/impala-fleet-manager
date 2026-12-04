"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { useTranslation } from "@/hooks/useTranslation";
import type { NiloMe } from "@/lib/nilo/client";
import { Loading } from "../loading";
import { tap } from "../ui";
import BankView from "./bank-view";
import ExpensesView from "./expenses-view";
import OverviewView from "./overview-view";

const VIEWS = ["overview", "expenses", "bank"] as const;

// Nilo's own money: what it earned and spent, the expense list, and the bank audit.
export default function FinanceTab({ me }: { me: NiloMe | null }) {
  const { t } = useTranslation("nilo");
  const [view, setView] = useState<(typeof VIEWS)[number]>("overview");
  if (!me) return <Loading />;

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-3 gap-2 sm:flex print:hidden">
        {VIEWS.map((v) => (
          <Button key={v} variant={v === view ? "default" : "outline"} className={tap} onClick={() => setView(v)}>
            {t(`finance.views.${v}`)}
          </Button>
        ))}
      </div>
      {view === "overview" && <OverviewView />}
      {view === "expenses" && <ExpensesView me={me} />}
      {view === "bank" && <BankView me={me} />}
    </div>
  );
}
