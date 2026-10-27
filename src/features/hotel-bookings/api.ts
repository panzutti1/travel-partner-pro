// Hotel bookings ("حجز فنادق"): every write goes through public.hotel_booking_* functions, which check
// the stage, the permissions and the money rules on the server.
import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { Database, Json } from "@/integrations/supabase/types";
import { dbErrorMessage } from "@/features/master-data/model";
import type { StayQuote } from "@/features/operations/api";

type Fns = Database["public"]["Functions"];
export type CatalogHotel = Fns["hotel_booking_catalog"]["Returns"][number];
export type BoardRow = Fns["hotel_booking_board"]["Returns"][number];
export type PaymentAccount = Fns["hotel_booking_accounts"]["Returns"][number];
export type CatalogRoomType = { id: string; code: string; name: string; occupancy: number };
export type CatalogOffer = { meal_plan: string; currency: string };

type DbErr = { code?: string; message?: string } | null;
/** Server messages are Arabic and specific; show them as they are. */
function fail(error: DbErr, fallback: string): never {
  const msg = error?.message ?? "";
  throw new Error(/[؀-ۿ]/.test(msg) ? msg : dbErrorMessage(error, fallback));
}
const nullable = <T>(v: T | null): T => v as T;

export const hbKeys = {
  all: ["hb"] as const,
  catalog: ["hb", "catalog"] as const,
  board: (q: string) => ["hb", "board", q] as const,
  detail: (id: string) => ["hb", "detail", id] as const,
  accounts: ["hb", "accounts"] as const,
  quote: (k: string) => ["hb", "quote", k] as const,
};

export const catalogQuery = queryOptions({
  queryKey: hbKeys.catalog,
  queryFn: async () => {
    const r = await supabase.rpc("hotel_booking_catalog");
    if (r.error) fail(r.error, "تعذر تحميل الفنادق.");
    return r.data ?? [];
  },
  staleTime: 60_000,
});

export const roomTypesOf = (h: CatalogHotel) =>
  (h.room_types ?? []) as unknown as CatalogRoomType[];
export const offersOf = (h: CatalogHotel) => (h.offers ?? []) as unknown as CatalogOffer[];

/** Public URL of a hotel cover (bucket hotel-photos is public). */
export function coverUrl(path: string | null | undefined): string | null {
  if (!path) return null;
  return supabase.storage.from("hotel-photos").getPublicUrl(path).data.publicUrl;
}

export const COVER_ACCEPT = "image/jpeg,image/png,image/webp";
export async function uploadHotelCover(hotelId: string, file: File): Promise<string> {
  if (!COVER_ACCEPT.split(",").includes(file.type))
    throw new Error("الصورة يجب أن تكون JPG أو PNG أو WEBP");
  if (file.size > 5 * 1024 * 1024) throw new Error("الصورة أكبر من 5 ميجا");
  const ext = file.type === "image/png" ? "png" : file.type === "image/webp" ? "webp" : "jpg";
  const path = `${hotelId}/cover-${crypto.randomUUID()}.${ext}`;
  const up = await supabase.storage
    .from("hotel-photos")
    .upload(path, file, { contentType: file.type, upsert: false });
  if (up.error) throw new Error(`تعذر رفع الصورة: ${up.error.message}`);
  const r = await supabase.from("accommodations").update({ cover_path: path }).eq("id", hotelId);
  if (r.error) fail(r.error, "تعذر حفظ صورة الفندق.");
  return path;
}

export async function quoteHotel(args: {
  hotel: string;
  checkIn: string;
  checkOut: string;
  meal: string;
  currency: string;
  customer: string | null;
}): Promise<StayQuote> {
  const r = await supabase.rpc("quote_stay", {
    _accommodation: args.hotel,
    _supplier: nullable<string>(null),
    _customer: nullable(args.customer),
    _check_in: args.checkIn,
    _check_out: args.checkOut,
    _meal_plan: args.meal,
    _currency: args.currency,
  });
  if (r.error) fail(r.error, "تعذر حساب السعر.");
  return r.data as unknown as StayQuote;
}

export type RoomLine = { room_type_id: string; qty: number; guest_names: string[] };
export type NewCustomer = { name: string; kind: "individual" | "company"; phone: string };

