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

/** Round-trip transport / flight: one booking, two rows — the go leg and the return leg (each executes on its own day). */
export function splitLegs(x: ManifestRow, from: string, to: string): ManifestRow[] {
  const back = x.return_date;
  if (x.kind !== "service" || !back || back <= x.start) return [x];
  const go: ManifestRow = { ...x, leg: "go", end: x.start, nights: 0 };
  const ret: ManifestRow = {
    ...x,
    leg: "return",
    start: back,
    end: back,
    nights: 0,
    stage: x.return_in_at ? "checked_in" : x.stage === "checked_in" ? "confirmed" : x.stage,
    checked_in_at: x.return_in_at ?? null,
  };
  return [go, ret].filter((l) => l.start <= to && l.end >= from);
}

export type ReturnLeg = {
  return_date: string | null;
  service_date: string | null;
  return_in_at: string | null;
  return_in_note: string;
  stage: string;
};
export function returnLegQuery(id: string) {
  return queryOptions({
    queryKey: ["manifest", "return-leg", id] as const,
    queryFn: async (): Promise<ReturnLeg | null> => {
      const r = await rpcAny("hotel_booking_return_leg", { _reservation: id });
      if (r.error) fail(r.error, "تعذر تحميل رحلة العودة.");
      return (r.data as ReturnLeg | null) ?? null;
    },
  });
}
export async function returnIn(id: string, note: string) {
  const r = await rpcAny("hotel_booking_return_in", { _reservation: id, _note: note });
  if (r.error) fail(r.error, "تعذر تأكيد تنفيذ العودة.");
}

export function manifestQuery(from: string, to: string) {
  return queryOptions({
    queryKey: manifestKeys.range(from, to),
    queryFn: async (): Promise<ManifestRow[]> => {
      const r = await supabase.rpc("booking_manifest", { _from: from, _to: to });
      if (r.error) fail(r.error, "تعذر تحميل كشف الوصول.");
      return ((r.data ?? []) as unknown as ManifestRow[])
        .map((x) => ({
          ...x,
          due: Number(x.due),
          paid: Number(x.paid),
          outstanding: Number(x.outstanding),
          at_hotel: Number(x.at_hotel),
          on_arrival: Number(x.on_arrival),
          extra: Number(x.extra ?? 0),
        }))
        .flatMap((x) => splitLegs(x, from, to));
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
  status: "in" | "no_show" | "postponed" | null;
  note: string;
  postpone_to: string | null;
  sell: number;
  nights: number;
  // وحدات الخدمات الخارجية (owner 2026-11-23): غرفة فندق خارجي (hotel) أو فرد / مقعد / تذكرة (hotel = false)
  external?: boolean;
  hotel?: boolean;
  /** the room's live extension: its extra nights are their own period on the booking (owner 2026-11-28) */
  extended_to?: string | null;
  extended_ref?: string | null;
  extended_id?: string | null;
};
export type RoomMark = {
  room_type_id: string;
  unit_idx: number;
  status: "in" | "no_show" | "postponed" | "clear";
  note?: string;
  to?: string;
};
export type PostponedRoom = {
  name: string;
  code: string;
  room_type_id?: string;
  unit_idx: number;
  to: string;
  check_out: string;
  old_sell: number;
  new_sell: number | null;
  priced: boolean;
  price_up: boolean;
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
  postponed: PostponedRoom[];
  pp_old: number;
  pp_new: number;
  pp_priced: boolean;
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
        pp_old: Number(s.pp_old),
        pp_new: Number(s.pp_new),
        postponed: (s.postponed ?? []).map((x) => ({
          ...x,
          old_sell: Number(x.old_sell),
          new_sell: x.new_sell === null ? null : Number(x.new_sell),
        })),
        kept_sell: Number(s.kept_sell),
        rooms: s.rooms.map((x) => ({ ...x, sell: Number(x.sell) })),
      };
    },
  });
