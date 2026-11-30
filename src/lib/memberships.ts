/**
 * Shared constants and validation for Membership plans. Used by both the
 * plan form (client) and the `/api/memberships/plans` routes (server) so
 * the duration list, item-mode labels, and cross-field validation rules
 * (e.g. "at least one duration", "fixed price can't exceed the item's
 * normal price") stay in one place.
 */

import { z } from "zod";

import { MEMBERSHIP_CARD_THEME_KEYS } from "@/lib/membershipCardThemes";

export const MEMBERSHIP_DURATION_VALUES = [
  "THREE_MONTHS",
  "SIX_MONTHS",
  "ONE_YEAR",
  "TWO_YEARS",
  "ONE_TIME",
] as const;

export type MembershipDuration = (typeof MEMBERSHIP_DURATION_VALUES)[number];

export const MEMBERSHIP_DURATION_INFO: Record<MembershipDuration, { label: string; helpText?: string }> = {
  THREE_MONTHS: { label: "3 Months" },
  SIX_MONTHS: { label: "6 Months" },
  ONE_YEAR: { label: "1 Year" },
  TWO_YEARS: { label: "2 Years" },
  ONE_TIME: { label: "One Time", helpText: "Lifetime membership with no expiry." },
};

export const MEMBERSHIP_ITEM_MODE_VALUES = ["PERCENT", "AMOUNT_OFF", "FIXED_PRICE"] as const;

export type MembershipItemMode = (typeof MEMBERSHIP_ITEM_MODE_VALUES)[number];

export const MEMBERSHIP_ITEM_MODE_INFO: Record<MembershipItemMode, { label: string }> = {
  PERCENT: { label: "Percentage off" },
  AMOUNT_OFF: { label: "Rupees off" },
  FIXED_PRICE: { label: "Fixed member price" },
};

export const MEMBERSHIP_DISCOUNT_MODE_VALUES = ["PERCENT_ALL", "PER_ITEM"] as const;

export type MembershipDiscountMode = (typeof MEMBERSHIP_DISCOUNT_MODE_VALUES)[number];

export const MEMBERSHIP_PAYMENT_METHOD_VALUES = ["CASH", "CARD", "UPI"] as const;

export type MembershipPaymentMethod = (typeof MEMBERSHIP_PAYMENT_METHOD_VALUES)[number];

export const MEMBERSHIP_PAYMENT_METHOD_LABELS: Record<MembershipPaymentMethod, string> = {
  CASH: "Cash",
  CARD: "Card",
  UPI: "UPI",
};

/**
 * A plan's discount terms captured at the moment of sale/renewal onto
 * `MembershipTerm.planSnapshot`, so later edits to the plan never change
 * the terms a member already bought.
 */
export type MembershipPlanSnapshot = {
  discountMode: MembershipDiscountMode;
  percentOff: number | null;
  appliesToServices: boolean;
  appliesToProducts: boolean;
  allServices: boolean;
  allProducts: boolean;
  minPurchaseEnabled: boolean;
  minPurchaseAmount: number | null;
  items: Array<{
    serviceId: string | null;
    productId: string | null;
    itemMode: MembershipItemMode;
    value: number;
  }>;
};

/** Input for `POST /api/memberships/sell`: sell a new membership to a customer. */
export const sellMembershipInputSchema = z.object({
  customerId: z.string().trim().min(1, "Select a customer."),
  planId: z.string().trim().min(1, "Select a membership plan."),
  paymentMethod: z.enum(MEMBERSHIP_PAYMENT_METHOD_VALUES, { message: "Choose a payment method." }),
});

export type SellMembershipInput = z.infer<typeof sellMembershipInputSchema>;

/** Input for `POST /api/memberships/[id]/renew`. */
export const renewMembershipInputSchema = z.object({
  planId: z.string().trim().min(1, "Select a membership plan."),
  paymentMethod: z.enum(MEMBERSHIP_PAYMENT_METHOD_VALUES, { message: "Choose a payment method." }),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Choose a valid start date."),
});

export type RenewMembershipInput = z.infer<typeof renewMembershipInputSchema>;

/** Input for `PATCH /api/memberships/[id]/status`: Make Active / Make Inactive. */
export const membershipStatusChangeInputSchema = z.object({
  status: z.enum(["ACTIVE", "INACTIVE"], { message: "Status must be Active or Inactive." }),
  reason: z.string().trim().max(300, "Reason must be 300 characters or fewer.").optional().or(z.literal("")),
});

export type MembershipStatusChangeInput = z.infer<typeof membershipStatusChangeInputSchema>;

/** Input for `POST /api/memberships/customers`: inline "Add new customer" during the sell wizard. */
export const membershipNewCustomerInputSchema = z.object({
  mobile: z.string().trim().regex(/^\d{10}$/, "Mobile number must be exactly 10 digits."),
  name: z.string().trim().min(2, "Customer name is required."),
  email: z.string().trim().email("Invalid email.").optional().or(z.literal("")),
  dateOfBirth: z.string().optional().or(z.literal("")),
});

