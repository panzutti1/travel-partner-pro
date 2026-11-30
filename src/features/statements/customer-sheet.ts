// The customer's Excel statement (owner 2026-11-20): what goes to the customer, so no stage, no
// «فندق خارجي / داخلي», no confirmation number. ONE ROW PER ROOM (a 40-room booking = 40 rows, each with its
// receiver), the booking's price split over its rooms, its payments split the same way, and how every payment
// came in (bank / cash / at the hotel / discount) plus what is still expected and when.
import type {
  ExtraLine,
  StatementBooking,
  StatementDetail,
  StatementMove,
  StayLine,
  TransferLine,
} from "./api";
import { meal, serviceKind } from "./model";
import { counts, isDiscount, isWht, priceLines, WHT_WORD } from "./paper";

/** The words of the customer's statement — one place to change them. */
export const WORDS = {
  title: "كشف حساب",
  customer: "العميل",
  code: "الكود",
  phone: "التليفون",
  period: "الفترة",
  bookings: "عدد الحجوزات",
  rooms: "عدد الغرف",
  opening: "الرصيد الافتتاحي (قبل الفترة)",
  charged: "إجمالي قيمة الحجوزات",
  paid: "إجمالي المبالغ المسددة",
  discounts: "خصومات على الحساب",
  wht: "خصم تحت حساب الضريبة (3%)",
  additions: "إضافات على الحساب",
  openingDue: "رصيد افتتاحي مستحق",
  refunded: "إجمالي المبالغ المستردة",
  owe: "الرصيد المستحق على العميل",
  credit: "رصيد العميل لدينا",
} as const;

const r2 = (n: number) => Math.round(n * 100) / 100;
const num = (v: unknown) => (v === null || v === undefined || v === "" ? 0 : Number(v) || 0);
const str = (v: unknown) => (v === null || v === undefined ? "" : String(v));
const clean = (a: readonly (string | null | undefined)[] | null | undefined) =>
  (a ?? []).map((x) => (x ?? "").trim());

/** «20/11/2026» */
export function dmy(iso: string | null | undefined, sep = "/"): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso ?? "");
  return m ? `${m[3]}${sep}${m[2]}${sep}${m[1]}` : "";
}

export type CustRow = {
  /** an extra / discount / children line of a hotel (not a room) */
  extra?: boolean;
  name: string;
  service: string;
  title: string;
  checkIn: string;
  checkOut: string;
  roomType: string;
  /** how many: rooms for a hotel, seats for transport, tickets, visas, persons… (owner 2026-11-25: «في النقل
   *  مش بيظهر عدد الكراسي، بيظهر إنها غرف — عايزه ذكي يفرّق») */
  rooms: number | null;
  /** what `rooms` counts: "غرفة" | "كرسي" | "تذكرة" | "فيزا" | "فرد" | "" (a plain number) */
  countWord: string;
  nights: number | null;
  meal: string;
  total: number;
  paid: number;
  remaining: number;
};
/** one payment of a booking, as the customer reads it: the way, the day, the amount */
export type CustPay = { way: string; date: string; amount: number; refund: boolean };
export type CustBooking = {
  ref: string;
  rows: CustRow[];
  pays: CustPay[];
  /** when what is left is due ('' when nothing is left) */
  due: string;
};

/** Splits `total` over `weights` (proportionally, cents), the last part taking the rounding. */
export function split(total: number, weights: number[]): number[] {
  const w = weights.map((x) => Math.max(0, x));
  const sum = w.reduce((s, x) => s + x, 0);
  if (!weights.length) return [];
  const parts = w.map((x) => (sum ? r2((total * x) / sum) : 0));
  if (!sum) parts[0] = r2(total);
  const diff = r2(total - parts.reduce((s, x) => s + x, 0));
  const last = sum ? w.map((x) => x > 0).lastIndexOf(true) : 0;
  parts[last] = r2(parts[last]! + diff);
  return parts;
}

type Base = Omit<
  CustRow,
  "paid" | "remaining" | "total" | "name" | "roomType" | "rooms" | "countWord"
>;

const PLURAL: Record<string, string> = {
  غرفة: "غرف",
  كرسي: "كراسي",
  تذكرة: "تذاكر",
  فيزا: "فيزات",
  فرد: "أفراد",
};
/** «4 كراسي», «1 غرفة», «3» */
export function countText(n: number | null, word: string): string {
  if (n === null) return "";
  if (!word) return String(n);
  return `${n} ${n >= 3 && n <= 10 ? (PLURAL[word] ?? word) : word}`;
}
/** «12 غرفة · 8 كراسي» over every row that is not cancelled / an extra line */
export function countsText(rows: readonly CustRow[]): string {
  const by = new Map<string, number>();
  for (const r of rows)
    if (r.rooms && !r.extra && !r.service.includes("ملغي"))
      by.set(r.countWord, (by.get(r.countWord) ?? 0) + r.rooms);
  return [...by].map(([w, n]) => countText(n, w || "خدمة")).join(" · ");
}

