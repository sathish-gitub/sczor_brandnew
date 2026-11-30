"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useSession } from "next-auth/react";
import { useEffect, useMemo, useState } from "react";

import { MembershipCardPreview } from "@/components/memberships/MembershipCardPreview";
import { MembershipResultScreen } from "@/components/memberships/MembershipResultScreen";
import { EmptyState } from "@/components/ui/EmptyState";
import { PageHeader } from "@/components/ui/PageHeader";
import { useToast } from "@/components/ui/Toast";
import { getMembershipCardTheme } from "@/lib/membershipCardThemes";
import {
  MEMBERSHIP_DURATION_INFO,
  MEMBERSHIP_PAYMENT_METHOD_LABELS,
  MEMBERSHIP_PAYMENT_METHOD_VALUES,
  summarizeMembershipPlanDiscount,
  type MembershipDiscountMode,
  type MembershipDuration,
  type MembershipPaymentMethod,
} from "@/lib/memberships";
import { calculateMembershipFee } from "@/lib/membershipPricing";
import { addDaysToDateString, formatISTDateDDMMYYYY, toISTDateString, todayISTDateString } from "@/lib/time";

type PlanOption = {
  id: string;
  name: string;
  isActive: boolean;
  discountMode: MembershipDiscountMode;
  percentOff: number | null;
  appliesToServices: boolean;
  appliesToProducts: boolean;
  allServices: boolean;
  allProducts: boolean;
  cardTheme: string;
  prices: Array<{ duration: MembershipDuration; price: number }>;
  items: Array<{ id: string }>;
};

type MembershipSummary = {
  id: string;
  membershipCode: string;
  mobile: string;
  customer: { id: string; name: string; mobile: string; email: string | null } | null;
  latestTerm: { duration: MembershipDuration; expiryDate: string | null; planName: string } | null;
};

type RenewedTerm = {
  planName: string;
  duration: MembershipDuration;
  basePrice: number;
  cgstAmount: number;
  sgstAmount: number;
  totalAmount: number;
  paymentMethod: MembershipPaymentMethod;
  invoiceNumber: string;
  startDate: string;
  expiryDate: string | null;
};

type Step = "plan" | "summary";

