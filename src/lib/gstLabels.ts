/**
 * Display-only CGST/SGST percentage labels for an invoice.
 *
 * An invoice must always show the rate it was actually issued at, not the
 * salon's current GST setting (which may have changed since). This never
 * touches any stored amount or calculation — see src/lib/gst.ts for that.
 */

export interface InvoiceGstLabelSource {
  taxRate?: number | string | null;
  taxAmount?: number | string | null;
  total?: number | string | null;
  subtotal?: number | string | null;
}

export interface InvoiceGstPercents {
  cgstPercent: number;
  sgstPercent: number;
}

function toNumber(value: number | string | null | undefined): number {
  if (value === null || value === undefined) {
    return 0;
  }

  return typeof value === "number" ? value : Number(value);
}

function roundToNearestHalf(value: number): number {
  return Math.round(value * 2) / 2;
}

/**
 * Resolves the CGST/SGST percentages an invoice was actually billed at.
 * Prefers the invoice's own stored `taxRate`; falls back to deriving it from
 * stored amounts (taxable = total - taxAmount) for rows with no usable rate.
 */
export function getInvoiceGstPercents(invoice: InvoiceGstLabelSource): InvoiceGstPercents {
  const taxAmount = toNumber(invoice.taxAmount);

  if (taxAmount <= 0) {
    return { cgstPercent: 0, sgstPercent: 0 };
  }

  const storedRate = toNumber(invoice.taxRate);

  if (storedRate > 0) {
    const halfRate = roundToNearestHalf(storedRate / 2);
    return { cgstPercent: halfRate, sgstPercent: halfRate };
  }

  const total = toNumber(invoice.total);
  const taxableAmount = total > 0 ? total - taxAmount : toNumber(invoice.subtotal);

  if (taxableAmount <= 0) {
    return { cgstPercent: 0, sgstPercent: 0 };
  }

  const impliedRate = (taxAmount / taxableAmount) * 100;
  const halfRate = roundToNearestHalf(impliedRate / 2);

  return { cgstPercent: halfRate, sgstPercent: halfRate };
}

/** Formats a GST percentage for display without trailing zeros: 9 -> "9%", 2.5 -> "2.5%". */
export function formatGstPercent(percent: number): string {
  return `${Number(percent.toFixed(2))}%`;
}