/** Transport: «— التحرك: … · الوصول: …» each way (owner 2026-11-28: «مكان التحرك ومكان الوصول» on every paper). */
function placesText(d: Record<string, unknown>): string {
  const leg = (from: string, to: string) =>
    [from && `التحرك: ${from}`, to && `الوصول: ${to}`].filter(Boolean).join(" · ");
  const go = leg(str(d["go_place"]), str(d["go_arrive"]));
  const back = leg(str(d["back_place"]), str(d["back_arrive"]));
  if (!go && !back) return "";
  return ` — ${[go && (back ? `ذهاب (${go})` : go), back && `عودة (${back})`].filter(Boolean).join(" ، ")}`;
}

/** What a non-hotel service counts, and how many (seats, tickets, visas, persons). */
function serviceCount(l: ExtraLine | TransferLine): { n: number | null; word: string; type: string } {
  if (l.kind === "transfer") return { n: l.seats || null, word: "كرسي", type: "" };
  const d = (l.details ?? {}) as Record<string, unknown>;
  const people = num(l.persons) || clean(l.names).filter(Boolean).length || 0;
  switch (l.service_kind) {
    case "transport": {
      const trip = str(d["trip"]);
      return {
        n: num(d["seats"]) || people || num(l.qty) || null,
        word: "كرسي",
        type: trip === "one_way" ? "ذهاب فقط" : trip ? "ذهاب وعودة" : "",
      };
    }
    case "flight":
      return { n: people || num(l.qty) || null, word: "تذكرة", type: "" };
    case "visa":
      return { n: people || num(l.qty) || null, word: "فيزا", type: str(d["visa_type"]) };
    case "daytrip":
    case "hajj":
    case "umrah":
      return { n: people || null, word: "فرد", type: str(d["option"]) };
    default:
      return { n: num(l.qty) || people || null, word: "", type: "" };
  }
}

