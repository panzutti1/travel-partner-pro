// The site reads only the public web_* functions (anon): published items, B2B prices, quotes, and
// sending a request. No table is read directly and no private key is ever in the browser.
import { createClient } from "@supabase/supabase-js";
import type { OfferPrices } from "./lib";

const URL = import.meta.env["VITE_SUPABASE_URL"] as string;
const KEY = import.meta.env["VITE_SUPABASE_PUBLISHABLE_KEY"] as string;
export const SUPABASE_URL = URL;
const db = createClient(URL, KEY, { auth: { persistSession: false, autoRefreshToken: false } });

export type Money = { price: number; currency: string; meal_plan: string } | null;
export type CatalogHotel = {
  slug: string;
  featured: boolean;
  name: string;
  city: string | null;
  stars: number | null;
  highlights: string | null;
  cover: string | null;
  from: Money;
  /** booking-style list (2026-11-19) */
  address?: string | null;
  amenities?: string[];
  latitude?: number | null;
  longitude?: number | null;
  property_type?: string | null;
  location_note?: string | null;
  beach_note?: string | null;
  center_distance?: string | null;
  photos?: number | null;
};
export type HotelWebExtra = {
  property_type?: string;
  location_note?: string;
  beach_note?: string;
  center_distance?: string;
  popular?: string[];
  stay_highlights?: { title: string; text: string }[];
  nearby?: { kind: string; name: string; distance: string }[];
  rules?: {
    cancellation?: string;
    prepayment?: string;
    children?: string;
    age_restriction?: string;
    pets?: "allowed" | "not_allowed" | "on_request";
    pets_note?: string;
    groups?: string;
    smoking?: string;
    parties?: string;
    quiet_hours?: string;
    cards?: string[];
  };
  fine_print?: string;
  faq?: { q: string; a: string }[];
  languages?: string[];
  rooms?: Record<
    string,
    { size_m2?: number; beds?: string; view?: string; smoking?: boolean; description?: string; facilities?: string[] }
  >;
};
export type ChildPolicy = {
  max_age?: number;
  order?: string;
  rules?: { child_no: number; age_from: number; age_to: number; kind: string; pct?: number; active?: boolean }[];
};
export type CatalogOffer = {
  slug: string;
  featured: boolean;
  kind: string;
  title: string;
  currency: string;
  valid_from: string | null;
  valid_to: string | null;
  pricing: string;
  description: string | null;
  cover: string | null;
  days: number | null;
  nights: number | null;
  weekdays: number[] | null;
  start_time: string | null;
  destination: string | null;
  from_price: number | null;
  /** day trips (2026-11-19) */
  end_time?: string | null;
  capacity?: number | null;
  location?: string | null;
  tour_type?: string | null;
  badge?: string | null;
  min_age?: number | null;
  photos?: number | null;
  has_video?: boolean;
};
export type Catalog = { hotels: CatalogHotel[]; offers: CatalogOffer[] };

export type HotelItem = {
  kind: "hotel";
  slug: string;
  name: string;
  stars: number | null;
  address: string | null;
  city: string | null;
  description: string | null;
  highlights: string | null;
  amenities: string[];
  latitude: number | null;
  longitude: number | null;
  map_url: string | null;
  check_in_time: string | null;
  check_out_time: string | null;
  cover: string | null;
  photos: { path: string; caption: string | null; room_type_id: string | null }[];
  rooms: {
    id: string;
    name: string;
    code: string;
    occupancy: number;
    max_children: number | null;
  }[];
  seasons: { meal_plan: string; currency: string; from: string; to: string }[];
  from: Money;
  web_extra?: HotelWebExtra;
  rules_text?: string | null;
  child_policy?: ChildPolicy;
};

export type OfferWeb = {
  description?: string;
  photos?: string[];
  visa?: string;
  supervisor?: string;
  baggage?: string;
  cancellation?: string;
  book_by?: string;
  excludes?: string[];
  includes?: string[];
  bring?: string;
  vehicle?: string;
  duration?: string;
  tour_type?: string;
  location?: string;
  map_url?: string;
  video_url?: string;
  badge?: string;
  min_age?: number;
  features?: string[];
  faq?: { q: string; a: string }[];
  departures?: { date: string; seats?: number | null; full?: boolean }[];
  itinerary?: { day?: number | null; title?: string; text?: string }[];
  flights?: {
    leg?: string;
    from?: string;
    to?: string;
    date?: string;
    time?: string;
    flight_no?: string;
  }[];
};
export type OfferItem = {
  kind: string;
  slug: string;
  title: string;
  currency: string;
  pricing: string;
  valid_from: string | null;
  valid_to: string | null;
  details: Record<string, unknown> | null;
  program: {
    days?: number | number[];
    nights?: number;
    route?: string;
    airline?: string;
    includes?: string[];
    excludes?: string[];
    papers?: string[];
    notes?: string;
    child_age?: number | string;
    destination?: string;
    start_time?: string;
    end_time?: string;
    meeting_point?: string;
    days_of_week?: number[];
    pickups?: { name: string; time?: string }[];
    options?: {
      name: string;
      per?: string;
      transport?: string;
      stays?: {
        city?: string;
        nights?: number;
        hotel?: string;
        note?: string;
        stars?: number;
        distance?: string;
        meals?: string;
        photo?: string;
      }[];
    }[];
  } | null;
  web: OfferWeb;
  prices: OfferPrices | null;
  from_price: number | null;
};

export type QuoteRoom = {
  room_type_id: string;
  name: string;
  occupancy: number;
  max_children: number | null;
  on_request: boolean;
  total: number | null;
  per_night: number | null;
};
export type Quote = {
  nights: number;
  options: { meal_plan: string; currency: string; rooms: QuoteRoom[] }[];
};

const err = (e: { message?: string } | null) => new Error(e?.message || "حصل خطأ، حاول تاني");
// preview build only (statically false in the live build, so the captured data is never shipped)
const MOCK = import.meta.env["VITE_MOCK"] === "1";
const mock = async () => (await import("./mock")).mock;

export async function getCatalog(): Promise<Catalog> {
  if (MOCK) return (await mock()).getCatalog();
  const r = await db.rpc("web_catalog");
  if (r.error) throw err(r.error);
  return r.data as Catalog;
}

export async function getItem<T extends HotelItem | OfferItem>(
  kind: "hotel" | "offer",
  slug: string,
): Promise<T | null> {
  if (MOCK) return (await (await mock()).getItem(kind, slug)) as T | null;
  const r = await db.rpc("web_item", { _kind: kind, _slug: slug });
  if (r.error) throw err(r.error);
  return (r.data as T | null) ?? null;
}

export async function getHotelQuote(
  slug: string,
  checkIn: string,
  checkOut: string,
): Promise<Quote | null> {
  if (MOCK) return (await mock()).getHotelQuote(slug, checkIn, checkOut);
  const r = await db.rpc("web_hotel_quote", {
    _slug: slug,
    _check_in: checkIn,
    _check_out: checkOut,
  });
  if (r.error) throw err(r.error);
  return r.data as Quote | null;
}

export type SubmitResult = {
  ref: string;
  quoted: { total?: number | null; currency?: string; on_request?: boolean };
};
export async function submitRequest(body: Record<string, unknown>): Promise<SubmitResult> {
  if (MOCK) return (await mock()).submitRequest();
  const r = await db.rpc("web_request_submit", { _r: body });
  if (r.error) throw err(r.error);
  return r.data as SubmitResult;
}
