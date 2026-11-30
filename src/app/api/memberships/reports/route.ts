import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";

import { authOptions } from "@/lib/auth";
import { getMembershipsEnabled } from "@/lib/membershipsServer";
import { getMembershipState, getMembershipTermState } from "@/lib/membershipState";
import { prisma } from "@/lib/prisma";
import { diffISTCalendarDays, istRangeBounds, toISTDateString, todayISTDateString } from "@/lib/time";

const REPORT_TYPES = ["sales", "active", "expired", "renewals", "revenue", "discounts", "retention"] as const;
type ReportType = (typeof REPORT_TYPES)[number];

const PAGE_SIZE = 25;
const EXPORT_CAP = 50000;

function isReportType(value: string): value is ReportType {
  return (REPORT_TYPES as readonly string[]).includes(value);
}

function parseDateParam(value: string | null): string | null {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return null;
  }
  return value;
}

/** First day of the current IST calendar month, as a "YYYY-MM-DD" string. */
function defaultFromDate(): string {
  const today = todayISTDateString();
  return `${today.slice(0, 7)}-01`;
}

function addDaysBack(dateStr: string, days: number): string {
  const date = new Date(`${dateStr}T00:00:00+05:30`);
  date.setUTCDate(date.getUTCDate() - days);
  return date.toISOString().slice(0, 10);
}

function matchesSearch(search: string, values: Array<string | null | undefined>): boolean {
  if (!search) {
    return true;
  }
  const needle = search.toLowerCase();
  return values.some((value) => (value ?? "").toLowerCase().includes(needle));
}

type RowsResult = {
  rows: Array<Record<string, unknown>>;
  summary: Record<string, unknown>;
};

/** Sales: new (non-renewal) terms sold in the date range. */
async function buildSalesReport(
  tenantId: string,
  from: string,
  to: string,
  planId: string,
  search: string,
): Promise<RowsResult> {
  const { start, end } = istRangeBounds(from, to);

  const terms = await prisma.membershipTerm.findMany({
    where: {
      tenantId,
      isRenewal: false,
      createdAt: { gte: start, lt: end },
      planId: planId || undefined,
    },
    include: {
      membership: { include: { customer: { select: { name: true, mobile: true } } } },
    },
    orderBy: { createdAt: "desc" },
  });

  const rows = terms
    .filter((term) =>
      matchesSearch(search, [term.membership.membershipCode, term.membership.mobile, term.membership.customer?.name]),
    )
    .map((term) => ({
      date: term.createdAt,
      membershipCode: term.membership.membershipCode,
      customerName: term.membership.customer?.name ?? "",
      mobile: term.membership.mobile,
      planName: term.planName,
      duration: term.duration,
      basePrice: Number(term.basePrice),
      gstAmount: Number(term.cgstAmount) + Number(term.sgstAmount),
      totalAmount: Number(term.totalAmount),
      paymentMethod: term.paymentMethod,
      invoiceNumber: term.invoiceNumber,
    }));

  const summary = {
    count: rows.length,
    baseTotal: rows.reduce((sum, row) => sum + row.basePrice, 0),
    gstTotal: rows.reduce((sum, row) => sum + row.gstAmount, 0),
    grandTotal: rows.reduce((sum, row) => sum + row.totalAmount, 0),
  };

  return { rows, summary };
}

