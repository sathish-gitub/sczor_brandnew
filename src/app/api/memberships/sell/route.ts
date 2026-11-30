import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";

import { authOptions } from "@/lib/auth";
import { checkWriteAccess } from "@/lib/enforceAccess";
import { computeMembershipExpiry } from "@/lib/membershipDates";
import { sellMembershipInputSchema } from "@/lib/memberships";
import { lockMembershipMobile, resolveNextMembershipCode, resolveNextMembershipInvoiceNumber } from "@/lib/membershipNumbering";
import { calculateMembershipFee } from "@/lib/membershipPricing";
import {
  MembershipBusinessError,
  buildMembershipPlanSnapshot,
  findActiveMembershipBlockingNewSale,
  getMembershipsEnabled,
  serializeMembership,
} from "@/lib/membershipsServer";
import { prisma } from "@/lib/prisma";
import { startOfDayIST, todayISTDateString } from "@/lib/time";

/** Sells a brand-new membership to a customer: one Membership + its first MembershipTerm, in one transaction. */
export async function POST(request: Request) {
  const session = await getServerSession(authOptions);
  const tenantId = session?.user.tenantId;

  if (!tenantId || !session?.user.role) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  if (session.user.role !== "OWNER") {
    return NextResponse.json({ error: "Only the owner can sell memberships." }, { status: 403 });
  }

  const access = await checkWriteAccess(tenantId);
  if (!access.allowed) {
    return NextResponse.json({ error: "SUBSCRIPTION_REQUIRED", message: access.reason }, { status: 403 });
  }

  const membershipsEnabled = await getMembershipsEnabled(tenantId);
  if (!membershipsEnabled) {
    return NextResponse.json({ error: "Memberships are turned off for this salon." }, { status: 403 });
  }

  try {
    const parsed = sellMembershipInputSchema.safeParse(await request.json());

    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid membership sale data." },
        { status: 400 },
      );
    }

    const data = parsed.data;

    const customer = await prisma.customer.findFirst({
      where: { id: data.customerId, tenantId },
      select: { id: true, name: true, mobile: true, email: true },
    });

    if (!customer) {
      return NextResponse.json({ error: "Customer not found." }, { status: 404 });
    }

    const plan = await prisma.membershipPlan.findFirst({
      where: { id: data.planId, tenantId },
      include: { prices: true, items: true },
    });

    if (!plan) {
      return NextResponse.json({ error: "Membership plan not found." }, { status: 404 });
    }

    if (!plan.isActive) {
      return NextResponse.json({ error: "This plan is not active." }, { status: 400 });
    }

    const planPrice = plan.prices[0];
    if (!planPrice) {
      return NextResponse.json({ error: "This plan has no price configured." }, { status: 400 });
    }

    const startDate = startOfDayIST(todayISTDateString());
    const expiryDate = computeMembershipExpiry(startDate, planPrice.duration);
    const fee = calculateMembershipFee(Number(planPrice.price));
    const planSnapshot = buildMembershipPlanSnapshot(plan);

    const membership = await prisma.$transaction(async (tx) => {
      await lockMembershipMobile(tx, tenantId, customer.mobile);

      const blocking = await findActiveMembershipBlockingNewSale(tx, tenantId, customer.mobile);
      if (blocking) {
        throw new MembershipBusinessError("This customer already has an active membership.", 409);
      }

      const membershipCode = await resolveNextMembershipCode(tx, tenantId);
      const invoiceNumber = await resolveNextMembershipInvoiceNumber(tx, tenantId);

      return tx.membership.create({
        data: {
          tenantId,
          customerId: customer.id,
          mobile: customer.mobile,
          membershipCode,
          status: "ACTIVE",
          createdById: session.user.id,
          terms: {
            create: {
              tenantId,
              planId: plan.id,
              planName: plan.name,
              duration: planPrice.duration,
              startDate,
              expiryDate,
              basePrice: fee.basePrice,
              gstRate: fee.gstRate,
              cgstAmount: fee.cgstAmount,
              sgstAmount: fee.sgstAmount,
              totalAmount: fee.totalAmount,
              paymentMethod: data.paymentMethod,
              invoiceNumber,
              termNumber: 1,
              isRenewal: false,
              planSnapshot,
              createdById: session.user.id,
            },
          },
        },
        include: {
          customer: { select: { id: true, name: true, mobile: true, email: true } },
          terms: { include: { plan: { select: { cardTheme: true } } } },
        },
      });
    });

    return NextResponse.json({ membership: serializeMembership(membership) }, { status: 201 });
  } catch (error) {
    if (error instanceof MembershipBusinessError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }

    console.error("Failed to sell membership", error);
    return NextResponse.json({ error: "Unable to sell this membership." }, { status: 500 });
  }
}
