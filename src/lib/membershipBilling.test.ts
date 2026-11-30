/**
 * Unit tests for src/lib/membershipBilling.ts.
 *
 * Run with: npm run test:membership-billing
 */
import assert from "node:assert/strict";
import { test } from "node:test";

import { computeMembershipBilling, type MembershipBillingInput, type MembershipBillingLine } from "./membershipBilling";
import type { MembershipPlanSnapshot } from "./memberships";

const TODAY = "2025-06-15";

function snapshot(overrides: Partial<MembershipPlanSnapshot> = {}): MembershipPlanSnapshot {
  return {
    discountMode: "PERCENT_ALL",
    percentOff: null,
    appliesToServices: true,
    appliesToProducts: true,
    allServices: true,
    allProducts: true,
    minPurchaseEnabled: false,
    minPurchaseAmount: null,
    items: [],
    ...overrides,
  };
}

function currentTerm(
  planSnapshot: MembershipPlanSnapshot,
  overrides: Partial<{ startDate: string; expiryDate: string | null; planName: string }> = {},
): NonNullable<MembershipBillingInput["membership"]>["terms"][number] {
  return {
    planName: "Gold Plan",
    startDate: "2025-01-01",
    expiryDate: "2025-12-31",
    planSnapshot,
    ...overrides,
  };
}

function serviceLine(id: string, unitPrice: number, quantity = 1, key = id): MembershipBillingLine {
  return { key, type: "SERVICE", id, unitPrice, quantity };
}

function productLine(id: string, unitPrice: number, quantity = 1, key = id): MembershipBillingLine {
  return { key, type: "PRODUCT", id, unitPrice, quantity };
}

test("percentage on all: 15% of 1500 gives 1275", () => {
  const result = computeMembershipBilling({
    membershipsEnabled: true,
    membership: { status: "ACTIVE", terms: [currentTerm(snapshot({ discountMode: "PERCENT_ALL", percentOff: 15 }))] },
    lines: [serviceLine("svc-1", 1500)],
    todayDateStr: TODAY,
  });

  assert.equal(result.state, "applied");
  assert.equal(result.lines[0].memberUnitPrice, 1275);
  assert.equal(result.lines[0].discountAmount, 225);
  assert.equal(result.totalDiscount, 225);
});

test("per-item percent off", () => {
  const result = computeMembershipBilling({
    membershipsEnabled: true,
    membership: {
      status: "ACTIVE",
      terms: [
        currentTerm(
          snapshot({
            discountMode: "PER_ITEM",
            items: [{ serviceId: "svc-1", productId: null, itemMode: "PERCENT", value: 20 }],
          }),
        ),
      ],
    },
    lines: [serviceLine("svc-1", 1000)],
    todayDateStr: TODAY,
  });

  assert.equal(result.lines[0].memberUnitPrice, 800);
  assert.equal(result.lines[0].discountAmount, 200);
});

test("per-item rupees off", () => {
  const result = computeMembershipBilling({
    membershipsEnabled: true,
    membership: {
      status: "ACTIVE",
      terms: [
        currentTerm(
          snapshot({
            discountMode: "PER_ITEM",
            items: [{ serviceId: "svc-1", productId: null, itemMode: "AMOUNT_OFF", value: 150 }],
          }),
        ),
      ],
    },
    lines: [serviceLine("svc-1", 1000)],
    todayDateStr: TODAY,
  });

  assert.equal(result.lines[0].memberUnitPrice, 850);
  assert.equal(result.lines[0].discountAmount, 150);
});

test("per-item fixed price below normal price", () => {
  const result = computeMembershipBilling({
    membershipsEnabled: true,
    membership: {
      status: "ACTIVE",
      terms: [
        currentTerm(
          snapshot({
            discountMode: "PER_ITEM",
            items: [{ serviceId: "svc-1", productId: null, itemMode: "FIXED_PRICE", value: 700 }],
          }),
        ),
      ],
    },
    lines: [serviceLine("svc-1", 1000)],
    todayDateStr: TODAY,
  });

  assert.equal(result.lines[0].memberUnitPrice, 700);
  assert.equal(result.lines[0].discountAmount, 300);
});

test("per-item fixed price above normal price is clamped to normal (never a negative discount)", () => {
  // The snapshot's fixed price was valid when sold, but the item's current
  // price has since dropped below it.
  const result = computeMembershipBilling({
    membershipsEnabled: true,
    membership: {
      status: "ACTIVE",
      terms: [
        currentTerm(
          snapshot({
            discountMode: "PER_ITEM",
            items: [{ serviceId: "svc-1", productId: null, itemMode: "FIXED_PRICE", value: 900 }],
          }),
        ),
      ],
    },
    lines: [serviceLine("svc-1", 800)],
    todayDateStr: TODAY,
  });

  assert.equal(result.lines[0].memberUnitPrice, 800);
  assert.equal(result.lines[0].discountAmount, 0);
  assert.equal(result.lines[0].applied, false);
});

test("product quantity 3 multiplies the per-unit discount", () => {
  const result = computeMembershipBilling({
    membershipsEnabled: true,
    membership: {
      status: "ACTIVE",
      terms: [currentTerm(snapshot({ discountMode: "PERCENT_ALL", percentOff: 10 }))],
    },
    lines: [productLine("prod-1", 200, 3)],
    todayDateStr: TODAY,
  });

  assert.equal(result.lines[0].normalAmount, 600);
  assert.equal(result.lines[0].memberAmount, 540);
  assert.equal(result.lines[0].discountAmount, 60);
});