/** Active: memberships whose effective state is Active today. Date range ignored (plan filter still applies). */
async function buildActiveReport(tenantId: string, planId: string, search: string): Promise<RowsResult> {
  const memberships = await prisma.membership.findMany({
    where: {
      tenantId,
      terms: planId ? { some: { planId } } : undefined,
    },
    include: {
      customer: { select: { name: true, mobile: true } },
      terms: {
        select: { planName: true, duration: true, startDate: true, expiryDate: true, totalAmount: true },
      },
    },
  });

  const today = todayISTDateString();

  const rows = memberships
    .filter((membership) => matchesSearch(search, [membership.membershipCode, membership.mobile, membership.customer?.name]))
    .filter((membership) => getMembershipState(membership.status, membership.terms, today) === "ACTIVE")
    .map((membership) => {
      const currentTerm = membership.terms.find((term) => getMembershipTermState(term, today) === "CURRENT") ?? null;
      const expiryDate = currentTerm?.expiryDate ? toISTDateString(currentTerm.expiryDate) : null;

      return {
        membershipCode: membership.membershipCode,
        customerName: membership.customer?.name ?? "",
        mobile: membership.mobile,
        planName: currentTerm?.planName ?? "",
        startDate: currentTerm ? toISTDateString(currentTerm.startDate) : null,
        expiryDate,
        daysLeft: expiryDate ? diffISTCalendarDays(today, expiryDate) : null,
        totalPaid: membership.terms.reduce((sum, term) => sum + Number(term.totalAmount), 0),
      };
    });

  return { rows, summary: { activeCount: rows.length } };
}

/** Expired: memberships whose effective state is Expired, further narrowed to those expiring within the range. */
async function buildExpiredReport(
  tenantId: string,
  from: string,
  to: string,
  planId: string,
  search: string,
): Promise<RowsResult> {
  const memberships = await prisma.membership.findMany({
    where: {
      tenantId,
      terms: planId ? { some: { planId } } : undefined,
    },
    include: {
      customer: { select: { name: true, mobile: true } },
      terms: {
        select: { planName: true, expiryDate: true, startDate: true, totalAmount: true },
      },
    },
  });

  const today = todayISTDateString();

  const rows = memberships
    .filter((membership) => matchesSearch(search, [membership.membershipCode, membership.mobile, membership.customer?.name]))
    .filter((membership) => getMembershipState(membership.status, membership.terms, today) === "EXPIRED")
    .map((membership) => {
      const sortedTerms = [...membership.terms].sort((a, b) => b.startDate.getTime() - a.startDate.getTime());
      const latestTerm = sortedTerms[0] ?? null;
      const expiredOn = latestTerm?.expiryDate ? toISTDateString(latestTerm.expiryDate) : null;

      return {
        membershipCode: membership.membershipCode,
        customerName: membership.customer?.name ?? "",
        mobile: membership.mobile,
        planName: latestTerm?.planName ?? "",
        expiredOn,
        termCount: membership.terms.length,
        totalPaid: membership.terms.reduce((sum, term) => sum + Number(term.totalAmount), 0),
      };
    })
    .filter((row) => (from && to && row.expiredOn ? row.expiredOn >= from && row.expiredOn <= to : true));

  return { rows, summary: { count: rows.length } };
}

/** Renewals: renewal terms created in the date range, with the gap vs the previous term's expiry. */
async function buildRenewalsReport(
  tenantId: string,
  from: string,
  to: string,
  planId: string,
  search: string,
): Promise<RowsResult> {
  const { start, end } = istRangeBounds(from, to);

  const terms = await prisma.membershipTerm.findMany({
    where: {
      tenantId,
      isRenewal: true,
      createdAt: { gte: start, lt: end },
      planId: planId || undefined,
    },
    include: {
      membership: {
        include: {
          customer: { select: { name: true, mobile: true } },
          terms: { select: { termNumber: true, expiryDate: true } },
        },
      },
    },
    orderBy: { createdAt: "desc" },
  });

  const rows = terms
    .filter((term) =>
      matchesSearch(search, [term.membership.membershipCode, term.membership.mobile, term.membership.customer?.name]),
    )
    .map((term) => {
      const previousTerm = term.membership.terms.find((candidate) => candidate.termNumber === term.termNumber - 1) ?? null;
      const gapDays =
        previousTerm?.expiryDate != null
          ? diffISTCalendarDays(toISTDateString(previousTerm.expiryDate), toISTDateString(term.startDate))
          : null;

      return {
        date: term.createdAt,
        membershipCode: term.membership.membershipCode,
        customerName: term.membership.customer?.name ?? "",
        planName: term.planName,
        termNumber: term.termNumber,
        newFrom: term.startDate,
        newTo: term.expiryDate,
        totalAmount: Number(term.totalAmount),
        gapDays,
      };
    });

  const summary = {
    renewalCount: rows.length,
    total: rows.reduce((sum, row) => sum + row.totalAmount, 0),
    earlyRenewalsCount: rows.filter((row) => row.gapDays !== null && row.gapDays < 0).length,
  };

  return { rows, summary };
}

