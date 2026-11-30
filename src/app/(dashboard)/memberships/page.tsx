"use client";

import Link from "next/link";
import { useSession } from "next-auth/react";
import { Eye, IdCard, IndianRupee, Percent, RefreshCw, Search, UserCheck, UserX } from "lucide-react";
import { useEffect, useState } from "react";

import { ExportButtons } from "@/components/reports/ExportButtons";
import { EmptyState } from "@/components/ui/EmptyState";
import { PageHeader } from "@/components/ui/PageHeader";
import { ToggleSwitch } from "@/components/ui/ToggleSwitch";
import { useToast } from "@/components/ui/Toast";
import { useAccess } from "@/contexts/AccessContext";
import {
  MEMBERSHIP_DURATION_INFO,
  type MembershipDuration,
  type MembershipPaymentMethod,
} from "@/lib/memberships";
import {
  MEMBERSHIP_EFFECTIVE_STATE_LABELS,
  MEMBERSHIP_EFFECTIVE_STATE_VALUES,
  type MembershipEffectiveState,
} from "@/lib/membershipState";
import { formatFiltersLabel, toExportSalonDetails } from "@/lib/exportReport";
import { formatISTDateDDMMYYYY } from "@/lib/time";

type MembershipListItem = {
  id: string;
  membershipCode: string;
  mobile: string;
  status: "ACTIVE" | "INACTIVE";
  effectiveState: MembershipEffectiveState;
  customer: { id: string; name: string; mobile: string; email: string | null } | null;
  latestTerm: {
    planId: string;
    planName: string;
    duration: MembershipDuration;
    startDate: string;
    expiryDate: string | null;
    totalAmount: number;
    paymentMethod: MembershipPaymentMethod;
    invoiceNumber: string;
  } | null;
};

type PlanOption = { id: string; name: string };

type MembershipKpis = {
  totalSales: { count: number; amount: number; label: string };
  activeMembers: { count: number; label: string };
  expiredMembers: { count: number; label: string };
  revenue: { total: number; gst: number; label: string };
  renewals: { count: number; label: string };
  discounts: { amount: number; label: string };
};

const STATUS_FILTER_OPTIONS = ["", ...MEMBERSHIP_EFFECTIVE_STATE_VALUES] as const;

function formatCompactCurrency(value: number) {
  return new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(value);
}

