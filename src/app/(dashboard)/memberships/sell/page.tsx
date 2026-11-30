"use client";

import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useSession } from "next-auth/react";
import { Search, UserPlus } from "lucide-react";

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
import { MEMBERSHIP_EFFECTIVE_STATE_LABELS, type MembershipEffectiveState } from "@/lib/membershipState";

type CustomerSearchItem = {
  id: string;
  name: string;
  mobile: string;
  email: string | null;
  dateOfBirth: string | null;
  loyaltyTier: string;
  previousMembership: { membershipCode: string; effectiveState: MembershipEffectiveState } | null;
};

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

type SoldMembershipTerm = {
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

type SoldMembership = {
  membershipCode: string;
  customer: { name: string; mobile: string };
  latestTerm: SoldMembershipTerm;
};

type Step = "customer" | "plan" | "summary";

const NEW_CUSTOMER_DEFAULTS = { mobile: "", name: "", email: "", dateOfBirth: "" };

/** Owner-only 3-step wizard: find/add a customer, choose an active plan, review GST + payment and confirm. */
export default function SellMembershipPage() {
  const { data: session } = useSession();
  const { showToast } = useToast();
  const searchParams = useSearchParams();
  const prefillCustomerId = searchParams.get("customerId");

  const [step, setStep] = useState<Step>("customer");

  const [search, setSearch] = useState("");
  const [results, setResults] = useState<CustomerSearchItem[]>([]);
  const [searching, setSearching] = useState(false);
  const [selectedCustomer, setSelectedCustomer] = useState<CustomerSearchItem | null>(null);
  const [showNewCustomerForm, setShowNewCustomerForm] = useState(false);
  const [newCustomer, setNewCustomer] = useState(NEW_CUSTOMER_DEFAULTS);
  const [savingCustomer, setSavingCustomer] = useState(false);

  const [plans, setPlans] = useState<PlanOption[]>([]);
  const [plansLoading, setPlansLoading] = useState(true);
  const [selectedPlan, setSelectedPlan] = useState<PlanOption | null>(null);

  const [paymentMethod, setPaymentMethod] = useState<MembershipPaymentMethod>("CASH");
  const [submitting, setSubmitting] = useState(false);
  const [soldMembership, setSoldMembership] = useState<SoldMembership | null>(null);

  const isOwner = session?.user?.role === "OWNER";

  useEffect(() => {
    if (!isOwner) {
      return;
    }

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

  useEffect(() => {
    if (!isOwner || selectedCustomer) {
      return;
    }

    if (search.trim().length < 2) {
      return;
    }

    let active = true;

    const timer = setTimeout(async () => {
      setSearching(true);
      const response = await fetch(`/api/memberships/customers?search=${encodeURIComponent(search.trim())}`, {
        cache: "no-store",
      });
      const payload = (await response.json().catch(() => null)) as { items?: CustomerSearchItem[] } | null;

      if (!active) return;
      setResults(payload?.items ?? []);
      setSearching(false);
    }, 350);

    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [search, isOwner, selectedCustomer]);

  useEffect(() => {
    if (!isOwner || !prefillCustomerId || selectedCustomer) {
      return;
    }

    let active = true;

    async function loadPrefillCustomer() {
      const response = await fetch(`/api/memberships/customers?customerId=${encodeURIComponent(prefillCustomerId!)}`, {
        cache: "no-store",
      });
      const payload = (await response.json().catch(() => null)) as { items?: CustomerSearchItem[] } | null;

      if (!active) return;
      const match = payload?.items?.[0];
      if (match) {
        setSelectedCustomer(match);
      }
    }

    loadPrefillCustomer();

    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOwner, prefillCustomerId]);

  if (!isOwner) {
    return <EmptyState title="Only the owner can sell memberships" description="Ask the salon owner to sell a new membership." />;
  }

  async function handleCreateCustomer() {
    setSavingCustomer(true);

    const response = await fetch("/api/customers", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(newCustomer),
    });

    const payload = (await response.json().catch(() => null)) as {
      customer?: { id: string; name: string; mobile: string; email: string | null; dateOfBirth: string | null };
      error?: string;
    } | null;

    if (!response.ok) {
      showToast({ variant: "error", title: "Unable to add customer", message: payload?.error });
      setSavingCustomer(false);
      return;
    }

    const customer = payload?.customer;
    if (customer) {
      setSelectedCustomer({
        id: customer.id,
        name: customer.name,
        mobile: customer.mobile,
        email: customer.email,
        dateOfBirth: customer.dateOfBirth,
        loyaltyTier: "BRONZE",
        previousMembership: null,
      });
      setShowNewCustomerForm(false);
      setNewCustomer(NEW_CUSTOMER_DEFAULTS);
    }
    setSavingCustomer(false);
  }

  const feePreview = selectedPlan?.prices[0] ? calculateMembershipFee(selectedPlan.prices[0].price) : null;

  async function handleConfirm() {
    if (!selectedCustomer || !selectedPlan || submitting) {
      return;
    }

    setSubmitting(true);

    const response = await fetch("/api/memberships/sell", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ customerId: selectedCustomer.id, planId: selectedPlan.id, paymentMethod }),
    });

    const payload = (await response.json().catch(() => null)) as {
      membership?: { membershipCode: string; customer: { name: string; mobile: string }; latestTerm: SoldMembershipTerm };
      error?: string;
    } | null;

    if (!response.ok) {
      showToast({ variant: "error", title: "Unable to sell membership", message: payload?.error });
      setSubmitting(false);
      return;
    }

    if (payload?.membership) {
      setSoldMembership({
        membershipCode: payload.membership.membershipCode,
        customer: payload.membership.customer,
        latestTerm: payload.membership.latestTerm,
      });
    }
    setSubmitting(false);
  }

  if (soldMembership) {
    return (
      <div className="space-y-4">
        <PageHeader
          title="Sell Membership"
          breadcrumb={[{ label: "Dashboard", href: "/dashboard" }, { label: "Memberships", href: "/memberships" }, { label: "Sell" }]}
        />
        <MembershipResultScreen
          title="Membership activated!"
          membershipCode={soldMembership.membershipCode}
          cardTheme={selectedPlan?.cardTheme ?? "GOLD"}
          customer={soldMembership.customer}
          term={soldMembership.latestTerm}
        />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title="Sell Membership"
        breadcrumb={[{ label: "Dashboard", href: "/dashboard" }, { label: "Memberships", href: "/memberships" }, { label: "Sell" }]}
      />

      <div className="flex items-center gap-2 text-xs font-semibold text-[var(--muted)]">
        <StepBadge active={step === "customer"} done={step !== "customer"} label="1. Customer" />
        <span>→</span>
        <StepBadge active={step === "plan"} done={step === "summary"} label="2. Plan" />
        <span>→</span>
        <StepBadge active={step === "summary"} done={false} label="3. Confirm" />
      </div>

      {step === "customer" ? (
        <div className="space-y-4 rounded-xl border border-[var(--border)] bg-white p-4">
          {selectedCustomer ? (
            <div className="flex items-center justify-between rounded-lg border border-emerald-200 bg-emerald-50 p-3">
              <div>
                <p className="text-sm font-semibold text-[var(--foreground)]">{selectedCustomer.name}</p>
                <p className="text-xs text-[var(--muted)]">
                  +91 {selectedCustomer.mobile}
                  {selectedCustomer.email ? ` · ${selectedCustomer.email}` : ""}
                </p>
                <p className="text-xs text-[var(--muted)]">Loyalty tier: {selectedCustomer.loyaltyTier}</p>
                {selectedCustomer.previousMembership ? (
                  <p className="text-xs text-amber-700">
                    Previous membership: {selectedCustomer.previousMembership.membershipCode} (
                    {MEMBERSHIP_EFFECTIVE_STATE_LABELS[selectedCustomer.previousMembership.effectiveState]})
                  </p>
                ) : null}
              </div>
              <button type="button" onClick={() => setSelectedCustomer(null)} className="text-xs font-semibold text-slate-600 hover:underline">
                Change
              </button>
            </div>
          ) : (
            <>
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder="Search by name or mobile number"
                  className="h-11 w-full rounded-xl border border-[var(--border)] pl-10 pr-3 text-sm"
                />
              </div>

              {searching ? <p className="text-xs text-[var(--muted)]">Searching…</p> : null}

              {search.trim().length >= 2 && results.length > 0 ? (
                <ul className="divide-y divide-[var(--border)] rounded-lg border border-[var(--border)]">
                  {results.map((customer) => (
                    <li key={customer.id}>
                      <button
                        type="button"
                        onClick={() => setSelectedCustomer(customer)}
                        className="flex w-full items-center justify-between px-3 py-2 text-left text-sm hover:bg-slate-50"
                      >
                        <span>
                          <span className="font-medium text-[var(--foreground)]">{customer.name}</span>{" "}
                          <span className="text-[var(--muted)]">+91 {customer.mobile}</span>
                        </span>
                        {customer.previousMembership ? (
                          <span className="text-xs text-[var(--muted)]">
                            {MEMBERSHIP_EFFECTIVE_STATE_LABELS[customer.previousMembership.effectiveState]}
                          </span>
                        ) : null}
                      </button>
                    </li>
                  ))}
                </ul>
              ) : null}

              <button
                type="button"
                onClick={() => setShowNewCustomerForm((current) => !current)}
                className="inline-flex items-center gap-2 text-sm font-semibold text-[var(--primary)]"
              >
                <UserPlus className="h-4 w-4" />
                Add new customer
              </button>

              {showNewCustomerForm ? (
                <div className="space-y-3 rounded-lg border border-[var(--border)] p-3">
                  <div className="grid gap-3 sm:grid-cols-2">
                    <label className="text-xs font-semibold text-[var(--muted)]">
                      Name
                      <input
                        value={newCustomer.name}
                        onChange={(event) => setNewCustomer((current) => ({ ...current, name: event.target.value }))}
                        className="mt-1 h-10 w-full rounded-lg border border-[var(--border)] px-3 text-sm"
                      />
                    </label>
                    <label className="text-xs font-semibold text-[var(--muted)]">
                      Mobile
                      <input
                        value={newCustomer.mobile}
                        onChange={(event) => setNewCustomer((current) => ({ ...current, mobile: event.target.value }))}
                        className="mt-1 h-10 w-full rounded-lg border border-[var(--border)] px-3 text-sm"
                      />
                    </label>
                    <label className="text-xs font-semibold text-[var(--muted)]">
                      Email (optional)
                      <input
                        value={newCustomer.email}
                        onChange={(event) => setNewCustomer((current) => ({ ...current, email: event.target.value }))}
                        className="mt-1 h-10 w-full rounded-lg border border-[var(--border)] px-3 text-sm"
                      />
                    </label>
                    <label className="text-xs font-semibold text-[var(--muted)]">
                      Birthday (optional)
                      <input
                        type="date"
                        value={newCustomer.dateOfBirth}
                        onChange={(event) => setNewCustomer((current) => ({ ...current, dateOfBirth: event.target.value }))}
                        className="mt-1 h-10 w-full rounded-lg border border-[var(--border)] px-3 text-sm"
                      />
                    </label>
                  </div>
                  <button
                    type="button"
                    onClick={handleCreateCustomer}
                    disabled={savingCustomer || !newCustomer.name.trim() || !/^\d{10}$/.test(newCustomer.mobile)}
                    className="inline-flex h-10 items-center justify-center rounded-xl bg-[var(--primary)] px-4 text-sm font-semibold text-white disabled:opacity-50"
                  >
                    {savingCustomer ? "Saving…" : "Save & Select"}
                  </button>
                </div>
              ) : null}
            </>
          )}

          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => setStep("plan")}
              disabled={!selectedCustomer}
              className="inline-flex h-10 items-center justify-center rounded-xl bg-[var(--primary)] px-5 text-sm font-semibold text-white disabled:opacity-50"
            >
              Next: Choose Plan
            </button>
          </div>
        </div>
      ) : null}

      {step === "plan" ? (
        <div className="space-y-4 rounded-xl border border-[var(--border)] bg-white p-4">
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
            <button
              type="button"
              onClick={() => setStep("customer")}
              className="inline-flex h-10 items-center justify-center rounded-xl border border-[var(--border)] px-5 text-sm font-semibold text-slate-700"
            >
              Back
            </button>
            <button
              type="button"
              onClick={() => setStep("summary")}
              disabled={!selectedPlan}
              className="inline-flex h-10 items-center justify-center rounded-xl bg-[var(--primary)] px-5 text-sm font-semibold text-white disabled:opacity-50"
            >
              Next: Review
            </button>
          </div>
        </div>
      ) : null}

      {step === "summary" && selectedCustomer && selectedPlan && feePreview ? (
        <div className="space-y-4 rounded-xl border border-[var(--border)] bg-white p-4">
          <p className="text-sm font-semibold text-amber-700">Please check the customer and plan before activating.</p>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="rounded-lg border border-[var(--border)] p-3 text-sm">
              <p className="text-xs font-semibold uppercase text-[var(--muted)]">Customer</p>
              <p className="font-semibold text-[var(--foreground)]">{selectedCustomer.name}</p>
              <p className="text-[var(--muted)]">+91 {selectedCustomer.mobile}</p>
            </div>
            <div className="rounded-lg border border-[var(--border)] p-3 text-sm">
              <p className="text-xs font-semibold uppercase text-[var(--muted)]">Plan</p>
              <p className="font-semibold text-[var(--foreground)]">{selectedPlan.name}</p>
              <p className="text-[var(--muted)]">{MEMBERSHIP_DURATION_INFO[selectedPlan.prices[0].duration].label}</p>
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
            <MembershipCardPreview planName={selectedPlan.name} cardTheme={selectedPlan.cardTheme} duration={selectedPlan.prices[0].duration} memberName={selectedCustomer.name} />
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
              {submitting ? "Activating…" : "Confirm & Activate"}
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function StepBadge({ active, done, label }: { active: boolean; done: boolean; label: string }) {
  return (
    <span className={`rounded-full px-2 py-1 ${active ? "bg-[var(--primary)] text-white" : done ? "bg-emerald-100 text-emerald-700" : "bg-slate-100"}`}>
      {label}
    </span>
  );
}
