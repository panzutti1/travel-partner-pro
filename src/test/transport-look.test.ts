import { describe, expect, it } from "vitest";
import { departures, sortCompanies, toggleFav } from "@/features/new-booking/transport-look";

const stop = (time: string) => ({ side: "go" as const, place: "x", time });
const list = [
  { party_id: "gouna", stops: [stop("08:00"), stop("08:30"), stop("09:00")] },
  { party_id: "blue", stops: [stop("06:45"), stop("06:00")] },
  { party_id: "iota", stops: [] },
  { party_id: "go", stops: [stop("07:00"), stop("07:30"), stop("08:00"), stop("08:30")] },
];
const ids = (l: { party_id: string }[]) => l.map((c) => c.party_id);

describe("transport cards (owner's look 2026-11-25)", () => {
  it("lists departure times earliest first", () => {
    expect(departures([stop("06:45"), stop("6:00"), stop("")])).toEqual(["6:00", "06:45"]);
  });
  it("«الكل» keeps the order, «المفضلة» only the starred", () => {
    expect(ids(sortCompanies(list, "all", [], (c) => c.stops))).toEqual(["gouna", "blue", "iota", "go"]);
    expect(ids(sortCompanies(list, "fav", ["go"], (c) => c.stops))).toEqual(["go"]);
  });
  it("«الأقل توقفاً» fewest pickup points first, none last; «الأسرع» earliest departure first", () => {
    expect(ids(sortCompanies(list, "stops", [], (c) => c.stops))).toEqual(["blue", "gouna", "go", "iota"]);
    expect(ids(sortCompanies(list, "fast", [], (c) => c.stops))).toEqual(["blue", "go", "gouna", "iota"]);
  });
  it("stars and unstars a company", () => {
    expect(toggleFav([], "blue")).toEqual(["blue"]);
    expect(toggleFav(["blue", "go"], "blue")).toEqual(["go"]);
  });
});

import { SERVICE_FIELDS } from "@/features/hotel-bookings/model";
import { KIND_SHORT, KIND_TITLE } from "@/features/vouchers/model";
import { DRIVER_KEYS } from "@/features/new-booking/TransportBooking";

describe("transport reads as transport, with its driver (owner 2026-11-25)", () => {
  it("the voucher is called «نقل», never a hotel", () => {
    expect(KIND_TITLE.transport.ar).toBe("فاوتشر نقل");
    expect(KIND_SHORT.transport).toBe("نقل");
  });
  it("driver and vehicle are booking details shown with the service", () => {
    const keys = SERVICE_FIELDS.transport.map((f) => f.key);
    for (const k of DRIVER_KEYS) expect(keys).toContain(k);
  });
});
