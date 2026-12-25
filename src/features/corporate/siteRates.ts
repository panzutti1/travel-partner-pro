import { livePeriods, type SiteCatalog, type SiteHotel } from "./model";
import { orderHotels } from "./hotelOrderUtils";

export type OrderedCatalog = SiteCatalog & {
  hotels: (SiteHotel & { destination_rank?: number | null })[];
  order_revisions?: Record<string, number>;
};

export function filteredRates(cat: OrderedCatalog, q: { d: string; h: string }) {
  return orderHotels(cat.hotels, q.d)
    .filter((hotel) => !q.h || hotel.slug === q.h)
    .map((h) => ({ h, periods: livePeriods(h.periods, cat.today) }));
}
