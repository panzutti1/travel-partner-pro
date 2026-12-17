import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { Json } from "@/integrations/supabase/types";
import { lineTotal, type Line, type Pax } from "./model";
import { targetPayload, type CollectionOption } from "./collection-targets";
import type { Installment } from "./payment";

export function collectionOptionsQuery(
  id: string | null,
  lines: readonly Line[] = [],
  pax: readonly Pax[] = [],
) {
  const descriptors = lines.map((l) => ({
    key: String(l.key),
    type: l.type,
    currency: lineTotal(l, pax).currency,
    total: lineTotal(l, pax).amount,
    ...(l.type === "service"
      ? {
          supplier_id: l.source === "offer" ? (l.offer?.supplier ?? "") : l.supplierId,
          title: l.title,
          date: l.date,
          new_company: l.newCompany?.name ?? "",
        }
      : {
          hotel_id: l.hotelId,
          check_in: l.checkIn,
          check_out: l.checkOut,
          meal: l.meal,
          ...(l.type === "external_hotel"
            ? {
                channel: l.channel,
                supplier_id: l.channel === "intermediary" ? l.supplierId : "",
                title: l.hotelName,
              }
            : {}),
        }),
  }));
  return queryOptions({
    queryKey: ["hb", "collection-options", id, descriptors],
    enabled: Boolean(id || lines.length),
    staleTime: 30_000,
    queryFn: async (): Promise<CollectionOption[]> => {
      const r = await supabase.rpc("booking_collection_options", {
        _reservation: id as string,
        _lines: descriptors as unknown as Json,
      });
      if (r.error) throw new Error("تعذر تحميل الموردين المرتبطين بالخدمات — حاول مرة أخرى");
      return (r.data ?? []) as unknown as CollectionOption[];
    },
  });
}
export async function saveCollectionSchedule(
  id: string,
  rows: readonly Installment[],
  note: string,
  box: string,
  key: string,
  version: string,
) {
  const r = await supabase.rpc("booking_collection_schedule_save", {
    _reservation: id,
    _note: note,
    _box: (box || null) as string,
    _key: key,
    _version: version,
    _items: rows.map((r) => ({
      date: r.date,
      amount: Number(r.amount.replace(/,/g, "")),
      way: r.way,
      targets: targetPayload(r.targets).map(({ key, ...t }) => ({ ...t, reservation_id: key })),
    })) as unknown as Json,
  });
  if (r.error)
    throw new Error(/[؀-ۿ]/.test(r.error.message) ? r.error.message : "تعذر حفظ توزيع الدفعات");
  return r.data;
}