export async function createBooking(args: {
  hotel: string;
  checkIn: string;
  checkOut: string;
  meal: string;
  currency: string;
  rooms: RoomLine[];
  customer: string | null;
  newCustomer: NewCustomer | null;
  notes: string;
  /** price agreed with the customer for the whole stay; null = list price */
  sellTotal: number | null;
}): Promise<{ id: string; ref: string }> {
  const r = await supabase.rpc("hotel_booking_book", {
    _hotel: args.hotel,
    _check_in: args.checkIn,
    _check_out: args.checkOut,
    _meal_plan: args.meal,
    _currency: args.currency,
    _rooms: args.rooms as unknown as Json,
    _customer: nullable(args.customer),
    _new_customer: nullable(args.newCustomer as unknown as Json),
    _notes: args.notes,
    _sell_total: nullable(args.sellTotal),
  });
  if (r.error) fail(r.error, "تعذر إنشاء الحجز.");
  return r.data as unknown as { id: string; ref: string };
}

export function boardQuery(q: string) {
  return queryOptions({
    queryKey: hbKeys.board(q),
    queryFn: async () => {
      const r = await supabase.rpc("hotel_booking_board", { _q: q });
      if (r.error) fail(r.error, "تعذر تحميل الحجوزات.");
      return r.data ?? [];
    },
    placeholderData: (prev) => prev,
  });
}

export type DetailRoom = {
  room_type_id: string;
  code: string;
  name: string;
  qty: number;
  unit_total: number;
  per_night: number;
  total: number;
  guest_names: string[];
};
export type DetailPayment = {
  ref: string;
  date: string;
  amount: number;
  currency: string;
  account: string | null;
  account_kind: string | null;
  method: string | null;
  transfer_ref: string;
  receiver: string;
  by: string | null;
  created_at: string;
  /** transfer verification by finance; null for cash */
  check: "pending" | "confirmed" | "rejected" | null;
  checked_by: string | null;
  checked_at: string | null;
};
export type RejectedTransfer = {
  ref: string;
  date: string;
  amount: number;
  currency: string;
  account: string | null;
  transfer_ref: string;
  reason: string;
  by: string | null;
  at: string;
};
export type DetailEvent = {
  event: string;
  reason: string;
  details: Record<string, unknown>;
  at: string;
  by: string | null;
};
export type BookingDetail = {
  reservation_id: string;
  ref: string;
  stage: "awaiting" | "hotel_confirmation" | "confirmed" | "checked_in" | "cancelled";
  notes: string;
  created_at: string;
  created_by_name: string | null;
  customer: { id: string; name: string; code: string; phone: string | null };
  hotel: { id: string; name: string; phone: string; address: string; cover_path: string };
  check_in: string;
  check_out: string;
  nights: number;
  meal_plan: string;
  currency: string;
  due: number;
  paid: number;
  outstanding: number;
  hotel_confirmation_no: string;
  today: string;
  names_complete: boolean;
  pending_transfers: number;
  sent_to_hotel_at: string | null;
  hotel_confirmed_at: string | null;
  checked_in_at: string | null;
  refunded_at: string | null;
  rooms: DetailRoom[];
  payments: DetailPayment[];
  rejected_transfers: RejectedTransfer[];
  refund: {
    ref: string;
    date: string;
    amount: number;
    account: string | null;
    transfer_ref: string;
  } | null;
  events: DetailEvent[];
};

export function detailQuery(id: string) {
  return queryOptions({
    queryKey: hbKeys.detail(id),
    queryFn: async () => {
      const r = await supabase.rpc("hotel_booking_detail", { _reservation: id });
      if (r.error) fail(r.error, "تعذر تحميل الحجز.");
      return r.data as unknown as BookingDetail;
    },
  });
}

export const accountsQuery = queryOptions({
  queryKey: hbKeys.accounts,
  queryFn: async () => {
    const r = await supabase.rpc("hotel_booking_accounts");
    if (r.error) fail(r.error, "تعذر تحميل الحسابات والخزائن.");
    return r.data ?? [];
  },
  staleTime: 60_000,
});

export const methodsQuery = queryOptions({
  queryKey: ["hb", "methods"] as const,
  queryFn: async () => {
    const r = await supabase
      .from("payment_methods")
      .select("id,code,name_ar,kind")
      .eq("is_active", true)
      .order("sort_order");
    if (r.error) fail(r.error, "تعذر تحميل طرق الدفع.");
    return r.data;
  },
  staleTime: 300_000,
});

