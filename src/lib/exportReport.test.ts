/**
 * Excel date cells must read back as the IST date and time, whatever the host
 * timezone. Run with TZ=UTC and TZ=Asia/Kolkata:
 *   npx tsx --test src/lib/exportReport.test.ts
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import ExcelJS from "exceljs";

import { buildExcelWorkbook } from "./exportReport";

/** [input, expected cell value as "YYYY-MM-DD HH:mm" in IST] */
const CASES: Array<[string | Date, string]> = [
  ["2025-12-31T18:30:00.000Z", "2026-01-01 00:00"],
  [new Date("2026-01-01T00:00:00+05:30"), "2026-01-01 00:00"],
  ["2026-01-01T05:29:00+05:30", "2026-01-01 05:29"],
  ["2026-01-01T23:59:00+05:30", "2026-01-01 23:59"],
  ["2025-12-31T23:59:00+05:30", "2025-12-31 23:59"],
  ["2026-01-01", "2026-01-01 00:00"],
];

// Excel has no timezones: ExcelJS reads a cell's wall-clock back in the UTC fields.
function cellText(value: ExcelJS.CellValue) {
  assert.ok(value instanceof Date, `expected a real Excel date, got ${JSON.stringify(value)}`);
  return value.toISOString().slice(0, 16).replace("T", " ");
}

test("date cells hold the IST date and time", async () => {
  const built = await buildExcelWorkbook({
    title: "Dates",
    summary: [{ label: "As of", value: "2025-12-31T18:30:00.000Z", type: "date" }],
    columns: [{ header: "When", key: "when", type: "date", width: 18 }],
    rows: CASES.map(([when]) => ({ when })),
    totals: { when: "2025-12-31T18:30:00.000Z" },
    filename: "dates",
  });

  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(await built.xlsx.writeBuffer());
  const sheet = workbook.worksheets[0];

  let headerRow = 0;
  let summaryValue: ExcelJS.CellValue = null;
  sheet.eachRow((row, number) => {
    if (row.getCell(1).value === "When") headerRow = number;
    if (row.getCell(1).value === "As of") summaryValue = row.getCell(2).value;
  });
  assert.ok(headerRow > 0, "header row not found");

  CASES.forEach(([input, expected], index) => {
    const cell = sheet.getRow(headerRow + 1 + index).getCell(1);
    assert.equal(cellText(cell.value), expected, String(input));
    assert.equal(cell.numFmt, "dd/mm/yyyy");
  });
  assert.equal(cellText(sheet.getRow(headerRow + 1 + CASES.length).getCell(1).value), "2026-01-01 00:00");
  assert.equal(cellText(summaryValue), "2026-01-01 00:00");
  assert.equal(sheet.getColumn(1).width, 18);
});

test("a value that is not a date stays as text", async () => {
  const workbook = await buildExcelWorkbook({
    title: "Dates",
    columns: [{ header: "When", key: "when", type: "date" }],
    rows: [{ when: "Lifetime" }],
    filename: "dates",
  });

  assert.equal(workbook.worksheets[0].lastRow?.getCell(1).value, "Lifetime");
});
