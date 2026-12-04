// Shared plumbing for the /api/nilo handlers: errors, paging, uploads, document reading and
// the movement log. Server only.
import { createHash } from "node:crypto";
import type { NextRequest } from "next/server";
import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import type { z } from "zod/v4";
import { PAGE_TYPES } from "./client";
import type { Company, Movement, Unit } from "./ledger";
import type { NiloSession } from "./server";

export type Handler = (s: NiloSession, req: NextRequest) => Promise<unknown>;

export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

export const must = <T>(r: { data: T; error: { message: string } | null }): T => {
  if (r.error) throw new HttpError(400, r.error.message);
  return r.data;
};

export const approverOnly = (s: NiloSession) => {
  if (!s.isApprover) throw new HttpError(403, "Only Nilo approvers can do this");
};

// One hash over every page in order; a single file hashes the same as before multi-page uploads.
export const sha256 = async (files: File[]) => {
  const h = createHash("sha256");
  for (const f of files) h.update(Buffer.from(await f.arrayBuffer()));
  return h.digest("hex");
};

// A real calendar date written yyyy-MM-dd.
export const isDay = (d: unknown): d is string =>
  typeof d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(d));

export const safeName = (f: File) => f.name.replace(/[^\w.-]+/g, "_");

export async function pageAll<T>(
  q: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>,
) {
  const out: T[] = [];
  for (let from = 0; ; from += 1000) {
    const page = must(await q(from, from + 999)) ?? [];
    out.push(...page);
    if (page.length < 1000) return out;
  }
}

// Document pages: phone photos or a PDF. Claude takes images up to 5 MB and requests up to
// 32 MB (base64 adds a third), so the browser shrinks photos before sending.
const MAX_PAGES = 10;
const MAX_IMAGE = 5 * 1024 * 1024;
const MAX_PDF = 10 * 1024 * 1024;
const MAX_TOTAL = 20 * 1024 * 1024;

const uploaded = (form: FormData) =>
  form.getAll("files").filter((f): f is File => typeof f !== "string" && f.size > 0);

// The uploaded pages of one document ("invoice", "bank statement"), validated. At least one.
export function documentPages(form: FormData, noun: string): File[] {
  const files = optionalPages(form, noun);
  if (files.length === 0) throw new HttpError(400, `Add a photo or file of the ${noun}`);
  return files;
}

export function optionalPages(form: FormData, noun: string): File[] {
  const files = uploaded(form);
  if (files.length > MAX_PAGES) throw new HttpError(400, `At most ${MAX_PAGES} pages per ${noun}`);
  for (const f of files) {
    if (!PAGE_TYPES.includes(f.type)) throw new HttpError(400, `${f.name}: use a photo (JPG, PNG, WebP) or a PDF`);
    if (f.size > (f.type === "application/pdf" ? MAX_PDF : MAX_IMAGE)) throw new HttpError(400, `${f.name} is too large`);
  }
  if (files.reduce((n, f) => n + f.size, 0) > MAX_TOTAL) throw new HttpError(400, "The pages are too large together");
  return files;
}

// Has Claude transcribe a document's pages into `schema`. Writes nothing.
// ponytail: one call, 16k output tokens (roughly 300 statement lines); split by pages if a
// document ever outgrows that.
export async function readDocument<S extends z.ZodType>(
  files: File[],
  doc: { noun: string; system: string; schema: S; ask: string },
): Promise<z.infer<S>> {
  const Noun = doc.noun[0].toUpperCase() + doc.noun.slice(1);
  if (!process.env.ANTHROPIC_API_KEY) throw new HttpError(503, `${Noun} reading is not configured (ANTHROPIC_API_KEY)`);
  const content: Anthropic.Beta.BetaContentBlockParam[] = [];
  for (const [i, f] of files.entries()) {
    const data = Buffer.from(await f.arrayBuffer()).toString("base64");
    content.push({ type: "text", text: `Page ${i + 1}` });
    content.push(
      f.type === "application/pdf"
        ? { type: "document", source: { type: "base64", media_type: "application/pdf", data } }
        : {
            type: "image",
            source: { type: "base64", media_type: f.type as "image/jpeg" | "image/png" | "image/webp", data },
          },
    );
  }
  content.push({ type: "text", text: doc.ask });
  try {
    const res = await new Anthropic().beta.messages.parse({
      model: "claude-opus-5-5",
      max_tokens: 16000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      system: doc.system,
      messages: [{ role: "user", content }],
      output_config: { format: betaZodOutputFormat(doc.schema) },
    });
    if (res.stop_reason === "max_tokens")
      throw new HttpError(422, `This ${doc.noun} is too long to read in one go. Upload it in parts.`);
    if (res.stop_reason === "refusal" || !res.parsed_output)
      throw new HttpError(422, `Could not read this ${doc.noun}. Fill it in by hand.`);
    return res.parsed_output as z.infer<S>;
  } catch (e) {
    if (e instanceof Anthropic.RateLimitError) throw new HttpError(429, `${Noun} reading is busy. Try again in a moment.`);
    if (e instanceof Anthropic.APIError) throw new HttpError(502, `${Noun} reading failed (${e.status ?? "network"})`);
    throw e;
  }
}

// One company's whole movement log with the units it touches: what statements are built from.
// ponytail: reads every movement of the company each time; filter by date once that is slow.
export async function loadLog(s: NiloSession, company: Company): Promise<{ units: Unit[]; movements: Movement[] }> {
  type Row = {
    unit_id: string;
    type: Movement["type"];
    quantity: number;
    company: Movement["company"];
    vehicle_plate: string | null;
    maintenance_record_id: string | null;
    created_at: string;
    unit: { code: string; line: { unit_cost: number; container_size: number | null; item: { name: string } } };
  };
  const rows = await pageAll<Row>((from, to) =>
    s.db
      .from("nilo_movements")
      .select(
        "unit_id, type, quantity, company, vehicle_plate, maintenance_record_id, created_at, unit:nilo_units(code, line:nilo_invoice_lines(unit_cost, container_size, item:nilo_items(name)))",
      )
      .eq("company", company)
      .order("id")
      .range(from, to)
      .returns<Row[]>(),
  );
  const units = new Map<string, Unit>(
    rows.map((r) => [
      r.unit_id,
      {
        id: r.unit_id,
        code: r.unit.code,
        itemName: r.unit.line.item.name,
        unitCost: Number(r.unit.line.unit_cost),
        containerSize: r.unit.line.container_size === null ? null : Number(r.unit.line.container_size),
      },
    ]),
  );
  return {
    units: [...units.values()],
    movements: rows.map((r) => ({
      unitId: r.unit_id,
      type: r.type,
      quantity: Number(r.quantity),
      company: r.company,
      vehiclePlate: r.vehicle_plate,
      recordId: r.maintenance_record_id,
      at: r.created_at,
    })),
  };
}
