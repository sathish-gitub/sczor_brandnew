/**
 * Shared, pure helper for POS member pricing. Used by BOTH the server
 * (`/api/billing/invoice`, source of truth) and the POS page (client-side
 * preview only) so the two can never disagree. Consumes a `MembershipTerm`'s
 * `planSnapshot` directly (never the live plan) so later plan edits never
 * change a price a customer is actively shopping with mid-sale. No Prisma
 * import here — this file must stay importable from client components.
 */

import type { MembershipPlanSnapshot } from "@/lib/memberships";
import { getMembershipState, getMembershipTermState, type MembershipStateTermInput } from "@/lib/membershipState";
import { todayISTDateString } from "@/lib/time";

function roundMoney(value: number): number {
  return Math.round(value * 100) / 100;
}

export type MembershipBillingLineType = "SERVICE" | "PRODUCT";

/** One cart line, as given to the helper. `key` is caller-chosen (e.g. the cart index) so results can be matched back 1:1. */
export type MembershipBillingLine = {
  key: string;
  type: MembershipBillingLineType;
  id: string;
  unitPrice: number;
  quantity: number;
};

export type MembershipBillingLineResult = {
  key: string;
  type: MembershipBillingLineType;
  id: string;
  quantity: number;
  normalUnitPrice: number;
  memberUnitPrice: number;
  normalAmount: number;
  memberAmount: number;
  discountAmount: number;
  applied: boolean;
};

export type MembershipBillingState = "none" | "applied" | "inactive" | "pending" | "expired" | "minimum_not_met";

/** The term used for the eligibility calc (when applied) or just for display (badge/note) otherwise. */
export type MembershipBillingTermInfo = {
  planName: string;
  startDate: string | Date;
  expiryDate: string | Date | null;
};

export type MembershipBillingMembershipTerm = MembershipStateTermInput & {
  planName: string;
  planSnapshot: MembershipPlanSnapshot;
};

export type MembershipBillingInput = {
  membershipsEnabled: boolean;
  membership: {
    status: "ACTIVE" | "INACTIVE";
    terms: MembershipBillingMembershipTerm[];
  } | null;
  lines: MembershipBillingLine[];
  todayDateStr?: string;
};

export type MembershipBillingResult = {
  state: MembershipBillingState;
  /** The relevant term for display: the currently valid one when applied/minimum_not_met, otherwise the latest term (for an inactive/expired/pending note). `null` when there's no membership at all. */
  term: MembershipBillingTermInfo | null;
  minimumRequired: number | null;
  lines: MembershipBillingLineResult[];
  totalDiscount: number;
};

function unaffectedLine(line: MembershipBillingLine): MembershipBillingLineResult {
  const normalAmount = roundMoney(line.unitPrice * line.quantity);

  return {
    key: line.key,
    type: line.type,
    id: line.id,
    quantity: line.quantity,
    normalUnitPrice: line.unitPrice,
    memberUnitPrice: line.unitPrice,
    normalAmount,
    memberAmount: normalAmount,
    discountAmount: 0,
    applied: false,
  };
}

function pickLatestTerm<T extends MembershipStateTermInput>(terms: T[]): T | null {
  if (terms.length === 0) {
    return null;
  }

  return terms.reduce((latest, term) => {
    const latestStart = typeof latest.startDate === "string" ? latest.startDate : latest.startDate.toISOString();
    const termStart = typeof term.startDate === "string" ? term.startDate : term.startDate.toISOString();
    return termStart > latestStart ? term : latest;
  });
}

function isItemListed(snapshot: MembershipPlanSnapshot, type: MembershipBillingLineType, id: string): boolean {
  return snapshot.items.some((item) => (type === "SERVICE" ? item.serviceId === id : item.productId === id));
}

/**
 * A line is covered only if the plan applies to its type, AND the item is
 * covered: for PERCENT_ALL, "all services/products" covers everything of
 * that type automatically (or the item must be explicitly listed when it's
 * not "all"); for PER_ITEM, the item must always be explicitly listed
 * (listing is how the admin assigns it a value - "all" doesn't imply a value).
 */
function isLineCovered(snapshot: MembershipPlanSnapshot, type: MembershipBillingLineType, id: string): boolean {
  const appliesToType = type === "SERVICE" ? snapshot.appliesToServices : snapshot.appliesToProducts;
  if (!appliesToType) {
    return false;
  }

  if (snapshot.discountMode === "PERCENT_ALL") {
    const allFlag = type === "SERVICE" ? snapshot.allServices : snapshot.allProducts;
    return allFlag || isItemListed(snapshot, type, id);
  }

  return isItemListed(snapshot, type, id);
}

/**
 * Member unit price for one line, or `null` when not covered / no benefit
 * configured. Always clamped so the member price never exceeds the normal
 * price and the discount is never negative (plan prices can drift from an
 * item's current price after the item's own price later changes).
 */
