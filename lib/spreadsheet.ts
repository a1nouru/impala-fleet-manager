export type Sheet = { name: string; rows: string[][] };

export function isSpreadsheet(fileName: string | null | undefined): boolean {
  return /\.(xlsx|xls|csv)$/i.test(fileName ?? "");
}

/**
 * Parses an xlsx/xls/csv file into display-ready sheets. Cells keep the
 * workbook's own number format (so IDs stay ungrouped, amounts keep their
 * separators); fully empty rows/columns and empty sheets are dropped.
 */
export async function parseSpreadsheet(data: ArrayBuffer): Promise<Sheet[]> {
  const { read, utils } = await import("xlsx");
  const workbook = read(data);
  return workbook.SheetNames.map((name) => {
    const rows = utils
      .sheet_to_json<unknown[]>(workbook.Sheets[name], { header: 1, raw: false, defval: "" })
      .map((row) => row.map((cell) => String(cell).trim()))
      .filter((row) => row.some(Boolean));
    const width = rows.reduce((max, row) => Math.max(max, row.length), 0);
    const columns = Array.from({ length: width }, (_, c) => c).filter((c) => rows.some((row) => row[c]));
    return { name, rows: rows.map((row) => columns.map((c) => row[c] ?? "")) };
  }).filter((sheet) => sheet.rows.length > 0);
}