/** Revenue: membership-fee revenue only, grouped by month and plan, in the date range. */
async function buildRevenueReport(tenantId: string, from: string, to: string, planId: string): Promise<RowsResult> {
  const { start, end } = istRangeBounds(from, to);

  const terms = await prisma.membershipTerm.findMany({
    where: {
      tenantId,
      createdAt: { gte: start, lt: end },
      planId: planId || undefined,
    },
    select: {
      createdAt: true,
      planName: true,
      basePrice: true,
      cgstAmount: true,
      sgstAmount: true,
      totalAmount: true,
      isRenewal: true,
    },
  });

  const groups = new Map<
    string,
    { month: string; planName: string; base: number; gst: number; total: number; count: number; newCount: number; renewalCount: number }
  >();

  for (const term of terms) {
    const month = toISTDateString(term.createdAt).slice(0, 7);
    const key = `${month}::${term.planName}`;
    const existing = groups.get(key) ?? {
      month,
      planName: term.planName,
      base: 0,
      gst: 0,
      total: 0,
      count: 0,
      newCount: 0,
      renewalCount: 0,
    };

    existing.base += Number(term.basePrice);
    existing.gst += Number(term.cgstAmount) + Number(term.sgstAmount);
    existing.total += Number(term.totalAmount);
    existing.count += 1;
    if (term.isRenewal) {
      existing.renewalCount += 1;
    } else {
      existing.newCount += 1;
    }

    groups.set(key, existing);
  }

  const rows = [...groups.values()].sort((a, b) => (a.month === b.month ? a.planName.localeCompare(b.planName) : b.month.localeCompare(a.month)));

  const summary = {
    baseTotal: rows.reduce((sum, row) => sum + row.base, 0),
    gstTotal: rows.reduce((sum, row) => sum + row.gst, 0),
    grandTotal: rows.reduce((sum, row) => sum + row.total, 0),
  };

  return { rows, summary };
}