export type MembershipNewCustomerInput = z.infer<typeof membershipNewCustomerInputSchema>;

const planItemSchema = z.object({
  serviceId: z.string().optional(),
  productId: z.string().optional(),
  itemMode: z.enum(MEMBERSHIP_ITEM_MODE_VALUES),
  value: z.coerce.number(),
});

export const membershipPlanInputSchema = z
  .object({
    name: z.string().trim().min(1, "Plan name is required.").max(60, "Plan name must be 60 characters or fewer."),
    description: z.string().trim().max(300, "Description must be 300 characters or fewer.").optional().or(z.literal("")),
    isActive: z.boolean().default(true),
    duration: z.enum(MEMBERSHIP_DURATION_VALUES),
    price: z.coerce
      .number()
      .positive("Price must be greater than zero.")
      .refine((value) => Math.round(value * 100) === value * 100, {
        message: "Prices can have at most 2 decimal places.",
      }),
    appliesToServices: z.boolean(),
    appliesToProducts: z.boolean(),
    allServices: z.boolean(),
    allProducts: z.boolean(),
    selectedServiceIds: z.array(z.string()).default([]),
    selectedProductIds: z.array(z.string()).default([]),
    discountMode: z.enum(MEMBERSHIP_DISCOUNT_MODE_VALUES),
    percentOff: z.coerce.number().optional(),
    items: z.array(planItemSchema).default([]),
    minPurchaseEnabled: z.boolean().default(false),
    minPurchaseAmount: z.coerce.number().optional(),
    cardTheme: z.enum(MEMBERSHIP_CARD_THEME_KEYS),
  })
  .superRefine((data, ctx) => {

    if (!data.appliesToServices && !data.appliesToProducts) {
      ctx.addIssue({ code: "custom", message: "Select Services, Products, or both.", path: ["appliesToServices"] });
    }

    if (data.appliesToServices && !data.allServices && data.selectedServiceIds.length === 0) {
      ctx.addIssue({ code: "custom", message: "Select at least one service, or choose \"All services\".", path: ["selectedServiceIds"] });
    }

    if (data.appliesToProducts && !data.allProducts && data.selectedProductIds.length === 0) {
      ctx.addIssue({ code: "custom", message: "Select at least one product, or choose \"All products\".", path: ["selectedProductIds"] });
    }

    if (data.discountMode === "PERCENT_ALL") {
      if (data.percentOff === undefined || Number.isNaN(data.percentOff) || data.percentOff < 0.01 || data.percentOff > 100) {
        ctx.addIssue({ code: "custom", message: "Percentage must be between 0.01 and 100.", path: ["percentOff"] });
      }
    }

    if (data.discountMode === "PER_ITEM") {
      if (data.items.length === 0) {
        ctx.addIssue({ code: "custom", message: "Set a value for at least one item.", path: ["items"] });
      }

      data.items.forEach((item, index) => {
        if ((!item.serviceId && !item.productId) || (item.serviceId && item.productId)) {
          ctx.addIssue({ code: "custom", message: "Each item must reference exactly one service or product.", path: ["items", index] });
          return;
        }

        if (item.itemMode === "PERCENT" && (item.value < 0.01 || item.value > 100)) {
          ctx.addIssue({ code: "custom", message: "Percentage off must be between 0.01 and 100.", path: ["items", index, "value"] });
        }

        if ((item.itemMode === "AMOUNT_OFF" || item.itemMode === "FIXED_PRICE") && item.value <= 0) {
          ctx.addIssue({ code: "custom", message: "Value must be greater than zero.", path: ["items", index, "value"] });
        }
      });
    }

    if (data.minPurchaseEnabled) {
      if (data.minPurchaseAmount === undefined || Number.isNaN(data.minPurchaseAmount) || data.minPurchaseAmount <= 0) {
        ctx.addIssue({ code: "custom", message: "Minimum bill amount must be greater than zero.", path: ["minPurchaseAmount"] });
      }
    }
  });

export type MembershipPlanInput = z.infer<typeof membershipPlanInputSchema>;

/** One-line discount summary for the plans list, e.g. "10% off all services & products". */
export function summarizeMembershipPlanDiscount(plan: {
  discountMode: MembershipDiscountMode;
  percentOff: number | null;
  appliesToServices: boolean;
  appliesToProducts: boolean;
  allServices: boolean;
  allProducts: boolean;
  items: Array<unknown>;
}): string {
  const coverage = [
    plan.appliesToServices ? (plan.allServices ? "all services" : "selected services") : null,
    plan.appliesToProducts ? (plan.allProducts ? "all products" : "selected products") : null,
  ]
    .filter(Boolean)
    .join(" & ");

  if (plan.discountMode === "PERCENT_ALL") {
    return `${plan.percentOff ?? 0}% off ${coverage}`;
  }

  return `Per-item pricing on ${plan.items.length} item${plan.items.length === 1 ? "" : "s"}`;
}
