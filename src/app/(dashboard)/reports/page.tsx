"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import {
  BarChart3,
  Boxes,
  Clock,
  PackageSearch,
  Scissors,
  TrendingDown,
  Users,
  Wallet,
} from "lucide-react";

import { DateRangePicker } from "@/components/reports/DateRangePicker";
import { ExportButtons } from "@/components/reports/ExportButtons";
import { FilterChips } from "@/components/reports/FilterChips";
import { RevenueChart } from "@/components/reports/RevenueChart";
import { StatCard } from "@/components/reports/StatCard";
import { useAccess } from "@/contexts/AccessContext";
import { checkCustomRange, getISTPresetRange, type DateRangePreset } from "@/lib/dateRange";
import { formatPeriodRange, toExportSalonDetails } from "@/lib/exportReport";

type ReportCard = {
  label: string;
  description: string;
  href: string;
  icon: typeof BarChart3;
};

const REPORT_CARDS: ReportCard[] = [
  { label: "Revenue", description: "Daily, weekly and monthly revenue trends.", href: "/reports/revenue", icon: BarChart3 },
  { label: "Staff", description: "Staff performance and service revenue.", href: "/reports/staff", icon: Users },
  { label: "Customers", description: "Customer analytics and retention.", href: "/reports/customers", icon: Users },
  { label: "Services", description: "Top services by count and revenue.", href: "/reports#top-services", icon: Scissors },
  { label: "Profit & Loss", description: "Income, expenses and net profit.", href: "/reports/profit-loss", icon: TrendingDown },
  { label: "Payroll", description: "Gross, deductions and net pay by staff.", href: "/reports/payroll", icon: Wallet },
  { label: "Inventory Summary", description: "Stock valuation and movement trends.", href: "/reports/inventory", icon: Boxes },
  { label: "Usage Report", description: "Stock used internally by period.", href: "/reports/inventory/usage", icon: PackageSearch },
  { label: "Wastage Report", description: "Stock wasted, with reasons.", href: "/reports/inventory/wastage", icon: PackageSearch },
  { label: "Attendance", description: "Present, absent, leave and week off.", href: "/attendance/reports", icon: Clock },
];

const REVENUE_CARDS: Array<{ preset: DateRangePreset; label: string }> = [
  { preset: "today", label: "Today's Revenue" },
  { preset: "week", label: "This Week's Revenue" },
  { preset: "month", label: "This Month's Revenue" },
  { preset: "year", label: "This Year's Revenue" },
];

function thisWeekRange() {
  const { fromStr, toStr } = getISTPresetRange("week");
  return { startDate: fromStr, endDate: toStr };
}

function formatCurrency(value: number) {
  return new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(value);
}

