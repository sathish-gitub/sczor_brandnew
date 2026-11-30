/**
 * Membership start/expiry date math. Thin wrapper around the IST
 * calendar-aware helpers in `src/lib/time.ts` (`addISTCalendarMonths` /
 * `addISTCalendarYears` already do the day-of-month clamping this needs,
 * e.g. 30 Nov + 3 months -> 28 Feb) so this file has no date math of its
 * own to get wrong.
 */

import { addISTCalendarMonths, addISTCalendarYears } from "@/lib/time";
import type { MembershipDuration } from "@/lib/memberships";

/** Calendar-month/year offset applied to a term's start date for each duration. ONE_TIME has no expiry. */
const DURATION_OFFSETS: Record<Exclude<MembershipDuration, "ONE_TIME">, { months?: number; years?: number }> = {
  THREE_MONTHS: { months: 3 },
  SIX_MONTHS: { months: 6 },
  ONE_YEAR: { years: 1 },
  TWO_YEARS: { years: 2 },
};

/**
 * Expiry instant for a term that starts at `startDate` with the given
 * `duration`, clamped to the IST calendar (e.g. 30 Nov + 3 months -> 28 Feb,
 * 31 Jan + 1 month-equivalent -> 28/29 Feb). Returns `null` for `ONE_TIME`
 * (lifetime membership, no expiry).
 */
export function computeMembershipExpiry(startDate: Date, duration: MembershipDuration): Date | null {
  if (duration === "ONE_TIME") {
    return null;
  }

  const offset = DURATION_OFFSETS[duration];

  if (offset.years !== undefined) {
    return addISTCalendarYears(startDate, offset.years);
  }

  return addISTCalendarMonths(startDate, offset.months ?? 0);
}
