import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";

import { authOptions } from "@/lib/auth";
import { checkWriteAccess } from "@/lib/enforceAccess";
import { computeMembershipExpiry } from "@/lib/membershipDates";
import { renewMembershipInputSchema } from "@/lib/memberships";
import { lockMembershipMobile, resolveNextMembershipInvoiceNumber } from "@/lib/membershipNumbering";
import { calculateMembershipFee } from "@/lib/membershipPricing";
import {
  MembershipBusinessError,
  buildMembershipPlanSnapshot,
  getMembershipsEnabled,
  serializeMembership,
} from "@/lib/membershipsServer";
import { prisma } from "@/lib/prisma";
import { startOfDayIST, todayISTDateString, toISTDateString } from "@/lib/time";

/**
 * Owner-only renewal: adds a new `MembershipTerm` to an existing
 * `Membership` (never a new Membership row). Early renewal is allowed — the
 * new term simply queues behind the currently running one. Reactivates the
 * membership if it was Inactive.
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await getServerSession(authOptions);
  const tenantId = session?.user.tenantId;

  if (!tenantId || !session?.user.role) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  if (session.user.role !== "OWNER") {
    return NextResponse.json({ error: "Only the owner can renew memberships." }, { status: 403 });
  }

  const access = await checkWriteAccess(tenantId);
  if (!access.allowed) {
    return NextResponse.json({ error: "SUBSCRIPTION_REQUIRED", message: access.reason }, { status: 403 });
  }

  const membershipsEnabled = await getMembershipsEnabled(tenantId);
  if (!membershipsEnabled) {
    return NextResponse.json({ error: "Memberships are turned off for this salon." }, { status: 403 });
  }

  const { id } = await params;

  try {
    const membership = await prisma.membership.findFirst({
      where: { id, tenantId },
      select: { id: true, mobile: true, status: true },
    });

    if (!membership) {
      return NextResponse.json({ error: "Membership not found." }, { status: 404 });
    }

    const parsed = renewMembershipInputSchema.safeParse(await request.json());

    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid renewal data." },
        { status: 400 },
      );
    }

    const data = parsed.data;

    const todayStr = todayISTDateString();
    if (data.startDate < todayStr) {
      return NextResponse.json({ error: "The renewal start date cannot be in the past." }, { status: 400 });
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

    const startDate = startOfDayIST(data.startDate);
    const expiryDate = computeMembershipExpiry(startDate, planPrice.duration);
    const fee = calculateMembershipFee(Number(planPrice.price));
    const planSnapshot = buildMembershipPlanSnapshot(plan);

    const updated = await prisma.$transaction(async (tx) => {
      await lockMembershipMobile(tx, tenantId, membership.mobile);

      const latestTerm = await tx.membershipTerm.findFirst({
        where: { membershipId: id },
        orderBy: { termNumber: "desc" },
        select: { termNumber: true, duration: true, expiryDate: true },
      });

      if (!latestTerm) {
        throw new MembershipBusinessError("This membership has no terms to renew.", 404);
      }

      if (latestTerm.duration === "ONE_TIME") {
        throw new MembershipBusinessError("A lifetime membership cannot be renewed.");
      }

      if (latestTerm.expiryDate && data.startDate <= toISTDateString(latestTerm.expiryDate)) {
        throw new MembershipBusinessError("The new term must start after the current term ends.");
      }

      const invoiceNumber = await resolveNextMembershipInvoiceNumber(tx, tenantId);

      await tx.membershipTerm.create({
        data: {
          tenantId,
          membershipId: id,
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
          termNumber: latestTerm.termNumber + 1,
          isRenewal: true,
          planSnapshot,
          createdById: session.user.id,
        },
      });

      if (membership.status === "INACTIVE") {
        await tx.membershipStatusLog.create({
          data: {
            tenantId,
            membershipId: id,
            fromStatus: "INACTIVE",
            toStatus: "ACTIVE",
            reason: "Reactivated via renewal",
            changedById: session.user.id,
          },
        });
      }

      return tx.membership.update({
        where: { id },
        data: membership.status === "INACTIVE" ? { status: "ACTIVE" } : {},
        include: {
          customer: { select: { id: true, name: true, mobile: true, email: true } },
          terms: { include: { plan: { select: { cardTheme: true } } } },
        },
      });
    });

    return NextResponse.json({ membership: serializeMembership(updated) });
  } catch (error) {
    if (error instanceof MembershipBusinessError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }

    console.error("Failed to renew membership", error);
    return NextResponse.json({ error: "Unable to renew this membership." }, { status: 500 });
  }
}