/** The rows of one booking line: a row per room, then its extras / discount / children. */
function lineRows(
  l: StayLine | ExtraLine | TransferLine,
  lead: string,
  side: StatementDetail["side"],
): CustRow[] {
  const prices = priceLines(l, side);
  const total = r2(num(l.total));
  const unit = (b: Base, name: string, type: string, price: number): CustRow => ({
    ...b,
    name,
    roomType: type,
    rooms: 1,
    countWord: "غرفة",
    total: price,
    paid: 0,
    remaining: 0,
  });
  const extraRow = (b: Base, desc: string, price: number): CustRow => ({
    ...b,
    extra: true,
    service: "إضافة / خصم",
    title: desc,
    name: "",
    roomType: "",
    rooms: null,
    countWord: "",
    nights: null,
    meal: "",
    total: price,
    paid: 0,
    remaining: 0,
  });

  if (l.kind === "stay" || (l.kind === "extra" && l.service_kind === "hotel")) {
    const d = (l.kind === "extra" ? (l.details ?? {}) : {}) as Record<string, unknown>;
    const city = str(d["city"]);
    const base: Base = {
      service: l.cancelled ? "فندق — ملغي" : "فندق",
      title:
        l.kind === "stay"
          ? l.title
          : `${str(d["hotel_name"]) || l.title}${city && !(str(d["hotel_name"]) || l.title).includes(city) ? ` — ${city}` : ""}`,
      checkIn: l.kind === "stay" ? l.check_in : str(d["check_in"]) || l.date,
      checkOut: l.kind === "stay" ? l.check_out : str(d["check_out"]),
      nights: l.kind === "stay" ? l.nights : num(d["nights"]) || null,
      meal: meal(l.kind === "stay" ? l.meal_plan : str(d["meal_plan"])),
    };
    // room units with their price
    const units: { type: string; name: string; price: number }[] = [];
    if (l.kind === "stay") {
      for (const r of l.rooms) {
        if (r.qty <= 0) continue;
        const names = clean(r.names);
        const parts = split(num(r.total), Array<number>(r.qty).fill(1));
        for (let i = 0; i < r.qty; i++)
          units.push({ type: r.type, name: names[i] ?? "", price: parts[i] ?? 0 });
      }
    } else {
      const names = clean(l.names);
      const lines = Array.isArray(d["room_lines"])
        ? (d["room_lines"] as Record<string, unknown>[])
        : [];
      const roomPrices = prices.filter((p) => p.desc.startsWith("غرف "));
      let k = 0;
      lines.forEach((x, j) => {
        const qty = num(x["qty"]) || 1;
        const parts = split(roomPrices[j]?.total ?? 0, Array<number>(qty).fill(1));
        for (let i = 0; i < qty; i++)
          units.push({ type: str(x["room"]), name: names[k++] ?? "", price: parts[i] ?? 0 });
      });
    }
    if (units.length && !units.some((u) => u.name)) units[0]!.name = lead;
    if (l.cancelled) {
      const types = [...new Set(units.map((u) => u.type))].join(" + ");
      return [
        {
          ...base,
          name: units[0]?.name || lead,
          roomType: types,
          rooms: units.length || null,
          countWord: "غرفة",
          title: `${base.title} (رسوم إلغاء)`,
          total,
          paid: 0,
          remaining: 0,
        },
      ];
    }
    const others = prices.filter(
      (p) => !p.desc.startsWith("غرف ") && p.desc !== "تسوية السعر المتفق عليه",
    );
    const rows = units.map((u) => unit(base, u.name, u.type, u.price));
    // what the room lines don't explain (agreed price, weekends, rounding) is spread over the rooms
    const known = r2(
      rows.reduce((s, r) => s + r.total, 0) + others.reduce((s, o) => s + o.total, 0),
    );
    if (total && Math.abs(total - known) >= 0.01) {
      if (rows.length) {
        const add = split(
          r2(total - known),
          rows.map((r) => r.total || 1),
        );
        rows.forEach((r, i) => (r.total = r2(r.total + (add[i] ?? 0))));
      } else
        others.push({
          desc: "قيمة الحجز",
          qty: null,
          unit: null,
          nights: null,
          total: r2(total - known),
        });
    }
    return [...rows, ...others.map((o) => extraRow(base, o.desc, o.total))];
  }

  // flights, transport, visas, programs… one row
  const d = (l.kind === "extra" ? (l.details ?? {}) : {}) as Record<string, unknown>;
  const names = l.kind === "extra" ? clean(l.names).filter(Boolean) : [];
  const kind = l.kind === "extra" ? serviceKind(l.service_kind) : "نقل";
  const c = serviceCount(l);
  return [
    {
      name: names.join("، ") || lead,
      service: l.cancelled ? `${kind} — ملغي` : kind,
      title: l.cancelled ? `${l.title} (رسوم إلغاء)` : `${l.title}${placesText(d)}`,
      checkIn: l.date,
      checkOut: str(d["return_date"]),
      roomType: c.type,
      rooms: c.n,
      countWord: c.word,
      nights: null,
      meal: "",
      total,
      paid: 0,
      remaining: 0,
    },
  ];
}

/** Every booking of the statement as its rows (paid split over the rows) and how it was paid. */
export function customerBookings(d: StatementDetail): CustBooking[] {
  return d.bookings.map((b) => {
    const rows = b.lines.flatMap((l) => lineRows(l, b.lead_guest, d.side));
    if (!rows.length)
      rows.push({
        name: b.lead_guest,
        service: "",
        title: "",
        checkIn: b.date,
        checkOut: "",
        roomType: "",
        rooms: null,
        countWord: "",
        nights: null,
        meal: "",
        total: r2(num(b.amount)),
        paid: 0,
        remaining: 0,
      });
    // the rows always add up to the booking's price
    const diff = r2(num(b.amount) - rows.reduce((s, r) => s + r.total, 0));
    if (Math.abs(diff) >= 0.01) {
      const add = split(
        diff,
        rows.map((r) => Math.max(r.total, 0)),
      );
      rows.forEach((r, i) => (r.total = r2(r.total + (add[i] ?? 0))));
    }
    // what was paid is split over the rows by their price (a discount row takes none), so every row reads
    // total − paid = remaining and every column adds up to the booking
    const paid = split(
      r2(num(b.paid)),
      rows.map((r) => r.total),
    );
    rows.forEach((r, i) => {
      r.paid = paid[i] ?? 0;
      r.remaining = r2(r.total - r.paid);
    });
    const left = r2(num(b.amount) - num(b.paid));
    return {
      ref: b.ref,
      rows,
      pays: bookingWays(b, d),
      due: left > 0.005 ? (b.customer_due_date ?? "") : "",
    };
  });
}

/** Money going back the other way: to the customer, or from the supplier to us. */
const isRefund = (m: StatementMove, side: StatementDetail["side"]) =>
  side === "customer" ? m.direction === "out" : m.direction === "in";