/** Six KPI cards, same visual style as the dashboard's stat cards, shown above the memberships list. */
function MembershipKpiCards() {
  const [kpis, setKpis] = useState<MembershipKpis | null>(null);

  useEffect(() => {
    let active = true;

    async function load() {
      const response = await fetch("/api/memberships/kpis", { cache: "no-store" });
      const payload = (await response.json().catch(() => null)) as MembershipKpis | null;
      if (active && response.ok && payload) {
        setKpis(payload);
      }
    }

    load();

    return () => {
      active = false;
    };
  }, []);

  const cards = [
    {
      key: "sales",
      label: "Total Membership Sales",
      value: kpis ? `${kpis.totalSales.count} (${formatCompactCurrency(kpis.totalSales.amount)})` : "—",
      sub: kpis?.totalSales.label ?? "This month",
      icon: IdCard,
    },
    {
      key: "active",
      label: "Active Members",
      value: kpis ? String(kpis.activeMembers.count) : "—",
      sub: kpis?.activeMembers.label ?? "Today",
      icon: UserCheck,
    },
    {
      key: "expired",
      label: "Expired Members",
      value: kpis ? String(kpis.expiredMembers.count) : "—",
      sub: kpis?.expiredMembers.label ?? "Today",
      icon: UserX,
    },
    {
      key: "revenue",
      label: "Membership Revenue",
      value: kpis ? formatCompactCurrency(kpis.revenue.total) : "—",
      sub: kpis ? `${kpis.revenue.label} · incl. ${formatCompactCurrency(kpis.revenue.gst)} GST` : "This month",
      icon: IndianRupee,
    },
    {
      key: "renewals",
      label: "Renewals This Month",
      value: kpis ? String(kpis.renewals.count) : "—",
      sub: kpis?.renewals.label ?? "This month",
      icon: RefreshCw,
    },
    {
      key: "discounts",
      label: "Membership Discounts Given",
      value: kpis ? formatCompactCurrency(kpis.discounts.amount) : "—",
      sub: kpis?.discounts.label ?? "This month",
      icon: Percent,
    },
  ];

  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
      {cards.map((card) => {
        const Icon = card.icon;
        return (
          <div key={card.key} className="rounded-xl border border-[var(--border)] bg-white p-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-[13px] font-medium text-[var(--muted)]">{card.label}</p>
                <p className="mt-2 text-xl font-bold leading-none text-[var(--foreground)]">{card.value}</p>
                <p className="mt-2 text-xs font-medium text-[var(--muted)]">{card.sub}</p>
              </div>
              <div className="flex h-10 w-10 items-center justify-center rounded-full bg-blue-50 text-[var(--primary)]">
                <Icon className="h-5 w-5" />
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}

export default function MembershipsListPage() {
  const { data: session } = useSession();
  const access = useAccess();
  const { showToast } = useToast();
  const isOwner = session?.user?.role === "OWNER";

  const [items, setItems] = useState<MembershipListItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);

  const [search, setSearch] = useState("");
  const [status, setStatus] = useState<string>("");
  const [planId, setPlanId] = useState("");
  const [expiryFrom, setExpiryFrom] = useState("");
  const [expiryTo, setExpiryTo] = useState("");
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [plans, setPlans] = useState<PlanOption[]>([]);

  function buildParams(forExport: boolean) {
    const params = new URLSearchParams();
    if (search.trim()) params.set("search", search.trim());
    if (status) params.set("status", status);
    if (planId) params.set("planId", planId);
    if (expiryFrom) params.set("expiryFrom", expiryFrom);
    if (expiryTo) params.set("expiryTo", expiryTo);
    if (forExport) {
      params.set("export", "true");
    } else {
      params.set("page", String(page));
    }
    return params;
  }

  useEffect(() => {
    let active = true;

    async function load() {
      setLoading(true);
      const response = await fetch(`/api/memberships?${buildParams(false).toString()}`, { cache: "no-store" });
      const payload = (await response.json().catch(() => null)) as {
        items?: MembershipListItem[];
        pagination?: { totalPages: number };
        error?: string;
      } | null;

      if (!active) return;

      if (!response.ok) {
        showToast({ variant: "error", title: "Unable to load memberships", message: payload?.error });
        setLoading(false);
        return;
      }

      setItems(payload?.items ?? []);
      setTotalPages(payload?.pagination?.totalPages ?? 1);
      setLoading(false);
    }

    load();

    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search, status, planId, expiryFrom, expiryTo, page, showToast]);

  useEffect(() => {
    let active = true;

    async function loadPlans() {
      const response = await fetch("/api/memberships/plans", { cache: "no-store" });
      const payload = (await response.json().catch(() => null)) as { items?: Array<{ id: string; name: string }> } | null;
      if (!active) return;
      setPlans((payload?.items ?? []).map((plan) => ({ id: plan.id, name: plan.name })));
    }

    loadPlans();

    return () => {
      active = false;
    };
  }, []);

  async function changeStatus(membership: MembershipListItem, nextStatus: "ACTIVE" | "INACTIVE") {
    setBusyId(membership.id);
    const response = await fetch(`/api/memberships/${membership.id}/status`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status: nextStatus }),
    });
    const payload = (await response.json().catch(() => null)) as { error?: string } | null;

    if (!response.ok) {
      showToast({ variant: "error", title: "Unable to update status", message: payload?.error });
      setBusyId(null);
      return;
    }

    const refreshed = await fetch(`/api/memberships?${buildParams(false).toString()}`, { cache: "no-store" });
    const refreshedPayload = (await refreshed.json().catch(() => null)) as { items?: MembershipListItem[] } | null;
    setItems(refreshedPayload?.items ?? []);
    setBusyId(null);
  }

  async function getMembershipsExportConfig() {
    const response = await fetch(`/api/memberships?${buildParams(true).toString()}`, { cache: "no-store" });
    const data = (await response.json().catch(() => null)) as { error?: string; items?: MembershipListItem[] } | null;

    if (!response.ok || !data) {
      throw new Error(data?.error ?? "Unable to export memberships.");
    }

    const rows = (data.items ?? []).map((item) => ({
      membershipCode: item.membershipCode,
      customerName: item.customer?.name ?? "",
      mobile: item.mobile,
      planName: item.latestTerm?.planName ?? "",
      duration: item.latestTerm ? MEMBERSHIP_DURATION_INFO[item.latestTerm.duration].label : "",
      startDate: item.latestTerm?.startDate ?? "",
      expiryDate: item.latestTerm?.expiryDate ?? "",
      effectiveState: MEMBERSHIP_EFFECTIVE_STATE_LABELS[item.effectiveState],
      totalAmount: item.latestTerm?.totalAmount ?? 0,
    }));

    return {
      title: "Memberships",
      salon: toExportSalonDetails(access),
      asOnLabel: formatISTDateDDMMYYYY(new Date()),
      filtersLabel: formatFiltersLabel([
        search ? { label: "Search", value: search } : null,
        status ? { label: "Status", value: MEMBERSHIP_EFFECTIVE_STATE_LABELS[status as MembershipEffectiveState] } : null,
      ]),
      generatedBy: access.userName,
      columns: [
        { header: "Membership ID", key: "membershipCode", type: "text" as const },
        { header: "Customer", key: "customerName", type: "text" as const },
        { header: "Mobile", key: "mobile", type: "text" as const },
        { header: "Plan", key: "planName", type: "text" as const },
        { header: "Duration", key: "duration", type: "text" as const },
        { header: "Start Date", key: "startDate", type: "date" as const },
        { header: "Expiry Date", key: "expiryDate", type: "date" as const },
        { header: "Status", key: "effectiveState", type: "text" as const },
        { header: "Amount Paid", key: "totalAmount", type: "currency" as const },
      ],
      rows,
      filename: "sczor-memberships",
    };
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title="Memberships"
        breadcrumb={[{ label: "Dashboard", href: "/dashboard" }, { label: "Memberships" }]}
        actions={
          <div className="flex items-center gap-2">
            <ExportButtons getConfig={getMembershipsExportConfig} />
            {isOwner ? (
              <Link
                href="/memberships/sell"
                className="inline-flex h-10 items-center justify-center rounded-xl bg-[var(--primary)] px-4 text-sm font-semibold text-white hover:bg-[var(--accent)]"
              >
                Sell Membership
              </Link>
            ) : null}
          </div>
        }
      />

      <MembershipKpiCards />

      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-[var(--border)] bg-white p-3">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            value={search}
            onChange={(event) => {
              setPage(1);
              setSearch(event.target.value);
            }}
            placeholder="Search by name, mobile or ID"
            className="h-10 w-64 rounded-lg border border-[var(--border)] pl-9 pr-3 text-sm"
          />
        </div>

        <select
          value={status}
          onChange={(event) => {
            setPage(1);
            setStatus(event.target.value);
          }}
          className="h-10 rounded-lg border border-[var(--border)] px-3 text-sm"
        >
          {STATUS_FILTER_OPTIONS.map((value) => (
            <option key={value || "all"} value={value}>
              {value ? MEMBERSHIP_EFFECTIVE_STATE_LABELS[value as MembershipEffectiveState] : "All Statuses"}
            </option>
          ))}
        </select>

        <select
          value={planId}
          onChange={(event) => {
            setPage(1);
            setPlanId(event.target.value);
          }}
          className="h-10 rounded-lg border border-[var(--border)] px-3 text-sm"
        >
          <option value="">All Plans</option>
          {plans.map((plan) => (
            <option key={plan.id} value={plan.id}>
              {plan.name}
            </option>
          ))}
        </select>

        <label className="flex items-center gap-1 text-xs text-[var(--muted)]">
          Expiry from
          <input
            type="date"
            value={expiryFrom}
            onChange={(event) => {
              setPage(1);
              setExpiryFrom(event.target.value);
            }}
            className="h-10 rounded-lg border border-[var(--border)] px-2 text-sm"
          />
        </label>
        <label className="flex items-center gap-1 text-xs text-[var(--muted)]">
          to
          <input
            type="date"
            value={expiryTo}
            onChange={(event) => {
              setPage(1);
              setExpiryTo(event.target.value);
            }}
            className="h-10 rounded-lg border border-[var(--border)] px-2 text-sm"
          />
        </label>
      </div>

      {loading ? (
        <div className="h-64 animate-pulse rounded-xl border border-[var(--border)] bg-white" />
      ) : items.length === 0 ? (
        <EmptyState
          icon={<IdCard className="h-6 w-6" />}
          title="No memberships found"
          description="Sell a membership to get started, or adjust your filters."
        />
      ) : (
        <div className="overflow-x-auto rounded-xl border border-[var(--border)] bg-white">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 text-xs uppercase tracking-[0.06em] text-[var(--muted)]">
              <tr>
                <th className="px-3 py-2">Membership ID</th>
                <th className="px-3 py-2">Customer</th>
                <th className="px-3 py-2">Mobile</th>
                <th className="px-3 py-2">Plan</th>
                <th className="px-3 py-2">Duration</th>
                <th className="px-3 py-2">Start</th>
                <th className="px-3 py-2">Expiry</th>
                <th className="px-3 py-2">Status</th>
                <th className="px-3 py-2">Amount Paid</th>
                <th className="px-3 py-2">Actions</th>
              </tr>
            </thead>
            <tbody>
              {items.map((item) => (
                <tr key={item.id} className="border-t border-[var(--border)]">
                  <td className="px-3 py-2 font-mono">{item.membershipCode}</td>
                  <td className="px-3 py-2">{item.customer?.name ?? "—"}</td>
                  <td className="px-3 py-2">+91 {item.mobile}</td>
                  <td className="px-3 py-2">{item.latestTerm?.planName ?? "—"}</td>
                  <td className="px-3 py-2">{item.latestTerm ? MEMBERSHIP_DURATION_INFO[item.latestTerm.duration].label : "—"}</td>
                  <td className="px-3 py-2">{item.latestTerm ? formatISTDateDDMMYYYY(item.latestTerm.startDate) : "—"}</td>
                  <td className="px-3 py-2">{item.latestTerm?.expiryDate ? formatISTDateDDMMYYYY(item.latestTerm.expiryDate) : "Lifetime"}</td>
                  <td className="px-3 py-2">
                    <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold">
                      {MEMBERSHIP_EFFECTIVE_STATE_LABELS[item.effectiveState]}
                    </span>
                  </td>
                  <td className="px-3 py-2">₹{(item.latestTerm?.totalAmount ?? 0).toFixed(2)}</td>
                  <td className="px-3 py-2">
                    <div className="flex items-center gap-2">
                      <Link href={`/memberships/${item.id}`} className="text-[var(--primary)] hover:underline">
                        <Eye className="h-4 w-4" />
                      </Link>
                      {isOwner ? (
                        <>
                          {item.latestTerm?.duration !== "ONE_TIME" ? (
                            <Link
                              href={`/memberships/${item.id}/renew`}
                              className={`text-xs font-semibold hover:underline ${item.effectiveState === "EXPIRED" ? "text-amber-600" : "text-[var(--primary)]"}`}
                            >
                              Renew
                            </Link>
                          ) : null}
                          {item.status === "ACTIVE" ? (
                            <ToggleSwitch
                              checked
                              onChange={() => changeStatus(item, "INACTIVE")}
                              disabled={busyId === item.id}
                              label="Make inactive"
                            />
                          ) : item.effectiveState !== "EXPIRED" ? (
                            <ToggleSwitch
                              checked={false}
                              onChange={() => changeStatus(item, "ACTIVE")}
                              disabled={busyId === item.id}
                              label="Make active"
                            />
                          ) : null}
                        </>
                      ) : null}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {totalPages > 1 ? (
        <div className="flex items-center justify-center gap-2">
          <button
            type="button"
            disabled={page <= 1}
            onClick={() => setPage((current) => Math.max(1, current - 1))}
            className="h-9 rounded-lg border border-[var(--border)] px-3 text-sm disabled:opacity-50"
          >
            Previous
          </button>
          <span className="text-sm text-[var(--muted)]">
            Page {page} of {totalPages}
          </span>
          <button
            type="button"
            disabled={page >= totalPages}
            onClick={() => setPage((current) => Math.min(totalPages, current + 1))}
            className="h-9 rounded-lg border border-[var(--border)] px-3 text-sm disabled:opacity-50"
          >
            Next
          </button>
        </div>
      ) : null}
    </div>
  );
}
