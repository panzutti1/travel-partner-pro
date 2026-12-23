// The statement of account as a document (owner 2026-11-19, the owner's design «Statement of Account»):
// pure helpers that turn public.party_statement_detail + the running ledger into what the paper shows —
// per booking: the guest first, the hotel / service, rooms × nights, dates, meal, price lines, booking total /
// paid / remaining and how each payment came. The customer's paper never says the booking's stage, whether the
// hotel is contracted or bought outside, the supplier or a cost; the supplier's never says a selling price.
import { DOC_KINDS } from "@/features/finance/model";
import { serviceSummary } from "@/features/hotel-bookings/model";
import type { StatementRow } from "@/features/finance/api";
import type {
  ExtraLine,
  StatementAddons,
  StatementBooking,
  StatementDetail,
  StatementMove,
  StayLine,
  TransferLine,
} from "./api";
import { guestsOf, isWht, meal, roomsText, serviceKind, WHT_WORD } from "./model";

export type Side = StatementDetail["side"];
const r2 = (n: number) => Math.round(n * 100) / 100;
const num = (v: unknown) => (v === null || v === undefined || v === "" ? 0 : Number(v) || 0);
const str = (v: unknown) => (v === null || v === undefined ? "" : String(v));

export type PriceLine = {
  desc: string;
  qty: number | null;
  unit: number | null;
  nights: number | null;
  total: number;
};

/** What the booking line is: service, place, rooms, nights, dates, meal (for the facts grid). */
export type LineFacts = {
  service: string;
  place: string;
  rooms: string;
  roomCount: number;
  nights: number | null;
  checkIn: string;
  checkOut: string;
  meal: string;
  persons: number | null;
  confirmation: string;
  cancelled: boolean;
};

function isHotelExtra(l: ExtraLine) {
  return l.service_kind === "hotel";
}

export function lineFacts(l: StayLine | ExtraLine | TransferLine): LineFacts {
  if (l.kind === "stay")
    return {
      service: l.title,
      place: "",
      rooms: roomsText(l.rooms),
      roomCount: l.rooms.reduce((s, r) => s + r.qty, 0),
      nights: l.nights,
      checkIn: l.check_in,
      checkOut: l.check_out,
      meal: meal(l.meal_plan),
      persons: null,
      confirmation: l.confirmation ?? "",
      cancelled: Boolean(l.cancelled),
    };
  if (l.kind === "extra") {
    const d = (l.details ?? {}) as Record<string, unknown>;
    if (isHotelExtra(l)) {
      const lines = Array.isArray(d["room_lines"])
        ? (d["room_lines"] as Record<string, unknown>[])
        : [];
      return {
        service: str(d["hotel_name"]) || l.title,
        place: str(d["city"]),
        rooms: lines.length
          ? lines.map((x) => `${num(x["qty"]) || 1} ${str(x["room"])}`).join(" + ")
          : str(d["rooms"]),
        roomCount: lines.reduce((s, x) => s + (num(x["qty"]) || 1), 0),
        nights: num(d["nights"]) || null,
        checkIn: str(d["check_in"]) || l.date,
        checkOut: str(d["check_out"]),
        meal: meal(str(d["meal_plan"])),
        persons: null,
        confirmation: l.confirmation ?? "",
        cancelled: Boolean(l.cancelled),
      };
    }
    const sum = serviceSummary(l.service_kind, d as Record<string, string>);
    return {
      service: `${serviceKind(l.service_kind)} — ${l.title}`,
      place: sum,
      rooms: "",
      roomCount: 0,
      nights: null,
      checkIn: l.date,
      checkOut: "",
      meal: "",
      persons: l.persons,
      confirmation: l.confirmation ?? "",
      cancelled: Boolean(l.cancelled),
    };
  }
  return {
    service: `نقل — ${l.title}`,
    place: "",
    rooms: "",
    roomCount: 0,
    nights: null,
    checkIn: l.date,
    checkOut: "",
    meal: "",
    persons: l.seats,
    confirmation: l.confirmation ?? "",
    cancelled: Boolean(l.cancelled),
  };
}

/** Extras and the discount of a line, on the side the paper is for. */
function addonLines(a: StatementAddons | null | undefined, side: Side): PriceLine[] {
  if (!a) return [];
  const out: PriceLine[] = [];
  for (const x of a.extras ?? []) {
    const v = num(side === "customer" ? x.sell : x.cost);
    if (v) out.push({ desc: x.name, qty: 1, unit: v, nights: null, total: v });
  }
  const disc = num(side === "customer" ? a.customer_discount : a.supplier_discount);
  if (disc > 0) out.push({ desc: "خصم", qty: 1, unit: -disc, nights: null, total: -disc });
  return out;
}

