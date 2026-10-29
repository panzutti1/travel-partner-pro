// Children's prices by age and child order (stay_rates.child_bands), e.g. «الطفل الأول من 0 لـ 5.99
// مجاني، ومن 6 لـ 11.99 بـ 350». The database validates and sorts them (ops_private.stay_rate_child_bands).
import type { Json } from "@/integrations/supabase/types";

export type ChildBand = {
  child_no: number;
  age_from: number;
  age_to: number;
  price: number;
  weekend_price?: number;
  min_price?: number;
  min_weekend_price?: number;
};

/** One editable row (strings, as typed). */
export type BandRow = {
  key: number;
  child: string;
  from: string;
  to: string;
  price: string;
  weekend: string;
  min: string;
  minWeekend: string;
};

export const CHILD_ORDER = ["الطفل الأول", "الطفل الثاني", "الطفل الثالث", "الطفل الرابع"] as const;
export const childOrder = (n: number) => CHILD_ORDER[n - 1] ?? `الطفل ${n}`;

const num = (v: unknown): number | undefined =>
  typeof v === "number" && Number.isFinite(v) ? v : undefined;
const s = (n: number | undefined) => (n === undefined ? "" : String(n));

export function parseBands(v: Json | null | undefined): ChildBand[] {
  if (!Array.isArray(v)) return [];
  const out: ChildBand[] = [];
  for (const x of v) {
    if (!x || typeof x !== "object" || Array.isArray(x)) continue;
    const o = x as Record<string, unknown>;
    const child_no = num(o["child_no"]);
    const age_from = num(o["age_from"]);
    const age_to = num(o["age_to"]);
    const price = num(o["price"]);
    if (
      child_no === undefined ||
      age_from === undefined ||
      age_to === undefined ||
      price === undefined
    )
      continue;
    const b: ChildBand = { child_no, age_from, age_to, price };
    const wp = num(o["weekend_price"]);
    const mp = num(o["min_price"]);
    const mwp = num(o["min_weekend_price"]);
    if (wp !== undefined) b.weekend_price = wp;
    if (mp !== undefined) b.min_price = mp;
    if (mwp !== undefined) b.min_weekend_price = mwp;
    out.push(b);
  }
  return out;
}

let seq = 1;
export const newBandRow = (p: Partial<BandRow> = {}): BandRow => ({
  key: seq++,
  child: "1",
  from: "",
  to: "",
  price: "",
  weekend: "",
  min: "",
  minWeekend: "",
  ...p,
});

export const bandsToRows = (bands: ChildBand[]): BandRow[] =>
  bands.map((b) =>
    newBandRow({
      child: String(b.child_no),
      from: s(b.age_from),
      to: s(b.age_to),
      price: s(b.price),
      weekend:
        b.weekend_price !== undefined && b.weekend_price !== b.price ? s(b.weekend_price) : "",
      min: b.min_price !== undefined && b.min_price !== b.price ? s(b.min_price) : "",
      minWeekend:
        b.min_weekend_price !== undefined && b.min_weekend_price !== (b.weekend_price ?? b.price)
          ? s(b.min_weekend_price)
          : "",
    }),
  );

/** The usual Egyptian contract shape: first child free when small, second child free when a baby. */
export const COMMON_POLICY: BandRow[] = [
  newBandRow({ child: "1", from: "0", to: "5.99", price: "0" }),
  newBandRow({ child: "1", from: "6", to: "11.99" }),
  newBandRow({ child: "2", from: "0", to: "1.99", price: "0" }),
  newBandRow({ child: "2", from: "2", to: "11.99" }),
];

const opt = (v: string) => (v.trim() === "" ? undefined : Number(v));

/** Rows → bands; throws an Arabic message on the first bad row. Empty rows are skipped. */
export function rowsToBands(rows: BandRow[], sell: boolean): ChildBand[] {
  const out: ChildBand[] = [];
  rows.forEach((r, i) => {
    const blank = [r.from, r.to, r.price, r.weekend, r.min, r.minWeekend].every(
      (x) => x.trim() === "",
    );
    if (blank) return;
    const label = `شريحة الأطفال ${i + 1}: `;
    const child_no = Number(r.child);
    const age_from = Number(r.from);
    const age_to = Number(r.to);
    if (
      r.from.trim() === "" ||
      r.to.trim() === "" ||
      !(age_to > age_from) ||
      age_from < 0 ||
      age_to > 17.99
    )
      throw new Error(`${label}السن من/إلى غير صحيح (من 0 لحد 17.99)`);
    if (r.price.trim() === "" || !(Number(r.price) >= 0))
      throw new Error(`${label}اكتب السعر لليلة (0 = مجاني)`);
    const b: ChildBand = { child_no, age_from, age_to, price: Number(r.price) };
    const wp = opt(r.weekend);
    if (wp !== undefined) {
      if (!(wp >= 0)) throw new Error(`${label}سعر الويك إند غير صحيح`);
      b.weekend_price = wp;
    }
    if (sell) {
      const mp = opt(r.min);
      const mwp = opt(r.minWeekend);
      if (mp !== undefined) {
        if (!(mp >= 0 && mp <= b.price))
          throw new Error(`${label}الحد الأدنى لازم يكون أقل من أو يساوي السعر`);
        b.min_price = mp;
      }
      if (mwp !== undefined) {
        if (!(mwp >= 0 && mwp <= (b.weekend_price ?? b.price)))
          throw new Error(`${label}الحد الأدنى للويك إند لازم يكون أقل من أو يساوي السعر`);
        b.min_weekend_price = mwp;
      }
    }
    out.push(b);
  });
  const sorted = [...out].sort((a, b) => a.child_no - b.child_no || a.age_from - b.age_from);
  for (let i = 1; i < sorted.length; i++) {
    const a = sorted[i - 1]!;
    const b = sorted[i]!;
    if (a.child_no === b.child_no && b.age_from <= a.age_to)
      throw new Error(`شرائح ${childOrder(a.child_no)} متداخلة في السن`);
  }
  return sorted;
}

/** «الطفل الأول · 0–5.99 سنة: مجاني» */
export function bandText(b: ChildBand, fmt: (n: number) => string): string {
  const price = b.price === 0 ? "مجاني" : `${fmt(b.price)} / ليلة`;
  return `${childOrder(b.child_no)} · ${b.age_from}–${b.age_to} سنة: ${price}`;
}

/** Sell bands from cost bands with a margin: same ages, price raised by the margin (free stays free). */
export function bandsWithMargin(
  cost: ChildBand[],
  apply: (base: number | null) => string,
  applyMin: (base: number | null) => string,
): BandRow[] {
  return cost.map((b) =>
    newBandRow({
      child: String(b.child_no),
      from: String(b.age_from),
      to: String(b.age_to),
      price: b.price === 0 ? "0" : apply(b.price),
      weekend:
        b.weekend_price !== undefined && b.weekend_price !== b.price ? apply(b.weekend_price) : "",
      min: b.price === 0 ? "" : applyMin(b.price),
    }),
  );
}

export const bandsJson = (b: ChildBand[]) => b as unknown as Json;
