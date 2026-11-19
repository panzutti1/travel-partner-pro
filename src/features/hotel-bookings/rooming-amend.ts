// The rooming sheet changing the booking itself (owner 2026-11-19): new dates for a whole period and rooms
// on another room type of the hotel become a hotel amendment (same rules as «عدّل الفندق»).
import { importRoomingList, type BookingDetail } from "./api";
import type { RoomingPlan, retypedRooms } from "./rooming";

export const REASON = "تغيير تواريخ من شيت التسكين";

/** The period's new dates as a hotel amendment (names / phones / notes of the sheet kept). */
export async function amendDates(
  v: BookingDetail,
  plan: RoomingPlan,
  ci: string,
  co: string,
  retyped?: NonNullable<ReturnType<typeof retypedRooms>>["rooms"],
  /** rooms of the sheet beyond the booked ones (contracted): added at today's price */
  added: readonly { typeId: string; name: string; phone: string; notes: string }[] = [],
) {
  const { amendHotel, amendExternalHotel } = await import("@/features/new-booking/api");
  const { lineFromDetail, amendExternalPayload } = await import("@/features/new-booking/amend");
  if (v.kind === "hotel") {
    const rooms = retyped?.length
      ? retyped
      : v.rooms.map((r) => {
          const l = plan.lines.find((x) => x.room_type_id === r.room_type_id);
          const qty = Math.max(r.qty, l?.names.length ?? 0);
          const pad = <T>(a: readonly T[] | undefined, e: T) =>
            Array.from({ length: qty }, (_, i) => a?.[i] ?? e);
          return {
            room_type_id: r.room_type_id,
            qty,
            guest_names: pad(l?.names ?? r.guest_names, ""),
            guest_phones: pad(l?.phones ?? r.guest_phones, ""),
            guest_notes: pad(l?.notes ?? r.guest_notes, ""),
            children: pad(l?.children ?? r.child_ages, [] as number[]),
          };
        });
    const all = rooms.map((r) => ({ ...r }));
    for (const a of added) {
      const r = all.find((x) => x.room_type_id === a.typeId);
      if (r) {
        r.qty += 1;
        r.guest_names = [...r.guest_names, a.name];
        r.guest_phones = [...r.guest_phones, a.phone];
        r.guest_notes = [...r.guest_notes, a.notes];
        r.children = [...r.children, []];
      } else
        all.push({
          room_type_id: a.typeId,
          qty: 1,
          guest_names: [a.name],
          guest_phones: [a.phone],
          guest_notes: [a.notes],
          children: [[]],
        });
    }
    await amendHotel(
      v.reservation_id,
      { check_in: ci, check_out: co, meal_plan: v.meal_plan, sell_total: null, rooms: all },
      [REASON, retyped?.length ? "نوع الغرف" : "", added.length ? "غرف زيادة" : ""]
        .filter(Boolean)
        .join(" / "),
    );
    return;
  }
  // outside hotel: names first (kept by the amendment), then the dates
  await importRoomingList(v.reservation_id, plan.lines);
  const line = lineFromDetail(v, [], {});
  if (line.type !== "external_hotel") return;
  await amendExternalHotel(
    v.reservation_id,
    amendExternalPayload({ ...line, checkIn: ci, checkOut: co }, false),
    REASON,
  );
}
