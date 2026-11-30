// Pure helpers for the detailed statement: totals, readable booking lines and the flat rows used
// by both the screen and the Excel export.
import { MEAL_PLANS } from "@/features/operations/model";
import { SERVICE_KINDS } from "@/features/hotel-bookings/model";
import { DOC_KINDS } from "@/features/finance/model";
import type { StatementBooking, StatementDetail, StatementMove } from "./api";

export const meal = (m: string) =>
  MEAL_PLANS[(m in MEAL_PLANS ? m : "") as keyof typeof MEAL_PLANS] || m;
export const serviceKind = (k: string | null) =>
  k && k in SERVICE_KINDS ? SERVICE_KINDS[k as keyof typeof SERVICE_KINDS] : "خدمة";

const STAGE: Record<string, string> = {
  awaiting: "انتظار التأكيد",
  hotel_confirmation: "تأكيد من الفندق",
  confirmed: "مؤكد",
  checked_in: "تم التسكين",
  cancelled: "ملغى",
};
const STATUS: Record<string, string> = {
  pending_confirmation: "انتظار التأكيد",
  confirmed: "مؤكد",
  cancelled: "ملغى",
  completed: "منفذ",
};
export const bookingStatus = (b: StatementBooking) =>
  (b.stage && STAGE[b.stage]) || STATUS[b.status] || b.status;

export function moveLabel(m: StatementMove, side: StatementDetail["side"]): string {
  if (m.kind === "reversal") return `قيد عكسي لـ ${m.reversal_of ?? ""}`.trim();
  if (m.kind === "direct_payment")
    return side === "customer" ? "دفع مباشر للفندق/المورد" : "دفع مباشر من العميل";
  return DOC_KINDS[m.kind as keyof typeof DOC_KINDS] ?? m.kind;
}

export const CHECK_LABEL: Record<string, string> = {
  pending: "مستني تأكيد الحسابات",
  confirmed: "التحويل وصل",
  rejected: "التحويل ما وصلش",
};

/** Totals of the statement. Positive balance: they owe us (customer) / we owe them (supplier). */
// the 3% withholding («خصم تحت حساب الضريبة», owner 2026-11-30: its own line and figure, never «مدفوع»): the
// supplier's (we withheld it) or the customer's (he withheld it from us). It settles the account like a payment.
const WHT = new Set(["خصم تحت حساب الضريبة", "خصم 3% من العميل (تحت حساب الضريبة)"]);
export const isWht = (m: { method: string | null }) => WHT.has(m.method ?? "");
export const WHT_WORD = "خصم 3% تحت حساب الضريبة";

export function totals(d: StatementDetail) {
  const charged = d.bookings.reduce((s, b) => s + Number(b.amount), 0);
  const allocated = d.bookings.reduce((s, b) => s + Number(b.paid), 0);
  // a customer's transfer counts only once finance confirmed it arrived
  const counted = d.moves.filter((m) => !(d.side === "customer" && m.check === "pending"));
  const pending = d.moves
    .filter((m) => d.side === "customer" && m.check === "pending" && m.direction === "in")
    .reduce((s, m) => s + Number(m.amount), 0);
  const moneyIn = counted
    .filter((m) => m.direction === "in")
    .reduce((s, m) => s + Number(m.amount), 0);
  const moneyOut = counted
    .filter((m) => m.direction === "out")
    .reduce((s, m) => s + Number(m.amount), 0);
  // customer: what they paid us is "in"; supplier: what we paid them is "out"
  const paid = d.side === "customer" ? moneyIn - moneyOut : moneyOut - moneyIn;
  // the 3% withholding, inside moneyIn / moneyOut but shown apart (owner 2026-11-30)
  const wht = counted
    .filter((m) => isWht(m) && m.direction === (d.side === "customer" ? "in" : "out"))
    .reduce((s, m) => s + Number(m.amount), 0);
  return {
    charged,
    allocated,
    moneyIn,
    moneyOut,
    pending,
    paid,
    wht,
    balance: charged - paid,
    bookings: d.bookings.length,
    rooms: d.bookings.reduce(
      (s, b) =>
        s +
        b.lines.reduce(
          (x, l) => x + (l.kind === "stay" ? l.rooms.reduce((y, r) => y + r.qty, 0) : 0),
          0,
        ),
      0,
    ),
  };
}