/** Discounts: invoice lines with a membership discount applied, in the date range (excluding cancelled/refunded invoices). */
async function buildDiscountsReport(
  tenantId: string,
  from: string,
  to: string,
  planId: string,
  search: string,
): Promise<RowsResult> {
  const { start, end } = istRangeBounds(from, to);

  let planName: string | null = null;
  if (planId) {
    const plan = await prisma.membershipPlan.findFirst({ where: { tenantId, id: planId }, select: { name: true } });
    planName = plan?.name ?? null;
    if (!planName) {
      return { rows: [], summary: { totalDiscount: 0, invoiceCount: 0, averagePerInvoice: 0, byPlan: [] } };
    }
  }

  const items = await prisma.invoiceItem.findMany({
    where: {
      membershipDiscount: { gt: 0 },
      invoice: {
        tenantId,
        invoiceDate: { gte: start, lt: end },
        paymentStatus: { notIn: ["CANCELLED", "REFUNDED"] },
      },
      ...(planName ? { membershipPlanName: planName } : {}),
    },
    include: {
      invoice: {
        select: {
          id: true,
          invoiceNumber: true,
          invoiceDate: true,
          membershipId: true,
          customer: { select: { name: true } },
        },
      },
    },
    orderBy: { invoice: { invoiceDate: "desc" } },
  });

  const membershipIds = [...new Set(items.map((item) => item.invoice.membershipId).filter((id): id is string => Boolean(id)))];
  const memberships =
    membershipIds.length > 0
      ? await prisma.membership.findMany({ where: { tenantId, id: { in: membershipIds } }, select: { id: true, membershipCode: true } })
      : [];
  const membershipCodeById = new Map(memberships.map((membership) => [membership.id, membership.membershipCode]));

  const rows = items
    .filter((item) =>
      matchesSearch(search, [
        item.invoice.invoiceNumber,
        item.invoice.customer?.name,
        item.invoice.membershipId ? membershipCodeById.get(item.invoice.membershipId) : null,
      ]),
    )
    .map((item) => ({
      invoiceDate: item.invoice.invoiceDate,
      invoiceNumber: item.invoice.invoiceNumber,
      customerName: item.invoice.customer?.name ?? "",
      membershipCode: item.invoice.membershipId ? membershipCodeById.get(item.invoice.membershipId) ?? "" : "",
      planName: item.membershipPlanName ?? "",
      itemName: item.name,
      normalPrice: Number(item.normalUnitPrice ?? 0) * item.quantity,
      memberPrice: Number(item.amount),
      discount: Number(item.membershipDiscount ?? 0),
      invoiceId: item.invoice.id,
    }));

  const byPlanMap = new Map<string, number>();
  for (const row of rows) {
    byPlanMap.set(row.planName, (byPlanMap.get(row.planName) ?? 0) + row.discount);
  }

  const invoiceCount = new Set(rows.map((row) => row.invoiceId)).size;
  const totalDiscount = rows.reduce((sum, row) => sum + row.discount, 0);

  const summary = {
    totalDiscount,
    invoiceCount,
    averagePerInvoice: invoiceCount > 0 ? totalDiscount / invoiceCount : 0,
    byPlan: [...byPlanMap.entries()].map(([name, total]) => ({ planName: name, total })),
  };

  return { rows, summary };
}

/** Retention: one row per membership with at least one term, visit activity based on the customer's invoice history. */
async function buildRetentionReport(tenantId: string, planId: string, search: string): Promise<RowsResult> {
  const memberships = await prisma.membership.findMany({
    where: {
      tenantId,
      terms: planId ? { some: { planId } } : { some: {} },
    },
    include: {
      customer: { select: { id: true, name: true, mobile: true } },
      terms: { select: { startDate: true, expiryDate: true, totalAmount: true, isRenewal: true } },
    },
  });

  const filtered = memberships.filter((membership) =>
    matchesSearch(search, [membership.membershipCode, membership.mobile, membership.customer?.name]),
  );

  const customerIds = [...new Set(filtered.map((membership) => membership.customerId))];
  const invoices =
    customerIds.length > 0
      ? await prisma.invoice.findMany({
          where: { tenantId, customerId: { in: customerIds }, paymentStatus: { notIn: ["CANCELLED", "REFUNDED"] } },
          select: { customerId: true, invoiceDate: true },
        })
      : [];

  const invoicesByCustomer = new Map<string, Date[]>();
  for (const invoice of invoices) {
    const list = invoicesByCustomer.get(invoice.customerId) ?? [];
    list.push(invoice.invoiceDate);
    invoicesByCustomer.set(invoice.customerId, list);
  }

  const today = todayISTDateString();
  const ninetyDaysAgo = addDaysBack(today, 90);

  const rows = filtered.map((membership) => {
    const sortedTerms = [...membership.terms].sort((a, b) => a.startDate.getTime() - b.startDate.getTime());
    const firstTerm = sortedTerms[0] ?? null;
    const firstStart = firstTerm ? toISTDateString(firstTerm.startDate) : null;
    const customerInvoiceDates = invoicesByCustomer.get(membership.customerId) ?? [];
    const lastVisit =
      customerInvoiceDates.length > 0
        ? toISTDateString(new Date(Math.max(...customerInvoiceDates.map((date) => date.getTime()))))
        : null;
    const visitsSinceFirstStart = firstStart
      ? customerInvoiceDates.filter((date) => toISTDateString(date) >= firstStart).length
      : customerInvoiceDates.length;
    const renewals = membership.terms.filter((term) => term.isRenewal).length;
    const firstTermEnded = firstTerm ? getMembershipTermState(firstTerm, today) === "ENDED" : false;

    return {
      membershipCode: membership.membershipCode,
      customerName: membership.customer?.name ?? "",
      mobile: membership.mobile,
      firstStart,
      termCount: membership.terms.length,
      renewals,
      totalPaid: membership.terms.reduce((sum, term) => sum + Number(term.totalAmount), 0),
      lastVisit,
      visitsSinceFirstStart,
      firstTermEnded,
      hasVisitLast90Days: lastVisit !== null && lastVisit >= ninetyDaysAgo,
    };
  });

  const eligibleForRenewalRate = rows.filter((row) => row.firstTermEnded).length;
  const withRenewal = rows.filter((row) => row.renewals > 0).length;

  const summary = {
    renewalRate: eligibleForRenewalRate > 0 ? withRenewal / eligibleForRenewalRate : 0,
    membersWithRecentVisit: rows.filter((row) => row.hasVisitLast90Days).length,
  };

  return { rows, summary };
}