/** Whatever the lines don't explain (agreed price spread, weekends, rounding) as one line, so they add up. */
function closeTo(
  lines: PriceLine[],
  total: number,
  label = "تسوية السعر المتفق عليه",
): PriceLine[] {
  const diff = r2(total - lines.reduce((s, l) => s + l.total, 0));
  if (Math.abs(diff) < 1) return lines;
  return [...lines, { desc: label, qty: null, unit: null, nights: null, total: diff }];
}

/** The price lines of one booking line (selling for a customer, cost for a supplier). */
export function priceLines(l: StayLine | ExtraLine | TransferLine, side: Side): PriceLine[] {
  const total = r2(num(l.total));
  const f = lineFacts(l);
  if (l.cancelled)
    return total
      ? [{ desc: `رسوم إلغاء — ${f.service}`, qty: 1, unit: total, nights: null, total }]
      : [];
  if (l.kind === "stay") {
    const n = Math.max(1, l.nights);
    const rooms: PriceLine[] = l.rooms
      .filter((r) => r.qty > 0 && num(r.total))
      .map((r) => ({
        desc: `غرف ${r.type}`,
        qty: r.qty,
        unit: r2(num(r.total) / (r.qty * n)),
        nights: n,
        total: r2(num(r.total)),
      }));
    const kids = num(l.children);
    if (kids) rooms.push({ desc: "أطفال", qty: null, unit: null, nights: n, total: r2(kids) });
    const adj = num(l.adjust);
    const lines = [...rooms, ...addonLines(l.addons, side)];
    if (adj)
      lines.push({ desc: "تعديل السعر", qty: null, unit: null, nights: null, total: r2(adj) });
    return total ? closeTo(lines, total) : lines;
  }
  if (l.kind === "extra") {
    const d = (l.details ?? {}) as Record<string, unknown>;
    if (isHotelExtra(l) && Array.isArray(d["room_lines"])) {
      const n = Math.max(1, num(d["nights"]) || 1);
      const wn = Math.min(n, num(d["weekend_nights"]));
      const key = side === "customer" ? "sell" : "cost";
      const rooms: PriceLine[] = (d["room_lines"] as Record<string, unknown>[]).map((x) => {
        const qty = num(x["qty"]) || 1;
        const night = num(x[`${key}_night`]);
        const weekend = num(x[`${key}_weekend`]) || night;
        const t = r2(qty * ((n - wn) * night + wn * weekend));
        return { desc: `غرف ${str(x["room"])}`, qty, unit: r2(t / (qty * n)), nights: n, total: t };
      });
      const kids = num(d[side === "customer" ? "children_sell" : "children_cost"]);
      if (kids) rooms.push({ desc: "أطفال", qty: null, unit: null, nights: n, total: r2(kids) });
      const add = addonLines(
        (side === "customer" ? d["addons"] : d["addons_cost"]) as StatementAddons | undefined,
        side,
      );
      return total ? closeTo([...rooms, ...add], total) : [...rooms, ...add];
    }
    const qty = num(l.qty) || 1;
    const unit = num(l.unit);
    if (unit && Math.abs(qty * unit - total) < 1)
      return [{ desc: f.service, qty, unit, nights: null, total }];
    return [{ desc: f.service, qty: 1, unit: total, nights: null, total }];
  }
  return total ? [{ desc: f.service, qty: 1, unit: total, nights: null, total }] : [];
}

// ------------------------------------------------------------------ money in / out
// the GM's discount method: «خصم» since 2026-11-28 (owner: «لا يظهر خصم بس»), «خصم من المدير العام» before
const DISCOUNT = new Set(["خصم من المدير العام", "خصم"]);
export const isDiscount = (m: StatementMove) => DISCOUNT.has(m.method ?? "");
export { isWht, WHT_WORD };
/** A move that counts on the paper (a customer's transfer only once finance confirmed it; reversed pairs out). */
export const counts = (m: StatementMove, side: Side) =>
  (m.status === "posted" || m.status === "planned") &&
  m.kind !== "reversal" &&
  !(side === "customer" && m.check === "pending");

