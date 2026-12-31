"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import {
  BarChart3,
  CalendarPlus,
  ChevronDown,
  Clock3,
  CreditCard,
  IndianRupee,
  UserPlus,
  Users,
} from "lucide-react";

import { AppointmentBarChart, type AppointmentBreakdownPoint } from "@/components/charts/AppointmentBarChart";
import { CustomerGrowthChart, type CustomerGrowthPoint } from "@/components/charts/CustomerGrowthChart";
import { LoyaltyTierDonut, type LoyaltyTierPoint } from "@/components/charts/LoyaltyTierDonut";
import { PaymentMethodDonut, type PaymentMethodPoint } from "@/components/charts/PaymentMethodDonut";
import { RevenueTrendChart, type RevenueTrendPoint } from "@/components/charts/RevenueTrendChart";
import { ServicePopularityDonut, type ServicePopularityPoint } from "@/components/charts/ServicePopularityDonut";
import { StaffPerformanceBarChart, type StaffPerformancePoint } from "@/components/charts/StaffPerformanceBarChart";
import { LowStockWidget } from "@/components/inventory/LowStockWidget";
import { PayrollStatusWidget } from "@/components/payroll/PayrollStatusWidget";
import { getAttendanceStatusStyle, getInactiveStaffLabel } from "@/lib/attendanceStatus";
import { checkCustomRange } from "@/lib/dateRange";
import { formatClockTime12Hour } from "@/lib/time";

type DashboardStats = {
  todayAppointments: number;
  todayRevenue: number;
  newCustomers: number;
  staffPresent: number;
  totalStaff: number;
  staffPresentIsAverage?: boolean;
  range?: string;
};

type DashboardAppointment = {
  id: string;
  appointmentTime: string;
  status: "BOOKED" | "IN_PROGRESS" | "COMPLETED" | "CANCELLED" | "BILLED";
  customer: {
    name: string;
  };
  serviceName: string;
  staffName: string;
};

type StaffAvailability = {
  id: string;
  name: string;
  designation: string;
  status: "ACTIVE" | "INACTIVE";
  displayStatus: "PRESENT" | "ABSENT" | "LEAVE" | "WEEK_OFF" | "HALF_DAY" | "NOT_MARKED" | "INACTIVE";
  todayAttendance: "PRESENT" | "ABSENT" | "LEAVE" | "WEEK_OFF" | "HALF_DAY" | null;
  todayAppointments: number;
  totalAppointments: number;
};

type DashboardRange = "today" | "week" | "month" | "year" | "custom";

const rangeLabel: Record<DashboardRange, string> = {
  today: "Today",
  week: "This Week",
  month: "This Month",
  year: "This Year",
  custom: "Custom",
};

type ChartsRange = "today" | "7d" | "30d" | "month";

const chartsRangeLabel: Record<ChartsRange, string> = {
  today: "Today",
  "7d": "7 Days",
  "30d": "30 Days",
  month: "This Month",
};

type ChartsData = {
  revenueTrend: RevenueTrendPoint[];
  appointmentBreakdown: AppointmentBreakdownPoint[];
  servicePopularity: ServicePopularityPoint[];
  customerGrowth: CustomerGrowthPoint[];
  staffPerformance: StaffPerformancePoint[];
  paymentMethodSplit: PaymentMethodPoint[];
  loyaltyTierDistribution: LoyaltyTierPoint[];
};

const defaultChartsData: ChartsData = {
  revenueTrend: [],
  appointmentBreakdown: [],
  servicePopularity: [],
  customerGrowth: [],
  staffPerformance: [],
  paymentMethodSplit: [],
  loyaltyTierDistribution: [],
};

const defaultStats: DashboardStats = {
  todayAppointments: 0,
  todayRevenue: 0,
  newCustomers: 0,
  staffPresent: 0,
  totalStaff: 0,
};

function toInitials(name: string) {
  return name
    .split(" ")
    .map((part) => part[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
}

function formatCurrency(value: number) {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 0,
  }).format(value);
}