/** Owner-only renewal wizard: pick a start date and plan, review GST + payment, confirm, then the shared result screen. */
export default function RenewMembershipPage() {
  const { id } = useParams<{ id: string }>();
  const { data: session } = useSession();
  const { showToast } = useToast();
  const isOwner = session?.user?.role === "OWNER";

  const [membership, setMembership] = useState<MembershipSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [step, setStep] = useState<Step>("plan");

  const [plans, setPlans] = useState<PlanOption[]>([]);
  const [plansLoading, setPlansLoading] = useState(true);
  const [selectedPlan, setSelectedPlan] = useState<PlanOption | null>(null);
  const [startDate, setStartDate] = useState("");
  const [paymentMethod, setPaymentMethod] = useState<MembershipPaymentMethod>("CASH");
  const [submitting, setSubmitting] = useState(false);
  const [renewedTerm, setRenewedTerm] = useState<RenewedTerm | null>(null);

  useEffect(() => {
    if (!isOwner) {
      return;
    }

    let active = true;

    async function load() {
      setLoading(true);
      const response = await fetch(`/api/memberships/${id}`, { cache: "no-store" });
      const payload = (await response.json().catch(() => null)) as { membership?: MembershipSummary; error?: string } | null;

      if (!active) return;

      if (!response.ok) {
        showToast({ variant: "error", title: "Unable to load membership", message: payload?.error });
        setLoading(false);
        return;
      }

      const data = payload?.membership ?? null;
      setMembership(data);

      const today = todayISTDateString();
      const expiry = data?.latestTerm?.expiryDate ? toISTDateString(new Date(data.latestTerm.expiryDate)) : null;
      const dayAfterExpiry = expiry ? addDaysToDateString(expiry, 1) : today;
      setStartDate(dayAfterExpiry < today ? today : dayAfterExpiry);

      setLoading(false);
    }

    load();

    return () => {
      active = false;
    };
  }, [id, isOwner, showToast]);

  useEffect(() => {
    if (!isOwner) return;

    let active = true;

    async function loadPlans() {
      setPlansLoading(true);
      const response = await fetch("/api/memberships/plans", { cache: "no-store" });
      const payload = (await response.json().catch(() => null)) as { items?: PlanOption[]; error?: string } | null;

      if (!active) return;

      if (!response.ok) {
        showToast({ variant: "error", title: "Unable to load plans", message: payload?.error });
        setPlansLoading(false);
        return;
      }

      setPlans((payload?.items ?? []).filter((plan) => plan.isActive));
      setPlansLoading(false);
    }

    loadPlans();

    return () => {
      active = false;
    };
  }, [isOwner, showToast]);

  const feePreview = useMemo(
    () => (selectedPlan?.prices[0] ? calculateMembershipFee(selectedPlan.prices[0].price) : null),
    [selectedPlan],
  );

  if (!isOwner) {
    return <EmptyState title="Only the owner can renew memberships" description="Ask the salon owner to renew this membership." />;
  }

  if (loading) {
    return <div className="h-64 animate-pulse rounded-xl border border-[var(--border)] bg-white" />;
  }

  if (!membership) {
    return <EmptyState title="Membership not found" description="It may have been removed or you don't have access." />;
  }

  if (membership.latestTerm?.duration === "ONE_TIME") {
    return <EmptyState title="This is a lifetime membership" description="Lifetime memberships never expire and cannot be renewed." />;
  }

  const today = todayISTDateString();
  const minStartDate = membership.latestTerm?.expiryDate
    ? (() => {
        const dayAfterExpiry = addDaysToDateString(toISTDateString(new Date(membership.latestTerm!.expiryDate!)), 1);
        return dayAfterExpiry < today ? today : dayAfterExpiry;
      })()
    : today;

  async function handleConfirm() {
    if (!selectedPlan || !startDate || submitting) {
      return;
    }

    setSubmitting(true);

    const response = await fetch(`/api/memberships/${id}/renew`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ planId: selectedPlan.id, paymentMethod, startDate }),
    });

    const payload = (await response.json().catch(() => null)) as {
      membership?: { latestTerm: RenewedTerm };
      error?: string;
    } | null;

    if (!response.ok) {
      showToast({ variant: "error", title: "Unable to renew membership", message: payload?.error });
      setSubmitting(false);
      return;
    }

    if (payload?.membership) {
      setRenewedTerm(payload.membership.latestTerm);
    }
    setSubmitting(false);
  }

  if (renewedTerm) {
    return (
      <div className="space-y-4">
        <PageHeader
          title="Renew Membership"
          breadcrumb={[
            { label: "Dashboard", href: "/dashboard" },
            { label: "Memberships", href: "/memberships" },
            { label: membership.membershipCode, href: `/memberships/${membership.id}` },
            { label: "Renew" },
          ]}
        />
        <MembershipResultScreen
          title="Membership renewed!"
          membershipCode={membership.membershipCode}
          cardTheme={selectedPlan?.cardTheme ?? "GOLD"}
          customer={{ name: membership.customer?.name ?? "", mobile: membership.mobile }}
          term={renewedTerm}
        />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title="Renew Membership"
        breadcrumb={[
          { label: "Dashboard", href: "/dashboard" },
          { label: "Memberships", href: "/memberships" },
          { label: membership.membershipCode, href: `/memberships/${membership.id}` },
          { label: "Renew" },
        ]}
      />

      <div className="rounded-xl border border-[var(--border)] bg-white p-4 text-sm">
        <p className="text-xs font-semibold uppercase text-[var(--muted)]">Customer</p>
        <p className="font-semibold text-[var(--foreground)]">{membership.customer?.name ?? "—"}</p>
        <p className="text-[var(--muted)]">+91 {membership.mobile}</p>
        <p className="mt-2 text-xs text-[var(--muted)]">
          Current term: {membership.latestTerm?.planName} ({membership.latestTerm ? MEMBERSHIP_DURATION_INFO[membership.latestTerm.duration].label : "—"}), expires{" "}
          {membership.latestTerm?.expiryDate ? formatISTDateDDMMYYYY(membership.latestTerm.expiryDate) : "—"}
        </p>
      </div>

      {step === "plan" ? (
        <div className="space-y-4 rounded-xl border border-[var(--border)] bg-white p-4">
          <div>
            <label htmlFor="renew-start-date" className="mb-1 block text-xs font-semibold uppercase text-[var(--muted)]">
              Renewal Start Date
            </label>
            <input
              id="renew-start-date"
              type="date"
              value={startDate}
              min={minStartDate}
              onChange={(event) => setStartDate(event.target.value)}
              className="h-10 rounded-lg border border-[var(--border)] px-3 text-sm"
            />
            <p className="mt-1 text-xs text-[var(--muted)]">
              Early renewal queues behind the current term; it cannot start before {minStartDate}.
            </p>
          </div>

          {plansLoading ? (
            <div className="h-40 animate-pulse rounded-xl bg-slate-100" />
          ) : plans.length === 0 ? (
            <EmptyState title="No active membership plans" description="Create an active plan first." />
          ) : (
            <div className="grid gap-3 md:grid-cols-2">
              {plans.map((plan) => {
                const theme = getMembershipCardTheme(plan.cardTheme);
                const price = plan.prices[0];
                return (
                  <button
                    key={plan.id}
                    type="button"
                    onClick={() => setSelectedPlan(plan)}
                    className={`overflow-hidden rounded-xl border text-left ${
                      selectedPlan?.id === plan.id ? "border-[var(--primary)] ring-2 ring-[var(--primary)]" : "border-[var(--border)]"
                    }`}
                  >
                    <div className={`p-3 ${theme.textClassName}`} style={{ background: theme.gradient }}>
                      <p className="text-sm font-bold">{plan.name}</p>
                    </div>
                    <div className="space-y-1 p-3 text-sm">
                      {price ? (
                        <p className="font-semibold text-[var(--foreground)]">
                          {MEMBERSHIP_DURATION_INFO[price.duration].label}: ₹{price.price}
                        </p>
                      ) : null}
                      <p className="text-xs text-[var(--muted)]">{summarizeMembershipPlanDiscount(plan)}</p>
                    </div>
                  </button>
                );
              })}
            </div>
          )}

          <div className="flex justify-between">
            <Link
              href={`/memberships/${membership.id}`}
              className="inline-flex h-10 items-center justify-center rounded-xl border border-[var(--border)] px-5 text-sm font-semibold text-slate-700"
            >
              Cancel
            </Link>
            <button
              type="button"
              onClick={() => setStep("summary")}
              disabled={!selectedPlan || !startDate}
              className="inline-flex h-10 items-center justify-center rounded-xl bg-[var(--primary)] px-5 text-sm font-semibold text-white disabled:opacity-50"
            >
              Next: Review
            </button>
          </div>
        </div>
      ) : null}

      {step === "summary" && selectedPlan && feePreview ? (
        <div className="space-y-4 rounded-xl border border-[var(--border)] bg-white p-4">
          <p className="text-sm font-semibold text-amber-700">Please check the plan and dates before confirming.</p>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="rounded-lg border border-[var(--border)] p-3 text-sm">
              <p className="text-xs font-semibold uppercase text-[var(--muted)]">New Plan</p>
              <p className="font-semibold text-[var(--foreground)]">{selectedPlan.name}</p>
              <p className="text-[var(--muted)]">{MEMBERSHIP_DURATION_INFO[selectedPlan.prices[0].duration].label}</p>
            </div>
            <div className="rounded-lg border border-[var(--border)] p-3 text-sm">
              <p className="text-xs font-semibold uppercase text-[var(--muted)]">Start Date</p>
              <p className="font-semibold text-[var(--foreground)]">{startDate}</p>
            </div>
          </div>

          <div className="rounded-lg border border-[var(--border)] p-3 text-sm">
            <p className="flex justify-between">
              <span>Base Price</span>
              <span>₹{feePreview.basePrice.toFixed(2)}</span>
            </p>
            <p className="flex justify-between">
              <span>CGST (2.5%)</span>
              <span>₹{feePreview.cgstAmount.toFixed(2)}</span>
            </p>
            <p className="flex justify-between">
              <span>SGST (2.5%)</span>
              <span>₹{feePreview.sgstAmount.toFixed(2)}</span>
            </p>
            <p className="mt-2 flex justify-between border-t border-[var(--border)] pt-2 text-base font-bold">
              <span>Total</span>
              <span>₹{feePreview.totalAmount.toFixed(2)}</span>
            </p>
          </div>

          <div>
            <p className="mb-1 text-xs font-semibold uppercase text-[var(--muted)]">Payment Method</p>
            <div className="flex gap-2">
              {MEMBERSHIP_PAYMENT_METHOD_VALUES.map((method) => (
                <button
                  key={method}
                  type="button"
                  onClick={() => setPaymentMethod(method)}
                  className={`h-9 rounded-lg border px-4 text-sm font-semibold ${
                    paymentMethod === method ? "border-[var(--primary)] bg-blue-50 text-[var(--primary)]" : "border-[var(--border)] text-slate-700"
                  }`}
                >
                  {MEMBERSHIP_PAYMENT_METHOD_LABELS[method]}
                </button>
              ))}
            </div>
          </div>

          <div className="flex justify-center">
            <MembershipCardPreview
              planName={selectedPlan.name}
              cardTheme={selectedPlan.cardTheme}
              duration={selectedPlan.prices[0].duration}
              memberName={membership.customer?.name}
            />
          </div>

          <div className="flex justify-between">
            <button
              type="button"
              onClick={() => setStep("plan")}
              className="inline-flex h-10 items-center justify-center rounded-xl border border-[var(--border)] px-5 text-sm font-semibold text-slate-700"
            >
              Back
            </button>
            <button
              type="button"
              onClick={handleConfirm}
              disabled={submitting}
              className="inline-flex h-10 items-center justify-center rounded-xl bg-emerald-600 px-5 text-sm font-semibold text-white disabled:opacity-50"
            >
              {submitting ? "Renewing…" : "Confirm & Renew"}
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
