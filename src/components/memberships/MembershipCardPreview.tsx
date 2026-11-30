import { getMembershipCardTheme } from "@/lib/membershipCardThemes";
import { MEMBERSHIP_DURATION_INFO, type MembershipDuration } from "@/lib/memberships";

type MembershipCardPreviewProps = {
  planName: string;
  cardTheme: string;
  duration: MembershipDuration;
  /** Real member name for the Sell/Renew result screen and detail page; defaults to the plan-form placeholder. */
  memberName?: string;
  /** Real membership code (e.g. "MBR-0001") once a membership exists; defaults to the plan-form placeholder. */
  membershipId?: string;
  /** Overrides the generic "Valid for X" / "Lifetime" text with an actual "Valid until DD/MM/YYYY" once a term exists. */
  validityLabel?: string;
};

/**
 * Digital membership card. Used both as a live preview while picking a
 * theme on the plan form (placeholder member/ID, generic validity text) and,
 * with the optional overrides, as the real card on the Sell/Renew result
 * screen and the membership detail page.
 */
export function MembershipCardPreview({
  planName,
  cardTheme,
  duration,
  memberName,
  membershipId,
  validityLabel,
}: MembershipCardPreviewProps) {
  const theme = getMembershipCardTheme(cardTheme);
  const durationLabel = validityLabel ?? (duration === "ONE_TIME" ? "Lifetime" : `Valid for ${MEMBERSHIP_DURATION_INFO[duration].label}`);

  return (
    <div
      className={`flex aspect-[1.6/1] w-full max-w-sm flex-col justify-between rounded-2xl p-5 shadow-md ${theme.textClassName}`}
      style={{ background: theme.gradient }}
    >
      <div>
        <p className="text-xs uppercase tracking-[0.2em] opacity-80">sczor Membership</p>
        <p className="mt-1 text-lg font-bold">{planName || "Plan Name"}</p>
      </div>
      <div className="flex items-end justify-between text-xs">
        <div>
          <p className="opacity-70">Member</p>
          <p className="font-semibold">{memberName || "Jane Doe"}</p>
        </div>
        <div className="text-right">
          <p className="opacity-70">Membership ID</p>
          <p className="font-mono font-semibold">{membershipId || "SCZM-0001"}</p>
        </div>
      </div>
      <p className="text-[11px] opacity-70">{durationLabel}</p>
    </div>
  );
}