function statusChip(status: DashboardAppointment["status"]) {
  if (status === "IN_PROGRESS") {
    return {
      label: "In Progress",
      className: "bg-amber-50 text-amber-700 border-amber-200",
    };
  }

  if (status === "COMPLETED" || status === "BILLED") {
    return {
      label: "Completed",
      className: "bg-emerald-50 text-emerald-700 border-emerald-200",
    };
  }

  if (status === "CANCELLED") {
    return {
      label: "Cancelled",
      className: "bg-red-50 text-red-700 border-red-200",
    };
  }

  return {
    label: "Booked",
    className: "bg-blue-50 text-blue-700 border-blue-200",
  };
}

function staffStatus(status: StaffAvailability["displayStatus"]) {
  if (status === "INACTIVE") {
    return {
      label: getInactiveStaffLabel(),
      dot: "bg-slate-400",
    };
  }

  const style = getAttendanceStatusStyle(status === "NOT_MARKED" ? "NOT_MARKED" : status);
  return { label: style.label, dot: style.dotClassName };
}

function SectionCard({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return <section className={`rounded-xl border border-[var(--border)] bg-white ${className}`}>{children}</section>;
}

// Reused label for the current selected period, e.g. "This Week" or "Sep 1 - Sep 7" for a custom range.
function getPeriodLabel(range: DashboardRange, customFrom: string, customTo: string): string {
  if (range === "custom") {
    if (customFrom && customTo) {
      const formatDate = (iso: string) =>
        new Date(`${iso}T00:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric" });
      return `${formatDate(customFrom)} - ${formatDate(customTo)}`;
    }

    return "Custom Range";
  }

  return rangeLabel[range];
}

function getCardTitle(
  metric: "appointments" | "revenue" | "customers",
  range: DashboardRange,
  periodLabel: string,
): string {
  if (range === "custom") {
    const metricName = metric === "appointments" ? "Appointments" : metric === "revenue" ? "Revenue" : "New Customers";
    return `${metricName} (${periodLabel})`;
  }

  if (metric === "appointments") {
    return `${periodLabel}'s Appointments`;
  }

  if (metric === "revenue") {
    return `Revenue ${periodLabel}`;
  }

  return `New Customers ${periodLabel}`;
}

function DashboardSkeleton() {
  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {[0, 1, 2, 3].map((item) => (
          <div key={item} className="h-36 animate-pulse rounded-xl border border-[var(--border)] bg-white" />
        ))}
      </div>
      <div className="grid gap-6 xl:grid-cols-5">
        <div className="h-80 animate-pulse rounded-xl border border-[var(--border)] bg-white xl:col-span-3" />
        <div className="h-80 animate-pulse rounded-xl border border-[var(--border)] bg-white xl:col-span-2" />
      </div>
      <div className="h-20 animate-pulse rounded-xl border border-[var(--border)] bg-white" />
    </div>
  );
}

export default function DashboardPage() {
  const [selectedRange, setSelectedRange] = useState<DashboardRange>("today");
  const [customFrom, setCustomFrom] = useState("");
  const [customTo, setCustomTo] = useState("");
  const [stats, setStats] = useState<DashboardStats>(defaultStats);
  const [appointments, setAppointments] = useState<DashboardAppointment[]>([]);
  const [appointmentsExpanded, setAppointmentsExpanded] = useState(false);
  const [staff, setStaff] = useState<StaffAvailability[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [chartsRange, setChartsRange] = useState<ChartsRange>("30d");
  const [chartsData, setChartsData] = useState<ChartsData>(defaultChartsData);
  const [chartsLoading, setChartsLoading] = useState(true);
  const [chartsError, setChartsError] = useState<string | null>(null);

  const customCheck = selectedRange === "custom" ? checkCustomRange(customFrom, customTo) : null;
  const rangeError = customCheck && !customCheck.ok ? customCheck.error : null;

  // null while the custom range is invalid, so no stats are requested for it.
  const statsUrl = rangeError
    ? null
    : `/api/dashboard/stats?${new URLSearchParams({
        range: selectedRange,
        ...(selectedRange === "custom" ? { from: customFrom, to: customTo } : {}),
      }).toString()}`;

  useEffect(() => {
    let active = true;

    async function loadDashboard() {
      setLoading(true);
      setError(null);

      try {
        const [statsResponse, appointmentsResponse, staffResponse] = await Promise.all([
          statsUrl ? fetch(statsUrl, { cache: "no-store" }) : null,
          fetch("/api/dashboard/today-appointments", { cache: "no-store" }),
          fetch("/api/dashboard/staff-availability", { cache: "no-store" }),
        ]);

        // Stats and appointments are required
        if ((statsResponse && !statsResponse.ok) || !appointmentsResponse.ok) {
          const failedEndpoints: string[] = [];
          if (statsResponse && !statsResponse.ok) failedEndpoints.push(`stats (${statsResponse.status})`);
          if (!appointmentsResponse.ok) failedEndpoints.push(`appointments (${appointmentsResponse.status})`);
          
          console.error("Dashboard data loading failed:", failedEndpoints.join(", "));
          throw new Error("Unable to load dashboard data.");
        }

        // Staff is optional; if it fails, continue with empty staff
        let staffData: StaffAvailability[] = [];
        if (!staffResponse.ok) {
          console.warn(`Staff availability failed (${staffResponse.status}), continuing without staff data`);
        }

        // Parse required responses
        const statsData = statsResponse ? ((await statsResponse.json()) as DashboardStats) : defaultStats;
        const data = (await appointmentsResponse.json()) as DashboardAppointment[] | { appointments: DashboardAppointment[] };
        const appointmentsData = Array.isArray(data) ? data : data.appointments ?? [];

        // Parse optional staff response
        if (staffResponse.ok) {
          const staffJson = (await staffResponse.json()) as StaffAvailability[] | { staff: StaffAvailability[] };
          staffData = Array.isArray(staffJson) ? staffJson : staffJson.staff ?? [];
        }

        if (!active) {
          return;
        }

        setStats(statsData);
        setAppointments(appointmentsData);
        setStaff(staffData);
      } catch (loadError) {
        if (!active) {
          return;
        }

        console.error(loadError);
        setError("We could not load your dashboard right now.");
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    }

    loadDashboard();

    return () => {
      active = false;
    };
  }, [statsUrl]);

  useEffect(() => {
    if (!statsUrl) {
      return;
    }

    const url = statsUrl;

    function refreshStats() {
      void fetch(url, { cache: "no-store" })
        .then((r) => (r.ok ? (r.json() as Promise<DashboardStats>) : null))
        .then((data) => {
          if (data) setStats(data);
        })
        .catch(() => null);
    }

    const interval = setInterval(refreshStats, 60_000);
    window.addEventListener("focus", refreshStats);
    return () => {
      clearInterval(interval);
      window.removeEventListener("focus", refreshStats);
    };
  }, [statsUrl]);

  useEffect(() => {
    let active = true;

    async function loadCharts() {
      setChartsLoading(true);
      setChartsError(null);

      try {
        const response = await fetch(`/api/dashboard/charts?${new URLSearchParams({ range: chartsRange }).toString()}`, {
          cache: "no-store",
        });

        if (!response.ok) {
          const errorData = await response.json().catch(() => ({}));
          const errorMessage = errorData.error || errorData.message || "Unable to load chart data.";
          throw new Error(errorMessage);
        }

        const data = (await response.json()) as ChartsData;

        if (active) {
          setChartsData(data);
          setChartsError(null);
        }
      } catch (loadError) {
        const message = loadError instanceof Error ? loadError.message : "Unable to load chart data.";
        console.error("Charts error:", loadError);
        if (active) {
          setChartsError(message);
        }
      } finally {
        if (active) {
          setChartsLoading(false);
        }
      }
    }

    loadCharts();

    return () => {
      active = false;
    };
  }, [chartsRange]);

  const periodLabel = useMemo(
    () => getPeriodLabel(selectedRange, customFrom, customTo),
    [selectedRange, customFrom, customTo],
  );

  const staffStatusCounts = useMemo(() => {
    const counts: Record<string, number> = {
      PRESENT: 0,
      ABSENT: 0,
      LEAVE: 0,
      WEEK_OFF: 0,
      HALF_DAY: 0,
      NOT_MARKED: 0,
      INACTIVE: 0,
    };

    for (const member of staff) {
      counts[member.displayStatus] = (counts[member.displayStatus] ?? 0) + 1;
    }

    return counts;
  }, [staff]);

  const statCards = useMemo(
    () => [
      {
        key: "appointments",
        icon: CalendarPlus,
        label: getCardTitle("appointments", selectedRange, periodLabel),
        value: rangeError ? "—" : stats.todayAppointments.toString(),
        trend: periodLabel,
        trendTone: "text-emerald-600",
      },
      {
        key: "revenue",
        icon: IndianRupee,
        label: getCardTitle("revenue", selectedRange, periodLabel),
        value: rangeError ? "—" : formatCurrency(stats.todayRevenue),
        trend: periodLabel,
        trendTone: "text-emerald-600",
      },
      {
        key: "customers",
        icon: UserPlus,
        label: getCardTitle("customers", selectedRange, periodLabel),
        value: rangeError ? "—" : stats.newCustomers.toString(),
        trend: periodLabel,
        trendTone: "text-slate-500",
      },
      {
        key: "staff",
        icon: Users,
        label: "Staff Present",
        value: rangeError ? "—" : `${stats.staffPresent}/${stats.totalStaff}`,
        trend: stats.staffPresentIsAverage ? `${periodLabel} \u00b7 avg/day` : periodLabel,
        trendTone: "text-slate-500",
      },
    ],
    [stats, selectedRange, periodLabel, rangeError],
  );

  if (loading) {
    return <DashboardSkeleton />;
  }

  return (
    <div className="space-y-6">
      {error ? (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>
      ) : null}

      <SectionCard className="p-3">
        <div className="flex flex-wrap items-center gap-2">
          {(["today", "week", "month", "year", "custom"] as DashboardRange[]).map((range) => (
            <button
              key={range}
              type="button"
              onClick={() => setSelectedRange(range)}
              className={[
                "inline-flex h-9 items-center rounded-lg border px-3 text-sm font-semibold",
                selectedRange === range
                  ? "border-slate-900 bg-slate-900 text-white"
                  : "border-[var(--border)] bg-white text-[var(--foreground)] hover:border-[var(--accent)]",
              ].join(" ")}
            >
              {rangeLabel[range]}
            </button>
          ))}

          {selectedRange === "custom" ? (
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="date"
                value={customFrom}
                onChange={(event) => setCustomFrom(event.target.value)}
                className="h-9 rounded-lg border border-[var(--border)] px-2 text-sm"
              />
              <input
                type="date"
                value={customTo}
                onChange={(event) => setCustomTo(event.target.value)}
                className="h-9 rounded-lg border border-[var(--border)] px-2 text-sm"
              />
            </div>
          ) : null}
        </div>
        {rangeError ? (
          <p role="alert" className="mt-2 text-sm text-red-700">
            {rangeError}
          </p>
        ) : null}
      </SectionCard>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {statCards.map((card) => {
          const Icon = card.icon;

          return (
            <SectionCard key={card.key} className="p-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-[13px] font-medium text-[var(--muted)]">{card.label}</p>
                  <p className="mt-3 text-[28px] font-bold leading-none text-[var(--foreground)]">{card.value}</p>
                  <p className={`mt-3 text-xs font-medium ${card.trendTone}`}>{card.trend}</p>
                </div>
                <div className="flex h-10 w-10 items-center justify-center rounded-full bg-blue-50 text-[var(--primary)]">
                  <Icon className="h-5 w-5" />
                </div>
              </div>
            </SectionCard>
          );
        })}
      </div>

      <div className="grid items-start gap-6 xl:grid-cols-5">
        <SectionCard className="xl:col-span-3">
          <div className="flex items-center justify-between border-b border-[var(--border)] px-5 py-4">
            <h2 className="text-base font-semibold text-[var(--foreground)]">Today&apos;s Appointments</h2>
            <Link href="/appointments" className="text-sm font-semibold text-[var(--accent)] hover:text-[var(--primary)]">
              View All
            </Link>
          </div>

          {appointments.length === 0 ? (
            <div className="flex h-56 flex-col items-center justify-center gap-3 px-4 text-center">
              <Clock3 className="h-8 w-8 text-slate-300" />
              <p className="text-sm font-medium text-[var(--foreground)]">No appointments scheduled for today.</p>
              <p className="text-sm text-[var(--muted)]">Create a new booking to get today&apos;s schedule started.</p>
            </div>
          ) : (
            <div>
              <table className="min-w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-[var(--border)] text-xs uppercase tracking-[0.08em] text-[var(--muted)]">
                    <th className="px-5 py-3 font-semibold">Time</th>
                    <th className="px-5 py-3 font-semibold">Customer</th>
                    <th className="px-5 py-3 font-semibold">Service</th>
                    <th className="px-5 py-3 font-semibold">Staff</th>
                    <th className="px-5 py-3 font-semibold">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {appointments.slice(0, 5).map((appointment) => {
                    const chip = statusChip(appointment.status);

                    return (
                      <tr key={appointment.id} className="border-b border-slate-100 last:border-b-0">
                        <td className="px-5 py-3 font-medium text-[var(--foreground)]">{formatClockTime12Hour(appointment.appointmentTime)}</td>
                        <td className="px-5 py-3 text-[var(--foreground)]">{appointment.customer.name}</td>
                        <td className="px-5 py-3 text-[var(--foreground)]">{appointment.serviceName}</td>
                        <td className="px-5 py-3 text-[var(--foreground)]">{appointment.staffName}</td>
                        <td className="px-5 py-3">
                          <span className={`inline-flex rounded-full border px-2.5 py-1 text-xs font-semibold ${chip.className}`}>
                            {chip.label}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>

              {appointmentsExpanded ? (
                <div className="overflow-hidden transition-all duration-300">
                  <table className="min-w-full text-left text-sm">
                    <tbody>
                      {appointments.slice(5).map((appointment) => {
                        const chip = statusChip(appointment.status);

                        return (
                          <tr key={appointment.id} className="border-b border-slate-100 last:border-b-0">
                            <td className="px-5 py-3 font-medium text-[var(--foreground)]">{formatClockTime12Hour(appointment.appointmentTime)}</td>
                            <td className="px-5 py-3 text-[var(--foreground)]">{appointment.customer.name}</td>
                            <td className="px-5 py-3 text-[var(--foreground)]">{appointment.serviceName}</td>
                            <td className="px-5 py-3 text-[var(--foreground)]">{appointment.staffName}</td>
                            <td className="px-5 py-3">
                              <span className={`inline-flex rounded-full border px-2.5 py-1 text-xs font-semibold ${chip.className}`}>
                                {chip.label}
                              </span>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              ) : null}

              {appointments.length > 5 ? (
                <div className="border-t border-[var(--border)] px-5 py-3">
                  <button
                    type="button"
                    onClick={() => setAppointmentsExpanded(!appointmentsExpanded)}
                    className="text-sm font-semibold text-[var(--accent)] hover:text-[var(--primary)] transition-colors flex items-center gap-1"
                  >
                    {appointmentsExpanded ? "Show Less" : `View More (${appointments.length - 5} more)`}
                    <ChevronDown className={`h-4 w-4 transition-transform ${appointmentsExpanded ? "rotate-180" : ""}`} />
                  </button>
                </div>
              ) : null}
            </div>
          )}
        </SectionCard>

        <SectionCard className="xl:col-span-2">
          <div className="border-b border-[var(--border)] px-5 py-4">
            <h2 className="text-base font-semibold text-[var(--foreground)]">Staff Availability</h2>
          </div>

          <div className="p-4">
            {staff.length === 0 ? (
              <div className="rounded-xl border border-dashed border-[var(--border)] p-4 text-center text-sm text-[var(--muted)]">
                No active staff members found.
              </div>
            ) : (
              <>
                <div className="mb-3 flex flex-wrap gap-2">
                  {(["PRESENT", "ABSENT", "LEAVE", "WEEK_OFF", "HALF_DAY", "NOT_MARKED"] as const).map((key) => {
                    const style = staffStatus(key);
                    const count = staffStatusCounts[key] ?? 0;

                    if (count === 0) {
                      return null;
                    }

                    return (
                      <span
                        key={key}
                        className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border)] bg-slate-50 px-2.5 py-1 text-xs font-medium text-[var(--foreground)]"
                      >
                        <span className={`h-2 w-2 rounded-full ${style.dot}`} />
                        {style.label}: {count}
                      </span>
                    );
                  })}
                </div>
                <div className="staff-scroll staff-scroll-container max-h-[320px] space-y-3 overflow-y-auto bg-transparent pr-1">
                  {staff.map((member) => {
                    const status = staffStatus(member.displayStatus);

                    return (
                      <div key={member.id} className="flex items-center justify-between rounded-xl border border-[var(--border)] bg-transparent px-3 py-3">
                        <div className="flex min-w-0 items-center gap-3">
                          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-blue-100 text-xs font-semibold text-[var(--primary)]">
                            {toInitials(member.name)}
                          </div>
                          <div className="min-w-0">
                            <p className="truncate text-sm font-semibold text-[var(--foreground)]">{member.name}</p>
                            <p className="truncate text-xs text-[var(--muted)]">{member.designation}</p>
                          </div>
                        </div>
                        <div className="text-right">
                          <p className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--foreground)]">
                            <span className={`h-2.5 w-2.5 rounded-full ${status.dot}`} />
                            {status.label}
                          </p>
                          <p className="mt-1 text-xs text-[var(--muted)]">
                            {member.todayAppointments} today · {member.totalAppointments} total
                          </p>
                        </div>
                      </div>
                    );
                  })}
                </div>
                {staff.length > 5 ? <p className="mt-2 text-center text-xs text-[var(--muted)]">Scroll to see more</p> : null}
              </>
            )}
          </div>
        </SectionCard>
      </div>

      <div className="grid gap-6 xl:grid-cols-2">
        <LowStockWidget />
        <PayrollStatusWidget />
      </div>

      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-lg font-semibold text-[var(--foreground)]">Analytics Overview</h2>
          <div className="flex flex-wrap items-center gap-2">
            {(["today", "7d", "30d", "month"] as ChartsRange[]).map((range) => (
              <button
                key={range}
                type="button"
                onClick={() => setChartsRange(range)}
                className={[
                  "inline-flex h-9 items-center rounded-lg border px-3 text-sm font-semibold",
                  chartsRange === range
                    ? "border-slate-900 bg-slate-900 text-white"
                    : "border-[var(--border)] bg-white text-[var(--foreground)] hover:border-[var(--accent)]",
                ].join(" ")}
              >
                {chartsRangeLabel[range]}
              </button>
            ))}
          </div>
        </div>

        {chartsError ? (
          <div className="rounded-lg border border-red-200 bg-red-50 p-6 text-center">
            <p className="text-sm text-red-800">{chartsError}</p>
          </div>
        ) : (
          <>
            <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
              <RevenueTrendChart data={chartsData.revenueTrend} loading={chartsLoading} />
              <AppointmentBarChart data={chartsData.appointmentBreakdown} loading={chartsLoading} />
            </div>

            <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
              <ServicePopularityDonut data={chartsData.servicePopularity} loading={chartsLoading} />
              <CustomerGrowthChart data={chartsData.customerGrowth} loading={chartsLoading} />
            </div>

            <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
              <StaffPerformanceBarChart data={chartsData.staffPerformance} loading={chartsLoading} />
              <PaymentMethodDonut data={chartsData.paymentMethodSplit} loading={chartsLoading} />
            </div>

            <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
              <LoyaltyTierDonut data={chartsData.loyaltyTierDistribution} loading={chartsLoading} />
            </div>
          </>
        )}
      </div>

      <SectionCard className="p-4">
        <h2 className="mb-3 text-base font-semibold text-[var(--foreground)]">Quick Actions</h2>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <Link
            href="/appointments/new"
            className="inline-flex items-center justify-center gap-2 rounded-xl border border-blue-200 bg-blue-50 px-4 py-3 text-sm font-semibold text-[var(--primary)] hover:bg-blue-100"
          >
            <CalendarPlus className="h-4 w-4" />
            New Appointment
          </Link>
          <Link
            href="/customers/new"
            className="inline-flex items-center justify-center gap-2 rounded-xl border border-[var(--border)] bg-white px-4 py-3 text-sm font-semibold text-[var(--foreground)] hover:border-[var(--accent)] hover:text-[var(--accent)]"
          >
            <UserPlus className="h-4 w-4" />
            Add Customer
          </Link>
          <Link
            href="/billing"
            className="inline-flex items-center justify-center gap-2 rounded-xl border border-[var(--border)] bg-white px-4 py-3 text-sm font-semibold text-[var(--foreground)] hover:border-[var(--accent)] hover:text-[var(--accent)]"
          >
            <CreditCard className="h-4 w-4" />
            Open POS
          </Link>
          <Link
            href="/reports"
            className="inline-flex items-center justify-center gap-2 rounded-xl border border-[var(--border)] bg-white px-4 py-3 text-sm font-semibold text-[var(--foreground)] hover:border-[var(--accent)] hover:text-[var(--accent)]"
          >
            <BarChart3 className="h-4 w-4" />
            View Reports
          </Link>
        </div>
      </SectionCard>
    </div>
  );
}