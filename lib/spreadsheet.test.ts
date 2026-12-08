import { describe, expect, it } from "vitest";
import { utils, write } from "xlsx";
import { isSpreadsheet, parseSpreadsheet } from "./spreadsheet";

describe("isSpreadsheet", () => {
  it("matches spreadsheet extensions only", () => {
    expect(["a.xlsx", "B.XLS", "c.csv"].every(isSpreadsheet)).toBe(true);
    expect(["a.pdf", "b.png", "xlsx", null, undefined].some(isSpreadsheet)).toBe(false);
  });
});

describe("parseSpreadsheet", () => {
  it("drops empty rows, columns and sheets and keeps number formats", async () => {
    const payroll = utils.aoa_to_sheet([
      [],
      [null, "Nome", null, "Valor"],
      [null, "Ana", null, { t: "n", v: 116799.7, z: "#,##0.00" }],
      [null, "  ", null, null],
      [null, "Rui", null, { t: "n", v: 3300, z: "0" }],
    ]);
    const workbook = utils.book_new();
    utils.book_append_sheet(workbook, payroll, "Banco");
    utils.book_append_sheet(workbook, utils.aoa_to_sheet([[]]), "Vazio");
    const data = write(workbook, { type: "array", bookType: "xlsx" }) as ArrayBuffer;

    expect(await parseSpreadsheet(data)).toEqual([
      { name: "Banco", rows: [["Nome", "Valor"], ["Ana", "116,799.70"], ["Rui", "3300"]] },
    ]);
  });

  it("reads csv", async () => {
    const data = new TextEncoder().encode("a,b\n1,2\n").buffer as ArrayBuffer;
    expect((await parseSpreadsheet(data))[0].rows).toEqual([["a", "b"], ["1", "2"]]);
  });
});
