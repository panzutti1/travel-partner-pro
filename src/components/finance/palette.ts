// Valley X finance design tokens (owner's income-statement design sheets, 2026-12-15): the brand orange, the
// green / red / blue / purple data colours, and per-tone surfaces for cards (soft gradient, border, ink, chip).
export const VX = {
  orange: "#FF6A00",
  green: "#16A34A",
  red: "#EF4444",
  blue: "#3B82F6",
  purple: "#8B5CF6",
  cyan: "#06B6D4",
  amber: "#F59E0B",
  grey: "#6B7280",
  ink: "#111827",
  muted: "#6B7280",
  line: "#EEF0F4",
  border: "#E9EBF2",
  prev: "#D1D5DB",
} as const;

/** donut / legend series, in order (the first slice is drawn with the purple gradient) */
export const SERIES = ["#8B5CF6", "#3B82F6", "#F59E0B", "#22C55E", "#9CA3AF", "#06B6D4"] as const;

export type Tone = "green" | "red" | "blue" | "purple" | "orange" | "amber" | "grey";

/** a tone's surface: card gradient, border, strong ink, soft chip background */
export const TONE: Record<
  Tone,
  { from: string; to: string; border: string; ink: string; chip: string }
> = {
  green: { from: "#F0FDF4", to: "#FFFFFF", border: "#BBF7D0", ink: "#16A34A", chip: "#DCFCE7" },
  red: { from: "#FFF1F2", to: "#FFFFFF", border: "#FECDD3", ink: "#EF4444", chip: "#FFE4E6" },
  blue: { from: "#EFF6FF", to: "#FFFFFF", border: "#BFDBFE", ink: "#3B82F6", chip: "#DBEAFE" },
  purple: { from: "#F5F3FF", to: "#FFFFFF", border: "#DDD6FE", ink: "#7C3AED", chip: "#EDE9FE" },
  orange: { from: "#FFF7ED", to: "#FFFFFF", border: "#FED7AA", ink: "#EA580C", chip: "#FFEDD5" },
  amber: { from: "#FFFBEB", to: "#FFFFFF", border: "#FDE68A", ink: "#D97706", chip: "#FEF3C7" },
  grey: { from: "#F9FAFB", to: "#FFFFFF", border: "#E5E7EB", ink: "#4B5563", chip: "#F3F4F6" },
};

/** card shadow of the design: a soft, wide drop with a hairline */
export const CARD_SHADOW = "0 1px 2px rgba(16,24,40,.04), 0 8px 24px -12px rgba(16,24,40,.12)";

export const surface = (t: Tone) => ({
  background: `linear-gradient(135deg, ${TONE[t].from} 0%, ${TONE[t].to} 85%)`,
  borderColor: TONE[t].border,
  boxShadow: CARD_SHADOW,
});

/** «730.1K» / «18.9M» */
export function compact(v: number): string {
  const a = Math.abs(v);
  const s = v < 0 ? "−" : "";
  const r1 = (n: number) => Math.round(n * 10) / 10;
  if (a >= 1_000_000) return `${s}${r1(a / 1_000_000)}M`;
  if (a >= 1_000) return `${s}${r1(a / 1_000)}K`;
  return `${s}${Math.round(a)}`;
}

/** the white toolbar chip (dates, currency, Excel, print, refresh) */
export const chipClass =
  "inline-flex h-10 cursor-pointer items-center gap-2 rounded-xl border bg-white px-3.5 text-sm font-semibold text-slate-700 shadow-[0_1px_2px_rgba(16,24,40,.05)] hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50";
export const chipStyle = { borderColor: VX.border };
