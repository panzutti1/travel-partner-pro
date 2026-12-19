// Hotel bookings ("حجز فنادق"): every write goes through public.hotel_booking_* functions, which check
// the stage, the permissions and the money rules on the server.
import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { Database, Json } from "@/integrations/supabase/types";
import { dbErrorMessage } from "@/features/master-data/model";
import type { StayQuote } from "@/features/operations/api";

type Fns = Database["public"]["Functions"];
export type CatalogHotel = Fns["hotel_booking_catalog"]["Returns"][number];
/** A row of the board; `group_id` = the booking (several services booked together) it belongs to. */
export type BoardRow = Fns["booking_board"]["Returns"][number] & {
  group_id?: string | null;
  /** planned above the booking and not paid yet (owner 2026-12-16: shown in «المتبقي» on the lists) */
  extra?: number;
  /** the group's debt with no date (owner 2026-12-19: a planned extra covers it first on the lists) */
  debt?: number;
};
export type BookingKind = "hotel" | "service";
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

/** Public URL of a hotel cover (bucket hotel-photos is public); `static:demo/…` = bundled demo picture. */
export function coverUrl(path: string | null | undefined): string | null {
  if (!path) return null;
  if (path.startsWith("static:")) return `/${path.slice(7)}`;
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

export type RoomLine = {
  room_type_id: string;
  qty: number;
  guest_names: string[];
  /** children's ages, one list per room (room 1, room 2…); omitted = keep the booked children */
  children?: number[][];
};

export type ChildQuoteLine = {
  room_type_id: string;
  room_no: number;
  age: number;
  child_no: number;
  complete: boolean;
  sell: number | null;
  min: number | null;
  /** hotel child policy: ok | not_child | no_rule (+ why), the rule's words and the price a night */
  status?: "ok" | "not_child" | "no_rule";
  why?: string | null;
  rule?: string | null;
  nightly?: number | null;
};
export type ChildQuote = {
  lines: ChildQuoteLine[];
  total: number;
  min_total: number;
  complete: boolean;
};

/** Selling price of the children typed in the booking form (by age and child order). */
export async function quoteChildren(args: {
  hotel: string;
  checkIn: string;
  checkOut: string;
  meal: string;
  currency: string;
  customer: string | null;
  rooms: { room_type_id: string; qty: number; children: number[][] }[];
}): Promise<ChildQuote> {
  const r = await supabase.rpc("hotel_booking_child_quote", {
    _hotel: args.hotel,
    _check_in: args.checkIn,
    _check_out: args.checkOut,
    _meal: args.meal,
    _currency: args.currency,
    _customer: nullable(args.customer),
    _rooms: args.rooms as unknown as Json,
  });
  if (r.error) fail(r.error, "تعذر حساب سعر الأطفال.");
  return r.data as unknown as ChildQuote;
}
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
}): Promise<{ id: string; ref: string; auto_sent: boolean }> {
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
  return r.data as unknown as { id: string; ref: string; auto_sent: boolean };
}

export type SheetExtra = Fns["booking_sheet_extra"]["Returns"][number];

/** What the dense «كل الحجوزات» sheet shows beyond the board: the customer's own name, people, owner, due date, note. */
export function sheetExtraQuery(ids: readonly string[]) {
  const key = [...ids].sort();
  return queryOptions({
    queryKey: [
      ...hbKeys.all,
      "sheet-extra",
      key.length,
      key[0] ?? "",
      key[key.length - 1] ?? "",
    ] as const,
    queryFn: async () => {
      const r = await supabase.rpc("booking_sheet_extra", { _ids: key });
      if (r.error) fail(r.error, "تعذر تحميل تفاصيل الحجوزات.");
      return new Map((r.data ?? []).map((x) => [x.reservation_id, x] as const));
    },
    enabled: key.length > 0,
    staleTime: 30_000,
  });
}

