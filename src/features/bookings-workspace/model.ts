// «كل الحجوزات» workspace (owner 2026-12-06: the bookings list on the left, «تعديل سريع» on the right, «تعديل كامل»
// = the booking's page as it is). Pure helpers over the board rows and the booking details: status words, the
// table's filters / sort / pages, the booking's summary and its merged log. Nothing here computes money: every
// figure is the server's (`booking_board`, `hotel_booking_detail`), only summed per currency.
import type { BoardRow, BookingDetail, DetailEvent } from "@/features/hotel-bookings/api";
import { tabOf, type SectionKey } from "@/features/hotel-bookings/model";
import { bookingNo } from "@/features/bookings/number";
import { leftWithExtra, type SheetRow } from "@/features/hotel-bookings/sheet";
import { readPlan } from "@/features/payments/api";

// ---------------------------------------------------------------- status
export type Tone = "ok" | "wait" | "info" | "bad" | "off";
/** the booking's stage in the table's words (the stage tabs above keep their longer labels) */
export const STATUS: Record<SectionKey | "cancelled", { label: string; tone: Tone }> = {
  price: { label: "مستني المدير", tone: "wait" },
  awaiting: { label: "ماتبعتش للمورد", tone: "off" },
  hotel: { label: "مستني المورد", tone: "wait" },
  collect: { label: "مطلوب تحصيل", tone: "bad" },
  confirmed: { label: "مؤكد", tone: "ok" },
  checkin: { label: "وصول / تنفيذ", tone: "info" },
  refund: { label: "رد للعميل", tone: "bad" },
  done: { label: "مكتمل", tone: "off" },
  cancelled: { label: "ملغي", tone: "bad" },
};
export const statusOf = (section: string) => STATUS[tabOf(section)];

/** the table's view: «الشغالة» (not done / cancelled), one stage, or everything */
export type StatusView = "open" | "all" | SectionKey | "cancelled";
export function inStatus(section: string, v: StatusView): boolean {
  const t = tabOf(section);
  if (v === "all") return true;
  if (v === "open") return t !== "cancelled" && t !== "done";
  return t === v;
}

/**
 * A booking that is over (owner 2026-12-06: «الحجوزات المكتملة … بتروح للمكتملة اللي في الإقامة، مش عايزها تظهر
 * هنا»): stage «مكتمل», or every live service checked in and finished — the rule of «المكتملة» (manifest
 * `inPhases`): a hotel from its check-out day, a ride / flight / trip / visa once it happened, others after their
 * last day. A booking with nothing live left (all cancelled) is not «over» (it shows under «الملغية»).
 */
const QUICK_KINDS = ["transport", "flight", "daytrip", "visa"];
export function isOver(
  g: {
    section: string;
    members: readonly { stage: string; kind: string; service_kind: string; end_date: string }[];
  },
  today: string,
): boolean {
  if (tabOf(g.section) === "done") return true;
  const live = g.members.filter((m) => m.stage !== "cancelled");
  if (!live.length) return false;
  return live.every((m) => {
    if (m.stage === "completed") return true;
    if (m.stage !== "checked_in") return false;
    if (m.kind === "hotel" || m.service_kind === "hotel")
      return Boolean(m.end_date) && m.end_date <= today;
    if (QUICK_KINDS.includes(m.service_kind)) return true;
    return Boolean(m.end_date) && m.end_date < today;
  });
}

// ---------------------------------------------------------------- the table
export type PayWord = { label: string; tone: Tone };
export function payWord(g: Pick<SheetRow, "money" | "section">): PayWord {
  if (tabOf(g.section) === "cancelled") return { label: "—", tone: "off" };
  const due = g.money.reduce((a, m) => a + m.due, 0);
  const paid = g.money.reduce((a, m) => a + m.paid, 0);
  const left = g.money.reduce((a, m) => a + m.outstanding, 0);
  if (left < -0.005) return { label: "زيادة للعميل", tone: "wait" };
  if (left <= 0.005) return { label: "خالص", tone: "ok" };
  if (paid <= 0.005 && due > 0) return { label: "مدفعش", tone: "bad" };
  return { label: "مدفوع جزء", tone: "wait" };
}

