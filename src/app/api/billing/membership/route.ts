import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";

import { authOptions } from "@/lib/auth";
import { getMembershipsEnabled } from "@/lib/membershipsServer";
import { prisma } from "@/lib/prisma";

/**
 * Read-only eligibility inputs for the POS member-pricing preview. Returns
 * raw membership + term data (no pricing math here) so the client computes
 * the actual preview with the exact same `computeMembershipBilling` helper
 * the server uses at checkout - the server remains the source of truth.
 */
export async function GET(request: Request) {
  const session = await getServerSession(authOptions);

  if (!session?.user.tenantId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const tenantId = session.user.tenantId;
  const url = new URL(request.url);
  const customerId = url.searchParams.get("customerId")?.trim();

  if (!customerId) {
    return NextResponse.json({ error: "customerId is required." }, { status: 400 });
  }

  const membershipsEnabled = await getMembershipsEnabled(tenantId);

  if (!membershipsEnabled) {
    return NextResponse.json({ membershipsEnabled: false, membership: null });
  }

  const membership = await prisma.membership.findFirst({
    where: { tenantId, customerId },
    select: {
      status: true,
      terms: {
        select: { startDate: true, expiryDate: true, planName: true, planSnapshot: true },
      },
    },
  });

  return NextResponse.json({
    membershipsEnabled: true,
    membership: membership
      ? {
          status: membership.status,
          terms: membership.terms.map((term) => ({
            startDate: term.startDate.toISOString(),
            expiryDate: term.expiryDate ? term.expiryDate.toISOString() : null,
            planName: term.planName,
            planSnapshot: term.planSnapshot,
          })),
        }
      : null,
  });
}
