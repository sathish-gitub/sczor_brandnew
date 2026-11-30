/**
 * Unit tests for src/lib/membershipDates.ts.
 *
 * Run with: npm run test:membership
 */
import assert from "node:assert/strict";
import { test } from "node:test";

import { computeMembershipExpiry } from "./membershipDates";
import { istWallTimeToInstant, toISTDateString } from "./time";

function expiryDateString(startDateStr: string, duration: Parameters<typeof computeMembershipExpiry>[1]): string | null {
  const expiry = computeMembershipExpiry(istWallTimeToInstant(startDateStr, "00:00"), duration);
  return expiry ? toISTDateString(expiry) : null;
}

test("30 Nov + 3 months clamps to 28 Feb (Feb has fewer days)", () => {
  assert.equal(expiryDateString("2024-11-30", "THREE_MONTHS"), "2025-02-28");
});

test("31 Jan + 6 months (-> 31 Jul, no clamp needed since Jul has 31 days)", () => {
  assert.equal(expiryDateString("2024-01-31", "SIX_MONTHS"), "2024-07-31");
});

test("31 Mar + 1 year-equivalent style clamp: 31 Aug + 6 months -> 28 Feb (non-leap year)", () => {
  assert.equal(expiryDateString("2025-08-31", "SIX_MONTHS"), "2026-02-28");
});

test("29 Feb (leap year) + 1 year clamps to 28 Feb (next year is not a leap year)", () => {
  assert.equal(expiryDateString("2024-02-29", "ONE_YEAR"), "2025-02-28");
});

test("29 Feb (leap year) + 2 years clamps to 28 Feb (2026 is not a leap year)", () => {
  assert.equal(expiryDateString("2024-02-29", "TWO_YEARS"), "2026-02-28");
});

test("TWO_YEARS from a non-leap-day start date is a simple +2 calendar years", () => {
  assert.equal(expiryDateString("2024-06-15", "TWO_YEARS"), "2026-06-15");
});

test("Year end: 31 Dec + 3 months rolls over to the next year (31 Mar)", () => {
  assert.equal(expiryDateString("2024-12-31", "THREE_MONTHS"), "2025-03-31");
});

test("ONE_TIME has no expiry", () => {
  assert.equal(expiryDateString("2024-11-30", "ONE_TIME"), null);
});
