"use client";

import { useState } from "react";
import { ScanLine } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useTranslation } from "@/hooks/useTranslation";
import { findUnit } from "@/lib/nilo/client";
import CameraScanner from "./camera-scanner";
import TagPrompt from "./tag-prompt";

// Scans one physical part (a tyre's own barcode or a NILO label) into a maintenance job, so
// Nilo logs that exact unit against the vehicle. A barcode never seen before is tagged here.
export default function PartScanner({
  taken,
  onPart,
}: {
  taken: string[];
  onPart: (name: string, code: string) => void;
}) {
  const { t } = useTranslation("nilo");
  const [code, setCode] = useState("");
  const [camera, setCamera] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [unknown, setUnknown] = useState<string | null>(null);
  const take = (name: string, c: string) => {
    onPart(name, c);
    setMessage({ ok: true, text: `${c} · ${name}` });
  };

  const scan = async (raw: string) => {
    const c = raw.trim().toUpperCase();
    setCode("");
    if (!c || taken.includes(c)) return;
    try {
      const found = await findUnit(c);
      if (!found) {
        setMessage(null);
        setUnknown(c);
        return;
      }
      const name = found.unit.line.item.name;
      if (found.unit.status !== "in_stock") throw new Error(`${c} · ${name}: ${t(`unitStatus.${found.unit.status}`)}`);
      take(name, c);
    } catch (e) {
      setMessage({ ok: false, text: e instanceof Error ? e.message : String(e) });
    }
  };

  return (
    <div className="space-y-2">
      <div className="flex gap-2">
        <Input
          placeholder={t("scan.jobPlaceholder")}
          value={code}
          onChange={(e) => setCode(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== "Enter") return;
            e.preventDefault(); // the job form must not submit on a scanner's Enter
            scan(code);
          }}
          className="h-11 font-mono sm:h-9"
        />
        <Button type="button" variant="outline" className="h-11 sm:h-9" onClick={() => setCamera((c) => !c)}>
          <ScanLine className="h-4 w-4" /> {t("scan.camera")}
        </Button>
      </div>
      {camera && <CameraScanner onCode={scan} />}
      {unknown && (
        <TagPrompt
          key={unknown}
          barcode={unknown}
          onTagged={(name) => {
            take(name, unknown);
            setUnknown(null);
          }}
          onCancel={() => setUnknown(null)}
        />
      )}
      {message && <p className={`text-xs break-words ${message.ok ? "text-green-700" : "text-red-700"}`}>{message.text}</p>}
    </div>
  );
}
