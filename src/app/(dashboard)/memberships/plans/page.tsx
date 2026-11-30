"use client";

import Link from "next/link";
import { Pencil, Plus, WalletCards } from "lucide-react";
import { useEffect, useState } from "react";

import { useAccess } from "@/contexts/AccessContext";
import { EmptyState } from "@/components/ui/EmptyState";
import { PageHeader } from "@/components/ui/PageHeader";
import { ToggleSwitch } from "@/components/ui/ToggleSwitch";
import { useToast } from "@/components/ui/Toast";
import { getMembershipCardTheme } from "@/lib/membershipCardThemes";
import { MEMBERSHIP_DURATION_INFO, summarizeMembershipPlanDiscount, type MembershipDiscountMode, type MembershipDuration } from "@/lib/memberships";

type PlanListItem = {
  id: string;
  name: string;
  description: string | null;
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

export default function MembershipPlansPage() {
  const access = useAccess();
  const { showToast } = useToast();

  const [plans, setPlans] = useState<PlanListItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);

  useEffect(() => {
    let active = true;

    async function load() {
      setLoading(true);
      const response = await fetch("/api/memberships/plans", { cache: "no-store" });
      const payload = (await response.json().catch(() => null)) as { items?: PlanListItem[]; error?: string } | null;

      if (!active) return;

      if (!response.ok) {
        showToast({ variant: "error", title: "Unable to load plans", message: payload?.error });
        setLoading(false);
        return;
      }

      setPlans(payload?.items ?? []);
      setLoading(false);
    }

    load();

    return () => {
      active = false;
    };
  }, [showToast]);

  async function toggleActive(plan: PlanListItem) {
    setBusyId(plan.id);
    const response = await fetch(`/api/memberships/plans/${plan.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ isActive: !plan.isActive }),
    });

    const payload = (await response.json().catch(() => null)) as { error?: string } | null;

    if (!response.ok) {
      showToast({ variant: "error", title: "Unable to update plan", message: payload?.error });
      setBusyId(null);
      return;
    }

    setPlans((current) => current.map((item) => (item.id === plan.id ? { ...item, isActive: !plan.isActive } : item)));
    setBusyId(null);
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title="Membership Plans"
        breadcrumb={[{ label: "Dashboard", href: "/dashboard" }, { label: "Memberships" }]}
        actions={
          <Link
            href="/memberships/plans/new"
            className="inline-flex h-10 items-center gap-2 rounded-xl bg-[var(--primary)] px-4 text-sm font-semibold text-white hover:bg-[var(--accent)]"
          >
            <Plus className="h-4 w-4" />
            New Plan
          </Link>
        }
      />

      {loading ? (
        <div className="h-64 animate-pulse rounded-xl border border-[var(--border)] bg-white" />
      ) : plans.length === 0 ? (
        <EmptyState
          icon={<WalletCards className="h-6 w-6" />}
          title="No membership plans yet"
          description="Create your first plan to start offering member discounts to your customers."
          action={
            <Link
              href="/memberships/plans/new"
              className="inline-flex h-10 items-center justify-center rounded-xl bg-[var(--primary)] px-4 text-sm font-semibold text-white hover:bg-[var(--accent)]"
            >
              Create Plan
            </Link>
          }
        />
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {plans.map((plan) => {
            const theme = getMembershipCardTheme(plan.cardTheme);

            return (
              <div key={plan.id} className="overflow-hidden rounded-2xl border border-[var(--border)] bg-white">
                <div className={`p-4 ${theme.textClassName}`} style={{ background: theme.gradient }}>
                  <p className="text-xs uppercase tracking-[0.15em] opacity-80">Membership Plan</p>
                  <p className="text-lg font-bold">{plan.name}</p>
                </div>

                <div className="space-y-3 p-4">
                  {plan.description ? <p className="text-sm text-[var(--muted)]">{plan.description}</p> : null}

                  <div className="flex flex-wrap gap-2 text-xs">
                    {plan.prices.length > 0 && (
                      <span className="rounded-full bg-slate-100 px-2.5 py-1 font-medium text-slate-700">
                        {MEMBERSHIP_DURATION_INFO[plan.prices[0].duration].label}: ₹{plan.prices[0].price}
                      </span>
                    )}
                  </div>

                  <p className="text-sm font-medium text-[var(--foreground)]">{summarizeMembershipPlanDiscount(plan)}</p>

                  <div className="flex items-center justify-between border-t border-[var(--border)] pt-3">
                    <div className="flex items-center gap-2">
                      <ToggleSwitch
                        checked={plan.isActive}
                        onChange={() => toggleActive(plan)}
                        disabled={busyId === plan.id || access.accessLevel === "READ_ONLY"}
                        label={`Toggle ${plan.name} active status`}
                      />
                      <span className="text-xs font-semibold text-[var(--foreground)]">{plan.isActive ? "Active" : "Inactive"}</span>
                    </div>
                    <Link
                      href={`/memberships/plans/${plan.id}/edit`}
                      className="inline-flex h-8 items-center gap-1 rounded-lg border border-[var(--border)] px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                      Edit
                    </Link>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
