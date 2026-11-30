"use client";

import { useEffect, useMemo, useState } from "react";

import { ExportButtons } from "@/components/reports/ExportButtons";
import { FilterChips } from "@/components/reports/FilterChips";
import { EmptyState } from "@/components/ui/EmptyState";
import { PageHeader } from "@/components/ui/PageHeader";
import { useAccess } from "@/contexts/AccessContext";
import type { ExportColumn, ExportConfig } from "@/lib/exportReport";
import { formatFiltersLabel, formatPeriodRange, toExportSalonDetails } from "@/lib/exportReport";
import { MEMBERSHIP_DURATION_INFO, MEMBERSHIP_PAYMENT_METHOD_LABELS, type MembershipDuration, type MembershipPaymentMethod } from "@/lib/memberships";
import { BarChart3 } from "lucide-react";
import { formatISTDateDDMMYYYY } from "@/lib/time";

type ReportType = "sales" | "active" | "expired" | "renewals" | "revenue" | "discounts" | "retention";

const TABS: Array<{ key: ReportType; label: string }> = [
  { key: "sales", label: "Sales" },
  { key: "active", label: "Active" },
  { key: "expired", label: "Expired" },
  { key: "renewals", label: "Renewals" },
  { key: "revenue", label: "Revenue" },
  { key: "discounts", label: "Discounts" },
  { key: "retention", label: "Retention" },
];

/** Whether the From/To date filter applies to a given tab (Active and Retention are point-in-time views). */
const USES_DATE_RANGE: Record<ReportType, boolean> = {
  sales: true,
  active: false,
  expired: true,
  renewals: true,
  revenue: true,
  discounts: true,
  retention: false,
};

const USES_SEARCH: Record<ReportType, boolean> = {
  sales: true,
  active: true,
  expired: true,
  renewals: true,
  revenue: false,
  discounts: true,
  retention: true,
};

type PlanOption = { id: string; name: string };

function formatCurrency(value: number | null | undefined) {
  return new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 2 }).format(value ?? 0);
}

function formatDateOrDash(value: unknown) {
  if (!value) return "—";
  return formatISTDateDDMMYYYY(value as string);
}

function formatDateOrLifetime(value: unknown) {
  if (!value) return "Lifetime";
  return formatISTDateDDMMYYYY(value as string);
}

function defaultFromDate() {
  const today = new Date();
  return `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-01`;
}

