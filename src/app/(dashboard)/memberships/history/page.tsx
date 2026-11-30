"use client";

import { ChevronDown, ChevronRight, History as HistoryIcon, Search } from "lucide-react";
import { Fragment, useEffect, useState } from "react";

import { MembershipTermTimeline, type MembershipTimelineStatusLog, type MembershipTimelineTerm } from "@/components/memberships/MembershipTermTimeline";
import { ExportButtons } from "@/components/reports/ExportButtons";
import { EmptyState } from "@/components/ui/EmptyState";
import { PageHeader } from "@/components/ui/PageHeader";
import { useToast } from "@/components/ui/Toast";
import { useAccess } from "@/contexts/AccessContext";
import type { MembershipDuration, MembershipPaymentMethod } from "@/lib/memberships";
import {
  MEMBERSHIP_EFFECTIVE_STATE_LABELS,
  MEMBERSHIP_EFFECTIVE_STATE_VALUES,
  type MembershipEffectiveState,
} from "@/lib/membershipState";
import { formatFiltersLabel, toExportSalonDetails } from "@/lib/exportReport";
import { formatISTDateDDMMYYYY } from "@/lib/time";

type Term = {
  id: string;
  planId: string;
  planName: string;
  duration: MembershipDuration;
  startDate: string;
  expiryDate: string | null;
  basePrice: number;
  cgstAmount: number;
  sgstAmount: number;
  totalAmount: number;
  paymentMethod: MembershipPaymentMethod;
  invoiceNumber: string;
  termNumber: number;
  isRenewal: boolean;
};

type HistoryRow = {
  id: string;
  membershipCode: string;
  mobile: string;
  status: "ACTIVE" | "INACTIVE";
  effectiveState: MembershipEffectiveState;
  customer: { id: string; name: string; mobile: string; email: string | null } | null;
  latestTerm: Term | null;
  terms: Term[];
  termCount: number;
  firstStartDate: string | null;
  totalPaid: number;
};

type MembershipDetailPayload = {
  membershipCode: string;
  effectiveState: MembershipEffectiveState;
  terms: MembershipTimelineTerm[];
  statusLogs: MembershipTimelineStatusLog[];
};

type PlanOption = { id: string; name: string };

const STATUS_FILTER_OPTIONS = ["", ...MEMBERSHIP_EFFECTIVE_STATE_VALUES] as const;

function formatCurrency(value: number) {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 2,
  }).format(value);
}

