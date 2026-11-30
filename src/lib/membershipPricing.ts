/**
 * Membership fee GST calculation: the plan price is the GST-EXCLUSIVE base,
 * and GST 5% is added ON TOP (2.5% CGST + 2.5% SGST). This is the opposite
 * of `calculateGSTBreakdown` in `src/lib/gst.ts`, which backs a base price
 * out of a GST-inclusive total (used by POS billing) — membership plan
 * prices are already pre-GST, so GST must be added, not extracted.
 */

export const MEMBERSHIP_GST_RATE = 5;

export type MembershipFeeBreakdown = {
  basePrice: number;
  gstRate: number;
  cgstAmount: number;
  sgstAmount: number;
  totalAmount: number;
};

/**
 * Rounds to 2 decimals and derives the total directly from the rounded
 * parts (rather than rounding the total independently) so `base + cgst +
 * sgst` always equals `total` exactly, with no rounding drift.
 */
export function calculateMembershipFee(basePrice: number): MembershipFeeBreakdown {
  const roundedBase = Math.round(basePrice * 100) / 100;
  const gstAmount = Math.round(roundedBase * (MEMBERSHIP_GST_RATE / 100) * 100) / 100;
  const cgstAmount = Math.round((gstAmount / 2) * 100) / 100;
  const sgstAmount = Math.round((gstAmount - cgstAmount) * 100) / 100;
  const totalAmount = Math.round((roundedBase + cgstAmount + sgstAmount) * 100) / 100;

  return {
    basePrice: roundedBase,
    gstRate: MEMBERSHIP_GST_RATE,
    cgstAmount,
    sgstAmount,
    totalAmount,
  };
}