/** What each room marked «سكن» takes from the customer's money on the booking, and what is left (server). */
export type MarksPreview = {
  currency: string;
  paid: number;
  used: number;
  left: number;
  blocked: number;
  /** the part agreed at the hotel / supplier not recorded yet, and the share of the rooms marked now */
  hotel_left?: number;
  hotel_share?: number;
  /** these are the last rooms of the booking still to go in */
  last?: boolean;
  /** may record what the customer paid at the supplier («تأكيد تحصيل الكاش عند المورد») */
  can_record?: boolean;
  /** what is still left on the booking (paid at the hotel above it = the customer's balance, 2026-12-07) */
  owed?: number;
  rooms: {
    room_type_id: string;
    unit_idx: number;
    name: string;
    guest: string;
    required: number;
    taken: number;
    short: number;
    eligible: boolean;
    coverage: string;
  }[];
};
export async function previewMarks(id: string, marks: RoomMark[]): Promise<MarksPreview | null> {
  const r = await rpcAny("checkin_marks_preview", { _reservation: id, _marks: marks });
  if (r.error) return null; // server not updated yet: the save checks anyway
  return r.data as unknown as MarksPreview;
}

/** Rooms marked together with what the customer paid at the hotel / supplier for them (one call). */
export async function markRoomsCollect(
  id: string,
  marks: RoomMark[],
  collected: number,
  note = "",
) {
  const r = await rpcAny("hotel_room_mark_collect", {
    _reservation: id,
    _marks: marks,
    _collected: collected,
    _note: note,
  });
  if (r.error) fail(r.error, "تعذر حفظ التسكين واللي اتدفع عند الفندق.");
  return r.data;
}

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
    payWay: string;
    payDate: string | null;
  },
) {
  const r = await rpcAny("hotel_room_noshow_request", {
    _reservation: id,
    _hotel_fee: a.hotelFee,
    _customer_fee: a.customerFee,
    _refund: a.refund,
    _reason: a.reason,
    _pay_way: a.payWay,
    _pay_date: a.payDate,
  });
  if (r.error) fail(r.error, "تعذر إرسال التسوية.");
  return r.data as { id: string; refund_amount: number };
}

// ------------------------------------------------------------------ the general manager's side
export type RoomNoShowRequest = {
  id: string;
  reservation_id: string;
  ref: string;
  customer: string | null;
  hotel: string | null;
  by: string | null;
  check_in: string;
  check_out: string;
  reason: string;
  currency: string;
  paid: number;
  kept_sell: number;
  ns_sell: number;
  hotel_fee: number;
  customer_fee: number;
  refund_amount: number;
  new_total: number;
  owes: number;
  pay_way: string;
  pay_date: string | null;
  rooms: { name: string; unit_idx: number; note: string; sell: number }[];
  postponed: (PostponedRoom & { guest?: string })[];
  refund: { holder?: string; bank?: string; number?: string; account_id?: string } | null;
  created_at: string;
};
export function readRoomNoShows(data: unknown): RoomNoShowRequest[] {
  return ((data ?? []) as RoomNoShowRequest[]).map((x) => ({
    ...x,
    paid: Number(x.paid),
    kept_sell: Number(x.kept_sell),
    ns_sell: Number(x.ns_sell),
    hotel_fee: Number(x.hotel_fee),
    customer_fee: Number(x.customer_fee),
    refund_amount: Number(x.refund_amount),
    new_total: Number(x.new_total),
    owes: Number(x.owes),
    postponed: (x.postponed ?? []).map((y) => ({
      ...y,
      old_sell: Number(y.old_sell),
      new_sell: y.new_sell === null ? null : Number(y.new_sell),
    })),
  }));
}
export const roomNoShowListQuery = (status: "pending" | "approved" | "rejected") =>
  queryOptions({
    queryKey: ["hb", "room-noshow", status],
    queryFn: async (): Promise<RoomNoShowRequest[]> => {
      const r = await rpcAny("hotel_room_noshow_list", { _status: status });
      if (r.error) fail(r.error, "تعذر تحميل طلبات تسوية الغرف.");
      return readRoomNoShows(r.data);
    },
    staleTime: 20_000,
  });
export async function decideRoomNoShow(a: {
  id: string;
  approve: boolean;
  hotelFee: number;
  customerFee: number;
  note: string;
  payDate: string | null;
}) {
  const r = await rpcAny("hotel_room_noshow_decide", {
    _request: a.id,
    _approve: a.approve,
    _hotel_fee: a.hotelFee,
    _customer_fee: a.customerFee,
    _note: a.note,
    _pay_date: a.payDate,
  });
  if (r.error) fail(r.error, "تعذر حفظ القرار.");
  return r.data as { status: string; new_bookings?: string[]; owes?: number };
}