/** How the money came / went, in the customer's or supplier's words. */
export function payText(m: StatementMove, side: Side): string {
  if (isDiscount(m)) return "خصم";
  if (isWht(m)) return `${WHT_WORD} (إشعار خصم)`;
  if (m.method === "مقاصة (عميل/مورد)") return "مقاصة بين حسابين";
  if (m.kind === "direct_payment")
    return side === "customer"
      ? "سداد مباشر لدى الفندق / مقدم الخدمة"
      : "حصّله المورد من العميل مباشرة";
  const k = m.method_kind ?? "";
  const where = m.account && !m.account.startsWith("NET-") ? m.account : "";
  const ref = m.transfer_ref ? ` · مرجع ${m.transfer_ref}` : "";
  if (k === "bank_transfer" || k === "bank_deposit")
    return `${m.method ?? "تحويل بنكي"}${where ? ` — ${where}` : ""}${ref}`;
  if (k === "instant_transfer" || k === "wallet" || k === "card")
    return `${m.method ?? ""}${ref}`.trim();
  if (k === "cash") return `كاش${where ? ` — ${where}` : ""}`;
  if (k === "hotel_direct")
    return side === "customer"
      ? "سداد مباشر لدى الفندق / مقدم الخدمة"
      : "حصّله المورد من العميل مباشرة";
  if (m.kind === "customer_refund") return `مرتجع للعميل${where ? ` — ${where}` : ""}${ref}`;
  if (m.kind === "supplier_refund") return `مرتجع من المورد${where ? ` — ${where}` : ""}${ref}`;
  return `${m.method ?? DOC_KINDS[m.kind as keyof typeof DOC_KINDS] ?? m.kind}${ref}`;
}

export type BookingPay = {
  date: string;
  text: string;
  ref: string;
  amount: number;
  refund: boolean;
};

/** The payments of one booking (the part of each document allocated to it). */
export function bookingPays(b: StatementBooking, d: StatementDetail): BookingPay[] {
  const out: BookingPay[] = [];
  for (const m of d.moves) {
    if (!counts(m, d.side)) continue;
    const a = m.bookings.find((x) => x.ref === b.ref);
    if (!a || !num(a.amount)) continue;
    const refund =
      (d.side === "customer" && m.direction === "out") ||
      (d.side === "supplier" && m.direction === "in");
    out.push({ date: m.date, text: payText(m, d.side), ref: m.ref, amount: num(a.amount), refund });
  }
  return out;
}

// ------------------------------------------------------------------ the whole paper
export type AgingBucket = { label: string; amount: number };
export type LedgerLine = {
  date: string;
  text: string;
  ref: string;
  debit: number;
  credit: number;
  balance: number;
  opening: boolean;
  /** a booking's charge (not money) */
  booking: boolean;
  /** the GM's «إضافة» on the whole account (a charge, not money) */
  addition: boolean;
  /** what he owed before the system («رصيد افتتاحي», a charge, not money) */
  openingDue: boolean;
};

export function ledgerLines(rows: readonly StatementRow[], side: Side): LedgerLine[] {
  return rows.map((r) => {
    const opening = r.entry_type === "opening";
    const what = opening
      ? "رصيد أول المدة"
      : r.entry_type === "reservation"
        ? side === "customer"
          ? "حجز"
          : "تكلفة حجز"
        : r.entry_type === "pool_move"
          ? "تحويل بين الرصيد والتأمين"
          : r.entry_type === "pool_use"
            ? "خصم من رصيدنا / التأمين"
            : r.entry_type === "addition" || r.entry_type === "opening_due"
              ? ""
              : (DOC_KINDS[r.entry_type as keyof typeof DOC_KINDS] ?? r.entry_type);
    return {
      date: opening ? "" : r.entry_date,
      text: [what, opening ? "" : r.description].filter(Boolean).join(" — "),
      ref: r.ref ?? "",
      debit: num(r.charge),
      credit: num(r.payment),
      balance: num(r.balance),
      opening,
      booking: r.entry_type === "reservation",
      addition: r.entry_type === "addition",
      openingDue: r.entry_type === "opening_due",
    };
  });
}

