// Small shared helpers for hotel price screens (hotel page and sell pricing).
import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/lib/auth";
import { roomTypesQuery, type AccommodationListRow } from "@/features/master-data/api";
import type { StayRateRoom } from "@/features/operations/api";

/** Active room types of a hotel, in display order (plus any extra codes a season already has). */
export function useHotelRooms(hotel: AccommodationListRow | undefined, extra: StayRateRoom[] = []) {
  const all = useQuery(roomTypesQuery);
  return useMemo(() => {
    const ids = new Set<string>();
    for (const r of hotel?.room_types ?? []) if (r.is_active) ids.add(r.room_type_id);
    for (const r of extra) ids.add(r.room_type_id);
    return (all.data ?? [])
      .filter((t) => ids.has(t.id))
      .map((t) => ({ id: t.id, code: t.code, name: t.name_ar, sort: t.sort_order }))
      .sort((a, b) => a.sort - b.sort);
  }, [hotel, extra, all.data]);
}

export type ScopeLike = {
  kind: string;
  supplier?: { name: string } | null;
  customer?: { name: string } | null;
  category?: { name: string } | null;
};
export function scopeText(r: ScopeLike) {
  return r.kind === "cost"
    ? (r.supplier?.name ?? "—")
    : r.customer
      ? `خاص: ${r.customer.name}`
      : r.category
        ? `فئة: ${r.category.name}`
        : "عام";
}

/** Who may write a season of this kind (mirrors ops_private.can_write_rate). */
export function useCanWriteRate() {
  const { allows } = useAuth();
  return (kind: string) =>
    kind === "sell"
      ? allows("sell_prices.manage")
      : allows("rates.manage") && allows("supplier_costs.view");
}