// «ردود الطلبات»: كل رد على طلب عمله الموظف (تحويل، تسوية غرف، سعر أقل، إلغاء، دفعة وصلت).
export type ReplyItem = {
  kind: "transfer" | "rooms" | "early_exit" | "price" | "cancel" | "receipt";
  id: string;
  at: string;
  ref: string | null;
  reservation_id: string | null;
  amount?: number | null;
  currency?: string | null;
  status: "done" | "approved" | "rejected" | "cancelled" | "pending";
  title: string;
  detail: string;
  next: string;
};
export type MyReplies = { seen_at: string | null; items: ReplyItem[] };
export const myRepliesQuery = () =>
  queryOptions({
    queryKey: ["hb", "my-replies"],
    refetchInterval: 60_000,
    queryFn: async (): Promise<MyReplies> => {
      const r = await rpcAny("my_request_replies", {});
      if (r.error) fail(r.error, "تعذر تحميل ردود الطلبات.");
      const d = (r.data ?? { seen_at: null, items: [] }) as MyReplies;
      return { seen_at: d.seen_at, items: d.items ?? [] };
    },
  });
export async function markRepliesSeen(): Promise<void> {
  const r = await rpcAny("my_request_replies_seen", {});
  if (r.error) fail(r.error, "تعذر التسجيل.");
}
export const unseenReplies = (d?: MyReplies) =>
  (d?.items ?? []).filter(
    (i) => i.status !== "pending" && (!d?.seen_at || new Date(i.at) > new Date(d.seen_at)),
  ).length;

// ------------------------------------------------------------------ one room: details and a new date (owner 2026-11-22)
export type RoomInfo = { room_type_id: string; unit_idx: number; room_no: string; phone: string };
export const roomInfoQuery = (id: string) =>
  queryOptions({
    queryKey: ["manifest", "room-info", id],
    queryFn: async (): Promise<RoomInfo[]> => {
      const r = await rpcAny("hotel_room_info", { _reservation: id });
      if (r.error) fail(r.error, "تعذر تحميل بيانات الغرف.");
      return (r.data ?? []) as RoomInfo[];
    },
  });
export async function setRoomInfo(a: {
  id: string;
  room_type_id: string;
  unit_idx: number;
  guest: string;
  phone: string;
  room_no: string;
}) {
  const r = await rpcAny("hotel_room_info_set", {
    _reservation: a.id,
    _room_type: a.room_type_id,
    _unit: a.unit_idx,
    _guest: a.guest,
    _phone: a.phone,
    _room_no: a.room_no,
  });
  if (r.error) fail(r.error, "تعذر حفظ بيانات الغرفة.");
}
export type RoomMoveQuote = {
  currency: string;
  nights: number;
  old_sell: number;
  old_nights: number;
  list_sell: number | null;
  min_sell: number | null;
  priced: boolean;
};
export async function roomMoveQuote(
  id: string,
  room_type_id: string,
  unit: number,
  from: string,
  to: string,
): Promise<RoomMoveQuote> {
  const r = await rpcAny("hotel_room_move_quote", {
    _reservation: id,
    _room_type: room_type_id,
    _unit: unit,
    _in: from,
    _out: to,
  });
  if (r.error) fail(r.error, "تعذر حساب السعر.");
  const q = r.data as {
    currency: unknown;
    nights: unknown;
    old_sell: unknown;
    old_nights: unknown;
    list_sell: unknown;
    min_sell: unknown;
    priced: unknown;
  };
  const n = (v: unknown) => (v === null || v === undefined ? null : Number(v));
  return {
    currency: String(q.currency),
    nights: Number(q.nights),
    old_sell: Number(q.old_sell),
    old_nights: Number(q.old_nights),
    list_sell: n(q.list_sell),
    min_sell: n(q.min_sell),
    priced: Boolean(q.priced),
  };
}
export async function roomMove(a: {
  id: string;
  room_type_id: string;
  unit: number;
  from: string;
  to: string;
  sell: number | null;
  customerFee: number;
  hotelFee: number;
  reason: string;
  payWay: string;
  payDate: string | null;
}) {
  const r = await rpcAny("hotel_room_move", {
    _reservation: a.id,
    _room_type: a.room_type_id,
    _unit: a.unit,
    _in: a.from,
    _out: a.to,
    _sell: a.sell,
    _customer_fee: a.customerFee,
    _hotel_fee: a.hotelFee,
    _reason: a.reason,
    _pay_way: a.payWay,
    _pay_date: a.payDate,
  });
  if (r.error) fail(r.error, "تعذر تغيير تاريخ الغرفة.");
  return r.data as {
    mode: "in_place" | "split" | "extension";
    new_booking: string | null;
    owes: number;
  };
}

