// Payment terms in plain words, and the limits they put on a booking line (previews only;
// ops_private.pay_plan_set checks the same on the server).
import type { HotelPay, PaymentTerms, SupAnchor, SupRule } from "./api";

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
  // «التحصيل عند المورد» is allowed on every booking up to its price (owner 2026-11-22), and so is «عند الوصول»
  // into any of our cashboxes, picked with it (owner 2026-12-05).
  if (!t)
    return { prepayMin: 0, later: r2(total), hotelMax: r2(total), arrival: true, hotel: true };
  return {
    prepayMin: r2((total * t.min_prepay_pct) / 100),
    later: r2(total),
    hotelMax: r2(total),
    arrival: true,
    hotel: true,
  };
}

/** First problem with the parts left for arrival / the supplier on one line. */
export function planProblem(
  t: PaymentTerms | null | undefined,
  total: number | null,
  arrival: number,
  hotel: number,
): string | null {
  if (arrival < 0 || hotel < 0) return "المبالغ لازم تكون موجبة";
  if (arrival === 0 && hotel === 0) return null;
  if (total === null) return "الحجز مالوش سعر لسه";
  const l = termsLimits(t, total)!;
  if (arrival > 0 && !l.arrival) return "الدفع عند الوصول مش متاح هنا";
  if (hotel > l.hotelMax) return `أقصى مبلغ عند المورد ${l.hotelMax}`;
  if (r2(arrival + hotel) > l.later)
    return `اللي عند الوصول وعند المورد أكبر من سعر الحجز (${l.later})`;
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
  { key: "sent", label: "عند الإرسال للمورد", days: "after" },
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

/** «بيوم» · «بيومين» · «بـ7 أيام» */
const by = (n: number) => (n === 1 ? "بيوم" : n === 2 ? "بيومين" : `بـ${n} أيام`);

/** «عند الإرسال» · «قبل الوصول بـ7 أيام» · «آجل: يوم 10 من الشهر اللي بعده» */
export function whenText(r: Pick<SupRule, "anchor" | "days">): string {
  const n = Math.abs(r.days);
  switch (whenOf(r)) {
    case "sent":
      return n ? `بعد الإرسال ${by(n)}` : "عند الإرسال";
    case "confirmed":
      return n ? `بعد التأكيد ${by(n)}` : "عند التأكيد";
    case "before":
      return `قبل الوصول ${by(n)}`;
    case "on":
      return "يوم الوصول";
    case "after":
      return `بعد الوصول ${by(n)}`;
    case "end":
      return n ? `بعد المغادرة ${by(n)}` : "يوم المغادرة";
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
  {
    label: "20% عند التأكيد والباقي قبل الوصول بيوم",
    rules: [
      { anchor: "confirmed", days: 0, kind: "pct", value: 20 },
      { anchor: "start", days: -1, kind: "rest", value: 0 },
    ],
  },
  {
    label: "كامل قبل الوصول بيوم",
    rules: [{ anchor: "start", days: -1, kind: "rest", value: 0 }],
  },
  {
    label: "كامل يوم التسكين",
    rules: [{ anchor: "start", days: 0, kind: "rest", value: 0 }],
  },
  {
    label: "كامل بعد التسكين بيوم",
    rules: [{ anchor: "start", days: 1, kind: "rest", value: 0 }],
  },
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

// ------------------------------------------------------------------ the terms form

export type TermsForm = {
  pre: string;
  arrival: boolean;
  box: string;
  hotel: HotelPay;
  max: string;
  notes: string;
  sched: SupRule[];
};
export const toTermsForm = (t: PaymentTerms | null): TermsForm => ({
  pre: t ? String(t.min_prepay_pct) : "0",
  arrival: Boolean(t?.arrival_account_id),
  box: t?.arrival_account_id ?? "",
  hotel: t?.hotel_pay ?? "none",
  max: t && t.hotel_pay === "part" ? String(t.hotel_max_pct) : "",
  notes: t?.notes ?? "",
  sched: t?.supplier_schedule ?? [],
});

/** First problem with the terms form (same checks as the server), or null. */
export function termsProblem(f: TermsForm, hotelWord = "الفندق"): string | null {
  const pre = Number(f.pre || 0);
  if (!(pre >= 0 && pre <= 100)) return "نسبة المقدم من 0 لحد 100";
  if (f.arrival && !f.box) return "اختار الخزنة اللي هتحصّل عند الوصول";
  if (f.hotel === "part" && !(Number(f.max) > 0 && Number(f.max) < 100))
    return `اكتب أقصى نسبة تتدفع في ${hotelWord} (من 1 لحد 99)`;
  const bad = scheduleProblem(f.sched);
  return bad ? `جدول الدفع لـ${hotelWord}: ${bad}` : null;
}

/** The terms form as payment_terms_save takes it (without the hotel / supplier id). */
export function termsInput(f: TermsForm) {
  return {
    min_prepay_pct: Number(f.pre || 0),
    arrival_account_id: f.arrival ? f.box : null,
    hotel_pay: f.hotel,
    hotel_max_pct: f.hotel === "part" ? Number(f.max) : f.hotel === "full" ? 100 : 0,
    notes: f.notes,
    supplier_schedule: f.sched,
  };
}
