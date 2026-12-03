// The top bar's search finds records too, not only screens (owner 2026-11-25: «لو عمل بحث عن أي حاجة: رقم حجز يفتح
// صفحة الحجز، اسم مورد أو عميل يفتح صفحته»). Bookings (ref, customer, guest, hotel confirmation no.) and
// customers / suppliers (name, code, tax id, phone of 4+ digits) through the existing searches, which run as
// the signed-in user (row security decides what each one may see).
import { useEffect, useState } from "react";
import { queryOptions, useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

export type BookingHit = {
  id: string;
  ref: string;
  customer: string;
  guest: string;
  hotels: string;
  from: string | null;
  status: string;
};
export type PartyHit = {
  id: string;
  code: string;
  name: string;
  phone: string;
  customer: boolean;
  supplier: boolean;
};

/** Worth asking the server: 2+ letters, or a number. */
export const searchable = (q: string) => q.trim().length >= 2 || /\d/.test(q);

/** A query that looks like a booking number (letters + digits / digits) puts bookings first. */
export const looksLikeRef = (q: string) => /\d/.test(q) && !/^\s*0?1\d{6,}\s*$/.test(q);

export function globalSearchQuery(q: string) {
  const s = q.trim();
  return queryOptions({
    queryKey: ["global-search", s] as const,
    enabled: searchable(s),
    staleTime: 30_000,
    queryFn: async () => {
      const [b, p] = await Promise.all([
        supabase.rpc("search_reservations", { _q: s, _status: "all", _limit: 6, _offset: 0 }),
        supabase.rpc("search_parties", { _q: s, _kind: "all", _status: "active", _limit: 6, _offset: 0 }),
      ]);
      const bookings: BookingHit[] = (b.error ? [] : (b.data ?? [])).map((r) => ({
        id: r.id,
        ref: r.ref,
        customer: r.customer_name ?? "",
        guest: r.lead_guest ?? "",
        hotels: r.hotels ?? "",
        from: r.first_date,
        status: r.status,
      }));
      const parties: PartyHit[] = (p.error ? [] : (p.data ?? [])).map((r) => ({
        id: r.id,
        code: r.code,
        name: r.name,
        phone: r.phone ?? "",
        customer: r.is_customer,
        supplier: r.is_supplier,
      }));
      // an exact booking number first
      const exact = s.toLowerCase();
      bookings.sort(
        (x, y) => Number(y.ref.toLowerCase() === exact) - Number(x.ref.toLowerCase() === exact),
      );
      return { bookings, parties };
    },
  });
}

/** The value after the user stops typing for a moment. */
export function useDebounced<T>(v: T, ms = 250): T {
  const [d, setD] = useState(v);
  useEffect(() => {
    const t = setTimeout(() => setD(v), ms);
    return () => clearTimeout(t);
  }, [v, ms]);
  return d;
}

export function useGlobalSearch(q: string) {
  const d = useDebounced(q.trim());
  const r = useQuery(globalSearchQuery(d));
  return {
    bookings: searchable(d) ? (r.data?.bookings ?? []) : [],
    parties: searchable(d) ? (r.data?.parties ?? []) : [],
    loading: searchable(q) && (d !== q.trim() || r.isFetching),
  };
}