/** the same words for one currency's totals (the panel's «حالة الدفع») */
export function payState(m: { due: number; paid: number; left: number }): PayWord {
  if (m.left < -0.005) return { label: "زيادة للعميل", tone: "wait" };
  if (m.left <= 0.005) return { label: m.due > 0 ? "خالص" : "—", tone: m.due > 0 ? "ok" : "off" };
  if (m.paid <= 0.005) return { label: "مدفعش", tone: "bad" };
  return { label: "مدفوع جزء", tone: "wait" };
}

/** what a booking is: the hotel(s) / service(s) of its live lines, once each */
export function titleOf(g: SheetRow): string {
  const live = g.members.filter((m) => m.stage !== "cancelled");
  const list = (live.length ? live : g.members).map((m) => m.title || m.ref);
  return [...new Set(list)].join(" + ");
}

export const hotelsOf = (rows: readonly SheetRow[]) =>
  [
    ...new Set(
      rows.flatMap((g) =>
        g.members
          .filter((m) => m.kind === "hotel" || m.service_kind === "hotel")
          .map((m) => m.title),
      ),
    ),
  ]
    .filter(Boolean)
    .sort((a, b) => a.localeCompare(b, "ar"));

export type TableSort = {
  key: "ref" | "customer" | "start" | "end" | "due" | "left" | "created";
  dir: 1 | -1;
};
const sum = (g: SheetRow, k: "due" | "paid" | "outstanding") =>
  g.money.reduce((a, m) => a + m[k], 0);
export function sortTable(rows: readonly SheetRow[], s: TableSort): SheetRow[] {
  const val = (g: SheetRow): string | number => {
    switch (s.key) {
      case "ref":
        return g.lead.ref;
      case "customer":
        return g.lead.customer_name ?? "";
      case "start":
        return g.start;
      case "end":
        return g.end;
      case "due":
        return sum(g, "due");
      case "left":
        return g.money.reduce((a, m) => a + leftWithExtra(m), 0);
      case "created":
        return g.lead.created_at ?? "";
    }
  };
  return [...rows].sort((a, b) => {
    const x = val(a);
    const y = val(b);
    const c =
      typeof x === "number" && typeof y === "number"
        ? x - y
        : String(x).localeCompare(String(y), "ar");
    return c * s.dir || a.lead.ref.localeCompare(b.lead.ref, "en", { numeric: true });
  });
}

export const PAGE_SIZES = [10, 25, 50, 100];
export function pageOf<T>(rows: readonly T[], page: number, size: number) {
  const pages = Math.max(1, Math.ceil(rows.length / size));
  const p = Math.min(Math.max(1, page), pages);
  return { rows: rows.slice((p - 1) * size, p * size), page: p, pages, start: (p - 1) * size };
}
/** page buttons around the current one; 0 = a gap */
export function pageButtons(page: number, pages: number): number[] {
  if (pages <= 7) return Array.from({ length: pages }, (_, i) => i + 1);
  const out = new Set([1, pages, page - 1, page, page + 1]);
  const list = [...out].filter((n) => n >= 1 && n <= pages).sort((a, b) => a - b);
  const res: number[] = [];
  list.forEach((n, i) => {
    if (i && n - list[i - 1]! > 1) res.push(0);
    res.push(n);
  });
  return res;
}

/** the booking (group) a service belongs to, found again after the board reloads */
export const groupOfId = (rows: readonly SheetRow[], id: string | null | undefined) =>
  id ? (rows.find((g) => g.members.some((m) => m.reservation_id === id)) ?? null) : null;

/** «2026-07-16» → «16/07/2026» (the table's dates, like the reference) */
export const shortDay = (d: string) =>
  /^\d{4}-\d{2}-\d{2}/.test(d) ? `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}` : d;