/**
 * Membership Reports: one API serving all seven read-only report tabs
 * (Sales, Active, Expired, Renewals, Revenue, Discounts, Retention). Works
 * in expired-subscription mode (read-only); queries run sequentially, never
 * via `Promise.all`, so this never adds extra DB pressure under load.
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
  const typeParam = url.searchParams.get("type") ?? "";

  if (!isReportType(typeParam)) {
    return NextResponse.json({ error: "Unknown report type." }, { status: 400 });
  }

  const planId = url.searchParams.get("plan")?.trim() ?? "";
  const search = url.searchParams.get("search")?.trim() ?? "";
  const isExport = url.searchParams.get("export") === "true";
  const page = isExport ? 1 : Math.max(Number(url.searchParams.get("page") ?? "1"), 1);

  const from = parseDateParam(url.searchParams.get("from")) ?? defaultFromDate();
  const to = parseDateParam(url.searchParams.get("to")) ?? todayISTDateString();

  if (to < from) {
    return NextResponse.json({ error: "The 'To' date cannot be before the 'From' date." }, { status: 400 });
  }

  try {
    let result: RowsResult;

    switch (typeParam) {
      case "sales":
        result = await buildSalesReport(tenantId, from, to, planId, search);
        break;
      case "active":
        result = await buildActiveReport(tenantId, planId, search);
        break;
      case "expired":
        result = await buildExpiredReport(tenantId, from, to, planId, search);
        break;
      case "renewals":
        result = await buildRenewalsReport(tenantId, from, to, planId, search);
        break;
      case "revenue":
        result = await buildRevenueReport(tenantId, from, to, planId);
        break;
      case "discounts":
        result = await buildDiscountsReport(tenantId, from, to, planId, search);
        break;
      case "retention":
        result = await buildRetentionReport(tenantId, planId, search);
        break;
    }

    const total = result.rows.length;

    if (total > EXPORT_CAP && isExport) {
      return NextResponse.json(
        {
          error: `This export has ${total.toLocaleString("en-IN")} rows, which is over the ${EXPORT_CAP.toLocaleString(
            "en-IN",
          )} row limit. Narrow your filters and try again.`,
        },
        { status: 400 },
      );
    }

    const rows = isExport ? result.rows : result.rows.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

    return NextResponse.json({
      rows,
      summary: result.summary,
      pagination: {
        page,
        limit: PAGE_SIZE,
        total,
        totalPages: Math.max(1, Math.ceil(total / PAGE_SIZE)),
      },
    });
  } catch (error) {
    console.error("Failed to build membership report", error);
    return NextResponse.json({ error: "Unable to load this report." }, { status: 500 });
  }
}
