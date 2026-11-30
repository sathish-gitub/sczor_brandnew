import { MEMBERSHIP_DURATION_INFO, MEMBERSHIP_PAYMENT_METHOD_LABELS, type MembershipDuration, type MembershipPaymentMethod } from "@/lib/memberships";
import { MEMBERSHIP_EFFECTIVE_STATE_LABELS, getMembershipTermState, type MembershipEffectiveState } from "@/lib/membershipState";
import { formatISTDateDDMMYYYY } from "@/lib/time";

export type MembershipTimelineTerm = {
  id: string;
  planName: string;
  duration: MembershipDuration;
  startDate: string | Date;
  expiryDate: string | Date | null;
  basePrice: number;
  cgstAmount: number;
  sgstAmount: number;
  totalAmount: number;
  paymentMethod: MembershipPaymentMethod;
  invoiceNumber: string;
  termNumber: number;
  isRenewal: boolean;
};

export type MembershipTimelineStatusLog = {
  id: string;
  fromStatus: string;
  toStatus: string;
  reason: string | null;
  changedAt: string | Date;
  changedByName: string | null;
};

type MembershipTermTimelineProps = {
  membershipCode: string;
  effectiveState: MembershipEffectiveState;
  /** Any order is fine; the component sorts newest term first. */
  terms: MembershipTimelineTerm[];
  statusLogs: MembershipTimelineStatusLog[];
};

const TERM_STATE_LABELS = {
  UPCOMING: "Upcoming",
  CURRENT: "Current",
  ENDED: "Ended",
} as const;

function formatCurrency(value: number) {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 2,
  }).format(value);
}

/**
 * Shared, read-only "term timeline": a header summary, a newest-first terms
 * table, and the status change log. Used by both the Membership History
 * page's expanded row and the Customer Profile's Membership tab so the two
 * surfaces render history identically.
 */
export function MembershipTermTimeline({ membershipCode, effectiveState, terms, statusLogs }: MembershipTermTimelineProps) {
  const sortedTerms = [...terms].sort((a, b) => b.termNumber - a.termNumber);
  const oldestTerm = sortedTerms[sortedTerms.length - 1] ?? null;
  const renewalCount = sortedTerms.filter((term) => term.isRenewal).length;
  const totalPaid = sortedTerms.reduce((sum, term) => sum + term.totalAmount, 0);
  const sortedLogs = [...statusLogs].sort((a, b) => new Date(b.changedAt).getTime() - new Date(a.changedAt).getTime());

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 rounded-xl border border-[var(--border)] bg-slate-50 p-4 text-sm sm:grid-cols-4">
        <div>
          <p className="text-xs uppercase tracking-[0.06em] text-[var(--muted)]">Membership ID</p>
          <p className="font-mono font-semibold text-[var(--foreground)]">{membershipCode}</p>
        </div>
        <div>
          <p className="text-xs uppercase tracking-[0.06em] text-[var(--muted)]">Current Status</p>
          <p className="font-semibold text-[var(--foreground)]">{MEMBERSHIP_EFFECTIVE_STATE_LABELS[effectiveState]}</p>
        </div>
        <div>
          <p className="text-xs uppercase tracking-[0.06em] text-[var(--muted)]">First Purchase</p>
          <p className="font-semibold text-[var(--foreground)]">{oldestTerm ? formatISTDateDDMMYYYY(oldestTerm.startDate) : "—"}</p>
        </div>
        <div>
          <p className="text-xs uppercase tracking-[0.06em] text-[var(--muted)]">Renewals</p>
          <p className="font-semibold text-[var(--foreground)]">{renewalCount}</p>
        </div>
        <div>
          <p className="text-xs uppercase tracking-[0.06em] text-[var(--muted)]">Total Paid To Date</p>
          <p className="font-semibold text-[var(--foreground)]">{formatCurrency(totalPaid)}</p>
        </div>
      </div>

      <div className="rounded-xl border border-[var(--border)] bg-white p-4">
        <p className="mb-2 text-sm font-semibold text-[var(--foreground)]">Terms</p>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] text-left text-sm">
            <thead className="text-xs uppercase tracking-[0.06em] text-[var(--muted)]">
              <tr>
                <th className="px-2 py-1">Term #</th>
                <th className="px-2 py-1">Type</th>
                <th className="px-2 py-1">Plan</th>
                <th className="px-2 py-1">From</th>
                <th className="px-2 py-1">To</th>
                <th className="px-2 py-1">Base</th>
                <th className="px-2 py-1">GST</th>
                <th className="px-2 py-1">Total</th>
                <th className="px-2 py-1">Payment</th>
                <th className="px-2 py-1">Invoice</th>
                <th className="px-2 py-1">State</th>
              </tr>
            </thead>
            <tbody>
              {sortedTerms.map((term) => (
                <tr key={term.id} className="border-t border-[var(--border)]">
                  <td className="px-2 py-1">{term.termNumber}</td>
                  <td className="px-2 py-1">{term.isRenewal ? "Renewal" : "New"}</td>
                  <td className="px-2 py-1">
                    {term.planName} ({MEMBERSHIP_DURATION_INFO[term.duration].label})
                  </td>
                  <td className="px-2 py-1">{formatISTDateDDMMYYYY(term.startDate)}</td>
                  <td className="px-2 py-1">{term.expiryDate ? formatISTDateDDMMYYYY(term.expiryDate) : "Lifetime"}</td>
                  <td className="px-2 py-1">{formatCurrency(term.basePrice)}</td>
                  <td className="px-2 py-1">{formatCurrency(term.cgstAmount + term.sgstAmount)}</td>
                  <td className="px-2 py-1">{formatCurrency(term.totalAmount)}</td>
                  <td className="px-2 py-1">{MEMBERSHIP_PAYMENT_METHOD_LABELS[term.paymentMethod]}</td>
                  <td className="px-2 py-1 font-mono">{term.invoiceNumber}</td>
                  <td className="px-2 py-1">
                    <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold">
                      {TERM_STATE_LABELS[getMembershipTermState({ startDate: term.startDate, expiryDate: term.expiryDate })]}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="rounded-xl border border-[var(--border)] bg-white p-4">
        <p className="mb-2 text-sm font-semibold text-[var(--foreground)]">Status Changes</p>
        {sortedLogs.length === 0 ? (
          <p className="text-xs text-[var(--muted)]">No status changes yet.</p>
        ) : (
          <ul className="space-y-2 text-sm">
            {sortedLogs.map((log) => (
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
  );
}
