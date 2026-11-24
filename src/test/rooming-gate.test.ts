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

import { poolCoverage } from "@/features/hotel-bookings/rooming-gate";

describe("poolCoverage", () => {
  const m = [
    { id: "p1", day: "2026-11-24", due: 60, paid: 0, label: "فترة 1" },
    { id: "p2", day: "2026-11-25", due: 50, paid: 100, label: "فترة 2" },
    { id: "p3", day: "2026-11-26", due: 40, paid: 0, label: "فترة 3" },
  ];
  it("covers periods in date order from one pool of what was paid", () => {
    expect(poolCoverage(m, "p1")).toEqual({ shortfall: 0, rest: 50, later: ["فترة 2", "فترة 3"] });
    expect(poolCoverage(m, "p2").shortfall).toBe(10);
    expect(poolCoverage(m, "p3").shortfall).toBe(50);
  });
  it("a period is covered when the money before and on it is enough", () => {
    const full = m.map((x) => (x.id === "p2" ? { ...x, paid: 150 } : x));
    expect(poolCoverage(full, "p3")).toEqual({ shortfall: 0, rest: 0, later: [] });
  });
});
