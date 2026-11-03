// Payment terms in plain words, and the limits they put on a booking line (previews only;
// ops_private.pay_plan_set checks the same on the server).
import type { PaymentTerms, SupAnchor, SupRule } from "./api";

const r2 = (x: number) => Math.round(x * 100) / 100;
const pct = (x: number) => `${Number.isInteger(x) ? x : x.toFixed(2).replace(/\.?0+$/, "")}%`;

/** «مقدم 20% قبل الإرسال · الباقي عند الوصول (خزنة الغردقة) · لحد 50% في الفندق» */
export function termsText(t: PaymentTerms | null | undefined): string {
  if (!t) return "";
  return [
    t.min_prepay_pct > 0 ? `مقدم ${pct(t.min_prepay_pct)} قبل الإرسال` : "",
    t.arrival_account_id ? `الباقي ممكن عند الوصول (${t.arrival_account_name ?? "خزنة"})` : "",
    t.hotel_pay === "full"
      ? "ممكن يدفع حق الفندق كله في الفندق"
      : t.hotel_pay === "part"
        ? `لحد ${pct(t.hotel_max_pct)} في الفندق`
        : "",
  ]
    .filter(Boolean)
    .join(" · ");
}

export type Limits = {
  /** paid to us (and confirmed) before the booking is sent */
  prepayMin: number;
  /** most that may be left for arrival + the hotel together */
  later: number;
  hotelMax: number;
  arrival: boolean;
  hotel: boolean;
};

export function termsLimits(t: PaymentTerms | null | undefined, total: number): Limits | null {
  if (!t) return null;
  return {
    prepayMin: r2((total * t.min_prepay_pct) / 100),
    later: r2((total * (100 - t.min_prepay_pct)) / 100),
    hotelMax: r2((total * t.hotel_max_pct) / 100),
    arrival: Boolean(t.arrival_account_id),
    hotel: t.hotel_pay !== "none",
  };
}

/** First problem with the parts left for arrival / the hotel on one line. */
export function planProblem(
  t: PaymentTerms | null | undefined,
  total: number | null,
  arrival: number,
  hotel: number,
): string | null {
  if (arrival < 0 || hotel < 0) return "المبالغ لازم تكون موجبة";
  if (arrival === 0 && hotel === 0) return null;
  const l = termsLimits(t, total ?? 0);
  if (!l || total === null) return "الدفع عند الوصول أو في الفندق مش متاح هنا";
  if (arrival > 0 && !l.arrival) return "الدفع عند الوصول مش متاح هنا";
  if (hotel > 0 && !l.hotel) return "الدفع في الفندق مش متاح هنا";
  if (hotel > l.hotelMax) return `أقصى مبلغ في الفندق ${l.hotelMax}`;
  if (r2(arrival + hotel) > l.later)
    return `لازم ${pct(t!.min_prepay_pct)} على الأقل تتدفع لينا مقدم (أقصى بعدين ${l.later})`;
  return null;
}

/** What still has to reach us before sending, after what is paid now. */
export function dueBeforeSend(
  t: PaymentTerms | null | undefined,
  total: number,
  arrival: number,
  hotel: number,
): number {
  const l = termsLimits(t, total);
  if (l && l.prepayMin > 0) return l.prepayMin;
  if (arrival + hotel >= total && total > 0) return 0;
  return r2(Math.max(0, total - arrival - hotel));
}

// ------------------------------------------------------------------ paying the hotel / supplier

/** The choices shown to contracting; each maps to an anchor and a sign for the days. */
export type SupWhen = "sent" | "confirmed" | "before" | "on" | "after" | "end" | "month";
export const SUP_WHEN: {
  key: SupWhen;
  label: string;
  days: "none" | "after" | "before" | "day";
}[] = [
  { key: "sent", label: "عند الإرسال (الحجز المبدئي)", days: "after" },
  { key: "confirmed", label: "عند تأكيده للحجز", days: "after" },
  { key: "before", label: "قبل الوصول", days: "before" },
  { key: "on", label: "يوم الوصول", days: "none" },
  { key: "after", label: "بعد الوصول / التسكين", days: "after" },
  { key: "end", label: "بعد المغادرة / انتهاء الخدمة", days: "after" },
  { key: "month", label: "آجل: يوم من الشهر اللي بعد الخدمة", days: "day" },
];

