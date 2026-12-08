"use client";

import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { signStoredUrl } from "@/lib/storage-url";
import { parseSpreadsheet, type Sheet } from "@/lib/spreadsheet";

// ponytail: rows past this are cut (a 3,000-row payslip sheet freezes the modal); virtualize if full view is needed.
const MAX_ROWS = 500;
const NUMERIC = /^[-+(]?[\d,.\s]+%?\)?$/;

type State =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; sheets: Sheet[] };

async function loadSheets(storedUrl: string): Promise<Sheet[]> {
  const url = await signStoredUrl(storedUrl);
  if (!url) throw new Error("File URL is not available.");
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Could not download file (${res.status}).`);
  return parseSpreadsheet(await res.arrayBuffer());
}

export function SpreadsheetPreview({ storedUrl }: { storedUrl: string }) {
  const [state, setState] = useState<State>({ status: "loading" });
  const [active, setActive] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setState({ status: "loading" });
    setActive(0);
    loadSheets(storedUrl).then(
      (sheets) => !cancelled && setState({ status: "ready", sheets }),
      (err: unknown) =>
        !cancelled &&
        setState({ status: "error", message: err instanceof Error ? err.message : "Could not read spreadsheet." }),
    );
    return () => {
      cancelled = true;
    };
  }, [storedUrl]);

  if (state.status === "loading") {
    return (
      <div className="flex items-center gap-2 py-4 text-sm text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" /> Loading spreadsheet…
      </div>
    );
  }
  if (state.status === "error") {
    return <p className="py-2 text-sm text-red-600">{state.message}</p>;
  }
  if (state.sheets.length === 0) {
    return <p className="py-2 text-sm text-muted-foreground">This spreadsheet is empty.</p>;
  }

  const sheet = state.sheets[active];
  return (
    <div className="space-y-2">
      {state.sheets.length > 1 && (
        <div className="flex flex-wrap gap-1" role="tablist">
          {state.sheets.map((s, i) => (
            <button
              key={s.name}
              type="button"
              role="tab"
              aria-selected={i === active}
              onClick={() => setActive(i)}
              className={`rounded px-2 py-1 text-xs ${i === active ? "bg-gray-900 text-white" : "bg-gray-100 text-gray-700 hover:bg-gray-200"}`}
            >
              {s.name}
            </button>
          ))}
        </div>
      )}
      <div className="max-h-[50vh] overflow-auto rounded border">
        <table className="w-max min-w-full border-collapse text-xs">
          <tbody>
            {sheet.rows.slice(0, MAX_ROWS).map((row, r) => (
              <tr key={r} className="odd:bg-gray-50">
                {row.map((cell, c) => (
                  <td
                    key={c}
                    className={`whitespace-nowrap border px-2 py-1 ${NUMERIC.test(cell) ? "text-right tabular-nums" : ""}`}
                  >
                    {cell}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {sheet.rows.length > MAX_ROWS && (
        <p className="text-xs text-muted-foreground">
          Showing first {MAX_ROWS} of {sheet.rows.length} rows. Download the file to see the rest.
        </p>
      )}
    </div>
  );
}