const dayDiff = (a: string, b: string) =>
  Math.round((Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / 86400000);

/** What is still owed by booking, by how late it is (customer). */
export function aging(d: StatementDetail, today: string): AgingBucket[] {
  const b = [
    { label: "جاري (لم يحن موعده)", amount: 0 },
    { label: "متأخر 1–30 يومًا", amount: 0 },
    { label: "31–60 يومًا", amount: 0 },
    { label: "61–90 يومًا", amount: 0 },
    { label: "أكثر من 90 يومًا", amount: 0 },
  ];
  for (const x of d.bookings) {
    const left = r2(num(x.amount) - num(x.paid));
    if (left <= 0.005) continue;
    const due = x.customer_due_date || x.supplier_due_date || x.date;
    const late = due ? dayDiff(today, due) : 0;
    const i = late <= 0 ? 0 : late <= 30 ? 1 : late <= 60 ? 2 : late <= 90 ? 3 : 4;
    b[i]!.amount = r2(b[i]!.amount + left);
  }
  return b;
}

export type PaperModel = {
  number: string;
  opening: number;
  charged: number;
  paid: number;
  discounts: number;
  /** the 3% withholding in the period (its own figure, not in `paid`) */
  wht: number;
  /** the GM's «إضافة» on the whole account in the period */
  additions: number;
  /** «رصيد افتتاحي» owed, dated in the period */
  openingDue: number;
  closing: number;
  /** supplier (owner 2026-12-07): our insurance with him (out of `paid` and `closing`) and the bookings not
      checked in yet (out of `charged` and `closing`, shown apart) */
  insurance: number;
  coming: number;
  comingRefs: string[];
  pending: number;
  aging: AgingBucket[];
  payments: (StatementMove & { text: string; refund: boolean })[];
  ledger: LedgerLine[];
};

export function paperModel(
  d: StatementDetail,
  rows: readonly StatementRow[],
  today: string,
): PaperModel {
  const ledger = ledgerLines(rows, d.side);
  const opening = ledger.find((l) => l.opening)?.balance ?? 0;
  const body = ledger.filter((l) => !l.opening);
  const moves = d.moves.filter((m) => counts(m, d.side));
  const discounts = r2(moves.filter(isDiscount).reduce((s, m) => s + num(m.amount), 0));
  const sign = (m: StatementMove) =>
    (d.side === "customer") === (m.direction === "in") ? num(m.amount) : -num(m.amount);
  const wht = r2(moves.filter(isWht).reduce((s, m) => s + sign(m), 0));
  // bookings (and their cancellation fees) vs money: a refund is money going back, not a charge
  const bk = body.filter((l) => l.booking);
  const charged = r2(bk.reduce((s, l) => s + l.debit - l.credit, 0));
  const additions = r2(body.filter((l) => l.addition).reduce((s, l) => s + l.debit - l.credit, 0));
  const openingDue = r2(
    body.filter((l) => l.openingDue).reduce((s, l) => s + l.debit - l.credit, 0),
  );
  const credit = r2(
    body
      .filter((l) => !l.booking && !l.addition && !l.openingDue)
      .reduce((s, l) => s + l.credit - l.debit, 0),
  );
  const closing = ledger.length ? ledger[ledger.length - 1]!.balance : 0;
  const pending = r2(
    d.moves
      .filter((m) => d.side === "customer" && m.status === "posted" && m.check === "pending")
      .reduce((s, m) => s + num(m.amount), 0),
  );
  const ymd = (d.generated_at ?? new Date().toISOString()).slice(2, 10).replace(/-/g, "");
  // «مستحق علينا» for a supplier counts what went in, after every payment, without the insurance (owner 2026-12-07)
  const sup = d.side === "supplier";
  const insurance = sup ? Math.max(0, r2(num(d.insurance ?? 0))) : 0;
  const comingRefs: string[] = [];
  let coming = 0;
  if (sup)
    for (const b of d.bookings)
      if (b.checked_in === false && b.status !== "cancelled") {
        coming += Math.max(0, num(b.amount) - num(b.at_supplier ?? 0));
        comingRefs.push(b.ref);
      }
  coming = r2(coming);
  return {
    number: `ST-${d.party.code || "X"}-${ymd}`,
    opening,
    charged: r2(charged - coming),
    insurance,
    coming,
    comingRefs,
    paid: r2(credit - discounts - wht - insurance),
    discounts,
    wht,
    additions,
    openingDue,
    closing: r2(closing + insurance - coming),
    pending,
    aging: aging(d, today),
    payments: moves
      .filter((m) => !isDiscount(m))
      .map((m) => ({
        ...m,
        text: payText(m, d.side),
        refund:
          (d.side === "customer" && m.direction === "out") ||
          (d.side === "supplier" && m.direction === "in"),
      })),
    ledger,
  };
}

/** The guest the booking is under, first (and how many others). */
export function leadOf(b: StatementBooking): string {
  const g = guestsOf(b);
  if (!g.length) return "—";
  return g.length > 1 ? `${g[0]} (و${g.length - 1} غيره)` : g[0]!;
}

/** «Statement-<code>-<yymmdd>.pdf» (ASCII only). */
export function statementFileName(code: string, today: string) {
  const safe = code.replace(/[^A-Za-z0-9-]/g, "") || "party";
  return `Statement-${safe}-${today.replaceAll("-", "").slice(2)}.pdf`;
}
