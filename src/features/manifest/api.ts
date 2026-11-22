// «كشف الوصول»: public.booking_manifest(from, to) and public.booking_no_show(reservation, on, note).
import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { dbErrorMessage } from "@/features/master-data/model";
import type { ManifestRow } from "./model";

type DbErr = { code?: string; message?: string } | null;
function fail(error: DbErr, fallback: string): never {
  const msg = error?.message ?? "";
  throw new Error(/[؀-ۿ]/.test(msg) ? msg : dbErrorMessage(error, fallback));
}

export const manifestKeys = {
  all: ["manifest"] as const,
  range: (from: string, to: string) => ["manifest", from, to] as const,
};

export function manifestQuery(from: string, to: string) {
  return queryOptions({
    queryKey: manifestKeys.range(from, to),
    queryFn: async (): Promise<ManifestRow[]> => {
      const r = await supabase.rpc("booking_manifest", { _from: from, _to: to });
      if (r.error) fail(r.error, "تعذر تحميل كشف الوصول.");
      return ((r.data ?? []) as unknown as ManifestRow[]).map((x) => ({
        ...x,
        due: Number(x.due),
        paid: Number(x.paid),
        outstanding: Number(x.outstanding),
        at_hotel: Number(x.at_hotel),
        on_arrival: Number(x.on_arrival),
      }));
    },
    placeholderData: (prev) => prev,
  });
}

/** «لم يسكن» (on) or undo it (off). A flag only — finance decides about the money. */
export async function setNoShow(id: string, on: boolean, note: string) {
  const r = await supabase.rpc("booking_no_show", { _reservation: id, _on: on, _note: note });
  if (r.error) fail(r.error, "تعذر الحفظ.");
}

// ------------------------------------------------------------------ room by room (owner 2026-11-22)
export type RoomArrival = {
  room_type_id: string;
  code: string;
  name: string;
  unit_idx: number;
  guest: string;
  status: "in" | "no_show" | null;
  note: string;
  sell: number;
  nights: number;
};
export type RoomMark = {
  room_type_id: string;
  unit_idx: number;
  status: "in" | "no_show" | "clear";
  note?: string;
};
export type RoomSettlement = {
  currency: string;
  paid: number;
  due: number;
  rooms: {
    name: string;
    code: string;
    unit_idx: number;
    note: string;
    sell: number;
    cost: number | null;
  }[];
  ns_sell: number;
  ns_cost: number;
  kept_sell: number;
  total_rooms: number;
  marked: number;
  open: {
    id: string;
    hotel_fee: number;
    customer_fee: number;
    refund_amount: number;
    reason: string;
  } | null;
};
const rpcAny = supabase.rpc.bind(supabase) as unknown as (
  fn: string,
  args: Record<string, unknown>,
) => Promise<{ data: unknown; error: DbErr }>;
export const roomArrivalsQuery = (id: string) =>
  queryOptions({
    queryKey: ["manifest", "rooms", id],
    queryFn: async (): Promise<RoomArrival[]> => {
      const r = await rpcAny("hotel_room_arrivals", { _reservation: id });
      if (r.error) fail(r.error, "تعذر تحميل الغرف.");
      return ((r.data ?? []) as RoomArrival[]).map((x) => ({ ...x, sell: Number(x.sell) }));
    },
  });
export const roomSettlementQuery = (id: string) =>
  queryOptions({
    queryKey: ["manifest", "settlement", id],
    queryFn: async (): Promise<RoomSettlement> => {
      const r = await rpcAny("hotel_room_settlement", { _reservation: id });
      if (r.error) fail(r.error, "تعذر حساب التسوية.");
      const s = r.data as RoomSettlement;
      return {
        ...s,
        paid: Number(s.paid),
        due: Number(s.due),
        ns_sell: Number(s.ns_sell),
        ns_cost: Number(s.ns_cost),
        kept_sell: Number(s.kept_sell),
        rooms: s.rooms.map((x) => ({ ...x, sell: Number(x.sell) })),
      };
    },
  });
export async function markRooms(id: string, marks: RoomMark[]) {
  const r = await rpcAny("hotel_room_mark", { _reservation: id, _marks: marks });
  if (r.error) fail(r.error, "تعذر حفظ تسكين الغرف.");
}
export async function requestRoomNoShow(
  id: string,
  a: {
    hotelFee: number;
    customerFee: number;
    refund: Record<string, unknown> | null;
    reason: string;
  },
) {
  const r = await rpcAny("hotel_room_noshow_request", {
    _reservation: id,
    _hotel_fee: a.hotelFee,
    _customer_fee: a.customerFee,
    _refund: a.refund,
    _reason: a.reason,
  });
  if (r.error) fail(r.error, "تعذر إرسال التسوية.");
  return r.data as { id: string; refund_amount: number };
}