// ---------------------------------------------------------------- the booking
const r2 = (v: number) => Math.round(v * 100) / 100;

/** money of the live services per currency (the server's due / paid / outstanding, only added up) */
export function moneyOf(members: readonly BookingDetail[]) {
  const live = members.filter((m) => m.stage !== "cancelled");
  const by: Record<string, { due: number; paid: number; left: number; extra: number }> = {};
  const debts: Record<string, number> = {};
  for (const m of live.length ? live : members) {
    const t = (by[m.currency] ??= { due: 0, paid: 0, left: 0, extra: 0 });
    t.due = r2(t.due + Number(m.due));
    t.paid = r2(t.paid + Number(m.paid));
    t.left = r2(t.left + Number(m.outstanding));
    // planned above the booking, not paid yet (owner 2026-12-16): «المتبقي» shows it too
    if (m.stage !== "cancelled")
      t.extra = r2(t.extra + (readPlan(m.payment_plan)?.extra_left ?? 0));
    // the debt with no date is kept once for the whole group (`plan_debt_left`)
    if (m.stage !== "cancelled")
      debts[m.currency] = Math.max(
        debts[m.currency] ?? 0,
        readPlan(m.payment_plan)?.debt_left ?? 0,
      );
  }
  // an extra and a debt cancel out (owner 2026-12-19, R26-00097): the extra paid becomes his balance and the
  // auto-offset spends it on the debt, so only what is above the debt is extra
  for (const [c, t] of Object.entries(by)) {
    if (t.left < -0.005) continue;
    t.extra = r2(t.extra - Math.min(t.extra, Math.max(0, debts[c] ?? 0), Math.max(0, t.left)));
    t.left = r2(t.left + t.extra);
  }
  return by;
}

const days = (a: string, b: string) =>
  Math.max(
    0,
    Math.round(
      (new Date(`${b}T00:00:00Z`).getTime() - new Date(`${a}T00:00:00Z`).getTime()) / 86_400_000,
    ),
  );

/** first day, last day, nights between them, rooms and people of the live services */
export function stayOf(members: readonly BookingDetail[]) {
  const live = members.filter((m) => m.stage !== "cancelled");
  const list = live.length ? live : members;
  const starts = list
    .map((m) => m.check_in)
    .filter(Boolean)
    .sort();
  const ends = list
    .map((m) => m.check_out || m.check_in)
    .filter(Boolean)
    .sort();
  const start = starts[0] ?? "";
  const end = ends[ends.length - 1] ?? "";
  const hotels = list.filter((m) => m.kind === "hotel" || m.service?.kind === "hotel");
  const rooms = hotels.reduce(
    (a, m) =>
      a +
      (m.kind === "hotel" ? m.rooms : (m.ext_rooms ?? [])).reduce(
        (x, r) => x + Number(r.qty || 0),
        0,
      ),
    0,
  );
  return { start, end, nights: start && end ? days(start, end) : 0, rooms, hotels: hotels.length };
}

/** «العميل» (the person the voucher names) and the people with him, once each, from rooms and seats */
export function peopleOf(members: readonly BookingDetail[]) {
  const seen = new Set<string>();
  const out: { name: string; phone: string; where: string }[] = [];
  const add = (name: string, phone: string, where: string) => {
    for (const [j, part] of name.split(" + ").entries()) {
      const n = part.trim();
      if (n.length < 2 || seen.has(n)) continue;
      seen.add(n);
      out.push({ name: n, phone: j === 0 ? phone : "", where });
    }
  };
  for (const m of members) {
    if (m.stage === "cancelled") continue;
    const title = m.kind === "hotel" ? m.hotel?.name : m.service?.title;
    const rooms = m.kind === "hotel" ? m.rooms : (m.ext_rooms ?? []);
    if (rooms.length)
      rooms.forEach((r) =>
        r.guest_names.forEach((g, i) =>
          add(g, r.guest_phones?.[i] ?? "", `${title ?? ""} · ${r.name || r.code}`),
        ),
      );
    else (m.service?.guest_names ?? []).forEach((n) => add(n, "", title ?? ""));
  }
  return out;
}