function computeMemberUnitPrice(
  snapshot: MembershipPlanSnapshot,
  type: MembershipBillingLineType,
  id: string,
  normalUnitPrice: number,
): number | null {
  if (!isLineCovered(snapshot, type, id)) {
    return null;
  }

  let rawMemberPrice: number;

  if (snapshot.discountMode === "PERCENT_ALL") {
    const percent = snapshot.percentOff ?? 0;
    rawMemberPrice = normalUnitPrice * (1 - percent / 100);
  } else {
    const item = snapshot.items.find((entry) => (type === "SERVICE" ? entry.serviceId === id : entry.productId === id));

    if (!item) {
      return null;
    }

    if (item.itemMode === "PERCENT") {
      rawMemberPrice = normalUnitPrice * (1 - item.value / 100);
    } else if (item.itemMode === "AMOUNT_OFF") {
      rawMemberPrice = normalUnitPrice - item.value;
    } else {
      rawMemberPrice = item.value;
    }
  }

  return roundMoney(Math.min(Math.max(0, rawMemberPrice), normalUnitPrice));
}

function blockedResult(
  state: MembershipBillingState,
  term: MembershipBillingTermInfo | null,
  lines: MembershipBillingLine[],
): MembershipBillingResult {
  return {
    state,
    term,
    minimumRequired: null,
    lines: lines.map(unaffectedLine),
    totalDiscount: 0,
  };
}

/**
 * Computes per-line member pricing and an overall eligibility state for a
 * cart, given the customer's membership (with its terms' point-in-time plan
 * snapshots). Pure and side-effect free: safe to call identically on the
 * server (source of truth, using server-loaded prices) and the client
 * (preview only, for display).
 */
export function computeMembershipBilling(input: MembershipBillingInput): MembershipBillingResult {
  if (!input.membershipsEnabled || !input.membership || input.membership.terms.length === 0) {
    return { state: "none", term: null, minimumRequired: null, lines: input.lines.map(unaffectedLine), totalDiscount: 0 };
  }

  const { membership } = input;
  const today = input.todayDateStr ?? todayISTDateString();
  const overallState = getMembershipState(membership.status, membership.terms, today);
  const latestTerm = pickLatestTerm(membership.terms);
  const latestTermInfo: MembershipBillingTermInfo | null = latestTerm
    ? { planName: latestTerm.planName, startDate: latestTerm.startDate, expiryDate: latestTerm.expiryDate }
    : null;

  if (overallState === "INACTIVE") {
    return blockedResult("inactive", latestTermInfo, input.lines);
  }

  if (overallState === "EXPIRED") {
    return blockedResult("expired", latestTermInfo, input.lines);
  }

  if (overallState === "PENDING") {
    return blockedResult("pending", latestTermInfo, input.lines);
  }

  // ACTIVE: find the term that's valid today (there must be exactly one, by construction).
  const currentTerm = membership.terms.find((term) => getMembershipTermState(term, today) === "CURRENT");

  if (!currentTerm) {
    // Defensive fallback; getMembershipState already said ACTIVE so this shouldn't happen.
    return blockedResult("expired", latestTermInfo, input.lines);
  }

  const currentTermInfo: MembershipBillingTermInfo = {
    planName: currentTerm.planName,
    startDate: currentTerm.startDate,
    expiryDate: currentTerm.expiryDate,
  };

  const snapshot = currentTerm.planSnapshot;
  const normalSubtotal = roundMoney(input.lines.reduce((sum, line) => sum + line.unitPrice * line.quantity, 0));

  if (snapshot.minPurchaseEnabled && normalSubtotal < (snapshot.minPurchaseAmount ?? 0)) {
    return {
      state: "minimum_not_met",
      term: currentTermInfo,
      minimumRequired: snapshot.minPurchaseAmount ?? 0,
      lines: input.lines.map(unaffectedLine),
      totalDiscount: 0,
    };
  }

  const lines = input.lines.map((line): MembershipBillingLineResult => {
    const normalAmount = roundMoney(line.unitPrice * line.quantity);
    const memberUnitPrice = computeMemberUnitPrice(snapshot, line.type, line.id, line.unitPrice);

    if (memberUnitPrice === null) {
      return { ...unaffectedLine(line), normalAmount };
    }

    const memberAmount = roundMoney(memberUnitPrice * line.quantity);
    const discountAmount = roundMoney(normalAmount - memberAmount);

    return {
      key: line.key,
      type: line.type,
      id: line.id,
      quantity: line.quantity,
      normalUnitPrice: line.unitPrice,
      memberUnitPrice,
      normalAmount,
      memberAmount,
      discountAmount,
      applied: discountAmount > 0,
    };
  });

  const totalDiscount = roundMoney(lines.reduce((sum, line) => sum + line.discountAmount, 0));

  return {
    state: "applied",
    term: currentTermInfo,
    minimumRequired: null,
    lines,
    totalDiscount,
  };
}
