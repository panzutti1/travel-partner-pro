// Requirements (what a service needs from the customer) and the files of a booking:
// thin wrappers over public.service_requirement_save / _list and public.booking_doc_*,
// files in the private «booking-docs» bucket at {reservation_id}/….
import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { dbErrorMessage } from "@/features/master-data/model";

type DbErr = { code?: string; message?: string } | null;
function fail(error: DbErr, fallback: string): never {
  const msg = error?.message ?? "";
  throw new Error(/[؀-ۿ]/.test(msg) ? msg : dbErrorMessage(error, fallback));
}

export type ReqKind =
  "hotel" | "flight" | "visa" | "transport" | "umrah" | "hajj" | "daytrip" | "other";
export type Requirement = {
  id: string;
  kind: ReqKind;
  country: string;
  party_id: string | null;
  accommodation_id: string | null;
  label: string;
  per: "person" | "booking";
  required: boolean;
  hint: string;
  sort_no: number;
};
export type ReqScope = {
  kind: ReqKind;
  country?: string;
  party_id?: string;
  accommodation_id?: string;
};

export const requirementsQuery = queryOptions({
  queryKey: ["docs", "requirements"] as const,
  queryFn: async (): Promise<Requirement[]> => {
    const r = await supabase.rpc("service_requirements_list");
    if (r.error) fail(r.error, "تعذر تحميل المتطلبات.");
    return (r.data ?? []) as unknown as Requirement[];
  },
  staleTime: 60_000,
});

/** The rows of exactly one scope (kind + country, or a supplier, or a hotel). */
export const inScope = (list: readonly Requirement[], s: ReqScope) =>
  list.filter((r) =>
    s.accommodation_id
      ? r.accommodation_id === s.accommodation_id
      : r.kind === s.kind &&
        r.country === (s.country ?? "").trim() &&
        (r.party_id ?? "") === (s.party_id ?? "") &&
        !r.accommodation_id,
  );

export async function saveRequirements(
  scope: ReqScope,
  items: {
    id?: string | undefined;
    label: string;
    per: Requirement["per"];
    required: boolean;
    hint: string;
  }[],
) {
  const r = await supabase.rpc("service_requirement_save", {
    _scope: scope as never,
    _items: items as never,
  });
  if (r.error) fail(r.error, "تعذر حفظ المتطلبات.");
}

// ------------------------------------------------------------------ files of a booking
export type DocItem = Requirement & { guest_no: number; guest_name: string; done: boolean };
export type DocFile = {
  id: string;
  requirement_id: string | null;
  doc_kind: "requirement" | "result" | "other";
  label: string;
  guest_no: number;
  guest_name: string;
  path: string;
  file_name: string;
  mime: string;
  size: number;
  via: "staff" | "supplier";
  by: string | null;
  at: string;
};
export type BookingDocs = {
  people: string[];
  items: DocItem[];
  need: number;
  have: number;
  files: DocFile[];
};

export function readDocs(v: unknown): BookingDocs | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Partial<BookingDocs>;
  return {
    people: o.people ?? [],
    items: o.items ?? [],
    need: Number(o.need ?? 0),
    have: Number(o.have ?? 0),
    files: o.files ?? [],
  };
}

const MAX = 15 * 1024 * 1024;
const OK_TYPES = /^(image\/(jpeg|png|webp|heic|heif)|application\/pdf)$/;

/** ASCII-safe storage name (Arabic names upset some browsers / storage paths). */
const safeName = (n: string) => {
  const dot = n.lastIndexOf(".");
  const ext =
    dot > 0
      ? n
          .slice(dot + 1)
          .toLowerCase()
          .replace(/[^a-z0-9]/g, "")
      : "";
  return `${crypto.randomUUID()}${ext ? `.${ext}` : ""}`;
};

export function checkFile(f: File): string | null {
  if (f.size > MAX) return "الملف أكبر من 15 ميجا";
  if (f.type && !OK_TYPES.test(f.type)) return "ارفع صورة أو PDF بس";
  return null;
}

