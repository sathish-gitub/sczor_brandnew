"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useSession } from "next-auth/react";
import { useEffect, useState } from "react";

import { MembershipCardPreview } from "@/components/memberships/MembershipCardPreview";
import { EmptyState } from "@/components/ui/EmptyState";
import { PageHeader } from "@/components/ui/PageHeader";
import { ToggleSwitch } from "@/components/ui/ToggleSwitch";
import { useToast } from "@/components/ui/Toast";
import { MEMBERSHIP_DURATION_INFO, type MembershipDuration, type MembershipPaymentMethod } from "@/lib/memberships";
import { MEMBERSHIP_EFFECTIVE_STATE_LABELS, type MembershipEffectiveState } from "@/lib/membershipState";
import { formatISTDateDDMMYYYY } from "@/lib/time";

type Term = {
  id: string;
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
  cardTheme: string | null;
};

type StatusLog = {
  id: string;
  fromStatus: string;
  toStatus: string;
  reason: string | null;
  changedAt: string;
  changedByName: string | null;
};

type MembershipDetail = {
  id: string;
  membershipCode: string;
  mobile: string;
  status: "ACTIVE" | "INACTIVE";
  effectiveState: MembershipEffectiveState;
  customer: { id: string; name: string; mobile: string; email: string | null } | null;
  latestTerm: Term | null;
  terms: Term[];
  statusLogs: StatusLog[];
};