/** Every receiver of a booking, in room order. */
export function guestsOf(b: StatementBooking): string[] {
  const out: string[] = [];
  for (const l of b.lines) {
    if (l.kind === "stay")
      for (const r of l.rooms) out.push(...(r.names ?? []).filter((n) => n?.trim()));
    if (l.kind === "extra") out.push(...(l.names ?? []).filter((n) => n?.trim()));
  }
  return out.length ? out : b.lead_guest ? [b.lead_guest] : [];
}

/** "2 دبل + 1 تربل" */
export const roomsText = (rooms: { type: string; qty: number }[]) =>
  rooms.map((r) => `${r.qty} ${r.type}`).join(" + ");

/** One flat row per booking line (and per room type for stays) — the Excel «الحجوزات» sheet. */
export type BookingRow = {
  ref: string;
  status: string;
  customer: string;
  service: string;
  title: string;
  checkIn: string;
  checkOut: string;
  nights: number | "";
  meal: string;
  roomType: string;
  qty: number | "";
  names: string;
  confirmation: string;
  amount: number | "";
  paid: number | "";
  remaining: number | "";
};
export function bookingRows(d: StatementDetail): BookingRow[] {
  const rows: BookingRow[] = [];
  for (const b of d.bookings) {
    let first = true;
    const money = () => {
      const r = first
        ? {
            amount: Number(b.amount),
            paid: Number(b.paid),
            remaining: Number(b.amount) - Number(b.paid),
          }
        : { amount: "" as const, paid: "" as const, remaining: "" as const };
      first = false;
      return r;
    };
    const base = { ref: b.ref, status: bookingStatus(b), customer: b.customer ?? "" };
    for (const l of b.lines) {
      if (l.kind === "stay") {
        const rooms = l.rooms.length ? l.rooms : [{ type: "", code: "", qty: 0, names: [] }];
        for (const r of rooms)
          rows.push({
            ...base,
            service: "فندق",
            title: l.title,
            checkIn: l.check_in,
            checkOut: l.check_out,
            nights: l.nights,
            meal: meal(l.meal_plan),
            roomType: r.type,
            qty: r.qty || "",
            names: (r.names ?? []).filter((n) => n?.trim()).join("، "),
            confirmation: l.confirmation ?? "",
            ...money(),
          });
      } else if (l.kind === "extra") {
        rows.push({
          ...base,
          service: serviceKind(l.service_kind),
          title: l.title,
          checkIn: l.date,
          checkOut: "",
          nights: "",
          meal: "",
          // what the number counts (owner 2026-11-25: transport = seats, not rooms)
          roomType:
            l.service_kind === "hotel"
              ? ""
              : ({ transport: "كراسي", flight: "تذاكر", visa: "فيزات" } as Record<string, string>)[
                  l.service_kind ?? ""
                ] ?? "أفراد",
          qty:
            l.service_kind === "transport"
              ? Number((l.details as Record<string, unknown> | null)?.["seats"]) || l.persons || ""
              : (l.persons ?? ""),
          names: (l.names ?? []).filter((n) => n?.trim()).join("، "),
          confirmation: l.confirmation ?? "",
          ...money(),
        });
      } else {
        rows.push({
          ...base,
          service: "نقل",
          title: l.title,
          checkIn: l.date,
          checkOut: "",
          nights: "",
          meal: "",
          roomType: "كراسي",
          qty: l.seats,
          names: b.lead_guest,
          confirmation: l.confirmation ?? "",
          ...money(),
        });
      }
    }
    if (b.lines.length === 0)
      rows.push({
        ...base,
        service: "",
        title: "",
        checkIn: b.date,
        checkOut: "",
        nights: "",
        meal: "",
        roomType: "",
        qty: "",
        names: b.lead_guest,
        confirmation: "",
        ...money(),
      });
  }
  return rows;
}

export const safeFile = (s: string) => s.replace(/[\\/:*?"<>|]+/g, "-").trim();
