// Every room type a hotel offers (owner 2026-11-19: the customer's sheet may say «single» while only doubles
// were booked — offer all the hotel's types, not only the booked ones). Contracted hotel = its catalog room
// types; outside hotel = the room types list (its rooms are typed by name).
import { useQuery } from "@tanstack/react-query";
import { roomTypesQuery } from "@/features/master-data/api";
import { catalogQuery, roomTypesOf } from "./api";
import { typeLabel } from "./rooming";

export type HotelType = {
  id: string;
  label: string;
  name: string;
  code: string;
  occupancy: number;
};

export function useHotelTypes(hotelId: string, outside: boolean) {
  const catalog = useQuery({ ...catalogQuery, enabled: !outside && Boolean(hotelId) });
  const master = useQuery({ ...roomTypesQuery, enabled: outside });
  const list: HotelType[] = outside
    ? (master.data ?? [])
        .filter((t) => t.is_active)
        .map((t) => ({
          id: t.id,
          label: t.name_ar,
          name: t.name_ar,
          code: "",
          occupancy: t.base_occupancy,
        }))
    : (() => {
        const h = catalog.data?.find((x) => x.id === hotelId);
        return h
          ? roomTypesOf(h).map((t) => ({
              id: t.id,
              label: typeLabel(t),
              name: t.name,
              code: t.code,
              occupancy: t.occupancy,
            }))
          : [];
      })();
  return {
    list,
    labels: list.map((t) => t.label),
    byLabel: (label: string) => list.find((t) => t.label === label),
  };
}
