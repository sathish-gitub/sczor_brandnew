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

/**
 * Membership History: one row per membership (customer-level), with filters
 * over the full term history (a date range matches if *any* term overlaps
 * it), plus an `export=true` mode that flattens every matching membership
 * into one row per term for PDF/Excel. Read-only and visible to every team
 * member (same as `/api/memberships`); queries run sequentially, not via
 * `Promise.all`.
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
  const statusFilter = url.searchParams.get("status")?.trim() ?? "";
  const planIdFilter = url.searchParams.get("planId")?.trim() ?? "";
  const fromDate = url.searchParams.get("from")?.trim() ?? "";
  const toDate = url.searchParams.get("to")?.trim() ?? "";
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
      serialized = serialized.filter((item) => item.terms.some((term) => term.planId === planIdFilter));
    }

    if (isValidStatus) {
      serialized = serialized.filter((item) => item.effectiveState === statusFilter);
    }

    if (fromDate || toDate) {
      serialized = serialized.filter((item) =>
        item.terms.some((term) => {
          const start = toISTDateString(term.startDate);
          const end = term.expiryDate ? toISTDateString(term.expiryDate) : null;

          if (fromDate && end && end < fromDate) {
            return false;
          }
          if (toDate && start > toDate) {
            return false;
          }
          return true;
        }),
      );
    }

    const summarized = serialized.map((item) => {
      const oldestTerm = item.terms[item.terms.length - 1] ?? null;
      const totalPaid = item.terms.reduce((sum, term) => sum + term.totalAmount, 0);

      return {
        id: item.id,
        membershipCode: item.membershipCode,
        mobile: item.mobile,
        status: item.status,
        effectiveState: item.effectiveState,
        customer: item.customer,
        latestTerm: item.latestTerm,
        terms: item.terms,
        termCount: item.terms.length,
        firstStartDate: oldestTerm?.startDate ?? null,
        totalPaid,
      };
    });

    const total = summarized.length;
    const start = (page - 1) * limit;
    const items = isExport ? summarized : summarized.slice(start, start + limit);

    if (isExport) {
      return NextResponse.json({ items });
    }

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
    console.error("Failed to load membership history", error);
    return NextResponse.json({ error: "Unable to load membership history." }, { status: 500 });
  }
}
