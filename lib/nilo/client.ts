// Browser-side calls to /api/nilo/*. Errors carry the server's message.
export async function nilo<T = unknown>(action: string, init?: RequestInit & { json?: unknown }): Promise<T> {
  const { json, ...rest } = init ?? {};
  const res = await fetch(`/api/nilo/${action}`, {
    ...rest,
    ...(json !== undefined && {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(json),
    }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(body.error ?? `Nilo request failed (${res.status})`), { status: res.status });
  return body as T;
}

// One physical unit and its history, found by its NILO code or the part's own barcode.
export type Trace = {
  unit: {
    code: string;
    barcode: string | null;
    status: string;
    remaining: number;
    line: {
      unit_cost: number;
      container_size: number | null;
      item_id: string;
      item: { name: string; measure_unit: string | null };
      invoice: { supplier: string | null; invoice_no: string | null; invoice_date: string; origin: string };
    };
  };
  movements: {
    id: number;
    type: string;
    quantity: number;
    company: string | null;
    vehicle_plate: string | null;
    user_email: string;
    created_at: string;
  }[];
};

// null when Nilo has never seen the code.
export const findUnit = (code: string) =>
  nilo<Trace>(`trace?code=${encodeURIComponent(code.trim().toUpperCase())}`).catch((e) => {
    if (e.status === 404) return null;
    throw e;
  });

export type StockRow = {
  item_id: string;
  name: string;
  kind: "unit" | "bulk";
  measure_unit: string | null;
  purchased: number;
  used: number;
  available: number;
  awaiting_receipt: number;
  avg_cost: number | null;
  last_known_cost: number | null;
};

export type NiloMe = { email: string; company: "royal" | "impala"; isApprover: boolean; cutoverAt: string | null };

// Private buckets a signed-in user may open files from.
export const BUCKETS = ["nilo-invoices", "nilo-payments", "nilo-expenses", "nilo-bank"] as const;
export type Bucket = (typeof BUCKETS)[number];

export const fileUrl = (bucket: Bucket, path: string) =>
  `/api/nilo/file?bucket=${bucket}&path=${encodeURIComponent(path)}`;

export const kz = (n: number | string | null | undefined) =>
  `${Number(n ?? 0).toLocaleString("pt-AO", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} Kz`;

// File types an invoice page may be: what the reader accepts and the server stores.
export const PAGE_TYPES = ["application/pdf", "image/jpeg", "image/png", "image/webp"];

export type InvoiceLine = {
  id: string;
  ocr_description: string;
  quantity: number;
  unit_cost: number;
  container_size: number | null;
  labels_generated: number;
  item: { name: string; kind: string; measure_unit: string | null } | null;
};
export type Invoice = {
  id: string;
  supplier: string | null;
  supplier_nif: string | null;
  invoice_no: string | null;
  invoice_date: string;
  total: number | null;
  file_path: string | null;
  status: "pending_approval" | "approved";
  checks: { level: string; reason: string }[];
  approved_by: string | null;
  uploaded_by: string;
  source_company: string;
  lines: InvoiceLine[];
};