function todayDateString() {
  const today = new Date();
  return `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
}

/** A column shared by the on-screen table and the export (PDF/Excel) output. */
type ReportColumn = {
  header: string;
  key: string;
  type: ExportColumn["type"];
  render?: (row: Record<string, unknown>) => React.ReactNode;
  exportValue?: (row: Record<string, unknown>) => unknown;
};

function columnsFor(type: ReportType): ReportColumn[] {
  switch (type) {
    case "sales":
      return [
        { header: "Date", key: "date", type: "date" },
        { header: "Membership ID", key: "membershipCode", type: "text" },
        { header: "Customer", key: "customerName", type: "text" },
        { header: "Mobile", key: "mobile", type: "text" },
        { header: "Plan", key: "planName", type: "text" },
        {
          header: "Duration",
          key: "duration",
          type: "text",
          render: (row) => MEMBERSHIP_DURATION_INFO[row.duration as MembershipDuration]?.label ?? String(row.duration),
          exportValue: (row) => MEMBERSHIP_DURATION_INFO[row.duration as MembershipDuration]?.label ?? String(row.duration),
        },
        { header: "Base", key: "basePrice", type: "currency" },
        { header: "GST", key: "gstAmount", type: "currency" },
        { header: "Total", key: "totalAmount", type: "currency" },
        {
          header: "Payment",
          key: "paymentMethod",
          type: "text",
          render: (row) => MEMBERSHIP_PAYMENT_METHOD_LABELS[row.paymentMethod as MembershipPaymentMethod] ?? String(row.paymentMethod),
          exportValue: (row) => MEMBERSHIP_PAYMENT_METHOD_LABELS[row.paymentMethod as MembershipPaymentMethod] ?? String(row.paymentMethod),
        },
        { header: "Invoice No", key: "invoiceNumber", type: "text" },
      ];
    case "active":
      return [
        { header: "Membership ID", key: "membershipCode", type: "text" },
        { header: "Customer", key: "customerName", type: "text" },
        { header: "Mobile", key: "mobile", type: "text" },
        { header: "Plan", key: "planName", type: "text" },
        { header: "Start", key: "startDate", type: "date", render: (row) => formatDateOrDash(row.startDate) },
        { header: "Expiry", key: "expiryDate", type: "date", render: (row) => formatDateOrLifetime(row.expiryDate), exportValue: (row) => row.expiryDate ?? "Lifetime" },
        { header: "Days Left", key: "daysLeft", type: "number", render: (row) => (row.daysLeft === null ? "—" : String(row.daysLeft)), exportValue: (row) => row.daysLeft ?? "" },
        { header: "Total Paid", key: "totalPaid", type: "currency" },
      ];
    case "expired":
      return [
        { header: "Membership ID", key: "membershipCode", type: "text" },
        { header: "Customer", key: "customerName", type: "text" },
        { header: "Mobile", key: "mobile", type: "text" },
        { header: "Plan", key: "planName", type: "text" },
        { header: "Expired On", key: "expiredOn", type: "date", render: (row) => formatDateOrDash(row.expiredOn) },
        { header: "Terms", key: "termCount", type: "number" },
        { header: "Total Paid", key: "totalPaid", type: "currency" },
      ];
    case "renewals":
      return [
        { header: "Date", key: "date", type: "date" },
        { header: "Membership ID", key: "membershipCode", type: "text" },
        { header: "Customer", key: "customerName", type: "text" },
        { header: "Plan", key: "planName", type: "text" },
        { header: "Term #", key: "termNumber", type: "number" },
        { header: "New From", key: "newFrom", type: "date", render: (row) => formatDateOrDash(row.newFrom) },
        { header: "New To", key: "newTo", type: "date", render: (row) => formatDateOrLifetime(row.newTo), exportValue: (row) => row.newTo ?? "Lifetime" },
        { header: "Total", key: "totalAmount", type: "currency" },
        { header: "Gap (days)", key: "gapDays", type: "number", render: (row) => (row.gapDays === null ? "—" : String(row.gapDays)), exportValue: (row) => row.gapDays ?? "" },
      ];
    case "revenue":
      return [
        { header: "Month", key: "month", type: "text" },
        { header: "Plan", key: "planName", type: "text" },
        { header: "Base", key: "base", type: "currency" },
        { header: "GST", key: "gst", type: "currency" },
        { header: "Total", key: "total", type: "currency" },
        { header: "Count", key: "count", type: "number" },
        { header: "New", key: "newCount", type: "number" },
        { header: "Renewal", key: "renewalCount", type: "number" },
      ];
    case "discounts":
      return [
        { header: "Invoice Date", key: "invoiceDate", type: "date" },
        { header: "Invoice No", key: "invoiceNumber", type: "text" },
        { header: "Customer", key: "customerName", type: "text" },
        { header: "Membership ID", key: "membershipCode", type: "text" },
        { header: "Plan", key: "planName", type: "text" },
        { header: "Item", key: "itemName", type: "text" },
        { header: "Normal Price", key: "normalPrice", type: "currency" },
        { header: "Member Price", key: "memberPrice", type: "currency" },
        { header: "Discount", key: "discount", type: "currency" },
      ];
    case "retention":
      return [
        { header: "Membership ID", key: "membershipCode", type: "text" },
        { header: "Customer", key: "customerName", type: "text" },
        { header: "First Start", key: "firstStart", type: "date", render: (row) => formatDateOrDash(row.firstStart) },
        { header: "Terms", key: "termCount", type: "number" },
        { header: "Renewals", key: "renewals", type: "number" },
        { header: "Total Paid", key: "totalPaid", type: "currency" },
        { header: "Last Visit", key: "lastVisit", type: "date", render: (row) => formatDateOrDash(row.lastVisit) },
        { header: "Visits Since Start", key: "visitsSinceFirstStart", type: "number" },
      ];
  }
}

function summaryCardsFor(type: ReportType, summary: Record<string, unknown>): Array<{ label: string; value: string }> {
  switch (type) {
    case "sales":
      return [
        { label: "Sales", value: String(summary.count ?? 0) },
        { label: "Base Total", value: formatCurrency(summary.baseTotal as number) },
        { label: "GST Total", value: formatCurrency(summary.gstTotal as number) },
        { label: "Grand Total", value: formatCurrency(summary.grandTotal as number) },
      ];
    case "active":
      return [{ label: "Active Members", value: String(summary.activeCount ?? 0) }];
    case "expired":
      return [{ label: "Expired Members", value: String(summary.count ?? 0) }];
    case "renewals":
      return [
        { label: "Renewals", value: String(summary.renewalCount ?? 0) },
        { label: "Total", value: formatCurrency(summary.total as number) },
        { label: "Early Renewals", value: String(summary.earlyRenewalsCount ?? 0) },
      ];
    case "revenue":
      return [
        { label: "Base Total", value: formatCurrency(summary.baseTotal as number) },
        { label: "GST Total", value: formatCurrency(summary.gstTotal as number) },
        { label: "Grand Total", value: formatCurrency(summary.grandTotal as number) },
      ];
    case "discounts":
      return [
        { label: "Total Discount", value: formatCurrency(summary.totalDiscount as number) },
        { label: "Invoices", value: String(summary.invoiceCount ?? 0) },
        { label: "Avg / Invoice", value: formatCurrency(summary.averagePerInvoice as number) },
      ];
    case "retention":
      return [
        { label: "Renewal Rate", value: `${(((summary.renewalRate as number) ?? 0) * 100).toFixed(1)}%` },
        { label: "Visited Last 90 Days", value: String(summary.membersWithRecentVisit ?? 0) },
      ];
  }
}

/** Read-only Membership Reports: seven tabs over one shared API, each with its own filters, table and PDF/Excel export. */
export default function MembershipReportsPage() {
  const access = useAccess();

  const [activeTab, setActiveTab] = useState<ReportType>("sales");
  const [fromDate, setFromDate] = useState(defaultFromDate());
  const [toDate, setToDate] = useState(todayDateString());
  const [planId, setPlanId] = useState("");
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [plans, setPlans] = useState<PlanOption[]>([]);

  const [rows, setRows] = useState<Array<Record<string, unknown>>>([]);
  const [summary, setSummary] = useState<Record<string, unknown>>({});
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const timeout = setTimeout(() => {
      setSearch(query.trim());
      setPage(1);
    }, 300);

    return () => clearTimeout(timeout);
  }, [query]);

  function buildParams(forExport: boolean) {
    const params = new URLSearchParams();
    params.set("type", activeTab);
    if (USES_DATE_RANGE[activeTab]) {
      params.set("from", fromDate);
      params.set("to", toDate);
    }
    if (planId) params.set("plan", planId);
    if (USES_SEARCH[activeTab] && search) params.set("search", search);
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
      setError(null);

      const response = await fetch(`/api/memberships/reports?${buildParams(false).toString()}`, { cache: "no-store" });
      const payload = (await response.json().catch(() => null)) as {
        rows?: Array<Record<string, unknown>>;
        summary?: Record<string, unknown>;
        pagination?: { totalPages: number };
        error?: string;
      } | null;

      if (!active) return;

      if (!response.ok) {
        setError(payload?.error ?? "Unable to load this report.");
        setRows([]);
        setSummary({});
        setLoading(false);
        return;
      }

      setRows(payload?.rows ?? []);
      setSummary(payload?.summary ?? {});
      setTotalPages(payload?.pagination?.totalPages ?? 1);
      setLoading(false);
    }

    load();

    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab, fromDate, toDate, planId, search, page]);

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

  const columns = useMemo(() => columnsFor(activeTab), [activeTab]);
  const cards = useMemo(() => summaryCardsFor(activeTab, summary), [activeTab, summary]);

  async function getExportConfig(): Promise<ExportConfig> {
    const response = await fetch(`/api/memberships/reports?${buildParams(true).toString()}`, { cache: "no-store" });
    const data = (await response.json().catch(() => null)) as {
      rows?: Array<Record<string, unknown>>;
      summary?: Record<string, unknown>;
      error?: string;
    } | null;

    if (!response.ok || !data) {
      throw new Error(data?.error ?? "Unable to export this report.");
    }

    const exportRows = (data.rows ?? []).map((row) => {
      const mapped: Record<string, unknown> = {};
      for (const column of columns) {
        mapped[column.key] = column.exportValue ? column.exportValue(row) : row[column.key];
      }
      return mapped;
    });

    const tabLabel = TABS.find((tab) => tab.key === activeTab)?.label ?? "Report";
    const planName = planId ? plans.find((plan) => plan.id === planId)?.name ?? "" : "";
    const dateLabel = USES_DATE_RANGE[activeTab] ? formatPeriodRange(fromDate, toDate) : {};

    const byPlan = (data.summary?.byPlan ?? []) as Array<{ planName: string; total: number }>;

    return {
      title: `Membership ${tabLabel} Report`,
      salon: toExportSalonDetails(access),
      ...dateLabel,
      filtersLabel: formatFiltersLabel([
        planName ? { label: "Plan", value: planName } : null,
        search ? { label: "Search", value: search } : null,
      ]),
      generatedBy: access.userName,
      summary: summaryCardsFor(activeTab, data.summary ?? {}).map((card) => ({ label: card.label, value: card.value, type: "text" as const })),
      columns: columns.map((column) => ({ header: column.header, key: column.key, type: column.type })),
      rows: exportRows,
      extraSections:
        activeTab === "discounts" && byPlan.length > 0
          ? [
              {
                title: "Discounts By Plan",
                columns: [
                  { header: "Plan", key: "planName", type: "text" as const },
                  { header: "Total Discount", key: "total", type: "currency" as const },
                ],
                rows: byPlan,
              },
            ]
          : undefined,
      filename: `sczor-membership-${activeTab}`,
    };
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title="Membership Reports"
        breadcrumb={[{ label: "Dashboard", href: "/dashboard" }, { label: "Memberships", href: "/memberships" }, { label: "Reports" }]}
      />

      <div className="flex flex-wrap gap-1 rounded-xl border border-[var(--border)] bg-white p-1.5">
        {TABS.map((tab) => (
          <button
            key={tab.key}
            type="button"
            onClick={() => {
              setActiveTab(tab.key);
              setPage(1);
            }}
            className={`rounded-lg px-3 py-1.5 text-sm font-semibold transition ${
              activeTab === tab.key ? "bg-[var(--primary)] text-white" : "text-[var(--muted)] hover:bg-slate-50"
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--border)] bg-white p-3">
        <div className="flex flex-wrap items-center gap-2">
          {USES_SEARCH[activeTab] ? (
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search by name, mobile or ID"
              className="h-10 w-56 rounded-lg border border-[var(--border)] px-3 text-sm"
            />
          ) : null}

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

          {USES_DATE_RANGE[activeTab] ? (
            <>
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
            </>
          ) : null}

          <FilterChips
            chips={[
              planId ? { label: "Plan", value: plans.find((plan) => plan.id === planId)?.name ?? "", onClear: () => setPlanId("") } : null,
              search ? { label: "Search", value: search, onClear: () => { setQuery(""); setSearch(""); } } : null,
            ]}
          />
        </div>

        <ExportButtons getConfig={getExportConfig} />
      </div>

      {error ? <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div> : null}

      {cards.length > 0 ? (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {cards.map((card) => (
            <div key={card.label} className="rounded-xl border border-[var(--border)] bg-white p-3">
              <p className="text-xs font-medium text-[var(--muted)]">{card.label}</p>
              <p className="mt-1 text-lg font-bold text-[var(--foreground)]">{card.value}</p>
            </div>
          ))}
        </div>
      ) : null}

      {activeTab === "discounts" && Array.isArray(summary.byPlan) && (summary.byPlan as Array<{ planName: string; total: number }>).length > 0 ? (
        <div className="flex flex-wrap gap-2 rounded-xl border border-[var(--border)] bg-white p-3">
          <span className="text-xs font-semibold text-[var(--muted)]">By plan:</span>
          {(summary.byPlan as Array<{ planName: string; total: number }>).map((entry) => (
            <span key={entry.planName || "none"} className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-700">
              {entry.planName || "—"}: {formatCurrency(entry.total)}
            </span>
          ))}
        </div>
      ) : null}

      {loading ? (
        <div className="h-64 animate-pulse rounded-xl border border-[var(--border)] bg-white" />
      ) : rows.length === 0 ? (
        <EmptyState icon={<BarChart3 className="h-6 w-6" />} title="No data found" description="Adjust your filters or date range." />
      ) : (
        <div className="overflow-x-auto rounded-xl border border-[var(--border)] bg-white">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 text-xs uppercase tracking-[0.06em] text-[var(--muted)]">
              <tr>
                {columns.map((column) => (
                  <th key={column.key} className="whitespace-nowrap px-3 py-2">
                    {column.header}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row, index) => (
                <tr key={index} className="border-t border-[var(--border)]">
                  {columns.map((column) => (
                    <td key={column.key} className="whitespace-nowrap px-3 py-2">
                      {column.render
                        ? column.render(row)
                        : column.type === "currency"
                          ? formatCurrency(row[column.key] as number)
                          : column.type === "date"
                            ? formatDateOrDash(row[column.key])
                            : String(row[column.key] ?? "—")}
                    </td>
                  ))}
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