export default function ReportsOverviewPage() {
  const access = useAccess();
  const [range, setRange] = useState(thisWeekRange());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // null until that card's own request has succeeded.
  const [totals, setTotals] = useState<Array<number | null>>(() => REVENUE_CARDS.map(() => null));
  const [totalsError, setTotalsError] = useState<string | null>(null);

  const [daily, setDaily] = useState<Array<{ date: string; revenue: number }>>([]);
  const [services, setServices] = useState<Array<{ service: string; count: number; revenue: number; sharePercent: number }>>([]);

  const rangeCheck = checkCustomRange(range.startDate, range.endDate);
  const rangeError = rangeCheck.ok ? null : rangeCheck.error;

  // Each card asks for its own IST period, whatever range is selected below.
  useEffect(() => {
    let active = true;

    async function loadTotal({ preset }: (typeof REVENUE_CARDS)[number]) {
      try {
        const { fromStr, toStr } = getISTPresetRange(preset);
        const params = new URLSearchParams({ startDate: fromStr, endDate: toStr });
        const response = await fetch(`/api/reports/revenue?${params.toString()}`, { cache: "no-store" });
        const payload = (await response.json().catch(() => null)) as { totals?: { grossRevenue: number } } | null;
        return response.ok ? (payload?.totals?.grossRevenue ?? null) : null;
      } catch {
        return null;
      }
    }

    async function loadTotals() {
      const results = await Promise.all(REVENUE_CARDS.map(loadTotal));

      if (!active) {
        return;
      }

      setTotals(results);
      setTotalsError(results.includes(null) ? "Unable to load some revenue totals. Please reload the page." : null);
    }

    loadTotals();

    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (rangeError) {
      return;
    }

    let active = true;

    async function load() {
      setLoading(true);
      setError(null);

      const params = new URLSearchParams({
        startDate: range.startDate,
        endDate: range.endDate,
      });

      const [overviewResp, servicesResp] = await Promise.all([
        fetch(`/api/reports/revenue?${params.toString()}`, { cache: "no-store" }),
        fetch(`/api/reports/services?${params.toString()}`, { cache: "no-store" }),
      ]);

      const overviewPayload = (await overviewResp.json().catch(() => null)) as
        | {
            error?: string;
            daily?: Array<{ date: string; revenue: number }>;
          }
        | null;
      const servicesPayload = (await servicesResp.json().catch(() => null)) as
        | { error?: string; items?: Array<{ service: string; count: number; revenue: number; sharePercent: number }> }
        | null;

      if (!active) {
        return;
      }

      if (!overviewResp.ok || !servicesResp.ok) {
        setError(overviewPayload?.error ?? servicesPayload?.error ?? "Unable to load reports.");
        setLoading(false);
        return;
      }

      setDaily((overviewPayload?.daily ?? []).map((item) => ({ date: item.date, revenue: item.revenue })));
      setServices(servicesPayload?.items ?? []);
      setLoading(false);
    }

    load();

    return () => {
      active = false;
    };
  }, [range.startDate, range.endDate, rangeError]);

  const chartData = useMemo(() => daily.map((item) => ({ label: item.date.slice(5), value: item.revenue })), [daily]);
  const periodLabels = formatPeriodRange(range.startDate, range.endDate);

  return (
    <div className="space-y-5">
      {error ? <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div> : null}

      <header className="flex flex-col gap-3 rounded-xl border border-[var(--border)] bg-white p-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[var(--foreground)]">Reports & Analytics</h1>
        </div>
        <DateRangePicker value={range} onChange={setRange} />
      </header>

      <section className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        {REPORT_CARDS.map((card) => {
          const Icon = card.icon;

          return (
            <Link
              key={card.label}
              href={card.href}
              className="flex flex-col gap-2 rounded-xl border border-[var(--border)] bg-white p-4 transition hover:border-[var(--primary)] hover:shadow-sm"
            >
              <span className="inline-flex h-9 w-9 items-center justify-center rounded-lg bg-[#0D1B3E]/5 text-[#0D1B3E]">
                <Icon className="h-4.5 w-4.5" />
              </span>
              <span className="text-sm font-semibold text-[var(--foreground)]">{card.label}</span>
              <span className="text-xs text-[var(--muted)]">{card.description}</span>
            </Link>
          );
        })}
      </section>

      {totalsError ? <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{totalsError}</div> : null}

      <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {REVENUE_CARDS.map((card, index) => {
          const total = totals[index];
          return <StatCard key={card.preset} label={card.label} value={total === null ? "\u2014" : formatCurrency(total)} />;
        })}
      </section>

      {rangeError ? (
        <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{rangeError}</div>
      ) : loading ? (
        <div className="h-72 animate-pulse rounded-xl border border-[var(--border)] bg-white" />
      ) : (
        <>
          <RevenueChart title="Daily Revenue" data={chartData} />

          <section id="top-services" className="rounded-xl border border-[var(--border)] bg-white p-4 scroll-mt-20">
            <div className="mb-3 flex items-center justify-between gap-2">
              <h2 className="text-base font-semibold text-[var(--foreground)]">Top Services</h2>
              <div className="flex items-center gap-3">
                <Link href="/reports/revenue" className="text-xs font-semibold text-[var(--primary)]">View detailed revenue report</Link>
                <FilterChips
                  chips={[
                    { label: "Date Range", value: `${periodLabels.fromDateLabel} to ${periodLabels.toDateLabel}`, onClear: () => setRange(thisWeekRange()) },
                  ]}
                />
                <ExportButtons
                  getConfig={() => ({
                    title: "Top Services Report",
                    salon: toExportSalonDetails(access),
                    ...periodLabels,
                    generatedBy: access.userName,
                    columns: [
                      { header: "Service", key: "service", type: "text" },
                      { header: "Count", key: "count", type: "number" },
                      { header: "Revenue", key: "revenue", type: "currency" },
                      { header: "% of Total", key: "sharePercent", type: "percent" },
                    ],
                    rows: services,
                    filename: `sczor-top-services-${range.startDate}_to_${range.endDate}`,
                  })}
                />
              </div>
            </div>

            {services.length === 0 ? (
              <p className="text-sm text-[var(--muted)]">No service revenue data in this period.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="min-w-[640px] w-full text-left text-sm">
                  <thead className="text-xs uppercase tracking-[0.08em] text-[var(--muted)]">
                    <tr>
                      <th className="py-2">Service</th>
                      <th className="py-2">Count</th>
                      <th className="py-2">Revenue</th>
                      <th className="py-2">% of Total</th>
                    </tr>
                  </thead>
                  <tbody>
                    {services.map((row) => (
                      <tr key={row.service} className="border-t border-[var(--border)]">
                        <td className="py-2 font-semibold">{row.service}</td>
                        <td className="py-2">{row.count}</td>
                        <td className="py-2">{formatCurrency(row.revenue)}</td>
                        <td className="py-2">{row.sharePercent}%</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
