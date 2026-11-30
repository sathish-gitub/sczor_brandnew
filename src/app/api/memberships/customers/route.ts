import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";

import { authOptions } from "@/lib/auth";
import { getMembershipState } from "@/lib/membershipState";
import { getMembershipsEnabled } from "@/lib/membershipsServer";
import { prisma } from "@/lib/prisma";
import { toISTDateString } from "@/lib/time";

/**
 * Debounced customer search for the Sell Membership wizard's "find a
 * customer" step. Deliberately a dedicated endpoint (not a reuse of
 * `/api/customers/search`, which several other screens depend on) so each
 * match can also surface its most recent membership state.
 */
export async function GET(request: Request) {
  const session = await getServerSession(authOptions);
  const tenantId = session?.user.tenantId;

  if (!tenantId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const membershipsEnabled = await getMembershipsEnabled(tenantId);
  if (!membershipsEnabled) {
    return NextResponse.json({ error: "Memberships are turned off for this salon." }, { status: 403 });
  }

  const url = new URL(request.url);
  const search = url.searchParams.get("search")?.trim() ?? "";
  const customerId = url.searchParams.get("customerId")?.trim() ?? "";

  if (!customerId && search.length < 2) {
    return NextResponse.json({ items: [] });
  }

  try {
    const customers = await prisma.customer.findMany({
      where: customerId
        ? { tenantId, id: customerId }
        : {
            tenantId,
            OR: [
              { name: { contains: search, mode: "insensitive" } },
              { mobile: { contains: search } },
            ],
          },
      take: 20,
      orderBy: { name: "asc" },
      include: {
        loyaltyCard: { select: { tier: true } },
        memberships: {
          orderBy: { createdAt: "desc" },
          take: 1,
          select: {
            membershipCode: true,
            status: true,
            terms: { select: { startDate: true, expiryDate: true } },
          },
        },
      },
    });

    const items = customers.map((customer) => {
      const previous = customer.memberships[0];

      return {
        id: customer.id,
        name: customer.name,
        mobile: customer.mobile,
        email: customer.email,
        dateOfBirth: customer.dateOfBirth ? toISTDateString(customer.dateOfBirth) : null,
        loyaltyTier: customer.loyaltyCard?.tier ?? "BRONZE",
        previousMembership: previous
          ? {
              membershipCode: previous.membershipCode,
              effectiveState: getMembershipState(previous.status, previous.terms),
            }
          : null,
      };
    });

    return NextResponse.json({ items });
  } catch (error) {
    console.error("Failed to search customers for membership sale", error);
    return NextResponse.json({ error: "Unable to search customers." }, { status: 500 });
  }
}