export function boardQuery(kind: BookingKind | "all", q: string) {
  return queryOptions({
    queryKey: [...hbKeys.board(q), kind] as const,
    queryFn: async () => {
      const r = await supabase.rpc("booking_board", { _kind: kind === "all" ? "" : kind, _q: q });
      if (r.error) fail(r.error, "تعذر تحميل الحجوزات.");
      const rows: BoardRow[] = r.data ?? [];
      if (rows.length === 0) return rows;
      // services booked together are one booking (one row of the sheet)
      const g = await supabase.rpc("booking_group_ids", {
        _ids: rows.map((x) => x.reservation_id),
      });
      if (g.error) fail(g.error, "تعذر تحميل الحجوزات.");
      const of = new Map((g.data ?? []).map((x) => [x.reservation_id, x.group_id] as const));
      // the planned extra still expected (paid later above the booking) — shown with «المتبقي»
      const ex = await supabase.rpc("booking_plan_extras", {
        _ids: rows.map((x) => x.reservation_id),
      });
      const extraOf = new Map(
        (ex.error ? [] : (ex.data ?? [])).map((x) => [x.reservation_id, Number(x.extra)] as const),
      );
      // the debt with no date: a planned extra covers it first (owner 2026-12-19, R26-00097)
      const db = await supabase.rpc("booking_plan_debts", {
        _ids: rows.map((x) => x.reservation_id),
      });
      const debtOf = new Map(
        (db.error ? [] : (db.data ?? [])).map((x) => [x.reservation_id, Number(x.debt)] as const),
      );
      // sold under the minimum / cost and waiting for the GM (or refused): their own section
      const h = await supabase.rpc("price_holds");
      const held = new Map(
        (Array.isArray(h.data) ? (h.data as { reservation_id: string; status: string }[]) : []).map(
          (x) => [x.reservation_id, x.status] as const,
        ),
      );
      return rows.map((x) => ({
        ...x,
        group_id: of.get(x.reservation_id) ?? null,
        ...(extraOf.get(x.reservation_id) ? { extra: extraOf.get(x.reservation_id)! } : {}),
        ...(debtOf.get(x.reservation_id) ? { debt: debtOf.get(x.reservation_id)! } : {}),
        ...(held.has(x.reservation_id) && x.section !== "cancelled"
          ? { section: "price", price_hold: held.get(x.reservation_id) }
          : {}),
      }));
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
  /** receiver phones / notes, aligned with guest_names (may be shorter) */
  guest_phones?: string[];
  guest_notes?: string[];
  /** children's ages per room (room 1, room 2…) */
  child_ages?: number[][];
  max_children?: number;
  /** a room line of an outside hotel (no room type in our catalog; children change from «عدّل الفندق») */
  external?: boolean;
};
export type ChildLine = {
  room_code: string;
  room_name: string;
  room_no: number;
  age: number;
  child_no: number;
  sell: number;
  min: number;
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
  /** allocated automatically from the customer's balance */
  from_balance: boolean;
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
export type CreditStatus = {
  mode: "cash" | "credit";
  currency: string;
  limit: number;
  balance: number;
  pending_deposits: number;
  used: number;
  headroom: number;
};
export type ServiceInfo = {
  kind: ServiceKind;
  title: string;
  date: string;
  details: Record<string, string>;
  persons: number;
  guest_names: string[];
  sell: number;
  cost: number | null;
  supplier: { id: string; name: string; phone: string | null };
};
export type ServiceKind =
  "flight" | "hajj" | "umrah" | "visa" | "transport" | "daytrip" | "hotel" | "other";
export type BookingDetail = {
  reservation_id: string;
  kind: BookingKind;
  ref: string;
  stage: "awaiting" | "hotel_confirmation" | "confirmed" | "checked_in" | "cancelled";
  notes: string;
  created_at: string;
  created_by_name: string | null;
  /** who is responsible for the booking now (the creator until it is handed over) */
  owner_id?: string | null;
  creator_name?: string | null;
  can_assign?: boolean;
  owner_name?: string | null;
  /** extra employees who see and follow the booking (commission stays with its maker) */
  helpers?: { id: string; name: string | null }[];
  customer: {
    id: string;
    name: string;
    code: string;
    phone: string | null;
    mode: "cash" | "credit";
  };
  credit: CreditStatus;
  credit_approved_at: string | null;
  /** why an awaiting booking cannot go to the hotel/supplier yet (credit customers: over the limit) */
  payment_block: string | null;
  /** «إضافات وخصومات» (selling side only): extras and the customer's discount */
  addons?: {
    extras: { name: string; sell: number }[];
    customer_discount: number;
    customer_discount_reason?: string;
  } | null;
  /** the cost side of the same extras + the hotel's discount (booking team / cost viewers only) */
  addons_cost?: {
    extras?: { name: string; cost: number }[];
    supplier_discount?: number;
    supplier_discount_reason?: string;
  } | null;
  service: ServiceInfo | null;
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
  /** more than 10 rooms: may go to the hotel before the names (rooming list later) */
  is_group?: boolean;
  pending_transfers: number;
  /** how this booking is paid (payment terms): minimum before sending, on arrival, at the hotel */
  payment_plan?: unknown;
  /** requirements checklist + files (customer papers, supplier result) */
  docs?: unknown;
  /** other bookings made with this one in «حجز جديد» (only when more than one) */
  group?: {
    id: string;
    members: {
      reservation_id: string;
      ref: string;
      kind: string;
      stage?: string;
      title?: string | null;
      service_kind?: string | null;
    }[];
  } | null;
  sent_to_hotel_at: string | null;
  hotel_confirmed_at: string | null;
  checked_in_at: string | null;
  refunded_at: string | null;
  /** «لم يسكن»: the hotel / supplier said the guest did not arrive (a flag; finance decides) */
  no_show_at?: string | null;
  no_show_note?: string;
  /** when / how the customer pays what is still owed («إنشاء حجز»; changed with setCustomerDue) */
  customer_due?: { date: string | null; way: string } | null;
  rooms: DetailRoom[];
  /** an outside hotel's room lines with their receivers (rooming sheet), null otherwise */
  ext_rooms?: DetailRoom[] | null;
  /** priced children of the stay (selling prices) */
  children?: { count: number; sell_total: number; lines: ChildLine[] };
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

/** The booking as it stands now (no cache). */
export async function fetchDetail(id: string) {
  const r = await supabase.rpc("hotel_booking_detail", { _reservation: id });
  if (r.error) fail(r.error, "تعذر تحميل الحجز.");
  return r.data as unknown as BookingDetail;
}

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

/** One booked room type from the rooming list: arrays in room order. More names than rooms adds rooms. */
export type RoomingImportLine = {
  room_type_id: string;
  names: string[];
  phones: string[];
  notes: string[];
  /** children's ages per room, sent only when they changed */
  children?: number[][];
};
export type RoomingImportResult = {
  filled: number;
  rooms: number;
  added: Record<string, number>;
  names_complete: boolean;
  due: number;
};
export async function importRoomingList(id: string, rooms: RoomingImportLine[]) {
  const r = await supabase.rpc("hotel_booking_rooming_import", {
    _reservation: id,
    _rooms: rooms as unknown as Json,
  });
  if (r.error) fail(r.error, "تعذر حفظ شيت المستلمين.");
  return r.data as unknown as RoomingImportResult;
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
/** «تم التسكين / التنفيذ»; `collected` = what the supplier actually collected from the customer (null = the plan). */
export async function checkIn(id: string, note: string, collected: number | null = null) {
  const r = await supabase.rpc("hotel_booking_check_in_collect", {
    _reservation: id,
    _note: note,
    _collected: nullable(collected),
  });
  if (r.error) fail(r.error, "تعذر تأكيد التسكين.");
}
/** Cancel with what each side pays: the customer's fee and what the hotel / supplier keeps. */
export async function cancelSettle(args: {
  id: string;
  reason: string;
  customerFee: number;
  supplierFee: number;
}) {
  const r = await supabase.rpc("hotel_booking_cancel_settle", {
    _reservation: args.id,
    _reason: args.reason,
    _customer_fee: args.customerFee,
    _supplier_fee: args.supplierFee,
  });
  if (r.error) fail(r.error, "تعذر إلغاء الحجز.");
  return r.data as unknown as {
    currency: string;
    customer_fee: number;
    supplier_fee: number;
    back_to_customer: number;
    due_from_supplier: number;
  };
}
/** The confirmation number, added after the booking was confirmed without it. */
export async function setConfirmation(id: string, confirmationNo: string) {
  const r = await supabase.rpc("hotel_booking_set_confirmation", {
    _reservation: id,
    _confirmation_no: confirmationNo,
  });
  if (r.error) fail(r.error, "تعذر حفظ رقم التأكيد.");
}
/** The date the customer pays what is left, and how (transfer / cash / arrival / hotel / ''). */
export async function setCustomerDue(id: string, date: string | null, way: string) {
  const r = await supabase.rpc("booking_set_customer_due", {
    _reservation: id,
    _date: date as string,
    _way: way,
  });
  if (r.error) fail(r.error, "تعذر حفظ ميعاد الدفع.");
}
/** The amount planned ABOVE the booking (owner 2026-12-15): it becomes his balance once he pays it; 0 clears it. */
export async function setPlanExtra(id: string, amount: number, way: string | null) {
  const r = await supabase.rpc("booking_plan_extra_set", {
    _reservation: id,
    _amount: amount,
    _way: (way ?? null) as string,
  });
  if (r.error) fail(r.error, "تعذر حفظ الزيادة المتوقعة.");
}
/** The part of what is left with no date: the customer's debt (owner 2026-12-16; on the booking's group). */
export async function setPlanDebt(id: string, amount: number) {
  const r = await rpcAny("booking_plan_debt_set", { _reservation: id, _amount: amount });
  if (r.error) fail(r.error, "تعذر حفظ المديونية.");
}
/** «على كذا دفعة»: the customer's instalments (public.booking_installments; null = one date). */
export type InstallmentRow = {
  id: string;
  seq: number;
  date: string;
  amount: number;
  way: "transfer" | "cash" | "arrival" | "hotel";
  note: string;
  paid: number;
  left: number;
  status: "paid" | "partial" | "due" | "late";
  targets?: {
    reservation_id: string;
    supplier_id: string;
    supplier_name: string;
    amount: number;
    paid: number;
    left: number;
  }[];
};
export type Installments = {
  anchor: string;
  currency: string;
  reservations: string[];
  total: number;
  paid: number;
  left: number;
  owed: number;
  items: InstallmentRow[];
  next: { date: string; way: string; left: number } | null;
  late_count: number;
  late_amount: number;
  can_edit?: boolean;
};
export const installmentsQuery = (id: string) =>
  queryOptions({
    queryKey: ["hb", "installments", id],
    queryFn: async () => {
      const r = await supabase.rpc("booking_installments", { _reservation: id });
      if (r.error) fail(r.error, "تعذر تحميل جدول الدفعات.");
      const d = r.data as unknown as Installments | null;
      return d && Array.isArray(d.items) ? d : null;
    },
    staleTime: 0,
  });
/** Selling under the minimum / cost: the booking's latest request to the GM (null = none). */
export type PriceApproval = {
  id: string;
  reservation_id: string;
  status: "pending" | "approved" | "rejected" | "cleared";
  hold: "" | "pending" | "rejected";
  reason: string;
  issues: string;
  note: string;
  at: string;
  decided_at: string | null;
  by: string | null;
  decided_by: string | null;
  ref: string;
  customer: string | null;
  title: string | null;
  start: string | null;
  now: { currency: string; sell: number | null; min: number | null; cost?: number | null };
  snapshot: { currency: string; sell: number | null; min: number | null; cost?: number | null };
  can_decide?: boolean;
  /** «amend» = a change to a booked hotel that waits for the GM (the booking is still the old one) */
  kind?: "booking" | "amend";
  /** what the booking becomes if the GM approves (amend) */
  proposed?: {
    currency: string;
    sell: number | null;
    min: number | null;
    cost?: number | null;
  } | null;
};
export const priceApprovalQuery = (id: string) =>
  queryOptions({
    queryKey: ["hb", "price-approval", id],
    queryFn: async () => {
      const r = await supabase.rpc("price_approval_get", { _reservation: id });
      if (r.error) fail(r.error, "تعذر تحميل موافقة السعر.");
      const d = r.data as unknown as PriceApproval | null;
      return d && typeof d === "object" && "id" in d ? d : null;
    },
  });
export async function priceDecide(id: string, approve: boolean, note: string) {
  const r = await supabase.rpc("price_approval_decide", {
    _id: id,
    _approve: approve,
    _note: note,
  });
  if (r.error) fail(r.error, "تعذر حفظ القرار.");
  return r.data as unknown as { status: string; sent: boolean };
}
export async function priceRequestAgain(reservation: string, reason: string) {
  const r = await supabase.rpc("price_approval_request", {
    _reservation: reservation,
    _reason: reason,
  });
  if (r.error) fail(r.error, "تعذر إرسال الطلب.");
}

/** A hotel amendment waiting for the GM, or refused and not handled yet (null = none). */
export type AmendApproval = PriceApproval & {
  kind: "amend";
  addons: Record<string, unknown> | null;
  amend_why: string;
  can_withdraw?: boolean;
};
const rpcAny = supabase.rpc.bind(supabase) as unknown as (
  fn: string,
  args: Record<string, unknown>,
) => Promise<{ data: unknown; error: Parameters<typeof fail>[0] | null }>;
export const amendApprovalQuery = (id: string) =>
  queryOptions({
    queryKey: ["hb", "amend-approval", id],
    queryFn: async () => {
      const r = await rpcAny("price_amend_get", { _reservation: id });
      if (r.error) fail(r.error, "تعذر تحميل طلب التعديل.");
      const d = r.data as AmendApproval | null;
      return d && typeof d === "object" && "id" in d ? d : null;
    },
  });
/** «اسحب الطلب» / «إلغي الخصم»: the request closes, the booking stays on its old price. */
export async function amendWithdraw(id: string) {
  const r = await rpcAny("price_amend_withdraw", { _id: id });
  if (r.error) fail(r.error, "تعذر قفل الطلب.");
}

/** Replaces the unpaid instalments (paid ones stay); logged on the booking. */
export async function setInstallments(
  id: string,
  items: { date: string; amount: number; way: string }[],
  note: string,
) {
  const r = await supabase.rpc("booking_set_customer_installments", {
    _reservation: id,
    _items: items as unknown as Json,
    _note: note,
  });
  if (r.error) fail(r.error, "تعذر حفظ جدول الدفعات.");
}
export type LateInstallment = {
  reservation_id: string;
  ref: string;
  customer: string | null;
  currency: string;
  late_count: number;
  late_amount: number;
  first_date: string;
  way: string;
  days: number;
  left: number;
};
export const lateInstallmentsQuery = () =>
  queryOptions({
    queryKey: ["hb", "installments-late"],
    queryFn: async () => {
      const r = await supabase.rpc("installments_late");
      if (r.error) fail(r.error, "تعذر تحميل الدفعات المتأخرة.");
      return Array.isArray(r.data) ? (r.data as unknown as LateInstallment[]) : [];
    },
  });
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
  paid?: number | null;
  fee?: number;
}) {
  const r = await supabase.rpc("hotel_booking_refund_fx", {
    _key: args.key,
    _reservation: args.id,
    _account: args.account,
    _method: args.method,
    _transfer_ref: args.transferRef,
    _counterparty: args.counterparty,
    _doc_date: args.date,
    _notes: args.notes,
    _paid: args.paid ?? (null as unknown as number),
    _fee: args.fee ?? 0,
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

// ------------------------------------------------------------------ customer credit (رصيد / حد ائتماني)
export type CustomerAccount = Fns["customer_accounts"]["Returns"][number];

export function customerAccountsQuery(q: string, party: string | null = null) {
  return queryOptions({
    queryKey: ["hb", "customer-accounts", q, party ?? ""] as const,
    queryFn: async () => {
      const r = await supabase.rpc("customer_accounts", { _q: q, _party: nullable(party) });
      if (r.error) fail(r.error, "تعذر تحميل أرصدة العملاء.");
      return r.data ?? [];
    },
    placeholderData: (prev) => prev,
  });
}

export async function setCustomerCredit(
  party: string,
  mode: "cash" | "credit",
  limit: number | null,
) {
  const r = await supabase.rpc("customer_set_credit", {
    _party: party,
    _mode: mode,
    _limit: nullable(limit),
  });
  if (r.error) fail(r.error, "تعذر حفظ نوع التعامل.");
}

export async function customerDeposit(args: {
  key: string;
  party: string;
  amount: number;
  account: string;
  method: string;
  transferRef: string;
  receiver: string;
  date: string;
  notes: string;
  /** «تسجيل دفع» (owner 2026-11-29): stays as his balance, or pays his open bookings once confirmed */
  purpose: "balance" | "debt";
}) {
  const r = await supabase.rpc(
    "customer_payment_record" as never,
    {
      _key: args.key,
      _party: args.party,
      _amount: args.amount,
      _account: args.account,
      _method: args.method,
      _transfer_ref: args.transferRef,
      _receiver: args.receiver,
      _doc_date: args.date,
      _notes: args.notes,
      _purpose: args.purpose,
    } as never,
  );
  if (r.error) fail(r.error, "تعذر تسجيل الدفع.");
  return r.data as unknown as { id: string; ref: string };
}

export async function partyNetting(
  key: string,
  party: string,
  currency: string,
  amount: number,
  note: string,
) {
  const r = await supabase.rpc("party_netting", {
    _key: key,
    _party: party,
    _currency: currency,
    _amount: amount,
    _note: note,
  });
  if (r.error) fail(r.error, "تعذر تنفيذ المقاصة.");
  return r.data as unknown as { id: string; ref: string; supplier_payment: string };
}

export async function creditApprove(id: string, note: string) {
  const r = await supabase.rpc("hotel_booking_credit_approve", { _reservation: id, _note: note });
  if (r.error) fail(r.error, "تعذر حفظ الموافقة.");
  return r.data as unknown as { auto_sent: boolean };
}

// ------------------------------------------------------------------ service suppliers + «حجوزات أخرى»
export type ServiceSupplier = Fns["service_suppliers"]["Returns"][number];
/** A pickup point of a transport route: going (in the «from» city) or coming back (in the «to» city). */
export type TransportStop = { side: "go" | "back"; place: string; time: string };
export type SupplierService = {
  id?: string;
  kind: ServiceKind;
  title: string;
  countries: string[];
  route_from: string;
  route_to: string;
  notes: string;
  is_active: boolean;
  /** transport only */
  stops?: TransportStop[];
  /** flight only: fixed flights on this route */
  schedules?: FlightSchedule[];
};
/** A fixed flight of a route: going (from → to) or coming back; days ISO 1=Mon…7=Sun, empty = daily. */
export type FlightSchedule = {
  side: "go" | "back";
  airline: string;
  flight_no: string;
  time: string;
  arrival_time: string;
  days: number[];
};
export const servicesOf = (s: ServiceSupplier) =>
  (s.services ?? []) as unknown as SupplierService[];

export function serviceSuppliersQuery(f: {
  kind: ServiceKind | null;
  q: string;
  country: string;
  from: string;
  to: string;
}) {
  return queryOptions({
    queryKey: ["hb", "service-suppliers", f.kind ?? "", f.q, f.country, f.from, f.to] as const,
    queryFn: async () => {
      const r = await supabase.rpc("service_suppliers", {
        _kind: nullable(f.kind),
        _q: f.q,
        _country: f.country,
        _from: f.from,
        _to: f.to,
      });
      if (r.error) fail(r.error, "تعذر تحميل موردي الخدمات.");
      return r.data ?? [];
    },
    placeholderData: (prev) => prev,
  });
}

export async function saveServiceSupplier(args: {
  party: string | null;
  name: string;
  phone: string;
  email: string;
  isCustomer: boolean;
  services: SupplierService[];
  /** null keeps the supplier's existing notes */
  notes: string | null;
}): Promise<string> {
  const r = await supabase.rpc("service_supplier_save", {
    _party: nullable(args.party),
    _name: args.name,
    _phone: args.phone,
    _email: args.email,
    _is_customer: args.isCustomer,
    _services: args.services as unknown as Json,
    _notes: nullable(args.notes),
  });
  if (r.error) fail(r.error, "تعذر حفظ المورد.");
  return r.data as unknown as string;
}

export async function createServiceBooking(args: {
  supplier: string;
  kind: ServiceKind;
  title: string;
  date: string;
  details: Record<string, string>;
  persons: number;
  guestNames: string[];
  currency: string;
  cost: number;
  sell: number;
  customer: string | null;
  newCustomer: NewCustomer | null;
  notes: string;
}): Promise<{ id: string; ref: string; auto_sent: boolean }> {
  const r = await supabase.rpc("service_booking_create", {
    _supplier: args.supplier,
    _kind: args.kind,
    _title: args.title,
    _service_date: args.date,
    _details: args.details as unknown as Json,
    _persons: args.persons,
    _guest_names: args.guestNames as unknown as Json,
    _currency: args.currency,
    _cost: args.cost,
    _sell: args.sell,
    _customer: nullable(args.customer),
    _new_customer: nullable(args.newCustomer as unknown as Json),
    _notes: args.notes,
  });
  if (r.error) fail(r.error, "تعذر إنشاء الحجز.");
  return r.data as unknown as { id: string; ref: string; auto_sent: boolean };
}

export async function updateServiceBooking(args: {
  id: string;
  date: string;
  details: Record<string, string>;
  persons: number;
  guestNames: string[];
  cost: number;
  sell: number;
  reason: string;
  /** the customer's refund account + pledge when the new price leaves him overpaid (owner 2026-11-28) */
  refund?: unknown;
}): Promise<{
  back_to_customer?: number | null;
  refund_request?: string | null;
  refund_amount?: number | null;
  refund_netted?: number | null;
} | null> {
  const params = {
    _reservation: args.id,
    _service_date: args.date,
    _details: args.details as unknown as Json,
    _persons: args.persons,
    _guest_names: args.guestNames as unknown as Json,
    _cost: args.cost,
    _sell: args.sell,
    _reason: args.reason,
    ...(args.refund ? { _refund: args.refund as Json } : {}),
  };
  const r = await supabase.rpc("service_booking_update", params as never);
  if (r.error) fail(r.error, "تعذر حفظ التعديل.");
  return (r.data ?? null) as {
    back_to_customer?: number | null;
    refund_request?: string | null;
    refund_amount?: number | null;
    refund_netted?: number | null;
  } | null;
}

export type Assignee = { id: string; name: string; job_title: string | null };
export const assigneesQuery = queryOptions({
  queryKey: ["hb", "assignees"] as const,
  queryFn: async (): Promise<Assignee[]> => {
    const r = await supabase.rpc("reservation_assignees");
    if (r.error) fail(r.error, "تعذر تحميل الموظفين.");
    return (r.data ?? []) as unknown as Assignee[];
  },
  staleTime: 5 * 60_000,
});
/** Hand the booking (and the rest of its group) to another employee. */
export async function assignBooking(
  reservation: string,
  to: string,
  note: string,
): Promise<number> {
  const r = await supabase.rpc("reservation_assign", {
    _reservation: reservation,
    _to: to,
    _note: note,
  });
  if (r.error) fail(r.error, "تعذر نقل الحجز.");
  return r.data as number;
}

/** Adds / removes an extra employee on the booking (and the rest of its group). */
export async function setBookingHelper(reservation: string, user: string, on: boolean) {
  const r = await supabase.rpc("reservation_helper_set", {
    _reservation: reservation,
    _user: user,
    _on: on,
  });
  if (r.error) fail(r.error, on ? "تعذر إضافة الموظف." : "تعذر شيل الموظف.");
  return r.data as number;
}

/** Moves every live booking of one employee to another; `dry` only counts. */
export async function assignAll(from: string, to: string | null, note: string, dry: boolean) {
  const r = await supabase.rpc("reservation_assign_all", {
    _from: from,
    _to: to as string,
    _note: note,
    _dry: dry,
  });
  if (r.error) fail(r.error, "تعذر نقل الحجوزات.");
  const d = (r.data ?? {}) as { count?: number; bookings?: number };
  return { count: Number(d.count ?? 0), bookings: Number(d.bookings ?? d.count ?? 0) };
}

export type BookingOwner = Assignee & { active: boolean; bookings: number };
/** Employees who still own live bookings (also deactivated ones), for «نقل حجوزات موظف». */
export const ownersQuery = queryOptions({
  queryKey: ["hb", "owners"] as const,
  queryFn: async (): Promise<BookingOwner[]> => {
    const r = await supabase.rpc("reservation_owners");
    if (r.error) fail(r.error, "تعذر تحميل الموظفين.");
    return (r.data ?? []) as unknown as BookingOwner[];
  },
});
