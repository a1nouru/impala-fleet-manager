// zod/v4 subpath (shipped inside zod 3.25+): the Anthropic SDK's
// zodOutputFormat serializes via the v4 `_zod` internals and throws on
// classic zod-3 schemas. The rest of the app stays on zod 3.
import { z } from "zod/v4";
import type { SlipType } from "./verify";
import { matchPlates, missingFields, type FleetVehicle, type SlipExtraction } from "./reading";

const SLIP_TYPES = ["deposito", "fecho_tpa", "transferencia", "other"] as const;

// Wire schema handed to Claude via zodOutputFormat — must stay free of
// transforms/refinements so it can be serialized to JSON Schema. The API's
// structured-output mode guarantees the response matches it.
export const slipExtractionWireSchema = z.object({
  slips: z.array(
    z.object({
      source_file: z.string().describe("The 'File:' label preceding the document this slip appears on"),
      raw_text: z
        .string()
        .describe("All text on this slip, printed and handwritten, line by line exactly as it appears. Mark anything illegible as [?]"),
      slip_type: z
        .enum(SLIP_TYPES)
        .describe(
          "deposito = cash deposit slip (Depósito/Bordereau), fecho_tpa = card terminal close-out (Fecho TPA), transferencia = bank or Multicaixa Express transfer receipt, other = anything else"
        ),
      cash_voucher: z.boolean().describe("true only for an internal 'Saída de Caixa' voucher"),
      amount: z
        .number()
        .nullable()
        .describe(
          "The slip's total amount in AOA (kwanzas), or null if it is not clearly legible. Angolan format uses '.' for thousands and ',' for decimals: '2.714.871,00' means 2714871.00"
        ),
      date: z.string().nullable().describe("Date printed on the slip as ISO yyyy-MM-dd, or null if unreadable"),
      reference: z
        .string()
        .nullable()
        .describe("The number that identifies this one transaction, or null if unreadable. See the rules for where each type prints it"),
      account_number: z.string().nullable().describe("Destination account number or IBAN as printed, or null if not visible"),
      production_date: z
        .string()
        .nullable()
        .describe("Handwritten date of the takings, often stacked like 29/12/26, as ISO yyyy-MM-dd. null if not written"),
      plates: z
        .array(z.string())
        .describe("Every vehicle plate written on or against this slip, exactly as written, one entry per vehicle. Empty if none"),
    })
  ),
  unreadable: z
    .array(
      z.object({
        source_file: z.string().describe("The 'File:' label of the document"),
        page: z.number().int().describe("Page number, starting at 1"),
        reason: z.string().describe("What makes it unreadable, in a few words"),
      })
    )
    .describe("Pages that seem to hold a slip but are too blurred, dark or cropped to tell what it is"),
});

// Lenient app-side validator for whatever comes back over the wire — the
// seam between untyped JSON and the deterministic matcher in verify.ts.
const slipSchema = z.object({
  slip_type: z.string().transform((v): SlipType => (SLIP_TYPES as readonly string[]).includes(v) ? (v as SlipType) : "other"),
  amount: z.number().nonnegative().nullable(),
  date: z.string().nullable(),
  reference: z.string().nullable(),
  account_number: z.string().nullable(),
  source_file: z.string().optional(),
  raw_text: z.string().default(""),
  cash_voucher: z.boolean().default(false),
  production_date: z.string().nullable().default(null),
  plates: z.array(z.string()).default([]),
});

const extractionSchema = z.object({
  slips: z.array(slipSchema),
  unreadable: z.array(z.object({ source_file: z.string(), page: z.number(), reason: z.string() })).default([]),
});

export function parseSlipExtraction(payload: unknown, fallbackSourceFile: string, fleet: FleetVehicle[] = []): SlipExtraction {
  const { slips, unreadable } = extractionSchema.parse(payload);
  return {
    unreadable,
    slips: slips.map(({ plates, amount, ...s }) => {
      const plates_written = plates.map((p) => p.trim()).filter(Boolean);
      const { vehicles, unknown } = matchPlates(plates_written, fleet);
      return {
        ...s,
        amount: amount ?? 0, // an unread amount is listed in `missing`, which blocks saving
        source_file: s.source_file || fallbackSourceFile,
        plates_written,
        vehicles,
        unknown_plates: unknown,
        missing: missingFields({ ...s, amount, plates_written }),
      };
    }),
  };
}
