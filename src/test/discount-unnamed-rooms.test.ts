import { describe, expect, it } from "vitest";
import { emptyAddons, firstProblem, newPax, type HotelLine } from "@/features/new-booking/model";

// A booked hotel whose rooms carry no names comes back with one empty traveller; giving the customer a
// discount (or any change) must not stop on «سكّن فرد بالغ في غرفة» (owner 2026-11-25).
const customer = { mode: "existing", id: "c", name: "شركة", phone: "" } as never;
const line = (assign: Record<number, string>) =>
  ({
    key: 1,
    type: "hotel",
    hotelId: "h",
    checkIn: "2026-12-01",
    checkOut: "2026-12-03",
    rooms: [{ typeId: "t", qty: 1 }],
    quoted: { ready: true, total: 5000 },
    assign,
    roomMode: "each",
    roomInfo: {},
    addons: { ...emptyAddons(), customerDiscount: "500" },
    sold: "",
  }) as unknown as HotelLine;

describe("a customer discount on a hotel whose rooms have no names", () => {
  it("doesn't ask to place an adult in a room", () => {
    expect(firstProblem(customer, [newPax()], [line({})]) ?? "").not.toContain("سكّن فرد بالغ");
  });
  it("still asks when a named adult sits in no room", () => {
    const p = newPax({ name: "أحمد علي" });
    expect(firstProblem(customer, [p], [line({})])).toBe("سكّن فرد بالغ في غرفة");
  });
});
