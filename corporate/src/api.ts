// The corporate site reads only two public functions (anon): the catalog and one hotel. Nothing is ever written —
// a booking request is a WhatsApp message the visitor sends himself. Preview data (?mock / VITE_MOCK=1) for local checks.
import { createClient } from "@supabase/supabase-js";
import type { SiteCatalog, SiteHotel } from "../../src/features/corporate/model";
import { MOCK_CATALOG } from "./mock";

const URL = (import.meta.env["VITE_SUPABASE_URL"] as string | undefined) ?? "";
const KEY = (import.meta.env["VITE_SUPABASE_PUBLISHABLE_KEY"] as string | undefined) ?? "";
export const MOCK =
  import.meta.env["VITE_MOCK"] === "1" ||
  (typeof location !== "undefined" && new URLSearchParams(location.search).has("mock"));
const db =
  URL && KEY
    ? createClient(URL, KEY, { auth: { persistSession: false, autoRefreshToken: false } })
    : null;

export async function getCatalog(): Promise<SiteCatalog> {
  if (MOCK || !db) return MOCK_CATALOG;
  const r = await db.rpc("corp_site_catalog");
  if (r.error) throw new Error(r.error.message);
  return r.data as unknown as SiteCatalog;
}

export async function getHotel(slug: string): Promise<SiteHotel | null> {
  if (MOCK || !db) return MOCK_CATALOG.hotels.find((h) => h.slug === slug) ?? null;
  const r = await db.rpc("corp_site_hotel", { _slug: slug });
  if (r.error) throw new Error(r.error.message);
  return (r.data as unknown as SiteHotel | null) ?? null;
}

/** Public URL of a hotel picture in the public «hotel-photos» bucket. */
export function photoUrl(path: string | null | undefined): string {
  if (!path) return "";
  if (path.startsWith("http") || path.startsWith("./") || path.startsWith("/")) return path;
  if (path.startsWith("static:")) return `/${path.slice(7)}`;
  return `${URL}/storage/v1/object/public/hotel-photos/${path.split("/").map(encodeURIComponent).join("/")}`;
}