/** last change on the booking: newest event of any service, else its creation */
export function lastUpdate(members: readonly BookingDetail[]): string {
  let at = "";
  for (const m of members) {
    if ((m.created_at ?? "") > at) at = m.created_at;
    for (const e of m.events ?? []) if (e.at > at) at = e.at;
  }
  return at;
}

export type LogLine = DetailEvent & { ref: string };
/** every service's log in one list, newest first (nothing invented: the server's events only) */
export function mergedLog(members: readonly BookingDetail[]): LogLine[] {
  return members
    .flatMap((m) => (m.events ?? []).map((e) => ({ ...e, ref: m.ref })))
    .sort((a, b) => b.at.localeCompare(a.at));
}

/** the stage of the booking as a whole: its least advanced live service (like the board's row) */
export function bookingStatus(g: Pick<SheetRow, "section"> | null): { label: string; tone: Tone } {
  return g ? statusOf(g.section) : { label: "—", tone: "off" };
}

/** a few lines to paste in a chat («نسخ بيانات الحجز») */
export function copyText(members: readonly BookingDetail[], ref: string): string {
  const first = members[0];
  if (!first) return bookingNo(ref);
  const st = stayOf(members);
  const money = Object.entries(moneyOf(members))
    .map(
      ([c, v]) =>
        `${c} ${v.due.toLocaleString("en-US")} (المتبقي ${v.left.toLocaleString("en-US")})`,
    )
    .join(" + ");
  const lines = [
    `حجز ${bookingNo(ref)} — ${first.customer.name}`,
    ...members
      .filter((m) => m.stage !== "cancelled")
      .map(
        (m) =>
          `• ${m.kind === "hotel" ? m.hotel.name : (m.service?.title ?? m.ref)}: ${m.check_in}${m.check_out && m.check_out !== m.check_in ? ` → ${m.check_out}` : ""}`,
      ),
    st.nights ? `${st.nights} ليالي${st.rooms ? ` · ${st.rooms} غرف` : ""}` : "",
    money ? `الإجمالي: ${money}` : "",
  ];
  return lines.filter(Boolean).join("\n");
}

export type SectionId = "overview" | "hotel" | "rooming" | "pay" | "people" | "docs" | "log";
export const SECTIONS: { id: SectionId; label: string }[] = [
  { id: "overview", label: "نظرة عامة" },
  { id: "hotel", label: "الفندق والإقامة" },
  { id: "rooming", label: "التسكين" },
  { id: "pay", label: "الدفع والمالية" },
  { id: "people", label: "العميل والمرافقون" },
  { id: "docs", label: "المستندات" },
  { id: "log", label: "الملاحظات والسجل" },
];

/** a board row's searchable text (the server search adds guest names and confirmation numbers) */
export const rowText = (r: BoardRow) =>
  [r.ref, r.customer_name, r.customer_phone, r.title, r.subtitle].filter(Boolean).join(" ");

// ---------------------------------------------------------------- «الفندق والإقامة» view (owner 2026-12-06)
const EXT_WEEKEND_DAYS = [4, 5];

/** Nights of a stay split into weekday / weekend nights (ISO week days 1 = Mon … 7 = Sun). */
export function nightsSplit(
  checkIn: string,
  checkOut: string,
  weekend: readonly number[] = EXT_WEEKEND_DAYS,
): { week: number; weekend: number } {
  const out = { week: 0, weekend: 0 };
  if (!/^\d{4}-\d{2}-\d{2}/.test(checkIn) || !/^\d{4}-\d{2}-\d{2}/.test(checkOut)) return out;
  const d = new Date(`${checkIn.slice(0, 10)}T00:00:00Z`);
  const end = new Date(`${checkOut.slice(0, 10)}T00:00:00Z`);
  for (let i = 0; d < end && i < 400; i++) {
    const iso = d.getUTCDay() === 0 ? 7 : d.getUTCDay();
    if (weekend.includes(iso)) out.weekend++;
    else out.week++;
    d.setUTCDate(d.getUTCDate() + 1);
  }
  return out;
}