export async function uploadDoc(
  reservation: string,
  file: File,
  meta: {
    requirement_id?: string | null;
    guest_no?: number;
    doc_kind?: DocFile["doc_kind"];
    label?: string;
  },
) {
  const bad = checkFile(file);
  if (bad) throw new Error(bad);
  const path = `${reservation}/${safeName(file.name)}`;
  const up = await supabase.storage
    .from("booking-docs")
    .upload(path, file, file.type ? { contentType: file.type, upsert: false } : { upsert: false });
  if (up.error) throw new Error("تعذر رفع الملف — جرّب تاني");
  const r = await supabase.rpc("booking_doc_add", {
    _reservation: reservation,
    _p: {
      path,
      file_name: file.name,
      mime: file.type,
      size: file.size,
      requirement_id: meta.requirement_id ?? null,
      guest_no: meta.guest_no ?? 0,
      doc_kind: meta.doc_kind ?? "requirement",
      label: meta.label ?? "",
    } as never,
  });
  if (r.error) fail(r.error, "تعذر تسجيل الملف.");
}

export async function removeDoc(id: string) {
  const r = await supabase.rpc("booking_doc_remove", { _doc: id });
  if (r.error) fail(r.error, "تعذر الحذف.");
}

export async function docUrl(path: string): Promise<string> {
  const r = await supabase.storage.from("booking-docs").createSignedUrl(path, 600);
  if (r.error || !r.data) throw new Error("تعذر فتح الملف");
  return r.data.signedUrl;
}

export async function docBlob(path: string): Promise<Blob> {
  const r = await supabase.storage.from("booking-docs").download(path);
  if (r.error || !r.data) throw new Error("تعذر تحميل الملف");
  return r.data;
}

// ------------------------------------------------------------------ supplier link (no login)
export function linkQuery(reservation: string) {
  return queryOptions({
    queryKey: ["docs", "link", reservation] as const,
    queryFn: async (): Promise<string> => {
      const r = await supabase.rpc("supplier_link_get", { _reservation: reservation });
      if (r.error) fail(r.error, "تعذر تجهيز لينك المورد.");
      return r.data as string;
    },
    staleTime: 10 * 60_000,
  });
}

export const linkUrl = (token: string) =>
  `${typeof window === "undefined" ? "" : window.location.origin}/s/${token}`;

export type LinkView = {
  ref: string;
  stage: string;
  kind: "hotel" | "service";
  company: {
    name: string;
    phone: string;
    whatsapp: string;
    logo_path: string | null;
    brand_color: string | null;
  };
  supplier: string;
  hotel: string | null;
  service: {
    kind: string;
    title: string;
    date: string;
    details: Record<string, string>;
    persons: number;
  } | null;
  check_in: string;
  check_out: string;
  meal_plan: string;
  rooms: {
    name: string;
    qty: number;
    guest_names: string[] | null;
    child_ages: number[][] | null;
  }[];
  people: string[];
  confirmation_no: string;
  answers: { label: string; file_name: string; at: string }[];
};

export function linkViewQuery(token: string) {
  return queryOptions({
    queryKey: ["supplier-link", token] as const,
    queryFn: async (): Promise<LinkView> => {
      const r = await supabase.rpc("supplier_link_view", { _token: token });
      if (r.error) fail(r.error, "اللينك ده مش شغال.");
      return r.data as unknown as LinkView;
    },
    retry: false,
  });
}

export async function linkSubmit(token: string, files: File[], confirmation: string, note: string) {
  const uploaded: { path: string; file_name: string; mime: string; size: number }[] = [];
  for (const f of files) {
    const bad = checkFile(f);
    if (bad) throw new Error(`${f.name}: ${bad}`);
    const path = `s/${token}/${safeName(f.name)}`;
    const up = await supabase.storage
      .from("booking-docs")
      .upload(path, f, f.type ? { contentType: f.type, upsert: false } : { upsert: false });
    if (up.error) throw new Error(`تعذر رفع ${f.name} — جرّب تاني`);
    uploaded.push({ path, file_name: f.name, mime: f.type, size: f.size });
  }
  const r = await supabase.rpc("supplier_link_submit", {
    _token: token,
    _confirmation_no: confirmation,
    _files: uploaded as never,
    _note: note,
  });
  if (r.error) fail(r.error, "تعذر الإرسال.");
  return r.data as { files: number; confirmed: boolean };
}
