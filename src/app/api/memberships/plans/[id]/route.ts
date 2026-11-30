import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";

import { authOptions } from "@/lib/auth";
import { checkWriteAccess } from "@/lib/enforceAccess";
import { membershipPlanInputSchema } from "@/lib/memberships";
import {
  findDuplicatePlanName,
  getMembershipsEnabled,
  validateMembershipPlanItemPrices,
} from "@/lib/membershipsServer";
import { prisma } from "@/lib/prisma";

async function tenantIdOrNull() {
  const session = await getServerSession(authOptions);
  return session?.user.tenantId ?? null;
}

function serializePlan(plan: {
  percentOff: unknown;
  minPurchaseAmount: unknown;
  prices: Array<{ duration: string; price: unknown }>;
  items: Array<{ id: string; serviceId: string | null; productId: string | null; itemMode: string; value: unknown }>;
  [key: string]: unknown;
}) {
  return {
    ...plan,
    percentOff: plan.percentOff === null ? null : Number(plan.percentOff),
    minPurchaseAmount: plan.minPurchaseAmount === null ? null : Number(plan.minPurchaseAmount),
    prices: plan.prices.map((entry) => ({ duration: entry.duration, price: Number(entry.price) })),
    items: plan.items.map((item) => ({ ...item, value: Number(item.value) })),
  };
}

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const tenantId = await tenantIdOrNull();

  if (!tenantId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id } = await params;

  const plan = await prisma.membershipPlan.findFirst({
    where: { id, tenantId },
    include: { prices: true, items: true },
  });

  if (!plan) {
    return NextResponse.json({ error: "Membership plan not found." }, { status: 404 });
  }

  return NextResponse.json({ plan: serializePlan(plan) });
}

export async function PUT(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await getServerSession(authOptions);
  const tenantId = session?.user.tenantId;

  if (!tenantId || !session?.user.role) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  if (session.user.role !== "OWNER") {
    return NextResponse.json({ error: "Only the owner can manage membership plans." }, { status: 403 });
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
    const existing = await prisma.membershipPlan.findFirst({ where: { id, tenantId }, select: { id: true } });
    if (!existing) {
      return NextResponse.json({ error: "Membership plan not found." }, { status: 404 });
    }

    const parsed = membershipPlanInputSchema.safeParse(await request.json());

    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid plan data." }, { status: 400 });
    }

    const data = parsed.data;

    const duplicate = await findDuplicatePlanName(tenantId, data.name, id);
    if (duplicate) {
      return NextResponse.json({ error: "A plan with this name already exists." }, { status: 409 });
    }

    const priceError = await validateMembershipPlanItemPrices(tenantId, data.discountMode === "PER_ITEM" ? data.items : []);
    if (priceError) {
      return NextResponse.json({ error: priceError }, { status: 400 });
    }

    const plan = await prisma.$transaction(async (tx) => {
      await tx.membershipPlanPrice.deleteMany({ where: { planId: id } });
      await tx.membershipPlanItem.deleteMany({ where: { planId: id } });

      return tx.membershipPlan.update({
        where: { id },
        data: {
          name: data.name,
          description: data.description || null,
          isActive: data.isActive,
          discountMode: data.discountMode,
          percentOff: data.discountMode === "PERCENT_ALL" ? data.percentOff : null,
          appliesToServices: data.appliesToServices,
          appliesToProducts: data.appliesToProducts,
          allServices: data.appliesToServices ? data.allServices : false,
          allProducts: data.appliesToProducts ? data.allProducts : false,
          minPurchaseEnabled: data.minPurchaseEnabled,
          minPurchaseAmount: data.minPurchaseEnabled ? data.minPurchaseAmount : null,
          cardTheme: data.cardTheme,
          prices: { 
            create: [{ tenantId, duration: data.duration, price: data.price }]
          },
        },
        include: { prices: true, items: true },
      });
    });

    return NextResponse.json({ plan: serializePlan(plan) });
  } catch (error) {
    console.error("Failed to update membership plan", error);
    return NextResponse.json({ error: "Unable to update membership plan." }, { status: 500 });
  }
}

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await getServerSession(authOptions);
  const tenantId = session?.user.tenantId;

  if (!tenantId || !session?.user.role) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  if (session.user.role !== "OWNER") {
    return NextResponse.json({ error: "Only the owner can manage membership plans." }, { status: 403 });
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
    const body = await request.json().catch(() => null);

    if (typeof body?.isActive !== "boolean") {
      return NextResponse.json({ error: "isActive must be true or false." }, { status: 400 });
    }

    const updated = await prisma.membershipPlan.updateMany({
      where: { id, tenantId },
      data: { isActive: body.isActive },
    });

    if (updated.count === 0) {
      return NextResponse.json({ error: "Membership plan not found." }, { status: 404 });
    }

    const plan = await prisma.membershipPlan.findFirst({
      where: { id, tenantId },
      include: { prices: true, items: true },
    });

    return NextResponse.json({ plan: plan ? serializePlan(plan) : null });
  } catch (error) {
    console.error("Failed to toggle membership plan status", error);
    return NextResponse.json({ error: "Unable to update membership plan status." }, { status: 500 });
  }
}
