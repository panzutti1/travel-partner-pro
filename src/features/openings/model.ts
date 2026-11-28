// «رصيد افتتاحي»: what was already open with a customer / supplier before the company started on the system.
export type OpeningSide = "customer" | "supplier";
export type OpeningKind = "due" | "credit" | "insurance";
export type PartyOpening = {
  id: string;
  side: OpeningSide;
  kind: OpeningKind;
  currency: string;
  amount: number;
  date: string;
  note: string;
  ref: string | null;
  /** how much of a credit was already spent on bookings */
  used: number | null;
  by: string | null;
  cancelled_at: string | null;
  cancel_reason: string | null;
  cancelled_by: string | null;
};
export type PartyOpenings = { can_add: boolean; items: PartyOpening[] };

/** What each kind means, in the words of that side (owner 2026-11-28). */
export const KIND_WORDS: Record<OpeningSide, { kind: OpeningKind; label: string; hint: string }[]> = {
  customer: [
    { kind: "due", label: "عليه لينا", hint: "فلوس كانت على العميل قبل السيستم — تظهر عليه في حسابه" },
    {
      kind: "credit",
      label: "ليه رصيد عندنا",
      hint: "فلوس العميل كانت عندنا — تبقى رصيد ليه يتخصم من حجوزاته",
    },
  ],
  supplier: [
    { kind: "due", label: "علينا له", hint: "فلوس كانت علينا للمورد قبل السيستم" },
    {
      kind: "credit",
      label: "لينا رصيد عنده",
      hint: "فلوس لينا عند المورد — تتخصم من اللي علينا له على الحجوزات",
    },
    {
      kind: "insurance",
      label: "لينا تأمين عنده",
      hint: "تأمين حاطينه عند المورد — مابيتخصمش لوحده، زي أي تأمين",
    },
  ],
};

export const kindLabel = (side: OpeningSide, kind: OpeningKind) =>
  KIND_WORDS[side].find((k) => k.kind === kind)?.label ?? kind;

export function readOpenings(raw: unknown): PartyOpenings {
  const o = (raw ?? {}) as Record<string, unknown>;
  const arr = Array.isArray(o["items"]) ? (o["items"] as Record<string, unknown>[]) : [];
  const str = (v: unknown) => (typeof v === "string" && v ? v : null);
  return {
    can_add: o["can_add"] === true,
    items: arr.map((x) => ({
      id: String(x["id"]),
      side: x["side"] === "supplier" ? "supplier" : "customer",
      kind: x["kind"] === "credit" ? "credit" : x["kind"] === "insurance" ? "insurance" : "due",
      currency: String(x["currency"] ?? "EGP"),
      amount: Number(x["amount"]) || 0,
      date: String(x["date"] ?? ""),
      note: String(x["note"] ?? ""),
      ref: str(x["ref"]),
      used: x["used"] == null ? null : Number(x["used"]) || 0,
      by: str(x["by"]),
      cancelled_at: str(x["cancelled_at"]),
      cancel_reason: str(x["cancel_reason"]),
      cancelled_by: str(x["cancelled_by"]),
    })),
  };
}

/** Active openings of one side, summed per kind and currency (the strip at the top of the page). */
export function openingTotals(d: PartyOpenings | undefined, side: OpeningSide) {
  const out: { kind: OpeningKind; currency: string; amount: number }[] = [];
  for (const x of d?.items ?? []) {
    if (x.side !== side || x.cancelled_at) continue;
    const row = out.find((r) => r.kind === x.kind && r.currency === x.currency);
    if (row) row.amount = Math.round((row.amount + x.amount) * 100) / 100;
    else out.push({ kind: x.kind, currency: x.currency, amount: x.amount });
  }
  const order: OpeningKind[] = ["due", "credit", "insurance"];
  return out.sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind) || a.currency.localeCompare(b.currency));
}

/** What stops saving the form, or null. */
export function openingProblem(f: { amount: number | null; date: string; today: string }) {
  if (f.amount == null || f.amount <= 0) return "اكتب المبلغ";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(f.date)) return "اختار التاريخ";
  if (f.date > f.today) return "التاريخ مايبقاش بعد النهارده";
  return null;
}
