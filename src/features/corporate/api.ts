// «Corporate (B2B)» talks only to public.corp_* (invoker wrappers over ops_private.corp_*; permission corporate.manage).
import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { Json } from "@/integrations/supabase/types";
import { dbErrorMessage } from "@/features/master-data/model";
import type { Contact, CorpConfig, Dashboard, HotelData, Period, SiteHotel } from "./model";

type DbErr = { code?: string; message?: string } | null;
function fail(error: DbErr, fallback: string): never {
  const msg = error?.message ?? "";
  throw new Error(/[؀-ۿ]/.test(msg) ? msg : dbErrorMessage(error, fallback));
}

export const corpKeys = {
  all: ["corp"] as const,
  dashboard: ["corp", "dashboard"] as const,
  search: (q: string) => ["corp", "search", q] as const,
  hotel: (id: string) => ["corp", "hotel", id] as const,
  preview: (id: string) => ["corp", "preview", id] as const,
  settings: ["corp", "settings"] as const,
  contacts: ["corp", "contacts"] as const,
};

export const corpDashboardQuery = queryOptions({
  queryKey: corpKeys.dashboard,
  queryFn: async () => {
    const r = await supabase.rpc("corp_dashboard");
    if (r.error) fail(r.error, "تعذر تحميل Corporate.");
    return r.data as unknown as Dashboard;
  },
});

export type PickHotel = {
  id: string;
  code: string;
  name: string;
  destination: string;
  stars: number | null;
  photo: string;
  added: boolean;
};
export function corpSearchQuery(q: string) {
  return queryOptions({
    queryKey: corpKeys.search(q),
    queryFn: async () => {
      const r = await supabase.rpc("corp_hotel_search", { _q: q });
      if (r.error) fail(r.error, "تعذر البحث عن الفنادق.");
      return (r.data ?? []) as unknown as PickHotel[];
    },
  });
}

export function corpHotelQuery(id: string) {
  return queryOptions({
    queryKey: corpKeys.hotel(id),
    queryFn: async () => {
      const r = await supabase.rpc("corp_hotel_get", { _hotel: id });
      if (r.error) fail(r.error, "تعذر تحميل الفندق.");
      return r.data as unknown as HotelData;
    },
  });
}

export function corpPreviewQuery(id: string) {
  return queryOptions({
    queryKey: corpKeys.preview(id),
    queryFn: async () => {
      const r = await supabase.rpc("corp_preview", { _hotel: id });
      if (r.error) fail(r.error, "تعذر تحميل المعاينة.");
      return r.data as unknown as SiteHotel | null;
    },
  });
}

export type HotelPatch = Partial<
  Pick<
    CorpConfig,
    | "hero"
    | "beach"
    | "card"
    | "gallery"
    | "meal_plan"
    | "child_policy"
    | "extra_charges"
    | "notes"
    | "sort_no"
  >
> & { published?: boolean };

export async function saveCorpHotel(id: string, p: HotelPatch): Promise<CorpConfig> {
  const r = await supabase.rpc("corp_hotel_save", { _hotel: id, _p: p as Json });
  if (r.error) fail(r.error, "تعذر الحفظ.");
  return r.data as unknown as CorpConfig;
}

export async function setPublished(id: string, on: boolean) {
  const r = await supabase.rpc("corp_publish", { _hotel: id, _on: on });
  if (r.error) fail(r.error, on ? "تعذر النشر." : "تعذر الإيقاف.");
  return r.data as unknown as { published: boolean; live: boolean };
}

/** The whole sheet in one step (all or nothing): changed / new rows + archived ids. */
export async function saveSheet(id: string, rows: readonly Period[], archive: readonly string[]) {
  const payload = rows.map(({ updated_at: _u, ...p }) => p);
  const r = await supabase.rpc("corp_sheet_save", {
    _hotel: id,
    _rows: payload as unknown as Json,
    _archive: [...archive],
  });
  if (r.error) fail(r.error, "تعذر حفظ الأسعار.");
  return r.data as unknown as { saved: number; archived: number; live: boolean };
}

export type CorpSettings = { whatsapp: string; phone: string; email: string; updated_at?: string };
export const corpSettingsQuery = queryOptions({
  queryKey: corpKeys.settings,
  queryFn: async () => {
    const r = await supabase.rpc("corp_settings_get");
    if (r.error) fail(r.error, "تعذر تحميل الإعدادات.");
    return r.data as unknown as CorpSettings;
  },
});
export async function saveCorpSettings(p: CorpSettings) {
  const r = await supabase.rpc("corp_settings_save", { _p: p as unknown as Json });
  if (r.error) fail(r.error, "تعذر حفظ الإعدادات.");
  return r.data as unknown as CorpSettings;
}

/** Public URL of a hotel picture (bucket hotel-photos is public); `static:` = bundled demo picture. */
export function photoUrl(path: string | null | undefined): string {
  if (!path) return "";
  if (path.startsWith("http")) return path;
  if (path.startsWith("static:")) return `/${path.slice(7)}`;
  return supabase.storage.from("hotel-photos").getPublicUrl(path).data.publicUrl;
}

/** Where the public site lives (owner: <domain>/corporate). Override with VITE_CORPORATE_URL. */
export const SITE_URL: string =
  (import.meta.env["VITE_CORPORATE_URL"] as string | undefined) || "/corporate";

export type ContactsData = {
  contacts: Contact[];
  destinations: { id: string; name: string }[];
  hotels: { id: string; name: string; code: string }[];
};
export const corpContactsQuery = queryOptions({
  queryKey: corpKeys.contacts,
  queryFn: async () => {
    const r = await supabase.rpc("corp_contacts_get");
    if (r.error) fail(r.error, "تعذر تحميل أرقام التواصل.");
    return r.data as unknown as ContactsData;
  },
});
/** The whole list in one step: rows without id are new, rows left out are archived. */
export async function saveContacts(rows: readonly Contact[]) {
  const r = await supabase.rpc("corp_contacts_save", { _rows: rows as unknown as Json });
  if (r.error) fail(r.error, "تعذر حفظ أرقام التواصل.");
  return r.data as unknown as ContactsData;
}
