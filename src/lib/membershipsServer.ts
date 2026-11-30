/**
 * Server-only helpers for the membership plan AND membership sale/renewal
 * routes: reading the per-salon on/off switch, validating selected
 * service/product items against their current prices (a member price must
 * never be set above the item's normal price), building the point-in-time
 * plan snapshot stored on each `MembershipTerm`, and checking the "one
 * active membership per mobile" rule. Kept out of `src/lib/memberships.ts`
 * so that file stays importable from client components without pulling in
 * Prisma.
 */

import type { Prisma } from "@/generated/prisma/client";

import { prisma } from "@/lib/prisma";
import type { MembershipPlanInput, MembershipPlanSnapshot } from "@/lib/memberships";
import { getMembershipState } from "@/lib/membershipState";
import { todayISTDateString } from "@/lib/time";

/**
 * A business-rule failure raised inside a `prisma.$transaction` callback
 * (e.g. "This customer already has an active membership.") so the route
 * handler can map it back to the right HTTP status after the transaction
 * rolls back, instead of every transaction callback duplicating try/catch.
 */
export class MembershipBusinessError extends Error {
  status: number;

  constructor(message: string, status = 400) {
    super(message);
    this.name = "MembershipBusinessError";
    this.status = status;
  }
}

export async function getMembershipsEnabled(tenantId: string): Promise<boolean> {
  const settings = await prisma.salonSettings.findUnique({
    where: { tenantId },
    select: { membershipsEnabled: true },
  });

  return settings?.membershipsEnabled ?? false;
}

export async function findDuplicatePlanName(
  tenantId: string,
  name: string,
  excludePlanId?: string,
) {
  return prisma.membershipPlan.findFirst({
    where: {
      tenantId,
      name: { equals: name, mode: "insensitive" },
      ...(excludePlanId ? { id: { not: excludePlanId } } : {}),
    },
    select: { id: true },
  });
}

type PriceLookup = Map<string, number>;

async function loadItemPrices(
  tenantId: string,
  serviceIds: string[],
  productIds: string[],
): Promise<{ services: PriceLookup; products: PriceLookup }> {
  const [services, products] = await Promise.all([
    serviceIds.length > 0
      ? prisma.service.findMany({
          where: { tenantId, id: { in: serviceIds } },
          select: { id: true, price: true },
        })
      : Promise.resolve([]),
    productIds.length > 0
      ? prisma.product.findMany({
          where: { tenantId, id: { in: productIds } },
          select: { id: true, sellingPrice: true, costPrice: true },
        })
      : Promise.resolve([]),
  ]);

  return {
    services: new Map(services.map((service) => [service.id, Number(service.price)])),
    products: new Map(
      products.map((product) => [product.id, Number(product.sellingPrice ?? product.costPrice)]),
    ),
  };
}

/**
 * Validates that every `items[]` entry references a real, tenant-owned
 * service/product and that FIXED_PRICE/AMOUNT_OFF values never exceed the
 * item's normal price (a member price can't be above the normal price and
 * the resulting discount can't be negative). Returns an error message on
 * the first violation, or `null` when everything is valid.
 */
export async function validateMembershipPlanItemPrices(
  tenantId: string,
  items: MembershipPlanInput["items"],
): Promise<string | null> {
  const serviceIds = [...new Set(items.filter((item) => item.serviceId).map((item) => item.serviceId as string))];
  const productIds = [...new Set(items.filter((item) => item.productId).map((item) => item.productId as string))];

  const { services, products } = await loadItemPrices(tenantId, serviceIds, productIds);

  for (const item of items) {
    const price = item.serviceId ? services.get(item.serviceId) : item.productId ? products.get(item.productId) : undefined;

    if (price === undefined) {
      return "One of the selected services or products could not be found.";
    }

    if ((item.itemMode === "FIXED_PRICE" || item.itemMode === "AMOUNT_OFF") && item.value > price) {
      return "A member price or discount can never be more than the item's normal price.";
    }
  }

  return null;
}

/** Builds the nested-create payload for a plan's prices and items, shared by create and update. */
export function buildPlanNestedWrites(tenantId: string, data: MembershipPlanInput) {
  const prices: Prisma.MembershipPlanPriceCreateManyPlanInput[] = [{
    tenantId,
    duration: data.duration,
    price: data.price,
  }];

  let items: Prisma.MembershipPlanItemCreateManyPlanInput[] = [];

  if (data.discountMode === "PER_ITEM") {
    items = data.items.map((item) => ({
      tenantId,
      serviceId: item.serviceId ?? null,
      productId: item.productId ?? null,
      itemMode: item.itemMode,
      value: item.value,
    }));
  } else {
    // PERCENT_ALL: only persist coverage rows for categories that aren't "all" so the
    // specific selected items are recorded; value 0 marks coverage (not a real discount).
    if (data.appliesToServices && !data.allServices) {
      items.push(
        ...data.selectedServiceIds.map((serviceId) => ({
          tenantId,
          serviceId,
          productId: null,
          itemMode: "PERCENT" as const,
          value: 0,
        })),
      );
    }

    if (data.appliesToProducts && !data.allProducts) {
      items.push(
        ...data.selectedProductIds.map((productId) => ({
          tenantId,
          serviceId: null,
          productId,
          itemMode: "PERCENT" as const,
          value: 0,
        })),
      );
    }
  }

  return { prices, items };
}

