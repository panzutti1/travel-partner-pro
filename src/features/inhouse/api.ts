// «الإقامة الحالية»: public.inhouse_overview / inhouse_bookings / inhouse_report (read) and
// hotel_booking_check_out (early departure). Occupancy is derived on the server from the bookings.
import { keepPreviousData, queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { dbErrorMessage } from "@/features/master-data/model";
import type { InHouseBooking, Overview, Report } from "./model";

type DbErr = { code?: string; message?: string } | null;
function fail(error: DbErr, fallback: string): never {
  const msg = error?.message ?? "";
  throw new Error(/[؀-ۿ]/.test(msg) ? msg : dbErrorMessage(error, fallback));
}

export const inhouseKeys = {
  all: ["inhouse"] as const,
  overview: (f: string, t: string, h: string) => ["inhouse", "overview", f, t, h] as const,
  list: (f: string, t: string, h: string, s: string) => ["inhouse", "list", f, t, h, s] as const,
  report: (f: string, t: string, h: string) => ["inhouse", "report", f, t, h] as const,
};

// Refreshed every 30 s and on focus, so a booking that changes stage shows up without reloading.
const LIVE = { refetchInterval: 30_000, refetchOnWindowFocus: true, placeholderData: keepPreviousData };

export function overviewQuery(from: string, to: string, hotel: string) {
  return queryOptions({
    queryKey: inhouseKeys.overview(from, to, hotel),
    queryFn: async (): Promise<Overview> => {
      const r = await supabase.rpc("inhouse_overview", { _from: from, _to: to, ...(hotel ? { _hotel: hotel } : {}) });
      if (r.error) fail(r.error, "تعذر تحميل الإقامة الحالية.");
      return r.data as unknown as Overview;
    },
    ...LIVE,
  });
}

export function bookingsQuery(from: string, to: string, hotel: string, status = "") {
  return queryOptions({
    queryKey: inhouseKeys.list(from, to, hotel, status),
    queryFn: async (): Promise<InHouseBooking[]> => {
      const r = await supabase.rpc("inhouse_bookings", {
        _from: from,
        _to: to,
        _status: status,
        ...(hotel ? { _hotel: hotel } : {}),
      });
      if (r.error) fail(r.error, "تعذر تحميل الحجوزات.");
      return (r.data ?? []) as unknown as InHouseBooking[];
    },
    ...LIVE,
  });
}

export function reportQuery(from: string, to: string, hotel: string) {
  return queryOptions({
    queryKey: inhouseKeys.report(from, to, hotel),
    queryFn: async (): Promise<Report> => {
      const r = await supabase.rpc("inhouse_report", { _from: from, _to: to, ...(hotel ? { _hotel: hotel } : {}) });
      if (r.error) fail(r.error, "تعذر تحميل التقرير.");
      return r.data as unknown as Report;
    },
    ...LIVE,
  });
}

export async function checkOut(id: string, note: string) {
  const r = await supabase.rpc("hotel_booking_check_out", { _reservation: id, _note: note });
  if (r.error) fail(r.error, "تعذر تسجيل المغادرة.");
}