export function whenOf(r: Pick<SupRule, "anchor" | "days">): SupWhen {
  if (r.anchor === "start") return r.days < 0 ? "before" : r.days > 0 ? "after" : "on";
  return r.anchor as SupWhen;
}
export function ruleFrom(when: SupWhen, n: number): Pick<SupRule, "anchor" | "days"> {
  const a: Record<SupWhen, SupAnchor> = {
    sent: "sent",
    confirmed: "confirmed",
    before: "start",
    on: "start",
    after: "start",
    end: "end",
    month: "month",
  };
  const days =
    when === "before"
      ? -Math.abs(n)
      : when === "on"
        ? 0
        : when === "month"
          ? Math.min(28, Math.max(1, n || 1))
          : Math.abs(n);
  return { anchor: a[when], days };
}

const plural = (n: number) => (n === 1 ? "يوم" : n === 2 ? "يومين" : `${n} أيام`);

/** «عند الإرسال» · «قبل الوصول بـ7 أيام» · «آجل: يوم 10 من الشهر اللي بعده» */
export function whenText(r: Pick<SupRule, "anchor" | "days">): string {
  const n = Math.abs(r.days);
  switch (whenOf(r)) {
    case "sent":
      return n ? `بعد الإرسال بـ${plural(n)}` : "عند الإرسال";
    case "confirmed":
      return n ? `بعد التأكيد بـ${plural(n)}` : "عند التأكيد";
    case "before":
      return `قبل الوصول بـ${plural(n)}`;
    case "on":
      return "يوم الوصول";
    case "after":
      return `بعد الوصول بـ${plural(n)}`;
    case "end":
      return n ? `بعد المغادرة بـ${plural(n)}` : "يوم المغادرة";
    case "month":
      return `آجل: يوم ${r.days} من الشهر اللي بعد الخدمة`;
  }
}

export function ruleText(r: SupRule, currency = ""): string {
  const what =
    r.kind === "rest"
      ? "الباقي"
      : r.kind === "pct"
        ? pct(r.value)
        : `${r.value}${currency ? ` ${currency}` : ""}`;
  return `${what} ${whenText(r)}`;
}

/** «30% عند الإرسال · الباقي قبل الوصول بـ7 أيام» (empty = no schedule). */
export function scheduleText(rules: readonly SupRule[] | null | undefined): string {
  return (rules ?? []).map((r) => ruleText(r)).join(" · ");
}

/** Same checks as ops_private.sup_rules_clean, for the form. */
export function scheduleProblem(rules: readonly SupRule[]): string | null {
  if (rules.length === 0) return null;
  if (rules.length > 8) return "أقصى حاجة 8 أقساط";
  let total = 0;
  let rests = 0;
  for (const r of rules) {
    if (r.kind === "rest") rests += 1;
    else if (!(r.value > 0)) return "اكتب نسبة أو مبلغ كل قسط";
    if (r.kind === "pct") total += r.value;
    if (r.anchor === "month" && (r.days < 1 || r.days > 28))
      return "يوم الدفع في الشهر من 1 لحد 28";
  }
  if (total > 100) return "مجموع النسب أكبر من 100%";
  if (rests > 1) return "سطر «الباقي» مرة واحدة بس";
  if (rests === 0 && Math.round(total * 100) !== 10000)
    return "زوّد سطر «الباقي» أو خلّي النسب توصل 100%";
  return null;
}

/** Ready-made schedules contracting picks from. */
export const SUP_PRESETS: { label: string; rules: SupRule[] }[] = [
  { label: "كامل عند التأكيد", rules: [{ anchor: "confirmed", days: 0, kind: "rest", value: 0 }] },
  {
    label: "30% عند الإرسال والباقي قبل الوصول بأسبوع",
    rules: [
      { anchor: "sent", days: 0, kind: "pct", value: 30 },
      { anchor: "start", days: -7, kind: "rest", value: 0 },
    ],
  },
  {
    label: "50% عند التأكيد والباقي يوم الوصول",
    rules: [
      { anchor: "confirmed", days: 0, kind: "pct", value: 50 },
      { anchor: "start", days: 0, kind: "rest", value: 0 },
    ],
  },
  {
    label: "كامل بعد المغادرة بـ7 أيام",
    rules: [{ anchor: "end", days: 7, kind: "rest", value: 0 }],
  },
  {
    label: "آجل: يوم 10 من الشهر اللي بعده",
    rules: [{ anchor: "month", days: 10, kind: "rest", value: 0 }],
  },
];
