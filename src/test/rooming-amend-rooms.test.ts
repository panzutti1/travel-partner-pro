import { describe, expect, it } from "vitest";
import { contractedRooms } from "@/features/hotel-bookings/rooming-amend";
import type { BookingDetail } from "@/features/hotel-bookings/api";
import type { RoomingPlan } from "@/features/hotel-bookings/rooming";

describe("contractedRooms", () => {
  it("adds a room of a type the booking never had", () => {
    const v = { rooms: [] } as unknown as BookingDetail;
    const plan = { lines: [] } as unknown as RoomingPlan;
    const out = contractedRooms(v, plan, undefined, [
      { typeId: "t1", name: "علي", phone: "1", notes: "" },
    ]);
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ room_type_id: "t1", qty: 1, guest_names: ["علي"] });
  });
});
