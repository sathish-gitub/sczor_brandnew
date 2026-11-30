import crypto from "node:crypto";

import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { z } from "zod";

import { authOptions } from "@/lib/auth";
import { checkWriteAccess } from "@/lib/enforceAccess";
import { computeMembershipBilling, type MembershipBillingLine } from "@/lib/membershipBilling";
import { getMembershipTermState } from "@/lib/membershipState";
import type { MembershipPlanSnapshot } from "@/lib/memberships";
import { prisma } from "@/lib/prisma";
import { calculateLoyaltyTier } from "@/lib/utils";
import { buildPublicInvoiceUrl } from "@/lib/whatsappMessages";
import { resolveNextInvoiceNumber } from "@/lib/invoiceNumberSequence";
import type { InvoiceNumberFormat } from "@/lib/invoiceNumbering";
import { INVOICE_NUMBER_FORMATS } from "@/lib/invoiceNumbering";

const itemSchema = z
  .object({
    type: z.enum(["SERVICE", "PRODUCT"]).default("SERVICE"),
    serviceId: z.string().cuid().optional(),
    productId: z.string().cuid().optional(),
    quantity: z.number().int().min(1).max(50),
    staffId: z.string().cuid().optional(),
  })
  .superRefine((data, ctx) => {
    if (data.type === "SERVICE" && !data.serviceId) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: "serviceId is required for SERVICE items." });
    }

    if (data.type === "PRODUCT" && !data.productId) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: "productId is required for PRODUCT items." });
    }
  });

const payloadSchema = z.object({
  customerId: z.string().cuid(),
  appointmentId: z.string().cuid().optional(),
  paymentMethod: z.enum(["CASH", "UPI", "CARD"]),
  items: z.array(itemSchema).min(1, "At least one item is required."),
  discountType: z.enum(["PERCENT", "FLAT"]).default("FLAT"),
  discountValue: z.number().min(0).default(0),
  useLoyaltyPoints: z.boolean().default(false),
  loyaltyPointsToRedeem: z.number().int().min(0).default(0),
});

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

function roundMoney(value: number) {
  return Math.round(value * 100) / 100;
}

function generatePublicToken() {
  return crypto.randomBytes(24).toString("base64url");
}

