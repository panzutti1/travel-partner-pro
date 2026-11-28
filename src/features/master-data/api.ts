// Data access for Phase 2 master data. Every call runs as the signed-in user; the
// database (RLS + triggers) enforces permissions, codes, audit and duplicates.
import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { Database } from "@/integrations/supabase/types";
import { dbErrorMessage, PAGE_SIZE, type PartyKindFilter } from "./model";
import type {
  AccommodationValues,
  CashAccountValues,
  ContactValues,
  PartyValues,
  RoomTypeLinkValues,
} from "./validation";

type Tables = Database["public"]["Tables"];
export type Party = Tables["parties"]["Row"];
export type PartyContact = Tables["party_contacts"]["Row"];
export type PartyCategory = Tables["party_categories"]["Row"];
export type Currency = Tables["currencies"]["Row"];
export type Destination = Tables["destinations"]["Row"];
export type Governorate = Tables["governorates"]["Row"];
export type RoomType = Tables["room_types"]["Row"];
export type VehicleType = Tables["vehicle_types"]["Row"];
export type PaymentMethod = Tables["payment_methods"]["Row"];
export type Accommodation = Tables["accommodations"]["Row"];
export type AccommodationRoomType = Tables["accommodation_room_types"]["Row"];
export type CashAccount = Tables["cash_accounts"]["Row"];
export type PartySearchRow = Database["public"]["Functions"]["search_parties"]["Returns"][number];

function fail(error: { code?: string; message?: string } | null, fallback?: string): never {
  throw new Error(dbErrorMessage(error, fallback));
}

// ------------------------------------------------------------------ reference data
export const REFERENCE_TABLES = [
  "party_categories",
  "currencies",
  "governorates",
  "destinations",
  "room_types",
  "vehicle_types",
  "payment_methods",
] as const;
export type ReferenceTable = (typeof REFERENCE_TABLES)[number];

export const referenceKeys = {
  all: ["md", "reference"] as const,
  table: (t: ReferenceTable) => ["md", "reference", t] as const,
};

export const categoriesQuery = queryOptions({
  queryKey: referenceKeys.table("party_categories"),
  queryFn: async (): Promise<PartyCategory[]> => {
    const r = await supabase.from("party_categories").select("*").order("sort_order").order("name");
    if (r.error) fail(r.error, "تعذر تحميل الفئات.");
    return r.data;
  },
});
export const currenciesQuery = queryOptions({
  queryKey: referenceKeys.table("currencies"),
  queryFn: async (): Promise<Currency[]> => {
    const r = await supabase.from("currencies").select("*").order("sort_order").order("code");
    if (r.error) fail(r.error, "تعذر تحميل العملات.");
    return r.data;
  },
});
export const destinationsQuery = queryOptions({
  queryKey: referenceKeys.table("destinations"),
  queryFn: async (): Promise<Destination[]> => {
    const r = await supabase.from("destinations").select("*").order("sort_order").order("name");
    if (r.error) fail(r.error, "تعذر تحميل الوجهات.");
    return r.data;
  },
});
export const governoratesQuery = queryOptions({
  queryKey: referenceKeys.table("governorates"),
  queryFn: async (): Promise<Governorate[]> => {
    const r = await supabase.from("governorates").select("*").order("sort_order").order("name");
    if (r.error) fail(r.error, "تعذر تحميل المحافظات.");
    return r.data;
  },
});
export const roomTypesQuery = queryOptions({
  queryKey: referenceKeys.table("room_types"),
  queryFn: async (): Promise<RoomType[]> => {
    const r = await supabase.from("room_types").select("*").order("sort_order").order("code");
    if (r.error) fail(r.error, "تعذر تحميل أنواع الغرف.");
    return r.data;
  },
});
export const vehicleTypesQuery = queryOptions({
  queryKey: referenceKeys.table("vehicle_types"),
  queryFn: async (): Promise<VehicleType[]> => {
    const r = await supabase.from("vehicle_types").select("*").order("sort_order").order("name_ar");
    if (r.error) fail(r.error, "تعذر تحميل أنواع المركبات.");
    return r.data;
  },
});
export const paymentMethodsQuery = queryOptions({
  queryKey: referenceKeys.table("payment_methods"),
  queryFn: async (): Promise<PaymentMethod[]> => {
    const r = await supabase
      .from("payment_methods")
      .select("*")
      .order("sort_order")
      .order("name_ar");
    if (r.error) fail(r.error, "تعذر تحميل طرق الدفع.");
    return r.data;
  },
});

