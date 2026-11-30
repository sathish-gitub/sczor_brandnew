"use client";

import Link from "next/link";
import { CheckCircle2 } from "lucide-react";

import { useAccess } from "@/contexts/AccessContext";
import { MembershipCardPreview } from "@/components/memberships/MembershipCardPreview";
import { MembershipReceipt } from "@/components/memberships/MembershipReceipt";
import { MEMBERSHIP_DURATION_INFO, type MembershipDuration, type MembershipPaymentMethod } from "@/lib/memberships";
import { formatISTDateDDMMYYYY } from "@/lib/time";

type MembershipResultScreenProps = {
  title: string;
  membershipCode: string;
  cardTheme: string;
  customer: { name: string; mobile: string };
  term: {
    planName: string;
    duration: MembershipDuration;
    basePrice: number;
    cgstAmount: number;
    sgstAmount: number;
    totalAmount: number;
    paymentMethod: MembershipPaymentMethod;
    invoiceNumber: string;
    startDate: string | Date;
    expiryDate: string | Date | null;
  };
};

/**
 * Shared success screen shown after both a new Sell and a Renew: the
 * digital card with the real member data, the printable invoice, and a
 * WhatsApp share button (bundled inside `MembershipReceipt`).
 */
export function MembershipResultScreen({ title, membershipCode, cardTheme, customer, term }: MembershipResultScreenProps) {
  const access = useAccess();
  const validityLabel =
    term.duration === "ONE_TIME"
      ? "Lifetime"
      : `Valid until ${term.expiryDate ? formatISTDateDDMMYYYY(term.expiryDate) : MEMBERSHIP_DURATION_INFO[term.duration].label}`;

  return (
    <div className="space-y-6">
      <div className="no-print flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-emerald-800">
        <CheckCircle2 className="h-5 w-5" />
        <p className="text-sm font-semibold">{title}</p>
      </div>

      <div className="no-print flex justify-center">
        <MembershipCardPreview
          planName={term.planName}
          cardTheme={cardTheme}
          duration={term.duration}
          memberName={customer.name}
          membershipId={membershipCode}
          validityLabel={validityLabel}
        />
      </div>

      <MembershipReceipt salon={access} membershipCode={membershipCode} customer={customer} term={term} />

      <div className="no-print flex flex-wrap gap-2">
        <Link
          href="/memberships"
          className="inline-flex h-10 items-center justify-center rounded-xl border border-[var(--border)] px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50"
        >
          Back to Memberships
        </Link>
      </div>
    </div>
  );
}
