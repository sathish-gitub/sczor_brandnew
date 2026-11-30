import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";

import { authOptions } from "@/lib/auth";
import { checkWriteAccess } from "@/lib/enforceAccess";
import { membershipStatusChangeInputSchema } from "@/lib/memberships";
import { getMembershipState } from "@/lib/membershipState";
import { MembershipBusinessError, getMembershipsEnabled, serializeMembership } from "@/lib/membershipsServer";
import { prisma } from "@/lib/prisma";

/**
 * Owner-only "Make Active" / "Make Inactive" action. Every change writes a
 * `MembershipStatusLog` row (the current admin status is `fromStatus`);
 * nothing is ever deleted, and there is no cancellation or refund here.
 */
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await getServerSession(authOptions);
  const tenantId = session?.user.tenantId;

  if (!tenantId || !session?.user.role) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  if (session.user.role !== "OWNER") {
    return NextResponse.json({ error: "Only the owner can change membership status." }, { status: 403 });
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
    const parsed = membershipStatusChangeInputSchema.safeParse(await request.json());

    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid status change." },
        { status: 400 },
      );
    }

    const data = parsed.data;

    const membership = await prisma.$transaction(async (tx) => {
      const existing = await tx.membership.findFirst({
        where: { id, tenantId },
        include: { terms: { select: { startDate: true, expiryDate: true } } },
      });

      if (!existing) {
        throw new MembershipBusinessError("Membership not found.", 404);
      }

      if (existing.status === data.status) {
        throw new MembershipBusinessError(
          data.status === "ACTIVE" ? "This membership is already active." : "This membership is already inactive.",
        );
      }

      if (data.status === "ACTIVE") {
        const underlyingState = getMembershipState("ACTIVE", existing.terms);
        if (underlyingState === "EXPIRED") {
          throw new MembershipBusinessError("This membership's current term has expired. Renew it to reactivate.");
        }
      }

      await tx.membershipStatusLog.create({
        data: {
          tenantId,
          membershipId: id,
          fromStatus: existing.status,
          toStatus: data.status,
          reason: data.reason || null,
          changedById: session.user.id,
        },
      });

      return tx.membership.update({
        where: { id },
        data: { status: data.status },
        include: {
          customer: { select: { id: true, name: true, mobile: true, email: true } },
          terms: true,
        },
      });
    });

    return NextResponse.json({ membership: serializeMembership(membership) });
  } catch (error) {
    if (error instanceof MembershipBusinessError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }

    console.error("Failed to change membership status", error);
    return NextResponse.json({ error: "Unable to change membership status." }, { status: 500 });
  }
}