/** How a payment came, in a few words (owner 2026-11-20: «الوسيلة والتاريخ بس»). */
export function shortWay(
  m: StatementMove,
  hotel: boolean,
  side: StatementDetail["side"] = "customer",
): string {
  if (isDiscount(m)) return "خصم";
  if (isWht(m)) return "خصم ضريبة 3%";
  if (m.method === "مقاصة (عميل/مورد)") return "مقاصة";
  if (m.kind === "direct_payment" || m.method_kind === "hotel_direct")
    return hotel
      ? "سداد في الفندق"
      : side === "customer"
        ? "سداد لدى مقدم الخدمة"
        : "حصّله المورد مباشرة";
  const refund = isRefund(m, side) ? "استرداد — " : "";
  const k = m.method_kind ?? "";
  if (k === "cash") return `${refund}نقدًا بخزينة الشركة`;
  if (k === "bank_transfer") return `${refund}تحويل بنكي`;
  if (k === "bank_deposit") return `${refund}إيداع بنكي`;
  if (k === "card") return `${refund}بطاقة`;
  return `${refund}${m.method || "تحويل"}`;
}

/** The payments of one booking (confirmed money only), oldest first. */
export function bookingWays(b: StatementBooking, d: StatementDetail): CustPay[] {
  const hotel = b.lines.some(
    (l) => l.kind === "stay" || (l.kind === "extra" && l.service_kind === "hotel"),
  );
  const out: CustPay[] = [];
  for (const m of d.moves) {
    if (!counts(m, d.side)) continue;
    const a = m.bookings.find((x) => x.ref === b.ref);
    if (!a || !num(a.amount)) continue;
    out.push({
      way: shortWay(m, hotel, d.side),
      date: m.date,
      amount: num(a.amount),
      refund: isRefund(m, d.side),
    });
  }
  return out.sort((x, y) => x.date.localeCompare(y.date));
}

/** The statement's period: the typed dates, else the first booking / payment up to today. */
export function period(d: StatementDetail, today: string): { from: string; to: string } {
  const dates = [...d.bookings.map((b) => b.date), ...d.moves.map((m) => m.date)]
    .filter(Boolean)
    .sort();
  return { from: d.from ?? dates[0] ?? today, to: d.to ?? today };
}

/** «روز ترافيل - كشف حساب Statement - من 15-11-2026 إلى 20-11-2026.xlsx» */
export function customerFileName(d: StatementDetail, today: string, ext: "xlsx" | "pdf"): string {
  const p = period(d, today);
  const name =
    d.party.name
      .replace(/[\\/:*?"<>|]+/g, " ")
      .replace(/\s+/g, " ")
      .trim() || d.party.code;
  const who = d.side === "customer" ? "كشف حساب" : "كشف حساب مورد";
  return `${name} - ${who} Statement - من ${dmy(p.from, "-")} إلى ${dmy(p.to, "-")}.${ext}`;
}

/** The customer's «التحويلات» rows (owner 2026-11-20): only money that counts — no transfer still being
 * checked, no reversed pair; no status, booking refs, employee or our internal account. */
export type CustMoneyRow = {
  date: string;
  ref: string;
  doc: string;
  /** «سداد» (from the customer) / «استرداد» (back to him) / «خصم» / «مقاصة» */
  move: string;
  amount: number;
  way: string;
  account: string;
  transferRef: string;
  notes: string;
  refund: boolean;
};
export function customerMoney(d: StatementDetail): CustMoneyRow[] {
  return d.moves
    .filter((m) => counts(m, d.side))
    .map((m) => {
      const refund = isRefund(m, d.side);
      const netting = m.method === "مقاصة (عميل/مورد)";
      const discount = isDiscount(m);
      const wht = isWht(m);
      const internal =
        !m.account || m.account.startsWith("NET-") || /مقاصة|الداخلي/.test(m.account);
      return {
        date: m.date,
        ref: m.ref,
        doc: discount
          ? "إشعار خصم"
          : wht
            ? "إشعار خصم ضريبة"
            : netting
            ? "مقاصة"
            : m.kind === "direct_payment" || m.method_kind === "hotel_direct"
              ? "تحصيل لدى مقدم الخدمة"
              : (m.direction === "in") === true
                ? "سند قبض"
                : "سند صرف",
        move: discount ? "خصم" : wht ? "خصم ضريبة" : netting ? "مقاصة" : refund ? "استرداد" : "سداد",
        amount: num(m.amount),
        way: discount
          ? "خصم"
          : wht
            ? WHT_WORD
            : netting
            ? "مقاصة بين حسابين"
            : m.kind === "direct_payment" || m.method_kind === "hotel_direct"
              ? "سداد مباشر لدى الفندق / مقدم الخدمة"
              : (m.method ?? ""),
        account: discount || wht || netting || internal ? "" : (m.account ?? ""),
        transferRef: m.transfer_ref || "",
        notes: m.notes || "",
        refund,
      };
    });
}