type ReferenceWrite<T extends ReferenceTable> = Tables[T]["Insert"];

/** Insert (no id) or update (id/code given) one reference row. */
export async function saveReference<T extends ReferenceTable>(
  table: T,
  values: ReferenceWrite<T>,
  key?: { column: "id" | "code"; value: string },
) {
  // The generic table name keeps the payload type tied to the table it is written to.
  const client = supabase.from(table) as unknown as {
    insert: (v: unknown) => PromiseLike<{ error: { code?: string; message?: string } | null }>;
    update: (v: unknown) => {
      eq: (
        c: string,
        v: string,
      ) => PromiseLike<{ error: { code?: string; message?: string } | null }>;
    };
  };
  const r = key
    ? await client.update(values).eq(key.column, key.value)
    : await client.insert(values);
  if (r.error) fail(r.error);
}

// ------------------------------------------------------------------ parties
export type PartySearch = {
  q: string;
  kind: PartyKindFilter;
  category: string | null;
  status: string;
  page: number;
};

export const partyKeys = {
  all: ["md", "parties"] as const,
  search: (s: PartySearch) => ["md", "parties", "search", s] as const,
  detail: (id: string) => ["md", "parties", "detail", id] as const,
  contacts: (id: string) => ["md", "parties", "contacts", id] as const,
  suppliers: ["md", "parties", "hotel-suppliers"] as const,
};

export function partySearchQuery(s: PartySearch) {
  return queryOptions({
    queryKey: partyKeys.search(s),
    queryFn: async (): Promise<{ rows: PartySearchRow[]; total: number }> => {
      const r = await supabase.rpc("search_parties", {
        _q: s.q,
        _kind: s.kind,
        ...(s.category ? { _category: s.category } : {}),
        _status: s.status,
        _limit: PAGE_SIZE,
        _offset: (s.page - 1) * PAGE_SIZE,
      });
      if (r.error) fail(r.error, "تعذر تحميل الجهات.");
      const rows = r.data ?? [];
      return { rows, total: Number(rows[0]?.total_count ?? 0) };
    },
    placeholderData: (prev) => prev,
  });
}

export function partyQuery(id: string) {
  return queryOptions({
    queryKey: partyKeys.detail(id),
    queryFn: async (): Promise<Party> => {
      const r = await supabase.from("parties").select("*").eq("id", id).maybeSingle();
      if (r.error) fail(r.error, "تعذر تحميل الجهة.");
      if (!r.data) throw new Error("الجهة غير موجودة أو ليس لديك صلاحية عرضها.");
      return r.data;
    },
  });
}

export function contactsQuery(partyId: string) {
  return queryOptions({
    queryKey: partyKeys.contacts(partyId),
    queryFn: async (): Promise<PartyContact[]> => {
      const r = await supabase
        .from("party_contacts")
        .select("*")
        .eq("party_id", partyId)
        .order("is_primary", { ascending: false })
        .order("created_at");
      if (r.error) fail(r.error, "تعذر تحميل جهات الاتصال.");
      return r.data;
    },
  });
}

/** Active suppliers that can own a hotel account (hotel or agency). */
export const hotelSuppliersQuery = queryOptions({
  queryKey: partyKeys.suppliers,
  queryFn: async (): Promise<Pick<Party, "id" | "code" | "name" | "supplier_types">[]> => {
    const r = await supabase
      .from("parties")
      .select("id,code,name,supplier_types")
      .eq("is_supplier", true)
      .eq("status", "active")
      .overlaps("supplier_types", ["hotel", "agency"])
      .order("name")
      .limit(1000);
    if (r.error) fail(r.error, "تعذر تحميل الموردين.");
    return r.data;
  },
});

