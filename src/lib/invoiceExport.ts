/**
 * Selected-range summary and header text for the Invoices page, shared by the
 * screen and the PDF/Excel downloads so both show the same figures. Safe to
 * import from client code.
 */

import { formatPeriodRange, type ExportSummaryItem } from "@/lib/exportReport";

/** Most invoice rows a single download can hold. */
export const INVOICE_EXPORT_ROW_LIMIT = 10000;

/** Figures for the filtered invoices. `invoiceCount` covers every status; the money figures are PAID only. */
export type SelectedInvoiceSummary = {
  invoiceCount: number;
  revenue: number;
  gst: number;
  netRevenue: number;
};

export function selectedSummaryItems(selected: SelectedInvoiceSummary): ExportSummaryItem[] {
  return [
    { label: "Invoices (selected range)", value: selected.invoiceCount, type: "number" },
    { label: "Revenue incl. GST (paid)", value: selected.revenue, type: "currency" },
    { label: "GST (paid)", value: selected.gst, type: "currency" },
    { label: "Net of GST (paid)", value: selected.netRevenue, type: "currency" },
  ];
}

/** Describes the From/To filter, where either side may be empty. Dates are IST "YYYY-MM-DD" strings. */
export function invoicePeriodText(fromDate: string, toDate: string): string {
  const { fromDateLabel, toDateLabel } = formatPeriodRange(fromDate || toDate, toDate || fromDate);

  if (fromDate && toDate) {
    return `From ${fromDateLabel} to ${toDateLabel}`;
  }

  if (fromDate) {
    return `From ${fromDateLabel} onwards`;
  }

  return toDate ? `Up to ${toDateLabel}` : "All dates";
}

/** Warning for a download that cannot list every matching invoice, or null when it can. */
export function invoiceCapWarning(matching: number, listed: number = INVOICE_EXPORT_ROW_LIMIT): string | null {
  if (matching <= listed) {
    return null;
  }

  const count = (value: number) => value.toLocaleString("en-IN");

  return `CAPPED FILE: only the newest ${count(listed)} of ${count(matching)} invoices are listed. The summary covers all ${count(matching)}.`;
}