/** Captures a plan's current discount terms onto a `MembershipTerm.planSnapshot` at sale/renewal time. */
export function buildMembershipPlanSnapshot(plan: {
  discountMode: string;
  percentOff: unknown;
  appliesToServices: boolean;
  appliesToProducts: boolean;
  allServices: boolean;
  allProducts: boolean;
  minPurchaseEnabled: boolean;
  minPurchaseAmount: unknown;
  items: Array<{ serviceId: string | null; productId: string | null; itemMode: string; value: unknown }>;
}): MembershipPlanSnapshot {
  return {
    discountMode: plan.discountMode as MembershipPlanSnapshot["discountMode"],
    percentOff: plan.percentOff === null || plan.percentOff === undefined ? null : Number(plan.percentOff),
    appliesToServices: plan.appliesToServices,
    appliesToProducts: plan.appliesToProducts,
    allServices: plan.allServices,
    allProducts: plan.allProducts,
    minPurchaseEnabled: plan.minPurchaseEnabled,
    minPurchaseAmount:
      plan.minPurchaseAmount === null || plan.minPurchaseAmount === undefined ? null : Number(plan.minPurchaseAmount),
    items: plan.items.map((item) => ({
      serviceId: item.serviceId,
      productId: item.productId,
      itemMode: item.itemMode as MembershipPlanSnapshot["items"][number]["itemMode"],
      value: Number(item.value),
    })),
  };
}

/**
 * Enforces "one ACTIVE membership per mobile number per tenant": returns the
 * blocking membership when `mobile` already has a Membership whose computed
 * effective state is ACTIVE or PENDING (a current or future, not-yet-expired
 * term) — inactive or fully expired memberships never block a new sale.
 * Caller must hold `lockMembershipMobile` first so two concurrent sales for
 * the same mobile can never both pass this check.
 */
export async function findActiveMembershipBlockingNewSale(
  tx: Prisma.TransactionClient,
  tenantId: string,
  mobile: string,
) {
  const memberships = await tx.membership.findMany({
    where: { tenantId, mobile },
    select: {
      id: true,
      status: true,
      terms: { select: { startDate: true, expiryDate: true } },
    },
  });

  const today = todayISTDateString();

  return (
    memberships.find((membership) => {
      const state = getMembershipState(membership.status, membership.terms, today);
      return state === "ACTIVE" || state === "PENDING";
    }) ?? null
  );
}

type SerializableMembershipTerm = {
  id: string;
  planId: string;
  planName: string;
  duration: string;
  startDate: Date;
  expiryDate: Date | null;
  basePrice: unknown;
  gstRate: unknown;
  cgstAmount: unknown;
  sgstAmount: unknown;
  totalAmount: unknown;
  paymentMethod: string;
  invoiceNumber: string;
  termNumber: number;
  isRenewal: boolean;
  createdAt: Date;
  /** The plan's *current* card theme (cosmetic only, not part of the financial snapshot). */
  plan?: { cardTheme: string } | null;
};

/** Normalizes one `MembershipTerm` row's Decimal fields into plain numbers for JSON responses. */
export function serializeMembershipTerm(term: SerializableMembershipTerm) {
  return {
    id: term.id,
    planId: term.planId,
    planName: term.planName,
    duration: term.duration,
    startDate: term.startDate,
    expiryDate: term.expiryDate,
    basePrice: Number(term.basePrice),
    gstRate: Number(term.gstRate),
    cgstAmount: Number(term.cgstAmount),
    sgstAmount: Number(term.sgstAmount),
    totalAmount: Number(term.totalAmount),
    paymentMethod: term.paymentMethod,
    invoiceNumber: term.invoiceNumber,
    termNumber: term.termNumber,
    isRenewal: term.isRenewal,
    createdAt: term.createdAt,
    cardTheme: term.plan?.cardTheme ?? null,
  };
}

type SerializableMembership = {
  id: string;
  customerId: string;
  mobile: string;
  membershipCode: string;
  status: "ACTIVE" | "INACTIVE";
  createdAt: Date;
  updatedAt: Date;
  customer?: { id: string; name: string; mobile: string; email: string | null } | null;
  terms: SerializableMembershipTerm[];
  statusLogs?: Array<{
    id: string;
    fromStatus: string;
    toStatus: string;
    reason: string | null;
    changedAt: Date;
    changedBy?: { name: string } | null;
  }>;
};

/**
 * Normalizes one `Membership` (with its terms and, if included, status log)
 * for JSON responses, computing `effectiveState` via `getMembershipState` so
 * every screen (sell result, list, detail) reads the exact same status
 * logic — nothing needs a background job to "expire" anything.
 */
export function serializeMembership(membership: SerializableMembership) {
  const sortedTerms = [...membership.terms].sort((a, b) => b.termNumber - a.termNumber);
  const latestTerm = sortedTerms[0] ?? null;
  const effectiveState = getMembershipState(membership.status, membership.terms);

  return {
    id: membership.id,
    customerId: membership.customerId,
    mobile: membership.mobile,
    membershipCode: membership.membershipCode,
    status: membership.status,
    effectiveState,
    customer: membership.customer ?? null,
    latestTerm: latestTerm ? serializeMembershipTerm(latestTerm) : null,
    terms: sortedTerms.map(serializeMembershipTerm),
    statusLogs: membership.statusLogs?.map((log) => ({
      id: log.id,
      fromStatus: log.fromStatus,
      toStatus: log.toStatus,
      reason: log.reason,
      changedAt: log.changedAt,
      changedByName: log.changedBy?.name ?? null,
    })),
    createdAt: membership.createdAt,
    updatedAt: membership.updatedAt,
  };
}
