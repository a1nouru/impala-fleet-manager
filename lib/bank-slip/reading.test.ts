import { describe, expect, it } from "vitest";
import { isPlausibleDate, matchPlates, missingFields, plateDifferences, slipProblems, type SlipReading } from "./reading";

const today = new Date("2026-12-30T12:00:00Z");
const fleet = [
  { id: "a", plate: "LDA-79-88-AI" },
  { id: "b", plate: "LDA-50-O5-AN " },
  { id: "c", plate: "LDA-50-O6-AN " },
  { id: "d", plate: "LD-55-62-HL" },
];
const reading = (over: Partial<SlipReading> = {}): SlipReading => ({
  slip_type: "deposito", amount: 1_323_000, date: "2026-12-30", reference: "928846267", account_number: "123", source_file: "a.pdf",
  cash_voucher: false, production_date: "2026-12-29", plates_written: ["79-88"], vehicles: [fleet[0]], unknown_plates: [], missing: [], raw_text: "", ...over,
});

describe("matchPlates", () => {
  it("matches the shortened and hand-written forms used on real slips", () => {
    const { vehicles, unknown } = matchPlates(["79-88", "LD-55-62HL", "LDA-50-06AN", "LDA 50 O5"], fleet);
    expect(vehicles.map((v) => v.id)).toEqual(["a", "d", "c", "b"]);
    expect(vehicles[2].plate).toBe("LDA-50-O6-AN");
    expect(unknown).toEqual([]);
  });
  it("reports what it can't match instead of guessing, and drops repeats", () => {
    const r = matchPlates(["79-88", "LDA-79-88-AI", "11-22", "79"], fleet);
    expect(r.vehicles).toHaveLength(1);
    expect(r.unknown).toEqual(["11-22", "79"]);
  });
  it("needs the full plate when two buses share the digits", () => {
    const twins = [...fleet, { id: "e", plate: "LD-79-88-HL" }];
    expect(matchPlates(["79-88"], twins).unknown).toEqual(["79-88"]);
    expect(matchPlates(["LD-79-88-HL"], twins).vehicles[0].id).toBe("e");
  });
});

describe("missingFields", () => {
  it("accepts a complete slip", () => expect(missingFields(reading(), today)).toEqual([]));
  it("names every field that can't be read", () => {
    expect(missingFields({ ...reading(), amount: null, date: null, reference: " ", account_number: null, plates_written: [] }, today))
      .toEqual(["amount", "date", "reference", "account_number", "plates"]);
  });
  it("does not ask a card receipt or transfer for an account, or a voucher for anything", () => {
    expect(missingFields(reading({ slip_type: "fecho_tpa", account_number: null }), today)).toEqual([]);
    expect(missingFields(reading({ slip_type: "transferencia", account_number: null }), today)).toEqual([]);
    expect(missingFields(reading({ slip_type: "other", date: null, plates_written: [] }), today)).toEqual([]);
  });
  it("rejects impossible and future dates", () => {
    expect(isPlausibleDate("2026-02-30", today)).toBe(false);
    expect(isPlausibleDate("2027-12-30", today)).toBe(false);
    expect(isPlausibleDate("30-12-2026", today)).toBe(false);
  });
});

describe("slipProblems", () => {
  it("is empty when everything was read", () => {
    expect(slipProblems({ slips: [reading()], unreadable: [] }, ["a.pdf"])).toEqual([]);
  });
  it("covers missing fields, unknown plates, unreadable pages and silent files", () => {
    const kinds = slipProblems(
      { slips: [reading({ missing: ["plates"] }), reading({ unknown_plates: ["11-22"] })], unreadable: [{ source_file: "a.pdf", page: 3, reason: "blurred" }] },
      ["a.pdf", "b.pdf"]
    ).map((p) => p.kind);
    expect(kinds).toEqual(["missing", "unknown_plates", "unreadable_page", "nothing_read"]);
  });
});

it("compares buses on the slips with the selected reports", () => {
  expect(plateDifferences([reading({ vehicles: [fleet[2]] })], ["LDA-50-O5-AN "])).toEqual({
    notSelected: ["LDA-50-O6-AN "], notOnSlips: ["LDA-50-O5-AN"],
  });
});