/** Membership detail: the card, current status, the term history, and the status change log. */
export default function MembershipDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { data: session } = useSession();
  const { showToast } = useToast();
  const isOwner = session?.user?.role === "OWNER";

  const [membership, setMembership] = useState<MembershipDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  async function reload() {
    const response = await fetch(`/api/memberships/${id}`, { cache: "no-store" });
    const payload = (await response.json().catch(() => null)) as { membership?: MembershipDetail; error?: string } | null;

    if (!response.ok) {
      showToast({ variant: "error", title: "Unable to update membership", message: payload?.error });
      return;
    }

    setMembership(payload?.membership ?? null);
  }

  useEffect(() => {
    let active = true;

    async function run() {
      setLoading(true);
      const response = await fetch(`/api/memberships/${id}`, { cache: "no-store" });
      const payload = (await response.json().catch(() => null)) as { membership?: MembershipDetail; error?: string } | null;

      if (!active) return;

      if (!response.ok) {
        showToast({ variant: "error", title: "Unable to load membership", message: payload?.error });
        setLoading(false);
        return;
      }

      setMembership(payload?.membership ?? null);
      setLoading(false);
    }

    run();

    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  async function changeStatus(nextStatus: "ACTIVE" | "INACTIVE") {
    setBusy(true);
    const response = await fetch(`/api/memberships/${id}/status`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status: nextStatus }),
    });
    const payload = (await response.json().catch(() => null)) as { error?: string } | null;

    if (!response.ok) {
      showToast({ variant: "error", title: "Unable to update status", message: payload?.error });
      setBusy(false);
      return;
    }

    await reload();
    setBusy(false);
  }

  if (loading) {
    return <div className="h-64 animate-pulse rounded-xl border border-[var(--border)] bg-white" />;
  }

  if (!membership) {
    return <EmptyState title="Membership not found" description="It may have been removed or you don't have access." />;
  }

  const latest = membership.latestTerm;
  const validityLabel = latest
    ? latest.duration === "ONE_TIME"
      ? "Lifetime"
      : `Valid until ${latest.expiryDate ? formatISTDateDDMMYYYY(latest.expiryDate) : MEMBERSHIP_DURATION_INFO[latest.duration].label}`
    : undefined;

  return (
    <div className="space-y-4">
      <PageHeader
        title={membership.membershipCode}
        breadcrumb={[{ label: "Dashboard", href: "/dashboard" }, { label: "Memberships", href: "/memberships" }, { label: membership.membershipCode }]}
      />

      <div className="grid gap-4 lg:grid-cols-[1fr_1.4fr]">
        <div className="space-y-3">
          {latest ? (
            <MembershipCardPreview
              planName={latest.planName}
              cardTheme={latest.cardTheme ?? "GOLD"}
              duration={latest.duration}
              memberName={membership.customer?.name}
              membershipId={membership.membershipCode}
              validityLabel={validityLabel}
            />
          ) : null}

          <div className="rounded-xl border border-[var(--border)] bg-white p-4 text-sm">
            <p className="text-xs font-semibold uppercase text-[var(--muted)]">Customer</p>
            <p className="font-semibold text-[var(--foreground)]">{membership.customer?.name ?? "—"}</p>
            <p className="text-[var(--muted)]">+91 {membership.mobile}</p>
            {membership.customer?.email ? <p className="text-[var(--muted)]">{membership.customer.email}</p> : null}

            <div className="mt-3 flex items-center justify-between">
              <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold">
                {MEMBERSHIP_EFFECTIVE_STATE_LABELS[membership.effectiveState]}
              </span>
              {isOwner ? (
                <div className="flex items-center gap-3">
                  {membership.status === "ACTIVE" ? (
                    <ToggleSwitch checked onChange={() => changeStatus("INACTIVE")} disabled={busy} label="Make inactive" />
                  ) : membership.effectiveState !== "EXPIRED" ? (
                    <ToggleSwitch checked={false} onChange={() => changeStatus("ACTIVE")} disabled={busy} label="Make active" />
                  ) : null}
                  {latest?.duration !== "ONE_TIME" ? (
                    <Link href={`/memberships/${membership.id}/renew`} className="text-xs font-semibold text-[var(--primary)] hover:underline">
                      Renew
                    </Link>
                  ) : null}
                </div>
              ) : null}
            </div>
          </div>
        </div>

        <div className="space-y-4">
          <div className="rounded-xl border border-[var(--border)] bg-white p-4">
            <p className="mb-2 text-sm font-semibold text-[var(--foreground)]">Terms</p>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="text-xs uppercase tracking-[0.06em] text-[var(--muted)]">
                  <tr>
                    <th className="px-2 py-1">From</th>
                    <th className="px-2 py-1">To</th>
                    <th className="px-2 py-1">Plan</th>
                    <th className="px-2 py-1">Total</th>
                    <th className="px-2 py-1">Invoice</th>
                    <th className="px-2 py-1">Type</th>
                  </tr>
                </thead>
                <tbody>
                  {membership.terms.map((term) => (
                    <tr key={term.id} className="border-t border-[var(--border)]">
                      <td className="px-2 py-1">{formatISTDateDDMMYYYY(term.startDate)}</td>
                      <td className="px-2 py-1">{term.expiryDate ? formatISTDateDDMMYYYY(term.expiryDate) : "Lifetime"}</td>
                      <td className="px-2 py-1">
                        {term.planName} ({MEMBERSHIP_DURATION_INFO[term.duration].label})
                      </td>
                      <td className="px-2 py-1">₹{term.totalAmount.toFixed(2)}</td>
                      <td className="px-2 py-1 font-mono">{term.invoiceNumber}</td>
                      <td className="px-2 py-1">{term.isRenewal ? "Renewal" : "New"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="rounded-xl border border-[var(--border)] bg-white p-4">
            <p className="mb-2 text-sm font-semibold text-[var(--foreground)]">Status Log</p>
            {membership.statusLogs.length === 0 ? (
              <p className="text-xs text-[var(--muted)]">No status changes yet.</p>
            ) : (
              <ul className="space-y-2 text-sm">
                {membership.statusLogs.map((log) => (
                  <li key={log.id} className="border-t border-[var(--border)] pt-2 first:border-t-0 first:pt-0">
                    <p>
                      {log.fromStatus} → {log.toStatus}{" "}
                      <span className="text-xs text-[var(--muted)]">
                        by {log.changedByName ?? "—"} on {formatISTDateDDMMYYYY(log.changedAt)}
                      </span>
                    </p>
                    {log.reason ? <p className="text-xs text-[var(--muted)]">Reason: {log.reason}</p> : null}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