export async function createParty(values: PartyValues): Promise<{ id: string; code: string }> {
  // code is always generated by the database trigger from the category's numbering range.
  const r = await supabase
    .from("parties")
    .insert({ ...values, code: "" })
    .select("id,code")
    .single();
  if (r.error) fail(r.error);
  return r.data;
}

export async function updateParty(id: string, values: PartyValues): Promise<void> {
  const r = await supabase.from("parties").update(values).eq("id", id).select("id").maybeSingle();
  if (r.error) fail(r.error);
  if (!r.data) throw new Error("ليس لديك صلاحية تعديل هذه الجهة.");
}

export async function saveContact(
  partyId: string,
  values: ContactValues,
  id?: string,
): Promise<void> {
  const r = id
    ? await supabase.from("party_contacts").update(values).eq("id", id).select("id").maybeSingle()
    : await supabase
        .from("party_contacts")
        .insert({ ...values, party_id: partyId })
        .select("id")
        .maybeSingle();
  if (r.error) fail(r.error);
  if (!r.data) throw new Error("ليس لديك صلاحية تعديل جهات الاتصال لهذه الجهة.");
}

// ------------------------------------------------------------------ hotels
export type AccommodationListRow = Accommodation & {
  destination: { name: string; governorate_id: string | null } | null;
  supplier: { code: string; name: string } | null;
  room_types: {
    id: string;
    is_active: boolean;
    room_type_id: string;
    room_type: { code: string; name_ar: string; sort_order: number } | null;
  }[];
};

export const accommodationKeys = {
  all: ["md", "accommodations"] as const,
  roomTypes: (id: string) => ["md", "accommodations", "room-types", id] as const,
};

export const accommodationsQuery = queryOptions({
  queryKey: accommodationKeys.all,
  queryFn: async (): Promise<AccommodationListRow[]> => {
    const r = await supabase
      .from("accommodations")
      .select(
        "*, destination:destinations(name,governorate_id), supplier:parties!accommodations_supplier_party_id_fkey(code,name), room_types:accommodation_room_types(id,is_active,room_type_id,room_type:room_types(code,name_ar,sort_order))",
      )
      .order("name")
      .limit(2000);
    if (r.error) fail(r.error, "تعذر تحميل الفنادق.");
    return r.data as unknown as AccommodationListRow[];
  },
});

export function accommodationRoomTypesQuery(id: string) {
  return queryOptions({
    queryKey: accommodationKeys.roomTypes(id),
    queryFn: async (): Promise<
      (AccommodationRoomType & { room_type: Pick<RoomType, "code" | "name_ar"> | null })[]
    > => {
      const r = await supabase
        .from("accommodation_room_types")
        .select("*, room_type:room_types(code,name_ar)")
        .eq("accommodation_id", id)
        .order("created_at");
      if (r.error) fail(r.error, "تعذر تحميل أنواع الغرف.");
      return r.data as unknown as (AccommodationRoomType & {
        room_type: Pick<RoomType, "code" | "name_ar"> | null;
      })[];
    },
  });
}

export async function saveAccommodation(values: AccommodationValues, id?: string): Promise<string> {
  const r = id
    ? await supabase.from("accommodations").update(values).eq("id", id).select("id").maybeSingle()
    : await supabase
        .from("accommodations")
        .insert({ ...values, code: "" })
        .select("id")
        .maybeSingle(); // code generated by trigger
  if (r.error) fail(r.error);
  if (!r.data) throw new Error("ليس لديك صلاحية إدارة الفنادق.");
  return r.data.id;
}

// ------------------------------------------------------------------ hotel identity & documents
export type HotelDuplicate = {
  id: string;
  code: string;
  name: string;
  match: "tax" | "cr" | "name";
};

/** Hotels already registered with the same name, tax number or commercial registration. */
export async function findHotelDuplicates(v: {
  name: string;
  tax: string;
  cr: string;
  exclude: string | null;
}): Promise<HotelDuplicate[]> {
  const r = await supabase.rpc("hotel_find_duplicates", {
    _name: v.name,
    _tax: v.tax,
    _cr: v.cr,
    ...(v.exclude ? { _exclude: v.exclude } : {}),
  });
  if (r.error) fail(r.error, "تعذر التحقق من التكرار.");
  return (r.data ?? []) as HotelDuplicate[];
}

