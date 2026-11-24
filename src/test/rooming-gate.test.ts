import { describe, expect, it } from "vitest";
import { checkInGate } from "@/features/hotel-bookings/rooming-gate";

const base = { outstanding: 1000, mode: "cash" as const, creditOk: false, hotelAmount: 0, collected: "" };

describe("checkInGate", () => {
  it("lets a fully paid booking through", () => {
    expect(checkInGate({ ...base, outstanding: 0 })).toEqual({ ok: true, via: "paid" });
  });
  it("blocks a cash customer who still owes", () => {
    const g = checkInGate(base);
    expect(g.ok).toBe(false);
    expect(g.ok === false && g.reason).toContain("حصّل الأول");
  });
  it("lets a credit customer through when inside the limit or approved", () => {
    expect(checkInGate({ ...base, mode: "credit", creditOk: true })).toEqual({ ok: true, via: "credit" });
    expect(checkInGate({ ...base, mode: "credit" }).ok).toBe(false);
  });
  it("lets it through when the whole rest is paid at the hotel, not a part of it", () => {
    expect(checkInGate({ ...base, collected: "1000" })).toEqual({ ok: true, via: "hotel" });
    expect(checkInGate({ ...base, collected: "400" }).ok).toBe(false);
    expect(checkInGate({ ...base, hotelAmount: 600, collected: "400" })).toEqual({ ok: true, via: "hotel" });
  });
});
