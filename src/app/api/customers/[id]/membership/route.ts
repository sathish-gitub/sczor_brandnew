import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";

import { authOptions } from "@/lib/auth";
import { getMembershipsEnabled, serializeMembership } from "@/lib/membershipsServer";
import { prisma } from "@/lib/prisma";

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
 * Read-only lookup for the Customer Profile's Membership tab. The
 * membership "follows the customer" (looked up by `customerId`, not the
 * membership's stored `mobile` snapshot), so this keeps working even after
 * a customer's mobile number is edited on the Customers page.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await getServerSession(authOptions);
  const tenantId = session?.user.tenantId;

  if (!tenantId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const membershipsEnabled = await getMembershipsEnabled(tenantId);
  if (!membershipsEnabled) {
    return NextResponse.json({ error: "Memberships are turned off for this salon." }, { status: 403 });
  }

  const { id } = await params;

  const customer = await prisma.customer.findFirst({ where: { id, tenantId }, select: { id: true } });
  if (!customer) {
    return NextResponse.json({ error: "Customer not found." }, { status: 404 });
  }

  const membership = await prisma.membership.findFirst({
    where: { customerId: id, tenantId },
    include: {
      customer: { select: { id: true, name: true, mobile: true, email: true } },
      terms: { select: TERM_SELECT, orderBy: { termNumber: "desc" } },
      statusLogs: {
        include: { changedBy: { select: { name: true } } },
        orderBy: { changedAt: "desc" },
      },
    },
  });

  return NextResponse.json({ membership: membership ? serializeMembership(membership) : null });
}