export const HOTEL_DOC_KINDS = {
  commercial_register: "السجل التجاري",
  tax_card: "البطاقة الضريبية",
  contract: "العقد مع الفندق",
  other: "مستند آخر",
} as const;
export type HotelDocKind = keyof typeof HOTEL_DOC_KINDS;
export const REQUIRED_HOTEL_DOCS: HotelDocKind[] = ["commercial_register", "tax_card", "contract"];
export const HOTEL_DOC_ACCEPT = "application/pdf,image/jpeg,image/png,image/webp";
export const HOTEL_DOC_MAX = 10 * 1024 * 1024;
export type HotelDocument = Tables["accommodation_documents"]["Row"];

export function hotelDocumentsQuery(hotelId: string) {
  return queryOptions({
    queryKey: ["md", "hotel-documents", hotelId] as const,
    queryFn: async (): Promise<HotelDocument[]> => {
      const r = await supabase
        .from("accommodation_documents")
        .select("*")
        .eq("accommodation_id", hotelId)
        .order("created_at", { ascending: false });
      if (r.error) fail(r.error, "تعذر تحميل مستندات الفندق.");
      return r.data;
    },
  });
}

export function hotelMissingDocumentsQuery(hotelId: string) {
  return queryOptions({
    queryKey: ["md", "hotel-missing-documents", hotelId] as const,
    queryFn: async (): Promise<HotelDocKind[]> => {
      const r = await supabase.rpc("hotel_missing_documents", { _hotel: hotelId });
      if (r.error) fail(r.error, "تعذر التحقق من المستندات.");
      return (r.data ?? []) as HotelDocKind[];
    },
  });
}

export function checkHotelFile(file: File): string | null {
  if (!HOTEL_DOC_ACCEPT.split(",").includes(file.type))
    return `الملف ${file.name}: الأنواع المسموحة PDF أو صورة (JPG/PNG)`;
  if (file.size > HOTEL_DOC_MAX) return `الملف ${file.name} أكبر من 10 ميجا`;
  return null;
}

/** Uploads one file to the private bucket, then records it. Files are never replaced or deleted;
 *  a newer upload of the same kind becomes the current one. */
export async function uploadHotelDocument(hotelId: string, kind: HotelDocKind, file: File) {
  const bad = checkHotelFile(file);
  if (bad) throw new Error(bad);
  const ext = (file.name.split(".").pop() ?? "bin").toLowerCase().replace(/[^a-z0-9]/g, "");
  const path = `${hotelId}/${kind}/${crypto.randomUUID()}.${ext || "bin"}`;
  const up = await supabase.storage
    .from("hotel-documents")
    .upload(path, file, { contentType: file.type, upsert: false });
  if (up.error) throw new Error(`تعذر رفع ${HOTEL_DOC_KINDS[kind]}: ${up.error.message}`);
  const r = await supabase.from("accommodation_documents").insert({
    accommodation_id: hotelId,
    kind,
    storage_path: path,
    file_name: file.name.slice(0, 200),
    mime_type: file.type,
    size_bytes: file.size,
  });
  if (r.error) fail(r.error, `تعذر حفظ ${HOTEL_DOC_KINDS[kind]}.`);
}

export async function openHotelDocument(path: string) {
  const r = await supabase.storage.from("hotel-documents").createSignedUrl(path, 120);
  if (r.error || !r.data) throw new Error("تعذر فتح الملف.");
  window.open(r.data.signedUrl, "_blank", "noopener");
}

// ------------------------------------------------------------------ supplier payout accounts
export type PayoutAccount = Tables["party_payout_accounts"]["Row"];
export const PAYOUT_KINDS = {
  bank: "حساب بنكي",
  instapay: "إنستاباي",
  wallet: "محفظة إلكترونية",
  other: "أخرى",
} as const;
export type PayoutKind = keyof typeof PAYOUT_KINDS;
export type PayoutInput = {
  kind: PayoutKind;
  label: string;
  holder_name: string;
  bank_name: string;
  branch: string;
  account_number: string;
  iban: string;
  swift: string;
  wallet_number: string;
  instapay_address: string;
  currency: string;
  is_default: boolean;
  is_active: boolean;
  notes: string;
};