export type HotelRow = {
  key: string;
  room: string;
  /** the room type's code (contracted); an outside hotel's line names its type itself */
  type: string;
  qty: number;
  /** a night's selling / cost price (weekdays); null = not known here */
  sellNight: number | null;
  costNight: number | null;
  sellWeekend: number | null;
  costWeekend: number | null;
  /** the rooms of this line for the whole stay */
  sellTotal: number | null;
  costTotal: number | null;
};

const num = (v: unknown): number | null => {
  const n = typeof v === "number" ? v : Number(String(v ?? "").replace(/,/g, ""));
  return String(v ?? "").trim() !== "" && Number.isFinite(n) ? n : null;
};

/** How a hotel line was bought: contracted (our catalog), or an outside hotel direct / through a company. */
export function hotelDeal(
  d: Pick<BookingDetail, "kind" | "service">,
): "contracted" | "direct" | "intermediary" {
  if (d.kind === "hotel") return "contracted";
  const det = (d.service?.details ?? {}) as Record<string, unknown>;
  return det["channel"] === "direct" ? "direct" : "intermediary";
}

/** The booked rooms of a hotel line with their night prices and totals, as booked (nothing re-priced). */
export function hotelRows(
  d: Pick<BookingDetail, "kind" | "rooms" | "service" | "check_in" | "check_out" | "nights">,
): HotelRow[] {
  if (d.kind === "hotel")
    return d.rooms.map((r) => ({
      key: r.room_type_id,
      room: r.name || r.code,
      type: r.name && r.code ? r.code : "",
      qty: r.qty,
      sellNight: r.per_night > 0 ? r.per_night : null,
      costNight: null,
      sellWeekend: null,
      costWeekend: null,
      sellTotal: r.total > 0 ? r.total : r.unit_total > 0 ? r.unit_total * r.qty : null,
      costTotal: null,
    }));
  const det = (d.service?.details ?? {}) as Record<string, unknown>;
  const lines = Array.isArray(det["room_lines"])
    ? (det["room_lines"] as Record<string, unknown>[])
    : [];
  const ci = String(det["check_in"] ?? "") || d.check_in;
  const co = String(det["check_out"] ?? "") || d.check_out;
  const wd = Array.isArray(det["weekend_days"])
    ? (det["weekend_days"] as number[])
    : EXT_WEEKEND_DAYS;
  const n = nightsSplit(ci, co, wd);
  const stay = (night: number | null, weekend: number | null, qty: number) =>
    night === null
      ? null
      : Math.round(qty * (n.week * night + n.weekend * (weekend ?? night)) * 100) / 100;
  return lines.map((x, i) => {
    const qty = Number(x["qty"]) || 1;
    const sellNight = num(x["sell_night"]);
    const costNight = num(x["cost_night"]);
    const sellWeekend = num(x["sell_weekend"]);
    const costWeekend = num(x["cost_weekend"]);
    return {
      key: `x${i}`,
      room: String(x["room"] ?? "") || "غرفة",
      type: "",
      qty,
      sellNight,
      costNight,
      sellWeekend,
      costWeekend,
      sellTotal: stay(sellNight, sellWeekend, qty),
      costTotal: stay(costNight, costWeekend, qty),
    };
  });
}

/** Where an outside / contracted hotel is, in a few words. */
export function hotelPlace(d: Pick<BookingDetail, "kind" | "hotel" | "service">): string {
  if (d.kind === "hotel") return d.hotel.address || "";
  const det = (d.service?.details ?? {}) as Record<string, unknown>;
  return [det["city"], det["address"]]
    .map((v) => String(v ?? "").trim())
    .filter(Boolean)
    .join("، ");
}
