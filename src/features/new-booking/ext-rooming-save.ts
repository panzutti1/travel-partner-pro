// Saving an outside hotel's «شيت التسكين»: the names go to the booked room lines through the rooming import
// (their ids come from the booking as it stands now, so it works right after a booking or an amendment).
import type { QueryClient } from "@tanstack/react-query";
import { detailQuery, importRoomingList } from "@/features/hotel-bookings/api";
import { extHasNames, extRoomingLines } from "./ext-rooming";
import type { ExternalHotelLine, HotelLine, Line } from "./model";

/** True when the names were saved. */
export async function saveExtNames(
  qc: QueryClient,
  id: string,
  l: Pick<ExternalHotelLine, "rooms" | "roomInfo">,
): Promise<boolean> {
  const d = await qc.fetchQuery({ ...detailQuery(id), staleTime: 0 });
  const ids = (d.ext_rooms ?? []).map((r) => r.room_type_id);
  if (ids.length < l.rooms.length) return false;
  await importRoomingList(id, extRoomingLines(l, ids));
  return true;
}

/**
 * After «احجز»: the names typed on the outside hotels' sheets. The bookings come back in the order of the
 * lines, so they are matched by order (only when the counts agree); a failure never undoes the booking.
 */
export async function saveCreatedExtNames(
  qc: QueryClient,
  lines: readonly (HotelLine | ExternalHotelLine | Line)[],
  made: readonly { id: string; type: string }[],
): Promise<{ saved: number; failed: boolean }> {
  const exts = lines.filter((l): l is ExternalHotelLine => l.type === "external_hotel");
  const bookings = made.filter((b) => b.type === "external_hotel");
  const withNames = exts.map((l, i) => ({ l, b: bookings[i] })).filter((x) => extHasNames(x.l));
  if (withNames.length === 0) return { saved: 0, failed: false };
  if (exts.length !== bookings.length) return { saved: 0, failed: true };
  let saved = 0;
  let failed = false;
  for (const { l, b } of withNames)
    try {
      if (b && (await saveExtNames(qc, b.id, l))) saved++;
      else failed = true;
    } catch {
      failed = true;
    }
  return { saved, failed };
}
