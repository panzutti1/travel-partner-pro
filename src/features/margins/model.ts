// «الحد الأدنى للمكسب»: the GM's minimum profit on outside («خارجي») services, in pounds.
export const MARGIN_KINDS = [
  "hotel",
  "flight",
  "transport",
  "visa",
  "umrah",
  "hajj",
  "daytrip",
  "other",
] as const;
export type MarginKind = (typeof MARGIN_KINDS)[number];
export type MarginUnit = "person_night" | "person" | "booking";

export const MARGIN_LABEL: Record<MarginKind, string> = {
  hotel: "فنادق خارجي",
  flight: "طيران",
  transport: "نقل",
  visa: "تأشيرات",
  umrah: "عمرة",
  hajj: "حج",
  daytrip: "رحلات اليوم",
  other: "خدمات تانية",
};
export const UNIT_LABEL: Record<MarginUnit, string> = {
  person_night: "للفرد في الليلة",
  person: "للفرد",
  booking: "للحجز",
};

export function marginUnit(kind: MarginKind): MarginUnit {
  return kind === "hotel" ? "person_night" : kind === "other" ? "booking" : "person";
}

export type MarginRule = {
  kind: MarginKind;
  amount: number;
  unit: MarginUnit;
  updated_at: string | null;
  updated_by: string | null;
};
export type MarginRules = { can_edit: boolean; items: MarginRule[] };

export function readRules(raw: unknown): MarginRules {
  const o = (raw ?? {}) as Record<string, unknown>;
  const items = Array.isArray(o["items"]) ? (o["items"] as Record<string, unknown>[]) : [];
  const byKind = new Map(items.map((i) => [String(i["kind"]), i]));
  return {
    can_edit: o["can_edit"] === true,
    items: MARGIN_KINDS.map((kind) => {
      const i = byKind.get(kind) ?? {};
      return {
        kind,
        amount: Number(i["amount"] ?? 0) || 0,
        unit: marginUnit(kind),
        updated_at: typeof i["updated_at"] === "string" ? i["updated_at"] : null,
        updated_by: typeof i["updated_by"] === "string" ? i["updated_by"] : null,
      };
    }),
  };
}

const AR_DIGITS = "٠١٢٣٤٥٦٧٨٩";
/** Reads a typed amount (Arabic digits too); "" = 0; null = not a number / negative. */
export function readAmount(text: string): number | null {
  const t = text
    .trim()
    .replace(/[٠-٩]/g, (d) => String(AR_DIGITS.indexOf(d)))
    .replace(/[٫]/g, ".")
    .replace(/[,،\s]/g, "");
  if (t === "") return 0;
  if (!/^\d+(\.\d{0,2})?$/.test(t)) return null;
  return Number(t);
}

/** The profit the rule asks for on one line (pounds). */
export function requiredProfit(
  rule: Pick<MarginRule, "amount" | "unit">,
  persons: number,
  nights: number,
) {
  const p = Math.max(1, Math.floor(persons) || 1);
  const n = Math.max(1, Math.floor(nights) || 1);
  if (rule.unit === "booking") return rule.amount;
  if (rule.unit === "person") return rule.amount * p;
  return rule.amount * p * n;
}

/** Items to save: only the kinds whose amount changed. */
export function changedItems(rules: MarginRule[], typed: Partial<Record<MarginKind, string>>) {
  const out: { kind: MarginKind; amount: number }[] = [];
  for (const r of rules) {
    const t = typed[r.kind];
    if (t === undefined) continue;
    const a = readAmount(t);
    if (a === null) throw new Error(`المبلغ في «${MARGIN_LABEL[r.kind]}» مش رقم صحيح`);
    if (a !== r.amount) out.push({ kind: r.kind, amount: a });
  }
  return out;
}
