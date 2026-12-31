import assert from "node:assert/strict";
import { test } from "node:test";

import { INVOICE_EXPORT_ROW_LIMIT, invoiceCapWarning, invoicePeriodText } from "./invoiceExport";

test("period text for each combination of From and To", () => {
  assert.equal(invoicePeriodText("2026-11-01", "2026-11-30"), "From 01/11/2026 to 30/11/2026");
  assert.equal(invoicePeriodText("2026-11-01", ""), "From 01/11/2026 onwards");
  assert.equal(invoicePeriodText("", "2026-11-30"), "Up to 30/11/2026");
  assert.equal(invoicePeriodText("", ""), "All dates");
});

test("cap warning only when rows are missing from the file", () => {
  assert.equal(invoiceCapWarning(INVOICE_EXPORT_ROW_LIMIT, INVOICE_EXPORT_ROW_LIMIT), null);
  assert.equal(invoiceCapWarning(0, 0), null);
  assert.match(invoiceCapWarning(10001, INVOICE_EXPORT_ROW_LIMIT) ?? "", /newest 10,000 of 10,001/);
});
