"use client";

import Image from "next/image";
import { useState } from "react";

import type { SalonDetails } from "@/contexts/AccessContext";
import { buildMembershipActivationMessage } from "@/lib/whatsappMessages";
import { MEMBERSHIP_DURATION_INFO, MEMBERSHIP_PAYMENT_METHOD_LABELS, type MembershipDuration, type MembershipPaymentMethod } from "@/lib/memberships";
import { formatISTDateDDMMYYYY } from "@/lib/time";

type MembershipReceiptProps = {
  salon: SalonDetails;
  membershipCode: string;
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

function formatCurrency(value: number) {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 2,
  }).format(value);
}

/** Simple printable membership invoice: salon block, customer, plan, GST breakup, payment and a WhatsApp share button. */
export function MembershipReceipt({ salon, membershipCode, customer, term }: MembershipReceiptProps) {
  const [logoFailed, setLogoFailed] = useState(false);
  const locationLine = [[salon.tenantCity, salon.tenantState].filter(Boolean).join(", "), salon.tenantPincode]
    .filter(Boolean)
    .join(" - ");
  const contactLine = [salon.tenantPhone, salon.tenantEmail].filter(Boolean).join(" | ");
  const expiryLabel = term.expiryDate ? formatISTDateDDMMYYYY(term.expiryDate) : "Lifetime";

  function handleWhatsApp() {
    const phone = customer.mobile.replace(/[^0-9]/g, "");
    if (!phone) {
      return;
    }

    const message = buildMembershipActivationMessage({
      salonName: salon.tenantName || "Our Salon",
      planName: term.planName,
      membershipCode,
      activationDate: term.startDate,
      expiryDate: term.expiryDate,
    });

    window.open(`https://wa.me/91${phone}?text=${encodeURIComponent(message)}`, "_blank");
  }

  return (
    <div className="space-y-4">
      <div className="no-print flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => window.print()}
          className="inline-flex h-10 items-center justify-center rounded-xl bg-[var(--primary)] px-4 text-sm font-semibold text-white"
        >
          Print
        </button>
        <button
          type="button"
          onClick={() => window.print()}
          className="inline-flex h-10 items-center justify-center rounded-xl border border-[var(--border)] px-4 text-sm font-semibold text-slate-700"
        >
          Download PDF
        </button>
        <button
          type="button"
          onClick={handleWhatsApp}
          className="inline-flex h-10 items-center justify-center rounded-xl border border-[var(--border)] px-4 text-sm font-semibold text-slate-700"
        >
          Send WhatsApp
        </button>
      </div>

      <article className="print-area mx-auto max-w-3xl rounded-xl border border-[var(--border)] bg-white p-6">
        <div className="flex items-start gap-4">
          {salon.tenantLogo && !logoFailed ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={salon.tenantLogo}
              alt={salon.tenantName}
              onError={() => setLogoFailed(true)}
              className="max-h-16 w-auto rounded-xl object-contain"
            />
          ) : (
            <div className="flex h-16 w-16 items-center justify-center rounded-xl bg-blue-100 text-xl font-semibold text-[var(--primary)]">
              {salon.tenantName ? salon.tenantName[0]?.toUpperCase() : "?"}
            </div>
          )}
          <div>
            <p className="text-xl font-bold tracking-tight text-[var(--foreground)]">{salon.tenantName}</p>
            {salon.tenantAddress ? <p className="text-sm text-[var(--muted)]">{salon.tenantAddress}</p> : null}
            {locationLine ? <p className="text-sm text-[var(--muted)]">{locationLine}</p> : null}
            {contactLine ? <p className="text-sm text-[var(--muted)]">{contactLine}</p> : null}
            {salon.tenantGstNumber ? (
              <p className="text-sm font-medium text-[var(--foreground)]">GST: {salon.tenantGstNumber}</p>
            ) : null}
          </div>
        </div>

        <div className="my-4 border-t border-dashed border-[var(--border)]" />

        <div className="grid gap-1 text-sm">
          <p className="text-base font-semibold text-[var(--foreground)]">MEMBERSHIP INVOICE #{term.invoiceNumber}</p>
          <p className="text-[var(--muted)]">Membership ID: {membershipCode}</p>
          <p className="text-[var(--muted)]">Date: {formatISTDateDDMMYYYY(term.startDate)}</p>
          <p className="text-[var(--muted)]">Payment: {MEMBERSHIP_PAYMENT_METHOD_LABELS[term.paymentMethod]}</p>
        </div>

        <div className="my-4 border-t border-dashed border-[var(--border)]" />

        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.08em] text-[var(--muted)]">Member</p>
          <p className="mt-1 text-sm font-semibold text-[var(--foreground)]">{customer.name}</p>
          <p className="text-sm text-[var(--muted)]">+91 {customer.mobile}</p>
        </div>

        <div className="my-4 border-t border-dashed border-[var(--border)]" />

        <div className="text-sm">
          <p className="flex justify-between">
            <span className="text-[var(--muted)]">Plan</span>
            <span className="font-medium">{term.planName}</span>
          </p>
          <p className="flex justify-between">
            <span className="text-[var(--muted)]">Validity</span>
            <span>{term.duration === "ONE_TIME" ? "Lifetime" : `${MEMBERSHIP_DURATION_INFO[term.duration].label} (until ${expiryLabel})`}</span>
          </p>
        </div>

        <div className="my-4 border-t border-dashed border-[var(--border)]" />

        <div className="ml-auto w-full max-w-xs space-y-1 text-sm">
          <p className="flex justify-between"><span className="text-[var(--muted)]">Base Price</span><span>{formatCurrency(term.basePrice)}</span></p>
          <p className="flex justify-between"><span className="text-[var(--muted)]">CGST (2.5%)</span><span>{formatCurrency(term.cgstAmount)}</span></p>
          <p className="flex justify-between"><span className="text-[var(--muted)]">SGST (2.5%)</span><span>{formatCurrency(term.sgstAmount)}</span></p>
          <p className="mt-2 flex justify-between border-t border-[var(--border)] pt-2 text-base font-bold">
            <span>Total</span>
            <span>{formatCurrency(term.totalAmount)}</span>
          </p>
        </div>

        <div className="mt-5 flex flex-col items-center gap-2 text-center text-xs text-[var(--muted)]">
          <p>Thank you for subscribing.</p>
          <Image src="/images/sczor_logo_dark.png" alt="sczor" width={84} height={28} />
        </div>
      </article>
    </div>
  );
}
