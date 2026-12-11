// Colours and money format of «المركز المالي» (design palette, owner 2026-12-11).
export const PALETTE = {
  orange: "#F97316",
  orangeSoft: "#FFF1E6",
  text: "#172033",
  muted: "#64748B",
  blue: "#3B82F6",
  green: "#10B981",
  red: "#EF4444",
  purple: "#8B5CF6",
  border: "#E8EAF0",
} as const;

/** «EGP 1,234.50» — the same number the books give, only written like the design */
export const egp = (v: number) =>
  `EGP ${new Intl.NumberFormat("en-EG", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(v)}`;