// «خروج مبكر»: غرفة سكنت وخرجت قبل نهاية الحجز — الموظف يطلب والمدير العام يوافق فتتنفذ.
export type EarlyExitQuote = {
  currency: string;
  nights: number;
  nights_used: number;
  nights_cut: number;
  old_out: string;
  cut_sell: number;
  cut_cost: number | null;
  paid: number;
  due: number;
};
export async function earlyExitQuote(id: string, roomType: string, unit: number, newOut: string) {
  const r = await rpcAny("hotel_early_exit_quote", {
    _reservation: id,
    _room_type: roomType,
    _unit: unit,
    _new_out: newOut,
  });
  if (r.error) fail(r.error, "تعذر حساب الخروج المبكر.");
  const q = r.data as Record<string, unknown>;
  return {
    currency: String(q["currency"]),
    nights: Number(q["nights"]),
    nights_used: Number(q["nights_used"]),
    nights_cut: Number(q["nights_cut"]),
    old_out: String(q["old_out"]),
    cut_sell: Number(q["cut_sell"]),
    cut_cost: q["cut_cost"] == null ? null : Number(q["cut_cost"]),
    paid: Number(q["paid"]),
    due: Number(q["due"]),
  } satisfies EarlyExitQuote;
}
export async function requestEarlyExit(a: {
  id: string;
  roomType: string;
  unit: number;
  newOut: string;
  hotelFee: number;
  customerFee: number;
  reason: string;
  refund: Record<string, unknown> | null;
}) {
  const r = await rpcAny("hotel_early_exit_request", {
    _reservation: a.id,
    _room_type: a.roomType,
    _unit: a.unit,
    _new_out: a.newOut,
    _hotel_fee: a.hotelFee,
    _customer_fee: a.customerFee,
    _reason: a.reason,
    _refund: a.refund,
  });
  if (r.error) fail(r.error, "تعذر إرسال طلب الخروج المبكر.");
  return r.data as { id: string; refund_amount: number };
}
export type EarlyExitRequest = {
  id: string;
  reservation_id: string;
  ref: string;
  customer: string | null;
  hotel: string | null;
  room: string | null;
  by: string | null;
  unit_idx: number;
  old_out: string;
  new_out: string;
  nights_used: number;
  nights_cut: number;
  currency: string;
  cut_sell: number;
  cut_cost: number | null;
  hotel_fee: number;
  customer_fee: number;
  paid: number;
  refund_amount: number;
  reason: string;
  status: "pending" | "approved" | "rejected";
  decision_note: string;
};
export function readEarlyExits(data: unknown): EarlyExitRequest[] {
  return ((data ?? []) as EarlyExitRequest[]).map((x) => ({
    ...x,
    cut_sell: Number(x.cut_sell),
    cut_cost: x.cut_cost == null ? null : Number(x.cut_cost),
    hotel_fee: Number(x.hotel_fee),
    customer_fee: Number(x.customer_fee),
    paid: Number(x.paid),
    refund_amount: Number(x.refund_amount),
  }));
}
export async function decideEarlyExit(a: {
  id: string;
  approve: boolean;
  hotelFee: number;
  customerFee: number;
  note: string;
}) {
  const r = await rpcAny("hotel_early_exit_decide", {
    _request: a.id,
    _approve: a.approve,
    _hotel_fee: a.hotelFee,
    _customer_fee: a.customerFee,
    _note: a.note,
  });
  if (r.error) fail(r.error, "تعذر حفظ القرار.");
  return r.data as { status: string };
}
