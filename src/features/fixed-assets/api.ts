// «الأصول الثابتة والإهلاك»: reads and writes (all through ops_private functions).
import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { dbErrorMessage } from "@/features/master-data/model";
import type { Asset, Overview, ScheduleRow } from "./model";

type DbErr = { code?: string; message?: string } | null;
function fail(error: DbErr, fallback: string): never {
  const msg = error?.message ?? "";
  throw new Error(/[؀-ۿ]/.test(msg) ? msg : dbErrorMessage(error, fallback));
}
const num = (v: unknown) => Number(v ?? 0) || 0;
const NUMS = [
  "cost",
  "salvage",
  "life_months",
  "opening_accum",
  "accum",
  "book_value",
  "next_amount",
] as const;
const cleanAsset = (a: Asset): Asset => {
  const x = { ...a } as Asset & Record<string, unknown>;
  for (const k of NUMS) x[k] = num(a[k]);
  return x;
};

export const assetKeys = {
  all: ["fixed-assets"] as const,
  overview: ["fixed-assets", "overview"] as const,
  schedule: (id: string) => ["fixed-assets", "schedule", id] as const,
};

export const overviewQuery = queryOptions({
  queryKey: assetKeys.overview,
  queryFn: async (): Promise<Overview> => {
    const r = await supabase.rpc("fixed_assets_overview");
    if (r.error) fail(r.error, "تعذر تحميل الأصول.");
    const d = r.data as unknown as Overview;
    return {
      ...d,
      assets: (d.assets ?? []).map(cleanAsset),
      classes: (d.classes ?? []).map((c) => ({ ...c, life_months: num(c.life_months) })),
      unregistered: (d.unregistered ?? []).map((u) => ({ ...u, amount: num(u.amount) })),
      months: (d.months ?? []).map((m) => ({ ...m, amount: num(m.amount), assets: num(m.assets) })),
      staff: d.staff ?? [],
    };
  },
});

export function scheduleQuery(id: string) {
  return queryOptions({
    queryKey: assetKeys.schedule(id),
    queryFn: async (): Promise<{ asset: Asset; rows: ScheduleRow[] }> => {
      const r = await supabase.rpc("fixed_asset_schedule", { _id: id });
      if (r.error) fail(r.error, "تعذر تحميل جدول الإهلاك.");
      const d = r.data as unknown as { asset: Asset; rows: ScheduleRow[] };
      return {
        asset: cleanAsset(d.asset),
        rows: (d.rows ?? []).map((x) => ({ ...x, amount: num(x.amount) })),
      };
    },
  });
}

type Details = { serial: string; location: string; custodian: string | null; notes: string };

export async function buyAsset(
  a: {
    key: string;
    cash: string;
    account: string;
    name: string;
    amount: number;
    date: string;
    life: number;
    salvage: number;
    payee: string;
    ref?: string;
  } & Details,
) {
  const r = await supabase.rpc("fixed_asset_buy", {
    _key: a.key,
    _cash: a.cash,
    _account: a.account,
    _name: a.name,
    _amount: a.amount,
    _date: a.date,
    _life: a.life,
    _salvage: a.salvage,
    _payee: a.payee,
    _notes: a.notes,
    _serial: a.serial,
    _location: a.location,
    _custodian: a.custodian as string,
  });
  if (r.error) fail(r.error, "تعذر تسجيل الشراء.");
  return r.data as unknown as { id: string; code: string; document_ref: string };
}

export async function registerExpense(
  a: { doc: string; name: string; life: number; salvage: number } & Details,
) {
  const r = await supabase.rpc("fixed_asset_from_expense", {
    _doc: a.doc,
    _name: a.name,
    _life: a.life,
    _salvage: a.salvage,
    _serial: a.serial,
    _location: a.location,
    _custodian: a.custodian as string,
    _notes: a.notes,
  });
  if (r.error) fail(r.error, "تعذر تسجيل الأصل.");
  return r.data as unknown as { id: string; code: string };
}

export async function addOldAsset(
  a: {
    key: string;
    account: string;
    name: string;
    cost: number;
    inService: string;
    life: number;
    salvage: number;
    accum: number | null;
  } & Details,
) {
  const r = await supabase.rpc("fixed_asset_opening", {
    _key: a.key,
    _account: a.account,
    _name: a.name,
    _cost: a.cost,
    _in_service: a.inService,
    _life: a.life,
    _salvage: a.salvage,
    _accum: a.accum as number,
    _serial: a.serial,
    _location: a.location,
    _custodian: a.custodian as string,
    _notes: a.notes,
  });
  if (r.error) fail(r.error, "تعذر تسجيل الأصل.");
  return r.data as unknown as { id: string; code: string };
}

export async function updateAsset(
  a: { id: string; name: string; life: number; salvage: number } & Details,
) {
  const r = await supabase.rpc("fixed_asset_update", {
    _id: a.id,
    _name: a.name,
    _life: a.life,
    _salvage: a.salvage,
    _serial: a.serial,
    _location: a.location,
    _custodian: a.custodian as string,
    _notes: a.notes,
  });
  if (r.error) fail(r.error, "تعذر الحفظ.");
}

export async function disposeAsset(id: string, date: string, reason: string) {
  const r = await supabase.rpc("fixed_asset_dispose", { _id: id, _date: date, _reason: reason });
  if (r.error) fail(r.error, "تعذر الاستبعاد.");
  return r.data as unknown as { id: string; book_value: number };
}

export async function saveClass(account: string, life: number) {
  const r = await supabase.rpc("fixed_asset_class_save", { _account: account, _life: life });
  if (r.error) fail(r.error, "تعذر الحفظ.");
}

export async function sellAsset(a: {
  key: string;
  id: string;
  date: string;
  price: number;
  cash: string;
  buyer: string;
  notes: string;
}) {
  const r = await supabase.rpc("fixed_asset_sell", {
    _key: a.key,
    _id: a.id,
    _date: a.date,
    _price: a.price,
    _cash: a.cash,
    _buyer: a.buyer,
    _notes: a.notes,
  });
  if (r.error) fail(r.error, "تعذر تسجيل البيع.");
  return r.data as unknown as {
    id: string;
    document_ref: string;
    book_value: number;
    gain: number;
  };
}