/** Read-only, all-team-visible Membership History: one row per membership, expandable into the full term + status-change timeline. */
export default function MembershipHistoryPage() {
  const access = useAccess();
  const { showToast } = useToast();

  const [items, setItems] = useState<HistoryRow[]>([]);
  const [loading, setLoading] = useState(true);

  const [search, setSearch] = useState("");
  const [status, setStatus] = useState<string>("");
  const [planId, setPlanId] = useState("");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [plans, setPlans] = useState<PlanOption[]>([]);

  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [detailsById, setDetailsById] = useState<Record<string, MembershipDetailPayload>>({});
  const [detailLoadingId, setDetailLoadingId] = useState<string | null>(null);

  function buildParams(forExport: boolean) {
    const params = new URLSearchParams();
    if (search.trim()) params.set("search", search.trim());
    if (status) params.set("status", status);
    if (planId) params.set("planId", planId);
    if (fromDate) params.set("from", fromDate);
    if (toDate) params.set("to", toDate);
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
      const response = await fetch(`/api/memberships/history?${buildParams(false).toString()}`, { cache: "no-store" });
      const payload = (await response.json().catch(() => null)) as {
        items?: HistoryRow[];
        pagination?: { totalPages: number };
        error?: string;
      } | null;

      if (!active) return;

      if (!response.ok) {
        showToast({ variant: "error", title: "Unable to load membership history", message: payload?.error });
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
  }, [search, status, planId, fromDate, toDate, page, showToast]);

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

  async function toggleExpand(row: HistoryRow) {
    if (expandedId === row.id) {
      setExpandedId(null);
      return;
    }

    setExpandedId(row.id);

    if (detailsById[row.id]) {
      return;
    }

    setDetailLoadingId(row.id);
    const response = await fetch(`/api/memberships/${row.id}`, { cache: "no-store" });
    const payload = (await response.json().catch(() => null)) as { membership?: MembershipDetailPayload; error?: string } | null;
    setDetailLoadingId(null);

    if (!response.ok || !payload?.membership) {
      showToast({ variant: "error", title: "Unable to load membership timeline", message: payload?.error });
      return;
    }

    setDetailsById((existing) => ({ ...existing, [row.id]: payload.membership! }));
  }

  async function getHistoryExportConfig() {
    const response = await fetch(`/api/memberships/history?${buildParams(true).toString()}`, { cache: "no-store" });
    const data = (await response.json().catch(() => null)) as { error?: string; items?: HistoryRow[] } | null;

    if (!response.ok || !data) {
      throw new Error(data?.error ?? "Unable to export membership history.");
    }

    const memberships = data.items ?? [];

    const rows = memberships.flatMap((item) =>
      item.terms.map((term) => ({
        membershipCode: item.membershipCode,
        customerName: item.customer?.name ?? "",
        mobile: item.mobile,
        termNumber: term.termNumber,
        type: term.isRenewal ? "Renewal" : "New",
        planName: term.planName,
        startDate: term.startDate,
        expiryDate: term.expiryDate ?? "",
        basePrice: term.basePrice,
        gstAmount: term.cgstAmount + term.sgstAmount,
        totalAmount: term.totalAmount,
        paymentMethod: term.paymentMethod,
        invoiceNumber: term.invoiceNumber,
      })),
    );

    const totalTerms = memberships.reduce((sum, item) => sum + item.termCount, 0);
    const totalPaid = memberships.reduce((sum, item) => sum + item.totalPaid, 0);
    const activeCount = memberships.filter((item) => item.effectiveState === "ACTIVE").length;
    const renewalCount = memberships.reduce((sum, item) => sum + item.terms.filter((term) => term.isRenewal).length, 0);

    return {
      title: "Membership History",
      salon: toExportSalonDetails(access),
      asOnLabel: formatISTDateDDMMYYYY(new Date()),
      filtersLabel: formatFiltersLabel([
        search ? { label: "Search", value: search } : null,
        status ? { label: "Status", value: MEMBERSHIP_EFFECTIVE_STATE_LABELS[status as MembershipEffectiveState] } : null,
        fromDate ? { label: "From", value: formatISTDateDDMMYYYY(fromDate) } : null,
        toDate ? { label: "To", value: formatISTDateDDMMYYYY(toDate) } : null,
      ]),
      generatedBy: access.userName,
      summary: [
        { label: "Memberships", value: memberships.length, type: "number" as const },
        { label: "Total Terms", value: totalTerms, type: "number" as const },
        { label: "Renewals", value: renewalCount, type: "number" as const },
        { label: "Active", value: activeCount, type: "number" as const },
        { label: "Total Paid", value: totalPaid, type: "currency" as const },
      ],
      columns: [
        { header: "Membership ID", key: "membershipCode", type: "text" as const },
        { header: "Customer", key: "customerName", type: "text" as const },
        { header: "Mobile", key: "mobile", type: "text" as const },
        { header: "Term #", key: "termNumber", type: "number" as const },
        { header: "Type", key: "type", type: "text" as const },
        { header: "Plan", key: "planName", type: "text" as const },
        { header: "From", key: "startDate", type: "date" as const },
        { header: "To", key: "expiryDate", type: "date" as const },
        { header: "Base Price", key: "basePrice", type: "currency" as const },
        { header: "GST", key: "gstAmount", type: "currency" as const },
        { header: "Total", key: "totalAmount", type: "currency" as const },
        { header: "Payment", key: "paymentMethod", type: "text" as const },
        { header: "Invoice", key: "invoiceNumber", type: "text" as const },
      ],
      rows,
      filename: "sczor-membership-history",
    };
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title="Membership History"
        breadcrumb={[{ label: "Dashboard", href: "/dashboard" }, { label: "Memberships", href: "/memberships" }, { label: "History" }]}
        actions={<ExportButtons getConfig={getHistoryExportConfig} />}
      />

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
          From
          <input
            type="date"
            value={fromDate}
            onChange={(event) => {
              setPage(1);
              setFromDate(event.target.value);
            }}
            className="h-10 rounded-lg border border-[var(--border)] px-2 text-sm"
          />
        </label>
        <label className="flex items-center gap-1 text-xs text-[var(--muted)]">
          to
          <input
            type="date"
            value={toDate}
            onChange={(event) => {
              setPage(1);
              setToDate(event.target.value);
            }}
            className="h-10 rounded-lg border border-[var(--border)] px-2 text-sm"
          />
        </label>
      </div>

      {loading ? (
        <div className="h-64 animate-pulse rounded-xl border border-[var(--border)] bg-white" />
      ) : items.length === 0 ? (
        <EmptyState
          icon={<HistoryIcon className="h-6 w-6" />}
          title="No membership history found"
          description="Sell or renew a membership to see history here, or adjust your filters."
        />
      ) : (
        <div className="overflow-x-auto rounded-xl border border-[var(--border)] bg-white">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 text-xs uppercase tracking-[0.06em] text-[var(--muted)]">
              <tr>
                <th className="px-3 py-2" />
                <th className="px-3 py-2">Membership ID</th>
                <th className="px-3 py-2">Customer</th>
                <th className="px-3 py-2">Mobile</th>
                <th className="px-3 py-2">Current Plan</th>
                <th className="px-3 py-2">Status</th>
                <th className="px-3 py-2">Terms</th>
                <th className="px-3 py-2">First Start</th>
                <th className="px-3 py-2">Latest Expiry</th>
                <th className="px-3 py-2">Total Paid</th>
              </tr>
            </thead>
            <tbody>
              {items.map((item) => {
                const isExpanded = expandedId === item.id;
                const detail = detailsById[item.id];

                return (
                  <Fragment key={item.id}>
                    <tr
                      onClick={() => toggleExpand(item)}
                      className="cursor-pointer border-t border-[var(--border)] hover:bg-slate-50"
                    >
                      <td className="px-3 py-2">{isExpanded ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}</td>
                      <td className="px-3 py-2 font-mono">{item.membershipCode}</td>
                      <td className="px-3 py-2">{item.customer?.name ?? "—"}</td>
                      <td className="px-3 py-2">+91 {item.mobile}</td>
                      <td className="px-3 py-2">{item.latestTerm?.planName ?? "—"}</td>
                      <td className="px-3 py-2">
                        <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold">
                          {MEMBERSHIP_EFFECTIVE_STATE_LABELS[item.effectiveState]}
                        </span>
                      </td>
                      <td className="px-3 py-2">{item.termCount}</td>
                      <td className="px-3 py-2">{item.firstStartDate ? formatISTDateDDMMYYYY(item.firstStartDate) : "—"}</td>
                      <td className="px-3 py-2">{item.latestTerm?.expiryDate ? formatISTDateDDMMYYYY(item.latestTerm.expiryDate) : "Lifetime"}</td>
                      <td className="px-3 py-2">{formatCurrency(item.totalPaid)}</td>
                    </tr>
                    {isExpanded ? (
                      <tr key={`${item.id}-detail`} className="border-t border-[var(--border)] bg-slate-50/60">
                        <td colSpan={10} className="px-4 py-4">
                          {detailLoadingId === item.id || !detail ? (
                            <div className="h-32 animate-pulse rounded-xl bg-white" />
                          ) : (
                            <MembershipTermTimeline
                              membershipCode={detail.membershipCode}
                              effectiveState={detail.effectiveState}
                              terms={detail.terms}
                              statusLogs={detail.statusLogs}
                            />
                          )}
                        </td>
                      </tr>
                    ) : null}
                  </Fragment>
                );
              })}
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