export function payoutAccountsQuery(partyId: string) {
  return queryOptions({
    queryKey: ["md", "payout-accounts", partyId] as const,
    queryFn: async (): Promise<PayoutAccount[]> => {
      const r = await supabase
        .from("party_payout_accounts")
        .select("*")
        .eq("party_id", partyId)
        .order("is_active", { ascending: false })
        .order("is_default", { ascending: false })
        .order("created_at");
      if (r.error) fail(r.error, "تعذر تحميل حسابات التحويل.");
      return r.data;
    },
  });
}

export async function savePayoutAccount(partyId: string, v: PayoutInput, id?: string) {
  const values = { ...v, is_default: v.is_active && v.is_default };
  const r = id
    ? await supabase
        .from("party_payout_accounts")
        .update(values)
        .eq("id", id)
        .select("id")
        .maybeSingle()
    : await supabase
        .from("party_payout_accounts")
        .insert({ ...values, party_id: partyId })
        .select("id")
        .maybeSingle();
  if (r.error) fail(r.error, "تعذر حفظ حساب التحويل.");
  if (!r.data) throw new Error("ليس لديك صلاحية تعديل حسابات التحويل.");
}

/** One line summary, e.g. "البنك الأهلي · 100200300 · IBAN EG38…". */
export function payoutSummary(a: PayoutAccount): string {
  const parts: string[] = [];
  if (a.kind === "bank") {
    parts.push(a.bank_name + (a.branch ? ` (${a.branch})` : ""));
    if (a.account_number) parts.push(`رقم ${a.account_number}`);
    if (a.iban) parts.push(`IBAN ${a.iban}`);
    if (a.swift) parts.push(`SWIFT ${a.swift}`);
  } else if (a.kind === "instapay") {
    parts.push(`إنستاباي ${a.instapay_address || a.wallet_number}`);
  } else if (a.kind === "wallet") {
    parts.push(`محفظة ${a.wallet_number}${a.bank_name ? ` (${a.bank_name})` : ""}`);
  } else {
    if (a.account_number) parts.push(a.account_number);
  }
  return parts.filter(Boolean).join(" · ");
}

export async function createRoomType(v: { code: string; name_ar: string; base_occupancy: number }) {
  const r = await supabase
    .from("room_types")
    .insert({ ...v, sort_order: 100, is_active: true })
    .select("id")
    .single();
  if (r.error) fail(r.error, "تعذر إضافة نوع الغرفة.");
  return r.data.id;
}

export async function saveAccommodationRoomType(
  accommodationId: string,
  values: RoomTypeLinkValues,
  id?: string,
): Promise<void> {
  const r = id
    ? await supabase
        .from("accommodation_room_types")
        .update(values)
        .eq("id", id)
        .select("id")
        .maybeSingle()
    : await supabase
        .from("accommodation_room_types")
        .insert({ ...values, accommodation_id: accommodationId })
        .select("id")
        .maybeSingle();
  if (r.error) fail(r.error);
  if (!r.data) throw new Error("ليس لديك صلاحية إدارة الفنادق.");
}

// ------------------------------------------------------------------ cash accounts
export const cashAccountsQuery = queryOptions({
  queryKey: ["md", "cash-accounts"] as const,
  queryFn: async (): Promise<CashAccount[]> => {
    const r = await supabase.from("cash_accounts").select("*").order("kind").order("code");
    if (r.error) fail(r.error, "تعذر تحميل الخزن والحسابات.");
    return r.data;
  },
});

export async function saveCashAccount(values: CashAccountValues, id?: string): Promise<string> {
  const r = id
    ? await supabase.from("cash_accounts").update(values).eq("id", id).select("id").maybeSingle()
    : await supabase.from("cash_accounts").insert(values).select("id").maybeSingle();
  if (r.error) fail(r.error);
  if (!r.data) throw new Error("ليس لديك صلاحية إدارة الخزن والحسابات.");
  return r.data.id;
}
