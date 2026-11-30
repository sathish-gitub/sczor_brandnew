/**
 * Computed, job-free effective membership status used everywhere (list,
 * detail, status actions, billing eligibility) so nothing needs a scheduled
 * job to "expire" a membership — it's derived fresh from today's IST date
 * every time it's read.
 */

import { toISTDateString, todayISTDateString } from "@/lib/time";

export const MEMBERSHIP_EFFECTIVE_STATE_VALUES = ["ACTIVE", "PENDING", "EXPIRED", "INACTIVE"] as const;

export type MembershipEffectiveState = (typeof MEMBERSHIP_EFFECTIVE_STATE_VALUES)[number];

export const MEMBERSHIP_EFFECTIVE_STATE_LABELS: Record<MembershipEffectiveState, string> = {
  ACTIVE: "Active",
  PENDING: "Pending",
  EXPIRED: "Expired",
  INACTIVE: "Inactive",
};

export type MembershipStateTermInput = {
  startDate: Date | string;
  expiryDate: Date | string | null;
};

function dateStr(value: Date | string): string {
  return typeof value === "string" ? value.slice(0, 10) : toISTDateString(value);
}

/**
 * Active when the admin-set `status` is ACTIVE and a term is currently valid
 * "today" (its startDate <= today <= expiryDate, or it's a no-expiry ONE_TIME
 * term that has started); Pending when ACTIVE but nothing is valid yet and a
 * future term is queued (e.g. an early renewal, or a renewal dated ahead);
 * Expired when ACTIVE but the last term has ended with nothing queued;
 * Inactive when the admin has turned the membership off. An early renewal's
 * not-yet-started term never overrides a still-running current term.
 */
export function getMembershipState(
  status: "ACTIVE" | "INACTIVE",
  terms: MembershipStateTermInput[],
  todayDateStr: string = todayISTDateString(),
): MembershipEffectiveState {
  if (status === "INACTIVE") {
    return "INACTIVE";
  }

  let hasFutureTerm = false;

  for (const term of terms) {
    const start = dateStr(term.startDate);
    const expiry = term.expiryDate ? dateStr(term.expiryDate) : null;

    if (start > todayDateStr) {
      hasFutureTerm = true;
      continue;
    }

    if (expiry === null || expiry >= todayDateStr) {
      return "ACTIVE";
    }
  }

  return hasFutureTerm ? "PENDING" : "EXPIRED";
}

export const MEMBERSHIP_TERM_STATE_VALUES = ["UPCOMING", "CURRENT", "ENDED"] as const;

export type MembershipTermState = (typeof MEMBERSHIP_TERM_STATE_VALUES)[number];

/** Per-term display state for timelines: whether a single term is the one running today, queued for later, or already over. */
export function getMembershipTermState(
  term: MembershipStateTermInput,
  todayDateStr: string = todayISTDateString(),
): MembershipTermState {
  const start = dateStr(term.startDate);
  const expiry = term.expiryDate ? dateStr(term.expiryDate) : null;

  if (start > todayDateStr) {
    return "UPCOMING";
  }

  if (expiry === null || expiry >= todayDateStr) {
    return "CURRENT";
  }

  return "ENDED";
}
