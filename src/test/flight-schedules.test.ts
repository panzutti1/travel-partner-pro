import { describe, expect, it } from "vitest";
import { fliesOn, isoDay, routeFlights } from "@/features/new-booking/model";
import type { SupplierService } from "@/features/hotel-bookings/api";

const svc: SupplierService = {
  kind: "flight",
  title: "",
  countries: [],
  route_from: "القاهرة",
  route_to: "جدة",
  notes: "",
  is_active: true,
  schedules: [
    {
      side: "go",
      airline: "مصر للطيران",
      flight_no: "MS 643",
      time: "07:30",
      arrival_time: "10:00",
      days: [6, 2],
    },
    {
      side: "back",
      airline: "مصر للطيران",
      flight_no: "MS 644",
      time: "12:00",
      arrival_time: "14:30",
      days: [],
    },
  ],
};

describe("flight schedules on the supplier", () => {
  it("matches the typed airports, either direction", () => {
    expect(routeFlights([svc], "القاهرة (CAI)", "جدة (JED)").go[0]!.flight_no).toBe("MS 643");
    const back = routeFlights([svc], "جدة (JED)", "القاهرة (CAI)");
    expect(back.go[0]!.flight_no).toBe("MS 644");
    expect(back.back[0]!.flight_no).toBe("MS 643");
    expect(routeFlights([svc], "دبي", "جدة").go).toEqual([]);
  });
  it("knows the days it flies", () => {
    expect(isoDay("2026-11-07")).toBe(6); // Saturday
    expect(fliesOn(svc.schedules![0]!, "2026-11-07")).toBe(true);
    expect(fliesOn(svc.schedules![0]!, "2026-11-08")).toBe(false);
    expect(fliesOn(svc.schedules![1]!, "2026-11-08")).toBe(true);
    expect(fliesOn(svc.schedules![0]!, "")).toBe(true);
  });
});
