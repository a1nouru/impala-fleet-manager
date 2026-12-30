import type { ExtractedSlip } from "./verify";

// What a slip must show before a deposit can be logged. Everything here is
// decided in code: the model transcribes, it never judges.

export type SlipField = "amount" | "date" | "reference" | "account_number" | "plates";

export interface FleetVehicle {
  id: string;
  plate: string;
}

// One document read off the attachments, as saved to bank_slip_readings.
export interface SlipReading extends ExtractedSlip {
  cash_voucher: boolean; // internal "Saída de Caixa" note, never bank money
  production_date: string | null; // the day's takings, usually written by hand
  plates_written: string[]; // exactly as written, often shortened ("79-88")
  vehicles: FleetVehicle[]; // plates_written matched to the fleet
  unknown_plates: string[];
  missing: SlipField[];
  raw_text: string;
}

export interface UnreadablePage {
  source_file: string;
  page: number;
  reason: string;
}

export interface SlipExtraction {
  slips: SlipReading[];
  unreadable: UnreadablePage[];
}

// Plates get written as "79-88", "LDA-79-88-AI" or "LDA 50 O5 AN": the first
// four digits identify the bus, with the letter O standing in for zero.
const plateDigits = (plate: string) => plate.toUpperCase().replace(/O/g, "0").replace(/\D/g, "").slice(0, 4);
const compact = (plate: string) => plate.toUpperCase().replace(/O/g, "0").replace(/[^A-Z0-9]/g, "");

export function matchPlates(written: string[], fleet: FleetVehicle[]) {
  const vehicles: FleetVehicle[] = [];
  const unknown: string[] = [];
  for (const plate of written) {
    const digits = plateDigits(plate);
    let hits = digits.length === 4 ? fleet.filter((v) => plateDigits(v.plate) === digits) : [];
    if (hits.length > 1) hits = hits.filter((v) => compact(v.plate) === compact(plate));
    if (hits.length !== 1) unknown.push(plate);
    else if (!vehicles.some((v) => v.id === hits[0].id)) vehicles.push({ id: hits[0].id, plate: hits[0].plate.trim() });
  }
  return { vehicles, unknown };
}

// A real calendar day that isn't in the future (one day of slack for time zones).
export function isPlausibleDate(value: string | null, today = new Date()): boolean {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) return false;
  return date.getTime() <= today.getTime() + 24 * 60 * 60 * 1000;
}

export function missingFields(
  slip: Pick<SlipReading, "slip_type" | "date" | "reference" | "account_number" | "plates_written"> & { amount: number | null },
  today = new Date()
): SlipField[] {
  if (slip.slip_type === "other") return [];
  const missing: SlipField[] = [];
  if (!slip.amount || slip.amount <= 0) missing.push("amount");
  if (!isPlausibleDate(slip.date, today)) missing.push("date");
  if (!slip.reference?.trim()) missing.push("reference");
  // Only a cash deposit slip always prints the account it credits
  if (slip.slip_type === "deposito" && !slip.account_number?.trim()) missing.push("account_number");
  if (slip.plates_written.length === 0) missing.push("plates");
  return missing;
}

export type SlipProblem =
  | { kind: "missing"; source_file: string; slip: SlipReading; fields: SlipField[] }
  | { kind: "unknown_plates"; source_file: string; slip: SlipReading; plates: string[] }
  | { kind: "unreadable_page"; source_file: string; page: number }
  | { kind: "nothing_read"; source_file: string };

// Every reason these attachments can't be accepted yet. Empty means good to save.
export function slipProblems({ slips, unreadable }: SlipExtraction, fileNames: string[]): SlipProblem[] {
  const problems: SlipProblem[] = [];
  for (const slip of slips) {
    if (slip.missing.length > 0) {
      problems.push({ kind: "missing", source_file: slip.source_file, slip, fields: slip.missing });
    }
    if (slip.slip_type !== "other" && slip.unknown_plates.length > 0) {
      problems.push({ kind: "unknown_plates", source_file: slip.source_file, slip, plates: slip.unknown_plates });
    }
  }
  for (const page of unreadable) {
    problems.push({ kind: "unreadable_page", source_file: page.source_file, page: page.page });
  }
  for (const name of fileNames) {
    if (![...slips, ...unreadable].some((entry) => entry.source_file === name)) {
      problems.push({ kind: "nothing_read", source_file: name });
    }
  }
  return problems;
}

// Not blocking, but worth a look: buses on the slips and in the selected
// reports should be the same buses.
export function plateDifferences(slips: SlipReading[], selectedPlates: string[]) {
  const onSlips = new Map(
    slips.filter((s) => s.slip_type !== "other").flatMap((s) => s.vehicles).map((v) => [compact(v.plate), v.plate])
  );
  const selected = new Map(selectedPlates.map((p) => [compact(p), p.trim()]));
  return {
    notSelected: [...onSlips].filter(([key]) => !selected.has(key)).map(([, plate]) => plate),
    notOnSlips: [...selected].filter(([key]) => !onSlips.has(key)).map(([, plate]) => plate),
  };
}
