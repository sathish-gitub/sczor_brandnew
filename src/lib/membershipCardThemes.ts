/**
 * Preset digital card designs for membership plans (`MembershipPlan.cardTheme`
 * stores the `key`). Centralized here so the plan form's theme picker/preview
 * and any future member-facing card rendering share the same gradients.
 */

export type MembershipCardThemeKey =
  | "GOLD"
  | "SILVER"
  | "PLATINUM"
  | "ROSE"
  | "EMERALD"
  | "SAPPHIRE"
  | "VIOLET"
  | "SUNSET";

export type MembershipCardTheme = {
  key: MembershipCardThemeKey;
  label: string;
  gradient: string;
  textClassName: string;
};

export const MEMBERSHIP_CARD_THEMES: MembershipCardTheme[] = [
  { key: "GOLD", label: "Gold", gradient: "linear-gradient(135deg, #f6d365 0%, #b8860b 100%)", textClassName: "text-amber-950" },
  { key: "SILVER", label: "Silver", gradient: "linear-gradient(135deg, #e6e9f0 0%, #9ba3ad 100%)", textClassName: "text-slate-900" },
  { key: "PLATINUM", label: "Platinum", gradient: "linear-gradient(135deg, #3a3a3a 0%, #0f0f0f 100%)", textClassName: "text-white" },
  { key: "ROSE", label: "Rose", gradient: "linear-gradient(135deg, #f8b5c1 0%, #c2185b 100%)", textClassName: "text-white" },
  { key: "EMERALD", label: "Emerald", gradient: "linear-gradient(135deg, #34d399 0%, #065f46 100%)", textClassName: "text-white" },
  { key: "SAPPHIRE", label: "Sapphire", gradient: "linear-gradient(135deg, #60a5fa 0%, #1e3a8a 100%)", textClassName: "text-white" },
  { key: "VIOLET", label: "Violet", gradient: "linear-gradient(135deg, #c084fc 0%, #581c87 100%)", textClassName: "text-white" },
  { key: "SUNSET", label: "Sunset", gradient: "linear-gradient(135deg, #fb923c 0%, #9d174d 100%)", textClassName: "text-white" },
];

export const MEMBERSHIP_CARD_THEME_KEYS = MEMBERSHIP_CARD_THEMES.map((theme) => theme.key) as [
  MembershipCardThemeKey,
  ...MembershipCardThemeKey[],
];

export const DEFAULT_MEMBERSHIP_CARD_THEME: MembershipCardThemeKey = "GOLD";

export function getMembershipCardTheme(key: string): MembershipCardTheme {
  return MEMBERSHIP_CARD_THEMES.find((theme) => theme.key === key) ?? MEMBERSHIP_CARD_THEMES[0];
}