test("service-only plan: a product in the cart gets no benefit", () => {
  const result = computeMembershipBilling({
    membershipsEnabled: true,
    membership: {
      status: "ACTIVE",
      terms: [
        currentTerm(
          snapshot({ discountMode: "PERCENT_ALL", percentOff: 20, appliesToServices: true, appliesToProducts: false }),
        ),
      ],
    },
    lines: [serviceLine("svc-1", 1000), productLine("prod-1", 300)],
    todayDateStr: TODAY,
  });

  assert.equal(result.state, "applied");
  assert.equal(result.lines[0].discountAmount, 200);
  assert.equal(result.lines[1].discountAmount, 0);
  assert.equal(result.lines[1].applied, false);
  assert.equal(result.lines[1].memberUnitPrice, 300);
});

test("minimum purchase met: member prices applied", () => {
  const result = computeMembershipBilling({
    membershipsEnabled: true,
    membership: {
      status: "ACTIVE",
      terms: [currentTerm(snapshot({ discountMode: "PERCENT_ALL", percentOff: 10, minPurchaseEnabled: true, minPurchaseAmount: 500 }))],
    },
    lines: [serviceLine("svc-1", 500)],
    todayDateStr: TODAY,
  });

  assert.equal(result.state, "applied");
  assert.equal(result.lines[0].memberUnitPrice, 450);
});

test("minimum purchase not met: no line gets a member price", () => {
  const result = computeMembershipBilling({
    membershipsEnabled: true,
    membership: {
      status: "ACTIVE",
      terms: [currentTerm(snapshot({ discountMode: "PERCENT_ALL", percentOff: 10, minPurchaseEnabled: true, minPurchaseAmount: 500 }))],
    },
    lines: [serviceLine("svc-1", 499)],
    todayDateStr: TODAY,
  });

  assert.equal(result.state, "minimum_not_met");
  assert.equal(result.minimumRequired, 500);
  assert.equal(result.lines[0].memberUnitPrice, 499);
  assert.equal(result.totalDiscount, 0);
});

test("expired membership: no benefit", () => {
  const result = computeMembershipBilling({
    membershipsEnabled: true,
    membership: {
      status: "ACTIVE",
      terms: [currentTerm(snapshot({ discountMode: "PERCENT_ALL", percentOff: 10 }), { startDate: "2024-01-01", expiryDate: "2024-12-31" })],
    },
    lines: [serviceLine("svc-1", 1000)],
    todayDateStr: TODAY,
  });

  assert.equal(result.state, "expired");
  assert.equal(result.lines[0].discountAmount, 0);
});

test("pending membership (future term): no benefit", () => {
  const result = computeMembershipBilling({
    membershipsEnabled: true,
    membership: {
      status: "ACTIVE",
      terms: [currentTerm(snapshot({ discountMode: "PERCENT_ALL", percentOff: 10 }), { startDate: "2025-07-01", expiryDate: "2026-06-30" })],
    },
    lines: [serviceLine("svc-1", 1000)],
    todayDateStr: TODAY,
  });

  assert.equal(result.state, "pending");
  assert.equal(result.lines[0].discountAmount, 0);
});

test("inactive membership: no benefit", () => {
  const result = computeMembershipBilling({
    membershipsEnabled: true,
    membership: {
      status: "INACTIVE",
      terms: [currentTerm(snapshot({ discountMode: "PERCENT_ALL", percentOff: 10 }))],
    },
    lines: [serviceLine("svc-1", 1000)],
    todayDateStr: TODAY,
  });

  assert.equal(result.state, "inactive");
  assert.equal(result.lines[0].discountAmount, 0);
});

test("ONE_TIME (lifetime) term with no expiry stays active indefinitely", () => {
  const result = computeMembershipBilling({
    membershipsEnabled: true,
    membership: {
      status: "ACTIVE",
      terms: [currentTerm(snapshot({ discountMode: "PERCENT_ALL", percentOff: 10 }), { startDate: "2020-01-01", expiryDate: null })],
    },
    lines: [serviceLine("svc-1", 1000)],
    todayDateStr: TODAY,
  });

  assert.equal(result.state, "applied");
  assert.equal(result.lines[0].memberUnitPrice, 900);
  assert.equal(result.term?.expiryDate, null);
});

test("memberships switch off: no change even with an otherwise-eligible membership", () => {
  const result = computeMembershipBilling({
    membershipsEnabled: false,
    membership: {
      status: "ACTIVE",
      terms: [currentTerm(snapshot({ discountMode: "PERCENT_ALL", percentOff: 50 }))],
    },
    lines: [serviceLine("svc-1", 1000)],
    todayDateStr: TODAY,
  });

  assert.equal(result.state, "none");
  assert.equal(result.lines[0].memberUnitPrice, 1000);
  assert.equal(result.term, null);
});

test("no-membership customer: no change", () => {
  const result = computeMembershipBilling({
    membershipsEnabled: true,
    membership: null,
    lines: [serviceLine("svc-1", 1000)],
    todayDateStr: TODAY,
  });

  assert.equal(result.state, "none");
  assert.equal(result.lines[0].memberUnitPrice, 1000);
  assert.equal(result.totalDiscount, 0);
});
