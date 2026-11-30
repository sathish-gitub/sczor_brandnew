/**
 * Builders for the two customer-facing WhatsApp messages used across the app:
 * booking confirmation (sent after an appointment is created) and the
 * post-billing message (sent after an invoice is created/paid). Keeping the
 * copy here means both buttons stay in sync and never drift from each other.
 */

import { formatClockTime12Hour, formatISTDateDDMMYYYY, formatISTInstantTime12Hour } from "@/lib/time";

export function buildPublicInvoiceUrl(token: string): string {
  const base = process.env.NEXT_PUBLIC_APP_URL ?? "https://sczor.com";
  return `${base}/invoice/${token}`;
}

export type BookingConfirmationInput = {
  customerName: string;
  salonName: string;
  salonPhone?: string | null;
  appointmentDate: Date | string;
  appointmentTime: string; // "HH:MM", 24-hour
};

export function buildBookingConfirmationMessage(input: BookingConfirmationInput): string {
  const dateLabel = formatISTDateDDMMYYYY(input.appointmentDate);
  const timeLabel = formatClockTime12Hour(input.appointmentTime);

  const contactSentence = input.salonPhone
    ? ` If you need to reschedule or cancel your appointment, please contact us at ${input.salonPhone} at least 2 hours in advance.`
    : "";

  return (
    `Hi ${input.customerName},\n\n` +
    `Your appointment at ${input.salonName} on ${dateLabel} at ${timeLabel} is confirmed. We look forward to seeing you soon.\n\n` +
    `Please arrive 15 minutes early to your appointment to allow time to check in and relax.${contactSentence}\n\n` +
    `Sincerely,\nThe team at ${input.salonName}`
  );
}

type PostBillingBase = {
  customerName: string;
  salonName: string;
  googleReviewUrl?: string | null;
  publicInvoiceUrl: string;
  /** Total line-item savings from an applied membership on this invoice, when any. */
  membershipSavings?: number | null;
};

export type PostBillingInput =
  | (PostBillingBase & {
      isWalkIn: false;
      appointmentDate: Date | string;
      appointmentTime: string; // "HH:MM", 24-hour
    })
  | (PostBillingBase & {
      isWalkIn: true;
      invoiceDate: Date | string;
    });

export function buildPostBillingMessage(input: PostBillingInput): string {
  const dateLabel = input.isWalkIn ? formatISTDateDDMMYYYY(input.invoiceDate) : formatISTDateDDMMYYYY(input.appointmentDate);
  const timeLabel = input.isWalkIn ? formatISTInstantTime12Hour(input.invoiceDate) : formatClockTime12Hour(input.appointmentTime);
  const noun = input.isWalkIn ? "visit" : "appointment";

  const reviewLine = input.googleReviewUrl ? `\n\nPlease rate us on Google: ${input.googleReviewUrl}` : "";
  const savingsLine =
    input.membershipSavings && input.membershipSavings > 0
      ? `\n\nMembership savings: \u20B9${input.membershipSavings.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
      : "";

  return (
    `Hi ${input.customerName},\n\n` +
    `Your ${noun} at ${input.salonName} on ${dateLabel} at ${timeLabel} is completed.` +
    savingsLine +
    reviewLine +
    `\n\nHere is your invoice: ${input.publicInvoiceUrl}\n\n` +
    `Sincerely,\n${input.salonName}`
  );
}

export type MembershipActivationMessageInput = {
  salonName: string;
  planName: string;
  membershipCode: string;
  /** The new/renewed term's start date (IST calendar date). */
  activationDate: Date | string;
  /** The new/renewed term's expiry date, or `null` for a lifetime (ONE_TIME) term. */
  expiryDate: Date | string | null;
};

/** Plain-text, no-emoji message sent after a membership is sold or renewed. */
export function buildMembershipActivationMessage(input: MembershipActivationMessageInput): string {
  const activationLabel = formatISTDateDDMMYYYY(input.activationDate);
  const expiryLabel = input.expiryDate ? formatISTDateDDMMYYYY(input.expiryDate) : "Lifetime";

  return (
    `Thank you for subscribing to ${input.salonName} Membership Plan!\n\n` +
    `Your membership has been successfully activated.\n\n` +
    `Membership Details:\n` +
    `Plan: ${input.planName}\n` +
    `Membership ID: ${input.membershipCode}\n` +
    `Activation Date: ${activationLabel}\n` +
    `Expiry Date: ${expiryLabel}\n` +
    `Membership Status: Active\n\n` +
    `Thank you for choosing us. We look forward to serving you!`
  );
}
