// Pricing what the rooming sheet changes (owner 2026-11-22: «يقولي فيه فترة مش متسعرة فيها غرفة دبل
// ويجيبلي الحد الأدنى للبيع كام وأنا هبيع بكام أكتب … ونفس الكلام في فترة جديدة … بعد كده أعمل حفظ»):
// every period the sheet amends or adds is shown room by room like «إنشاء حجز» — list price, minimum,
// and «سعر بيعك في الليلة» (required when the room has no selling price on those dates).
import type { AmendQuote } from "@/features/new-booking/api";
import { roomSummary, type StayQuote } from "@/features/operations/api";

export type PriceRoom = {
  typeId: string;
  name: string;
  qty: number;
  /** one room for the whole stay at list (null = no selling price on these dates) */
  total: number | null;
  /** the minimum for one room for the whole stay (null = none known) */
  min: number | null;
  /** nights that keep their agreed price (amendment) */
  kept: number;
};

export type PricePeriod = {
  /** reservation id (amendment) or «new:<line key>» (a period the save books) */
  key: string;
  hotel: string;
  checkIn: string;
  checkOut: string;
  nights: number;
  currency: string;
  /** a period the booking doesn't have yet: booked on save */
  isNew: boolean;
  rooms: PriceRoom[];
};

export const unitKey = (period: string, typeId: string) => `${period}|${typeId}`;

/** A typed night price: a number above 0, else null. */
export const unitNum = (s: string | undefined): number | null => {
  const v = (s ?? "").trim().replace(/,/g, "").replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)));
  if (!v) return null;
  const x = Number(v);
  return Number.isFinite(x) && x > 0 ? x : null;
};

const r2 = (x: number) => Math.round(x * 100) / 100;

/** The rooms of an amendment as the server prices them (old nights at their price, new ones today). */
export function roomsFromAmend(q: AmendQuote): PriceRoom[] {
  return Object.values(q.rooms).map((x) => ({
    typeId: x.room_type_id,
    name: x.name,
    qty: x.qty ?? 0,
    total: x.complete ? x.total : null,
    min: x.complete ? (x.min_total ?? x.total) : null,
    kept: x.kept_nights,
  }));
}

/** The rooms of a new period from the stay quote (selling side). */
export function roomsFromQuote(
  q: StayQuote,
  rooms: readonly { id: string; code: string; name: string; qty: number }[],
): PriceRoom[] {
  return rooms
    .filter((r) => r.qty > 0)
    .map((r) => {
      const s = roomSummary(q.sell, r.code);
      const ok = Boolean(s?.complete);
      return {
        typeId: r.id,
        name: r.name,
        qty: r.qty,
        total: ok ? (s?.total ?? null) : null,
        min: ok ? (s?.min_total ?? s?.total ?? null) : null,
        kept: 0,
      };
    });
}

export type PricingState = {
  /** rooms with no selling price and no typed price: «اكتب سعر …» */
  missing: string[];
  /** typed prices under the minimum: they need a reason and the general manager */
  under: string[];
  /** per period: list total and what it sells for with the typed prices (null = not known yet) */
  totals: Record<string, { list: number | null; sold: number | null }>;
};

export function pricingState(
  periods: readonly PricePeriod[],
  units: Readonly<Record<string, string>>,
): PricingState {
  const missing: string[] = [];
  const under: string[] = [];
  const totals: PricingState["totals"] = {};
  for (const p of periods) {
    let list: number | null = 0;
    let sold: number | null = 0;
    for (const r of p.rooms) {
      if (r.qty <= 0) continue;
      const u = unitNum(units[unitKey(p.key, r.typeId)]);
      const stay = u !== null ? r2(u * p.nights) : null;
      if (r.total === null && u === null) missing.push(`${r.name} (${p.checkIn} ← ${p.checkOut})`);
      if (stay !== null && r.min !== null && stay < r.min - 0.005)
        under.push(
          `${r.name} (${p.checkIn}): ${u} في الليلة أقل من الحد الأدنى ${r2(r.min / Math.max(1, p.nights))}`,
        );
      list = list === null || r.total === null ? null : list + r.total * r.qty;
      const one = stay ?? r.total;
      sold = sold === null || one === null ? null : sold + one * r.qty;
    }
    totals[p.key] = {
      list: list === null ? null : r2(list),
      sold: sold === null ? null : r2(sold),
    };
  }
  return { missing, under, totals };
}

/** The typed night prices of one period, by room type (for `sell_unit`). */
export function unitsOf(
  period: string,
  units: Readonly<Record<string, string>>,
): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries(units)) {
    const [p, typeId] = k.split("|");
    const u = unitNum(v);
    if (p === period && typeId && u !== null) out[typeId] = u;
  }
  return out;
}
