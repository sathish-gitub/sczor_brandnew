import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";

import { authOptions } from "@/lib/auth";
import { getMembershipsEnabled, serializeMembership } from "@/lib/membershipsServer";
import { prisma } from "@/lib/prisma";
import { MEMBERSHIP_EFFECTIVE_STATE_VALUES } from "@/lib/membershipState";
import { toISTDateString } from "@/lib/time";

const TERM_SELECT = {
  id: true,
  planId: true,
  planName: true,
  duration: true,
  startDate: true,
  expiryDate: true,
  basePrice: true,
  gstRate: true,
  cgstAmount: true,
  sgstAmount: true,
  totalAmount: true,
  paymentMethod: true,
  invoiceNumber: true,
  termNumber: true,
  isRenewal: true,
  createdAt: true,
  plan: { select: { cardTheme: true } },
} as const;

/** Memberships list: search + filters (status, plan, expiry range) applied over the computed effective state, with pagination and a matching `export=true` mode for PDF/Excel downloads. */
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
  const statusFilter = url.searchParams.get("status")?.trim() ?? "";
  const planIdFilter = url.searchParams.get("planId")?.trim() ?? "";
  const expiryFrom = url.searchParams.get("expiryFrom")?.trim() ?? "";
  const expiryTo = url.searchParams.get("expiryTo")?.trim() ?? "";
  const isExport = url.searchParams.get("export") === "true";
  const page = isExport ? 1 : Math.max(Number(url.searchParams.get("page") ?? "1"), 1);
  const limit = isExport ? 10000 : 25;

  const isValidStatus = (MEMBERSHIP_EFFECTIVE_STATE_VALUES as readonly string[]).includes(statusFilter);

  try {
    const memberships = await prisma.membership.findMany({
      where: {
        tenantId,
        OR: search
          ? [
              { membershipCode: { contains: search, mode: "insensitive" } },
              { mobile: { contains: search } },
              { customer: { name: { contains: search, mode: "insensitive" } } },
            ]
          : undefined,
      },
      include: {
        customer: { select: { id: true, name: true, mobile: true, email: true } },
        terms: { select: TERM_SELECT },
      },
      orderBy: { createdAt: "desc" },
    });

    let serialized = memberships.map(serializeMembership);

    if (planIdFilter) {
      serialized = serialized.filter((item) => item.latestTerm?.planId === planIdFilter);
    }

    if (isValidStatus) {
      serialized = serialized.filter((item) => item.effectiveState === statusFilter);
    }

    if (expiryFrom || expiryTo) {
      serialized = serialized.filter((item) => {
        const expiryDate = item.latestTerm?.expiryDate;
        if (!expiryDate) {
          return false;
        }

        const expiryStr = toISTDateString(expiryDate);
        if (expiryFrom && expiryStr < expiryFrom) {
          return false;
        }
        if (expiryTo && expiryStr > expiryTo) {
          return false;
        }
        return true;
      });
    }

    const total = serialized.length;
    const start = (page - 1) * limit;
    const items = isExport ? serialized : serialized.slice(start, start + limit);

    return NextResponse.json({
      items,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
    });
  } catch (error) {
    console.error("Failed to list memberships", error);
    return NextResponse.json({ error: "Unable to load memberships." }, { status: 500 });
  }
}
