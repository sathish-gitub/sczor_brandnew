import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";

import { authOptions } from "@/lib/auth";
import { getMembershipsEnabled } from "@/lib/membershipsServer";
import { getMembershipState } from "@/lib/membershipState";
import { prisma } from "@/lib/prisma";
import { istMonthBounds, todayISTDateString } from "@/lib/time";

/**
 * Membership KPI cards shown at the top of `/memberships`: total sales,
 * active/expired counts, revenue, renewals and discounts given, all for the
 * current IST calendar month (or "today" where noted). Read-only; queries
 * run sequentially, never via `Promise.all`.
 */
export async function GET() {
  const session = await getServerSession(authOptions);
  const tenantId = session?.user.tenantId;

  if (!tenantId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const membershipsEnabled = await getMembershipsEnabled(tenantId);
  if (!membershipsEnabled) {
    return NextResponse.json({ error: "Memberships are turned off for this salon." }, { status: 403 });
  }

  const today = todayISTDateString();
  const { start: monthStart, end: monthEnd } = istMonthBounds(today);

  try {
    const monthTerms = await prisma.membershipTerm.findMany({
      where: { tenantId, createdAt: { gte: monthStart, lt: monthEnd } },
      select: { isRenewal: true, totalAmount: true, cgstAmount: true, sgstAmount: true },
    });

    const salesTermsThisMonth = monthTerms.filter((term) => !term.isRenewal);
    const renewalTermsThisMonth = monthTerms.filter((term) => term.isRenewal);

    const totalSalesCount = salesTermsThisMonth.length;
    const totalSalesAmount = salesTermsThisMonth.reduce((sum, term) => sum + Number(term.totalAmount), 0);

    const revenueTotal = monthTerms.reduce((sum, term) => sum + Number(term.totalAmount), 0);
    const revenueGst = monthTerms.reduce((sum, term) => sum + Number(term.cgstAmount) + Number(term.sgstAmount), 0);

    const renewalsThisMonth = renewalTermsThisMonth.length;

    const memberships = await prisma.membership.findMany({
      where: { tenantId },
      select: {
        status: true,
        terms: { select: { startDate: true, expiryDate: true } },
      },
    });

    let activeCount = 0;
    let expiredCount = 0;
    for (const membership of memberships) {
      const state = getMembershipState(membership.status, membership.terms, today);
      if (state === "ACTIVE") activeCount += 1;
      if (state === "EXPIRED") expiredCount += 1;
    }

    const discountAgg = await prisma.invoiceItem.aggregate({
      where: {
        membershipDiscount: { gt: 0 },
        invoice: {
          tenantId,
          invoiceDate: { gte: monthStart, lt: monthEnd },
          paymentStatus: { notIn: ["CANCELLED", "REFUNDED"] },
        },
      },
      _sum: { membershipDiscount: true },
    });

    const membershipDiscountsThisMonth = Number(discountAgg._sum.membershipDiscount ?? 0);

    return NextResponse.json({
      totalSales: { count: totalSalesCount, amount: totalSalesAmount, label: "This month" },
      activeMembers: { count: activeCount, label: "Today" },
      expiredMembers: { count: expiredCount, label: "Today" },
      revenue: { total: revenueTotal, gst: revenueGst, label: "This month" },
      renewals: { count: renewalsThisMonth, label: "This month" },
      discounts: { amount: membershipDiscountsThisMonth, label: "This month" },
    });
  } catch (error) {
    console.error("Failed to load membership KPIs", error);
    return NextResponse.json({ error: "Unable to load membership KPIs." }, { status: 500 });
  }
}