export async function POST(request: Request) {
  const session = await getServerSession(authOptions);

  if (!session?.user.tenantId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const access = await checkWriteAccess(session.user.tenantId);
  if (!access.allowed) {
    return NextResponse.json(
      { error: "SUBSCRIPTION_REQUIRED", message: access.reason },
      { status: 403 },
    );
  }

  try {
    const body = await request.json();
    const parsed = payloadSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid billing payload." }, { status: 400 });
    }

    const payload = parsed.data;

    const serviceItems = payload.items.filter((item) => item.type === "SERVICE");
    const productItems = payload.items.filter((item) => item.type === "PRODUCT");

    const [settings, customer, services, products, tenant] = await Promise.all([
      prisma.salonSettings.findUnique({
        where: {
          tenantId: session.user.tenantId,
        },
        select: {
          invoicePrefix: true,
          invoiceNumberFormat: true,
          invoiceStartNumber: true,
          gstEnabled: true,
          gstRate: true,
          silverThreshold: true,
          goldThreshold: true,
          platinumThreshold: true,
          membershipsEnabled: true,
        },
      }),
      prisma.customer.findFirst({
        where: {
          id: payload.customerId,
          tenantId: session.user.tenantId,
        },
        select: {
          id: true,
          name: true,
          mobile: true,
          loyaltyCard: {
            select: {
              id: true,
              totalPoints: true,
              pointsRedeemed: true,
              totalSpent: true,
            },
          },
        },
      }),
      prisma.service.findMany({
        where: {
          tenantId: session.user.tenantId,
          status: "ACTIVE",
          id: {
            in: serviceItems.map((item) => item.serviceId!),
          },
        },
        select: {
          id: true,
          name: true,
          price: true,
        },
      }),
      prisma.product.findMany({
        where: {
          tenantId: session.user.tenantId,
          status: "ACTIVE",
          id: {
            in: productItems.map((item) => item.productId!),
          },
        },
        select: {
          id: true,
          name: true,
          sellingPrice: true,
          currentStock: true,
        },
      }),
      prisma.tenant.findUnique({
        where: { id: session.user.tenantId },
        select: {
          name: true,
          phone: true,
          googleReviewUrl: true,
        },
      }),
    ]);

    if (!customer) {
      return NextResponse.json({ error: "Customer not found." }, { status: 404 });
    }

    // Narrowed locals so closures defined later (e.g. runInvoiceTransaction)
    // keep TypeScript's non-null narrowing without re-checking.
    const tenantId = session.user.tenantId;
    const verifiedCustomer = customer;

    const serviceMap = new Map(services.map((item) => [item.id, item]));

    // Several cart lines may share the same serviceId (duplicate service
    // lines), so this checks every requested line resolves to a real,
    // active service instead of comparing counts (which would reject valid
    // duplicates).
    if (serviceItems.some((item) => !serviceMap.has(item.serviceId!))) {
      return NextResponse.json({ error: "One or more services are unavailable." }, { status: 400 });
    }

    const productMap = new Map(products.map((item) => [item.id, item]));

    if (productMap.size !== new Set(productItems.map((item) => item.productId)).size) {
      return NextResponse.json({ error: "One or more products are unavailable." }, { status: 400 });
    }

    const noPriceProducts = productItems
      .map((item) => productMap.get(item.productId!)!)
      .filter((product) => product.sellingPrice === null);

    if (noPriceProducts.length > 0) {
      const names = [...new Set(noPriceProducts.map((product) => product.name))].join(", ");
      return NextResponse.json(
        { error: `${names} ${noPriceProducts.length > 1 ? "have" : "has"} no selling price set and cannot be sold.` },
        { status: 400 },
      );
    }

    const requestedStaffIds = [
      ...new Set(serviceItems.map((item) => item.staffId).filter((value): value is string => Boolean(value))),
    ];

    const validStaff = requestedStaffIds.length
      ? await prisma.staff.findMany({
          where: { tenantId: session.user.tenantId, id: { in: requestedStaffIds } },
          select: { id: true },
        })
      : [];

    const validStaffIds = new Set(validStaff.map((member) => member.id));

    if (requestedStaffIds.some((id) => !validStaffIds.has(id))) {
      return NextResponse.json({ error: "One or more staff members are invalid." }, { status: 400 });
    }

    const normalizedItems = payload.items.map((item) => {
      if (item.type === "PRODUCT") {
        const product = productMap.get(item.productId!)!;
        const unitPrice = Number(product.sellingPrice);
        const amount = roundMoney(unitPrice * item.quantity);

        return {
          type: "PRODUCT" as const,
          productId: item.productId!,
          serviceId: null,
          staffId: null,
          name: product.name,
          quantity: item.quantity,
          unitPrice,
          amount,
          normalUnitPrice: null as number | null,
          membershipDiscount: 0,
          membershipTermId: null as string | null,
          membershipPlanName: null as string | null,
        };
      }

      const service = serviceMap.get(item.serviceId!)!;
      const unitPrice = Number(service.price);
      const amount = roundMoney(unitPrice * item.quantity);

      return {
        type: "SERVICE" as const,
        serviceId: item.serviceId!,
        productId: null,
        staffId: item.staffId && validStaffIds.has(item.staffId) ? item.staffId : null,
        name: service.name,
        quantity: item.quantity,
        unitPrice,
        amount,
        normalUnitPrice: null as number | null,
        membershipDiscount: 0,
        membershipTermId: null as string | null,
        membershipPlanName: null as string | null,
      };
    });

    // Every service line - from an appointment or a walk-in sale - needs a
    // staff member before checkout. Product lines don't need one.
    const missingStaffItems = normalizedItems.filter((item) => item.type === "SERVICE" && !item.staffId);
    if (missingStaffItems.length > 0) {
      return NextResponse.json(
        {
          error: `Select a staff member for: ${missingStaffItems.map((item) => item.name).join(", ")}.`,
        },
        { status: 400 },
      );
    }

    const requestedProductQuantities = new Map<string, number>();
    for (const item of normalizedItems) {
      if (item.type === "PRODUCT") {
        requestedProductQuantities.set(item.productId, (requestedProductQuantities.get(item.productId) ?? 0) + item.quantity);
      }
    }

    for (const [productId, quantity] of requestedProductQuantities) {
      const product = productMap.get(productId)!;
      const availableStock = Number(product.currentStock);

      if (quantity > availableStock) {
        return NextResponse.json(
          { error: `Insufficient stock for ${product.name}: requested ${quantity}, available ${availableStock}.` },
          { status: 400 },
        );
      }
    }

    // Member pricing, applied before manual discount/loyalty/GST so they all
    // operate on the already-discounted amounts exactly like today. Never
    // trusts client-sent prices/discounts - everything here is recomputed
    // server-side from the customer's membership and its point-in-time plan
    // snapshot. When memberships are disabled or the customer has none, this
    // is a no-op and every line/total below is byte-identical to before.
    let invoiceMembershipId: string | null = null;
    let membershipSavings = 0;

    if (settings?.membershipsEnabled) {
      const membership = await prisma.membership.findFirst({
        where: { tenantId, customerId: verifiedCustomer.id },
        select: {
          id: true,
          status: true,
          terms: {
            select: { id: true, startDate: true, expiryDate: true, planName: true, planSnapshot: true },
          },
        },
      });

      if (membership) {
        const billingLines: MembershipBillingLine[] = normalizedItems.map((item, index) => ({
          key: String(index),
          type: item.type,
          id: (item.type === "SERVICE" ? item.serviceId : item.productId) as string,
          unitPrice: item.unitPrice,
          quantity: item.quantity,
        }));

        const billingResult = computeMembershipBilling({
          membershipsEnabled: true,
          membership: {
            status: membership.status,
            terms: membership.terms.map((term) => ({
              startDate: term.startDate,
              expiryDate: term.expiryDate,
              planName: term.planName,
              planSnapshot: term.planSnapshot as unknown as MembershipPlanSnapshot,
            })),
          },
          lines: billingLines,
        });

        if (billingResult.state === "applied") {
          const currentTerm = membership.terms.find((term) => getMembershipTermState(term) === "CURRENT");

          invoiceMembershipId = membership.id;
          membershipSavings = billingResult.totalDiscount;

          billingResult.lines.forEach((lineResult, index) => {
            if (!lineResult.applied) {
              return;
            }

            const item = normalizedItems[index];
            item.normalUnitPrice = item.unitPrice;
            item.membershipDiscount = lineResult.discountAmount;
            item.membershipTermId = currentTerm?.id ?? null;
            item.membershipPlanName = currentTerm?.planName ?? null;
            item.unitPrice = lineResult.memberUnitPrice;
            item.amount = lineResult.memberAmount;
          });
        }
      }
    }

    const subtotal = roundMoney(normalizedItems.reduce((sum, item) => sum + item.amount, 0));

    const maxManualDiscount = subtotal;
    const manualDiscount =
      payload.discountType === "PERCENT"
        ? roundMoney(clamp((subtotal * payload.discountValue) / 100, 0, maxManualDiscount))
        : roundMoney(clamp(payload.discountValue, 0, maxManualDiscount));

    const amountAfterManualDiscount = roundMoney(subtotal - manualDiscount);

    const availablePoints = customer.loyaltyCard?.totalPoints ?? 0;
    const requestedPoints = payload.useLoyaltyPoints ? payload.loyaltyPointsToRedeem : 0;
    const loyaltyDiscount = roundMoney(
      clamp(requestedPoints, 0, Math.min(availablePoints, Math.floor(amountAfterManualDiscount))),
    );

    const taxableAmount = roundMoney(Math.max(0, amountAfterManualDiscount - loyaltyDiscount));
    const gstEnabled = settings?.gstEnabled ?? true;
    const gstRate = Number(settings?.gstRate ?? 5);
    const taxAmount = gstEnabled ? roundMoney((taxableAmount * gstRate) / 100) : 0;
    const total = roundMoney(taxableAmount + taxAmount);

    const pointsEarned = Math.floor(total / 10);

    const invoicePrefix = settings?.invoicePrefix ?? "INV";
    const invoiceNumberFormat: InvoiceNumberFormat = INVOICE_NUMBER_FORMATS.includes(
      settings?.invoiceNumberFormat as InvoiceNumberFormat,
    )
      ? (settings!.invoiceNumberFormat as InvoiceNumberFormat)
      : "INV-YYYY-XXXX";
    const invoiceStartNumber = settings?.invoiceStartNumber ?? 1;
    // Captured once so the number generated below and the invoiceDate
    // stored on the row always agree on which IST year/period they fall in.
    const invoiceDate = new Date();

    const linkedAppointment = payload.appointmentId
      ? await prisma.appointment.findFirst({
          where: { id: payload.appointmentId, tenantId: session.user.tenantId, invoice: null },
          select: { id: true, appointmentDate: true, appointmentTime: true },
        })
      : null;

    const publicToken = generatePublicToken();

    async function runInvoiceTransaction() {
      return prisma.$transaction(async (tx) => {
        // Generated inside the same transaction as the invoice row, under a
        // per-tenant/prefix/format/period advisory lock, so two simultaneous
        // bills can never read the same "current max" and collide.
        const invoiceNumber = await resolveNextInvoiceNumber(
          tx,
          tenantId,
          invoicePrefix,
          invoiceNumberFormat,
          invoiceStartNumber,
          invoiceDate,
        );

        const invoice = await tx.invoice.create({
          data: {
            tenantId,
            customerId: verifiedCustomer.id,
            invoiceNumber,
            invoiceDate,
            publicToken,
            subtotal,
            taxRate: gstRate,
            taxAmount,
            discount: manualDiscount,
            total,
            paymentMethod: payload.paymentMethod,
            paymentStatus: "PAID",
            appointmentId: linkedAppointment?.id ?? null,
            // Mirror of the first service line's staff, for backward compatibility.
            staffId: normalizedItems.find((item) => item.type === "SERVICE")?.staffId ?? null,
            membershipId: invoiceMembershipId,
            membershipSavings: invoiceMembershipId ? membershipSavings : null,
            items: {
              create: normalizedItems.map((item) => ({
                name: item.name,
                price: item.unitPrice,
                quantity: item.quantity,
                amount: item.amount,
                serviceId: item.serviceId,
                productId: item.productId,
                staffId: item.staffId,
                normalUnitPrice: item.normalUnitPrice,
                membershipDiscount: item.membershipDiscount > 0 ? item.membershipDiscount : null,
                membershipTermId: item.membershipTermId,
                membershipPlanName: item.membershipPlanName,
              })),
            },
          },
          include: {
            items: true,
          },
        });

        for (const item of normalizedItems) {
          if (item.type !== "PRODUCT") {
            continue;
          }

          await tx.product.update({
            where: { id: item.productId },
            data: { currentStock: { decrement: item.quantity } },
          });

          await tx.stockMovement.create({
            data: {
              tenantId,
              productId: item.productId,
              type: "SALE_OUT",
              quantity: item.quantity,
              reference: invoice.invoiceNumber,
            },
          });
        }

        let totalPointsAfter = availablePoints;

        const card =
          verifiedCustomer.loyaltyCard ??
          (await tx.loyaltyCard.create({
            data: {
              tenantId,
              customerId: verifiedCustomer.id,
            },
          }));

        if (loyaltyDiscount > 0) {
          await tx.loyaltyTransaction.create({
            data: {
              loyaltyCardId: card.id,
              invoiceId: invoice.id,
              points: loyaltyDiscount,
              type: "REDEEMED",
              description: `Redeemed during invoice ${invoice.invoiceNumber}`,
            },
          });

          totalPointsAfter -= loyaltyDiscount;
        }

        if (pointsEarned > 0) {
          await tx.loyaltyTransaction.create({
            data: {
              loyaltyCardId: card.id,
              invoiceId: invoice.id,
              points: pointsEarned,
              type: "EARNED",
              description: `Earned from invoice ${invoice.invoiceNumber}`,
            },
          });

          totalPointsAfter += pointsEarned;
        }

        await tx.loyaltyCard.update({
          where: {
            id: card.id,
          },
          data: {
            totalPoints: totalPointsAfter,
            tier: calculateLoyaltyTier(totalPointsAfter, {
              silverThreshold: settings?.silverThreshold ?? 500,
              goldThreshold: settings?.goldThreshold ?? 2000,
              platinumThreshold: settings?.platinumThreshold ?? 5000,
            }),
            pointsRedeemed: {
              increment: loyaltyDiscount,
            },
            totalSpent: {
              increment: total,
            },
          },
        });

        return {
          invoice,
          loyaltyDiscount,
          pointsEarned,
          totalPointsAfter,
        };
      });
    }

    // Retried only on an invoiceNumber unique-constraint collision - the
    // advisory lock makes this extremely unlikely, but this keeps checkout
    // from failing outright on the rare races it doesn't cover (e.g. a
    // concurrent prefix/format change mid-flight).
    const MAX_INVOICE_NUMBER_ATTEMPTS = 3;
    let created: Awaited<ReturnType<typeof runInvoiceTransaction>> | undefined;

    for (let attempt = 1; attempt <= MAX_INVOICE_NUMBER_ATTEMPTS; attempt += 1) {
      try {
        created = await runInvoiceTransaction();
        break;
      } catch (error) {
        const prismaError = error as { code?: string; meta?: { target?: string[] } };
        const isInvoiceNumberCollision =
          prismaError.code === "P2002" && (prismaError.meta?.target ?? []).includes("invoiceNumber");

        if (!isInvoiceNumberCollision || attempt === MAX_INVOICE_NUMBER_ATTEMPTS) {
          throw error;
        }
      }
    }

    if (!created) {
      throw new Error("Unable to generate a unique invoice number.");
    }

    if (linkedAppointment) {
      await prisma.appointment.update({
        where: { id: linkedAppointment.id },
        data: { status: "BILLED" },
      });
    }

    return NextResponse.json({
      success: true,
      invoiceId: created.invoice.id,
      invoiceNumber: created.invoice.invoiceNumber,
      invoiceDate: created.invoice.invoiceDate.toISOString(),
      customerName: customer.name,
      customerMobile: customer.mobile,
      total: Number(created.invoice.total),
      subtotal: Number(created.invoice.subtotal),
      discount: Number(created.invoice.discount),
      loyaltyDiscount: created.loyaltyDiscount,
      gst: Number(created.invoice.taxAmount),
      membershipSavings: created.invoice.membershipSavings !== null ? Number(created.invoice.membershipSavings) : 0,
      pointsEarned: created.pointsEarned,
      totalPoints: created.totalPointsAfter,
      salonName: tenant?.name ?? "",
      salonPhone: tenant?.phone ?? "",
      googleReviewUrl: tenant?.googleReviewUrl ?? "",
      publicInvoiceUrl: buildPublicInvoiceUrl(publicToken),
      appointment: linkedAppointment
        ? {
            appointmentDate: linkedAppointment.appointmentDate.toISOString(),
            appointmentTime: linkedAppointment.appointmentTime,
          }
        : null,
    });
  } catch (error) {
    console.error("Failed to create invoice", error);
    return NextResponse.json({ error: "Unable to complete payment." }, { status: 500 });
  }
}