export async function setRooms(id: string, rooms: RoomLine[], reason: string) {
  const r = await supabase.rpc("hotel_booking_set_rooms", {
    _reservation: id,
    _rooms: rooms as unknown as Json,
    _reason: reason,
  });
  if (r.error) fail(r.error, "تعذر حفظ الغرف.");
}

export async function recordPayment(args: {
  key: string;
  id: string;
  amount: number;
  account: string;
  method: string;
  transferRef: string;
  receiver: string;
  date: string;
  notes: string;
}) {
  const r = await supabase.rpc("hotel_booking_record_payment", {
    _key: args.key,
    _reservation: args.id,
    _amount: args.amount,
    _account: args.account,
    _method: args.method,
    _transfer_ref: args.transferRef,
    _receiver: args.receiver,
    _doc_date: args.date,
    _notes: args.notes,
  });
  if (r.error) fail(r.error, "تعذر تسجيل الدفع.");
  return r.data as unknown as { id: string; ref: string; duplicate: boolean };
}

export async function sendToHotel(id: string) {
  const r = await supabase.rpc("hotel_booking_send_to_hotel", { _reservation: id });
  if (r.error) fail(r.error, "تعذر الإرسال للفندق.");
}
export async function hotelConfirm(id: string, confirmationNo: string) {
  const r = await supabase.rpc("hotel_booking_hotel_confirm", {
    _reservation: id,
    _confirmation_no: confirmationNo,
  });
  if (r.error) fail(r.error, "تعذر تأكيد الحجز.");
}
export async function checkIn(id: string, note: string) {
  const r = await supabase.rpc("hotel_booking_check_in", { _reservation: id, _note: note });
  if (r.error) fail(r.error, "تعذر تأكيد التسكين.");
}
export async function cancelBooking(id: string, reason: string) {
  const r = await supabase.rpc("hotel_booking_cancel", { _reservation: id, _reason: reason });
  if (r.error) fail(r.error, "تعذر إلغاء الحجز.");
}
export async function refundBooking(args: {
  key: string;
  id: string;
  account: string;
  method: string;
  transferRef: string;
  counterparty: string;
  date: string;
  notes: string;
}) {
  const r = await supabase.rpc("hotel_booking_refund", {
    _key: args.key,
    _reservation: args.id,
    _account: args.account,
    _method: args.method,
    _transfer_ref: args.transferRef,
    _counterparty: args.counterparty,
    _doc_date: args.date,
    _notes: args.notes,
  });
  if (r.error) fail(r.error, "تعذر تسجيل الرد.");
  return r.data as unknown as { id: string; ref: string };
}

// ------------------------------------------------------------------ transfer verification (finance)
export type TransferCheck = Fns["transfer_checks"]["Returns"][number];
export type TransferStatus = "pending" | "confirmed" | "rejected";

export function transferChecksQuery(status: TransferStatus, q: string) {
  return queryOptions({
    queryKey: ["hb", "transfers", status, q] as const,
    queryFn: async () => {
      const r = await supabase.rpc("transfer_checks", { _status: status, _q: q });
      if (r.error) fail(r.error, "تعذر تحميل التحويلات.");
      return r.data ?? [];
    },
    placeholderData: (prev) => prev,
  });
}

export async function verifyTransfer(doc: string, received: boolean, note: string) {
  const r = await supabase.rpc("transfer_verify", { _doc: doc, _received: received, _note: note });
  if (r.error) fail(r.error, "تعذر حفظ المراجعة.");
}

export type BookingFlags = Record<string, { pending: number; rejected: number }>;
export const flagsQuery = queryOptions({
  queryKey: ["hb", "flags"] as const,
  queryFn: async (): Promise<BookingFlags> => {
    const r = await supabase.rpc("hotel_booking_flags");
    if (r.error) fail(r.error, "تعذر تحميل حالة التحويلات.");
    return Object.fromEntries(
      (r.data ?? []).map((f) => [
        f.reservation_id,
        { pending: f.pending_transfers, rejected: f.rejected_transfers },
      ]),
    );
  },
});
