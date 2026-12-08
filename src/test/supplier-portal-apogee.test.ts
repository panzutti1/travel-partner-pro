import { describe, expect, it } from "vitest";
import { activityBars, axisDays, splitMoney } from "@/features/supplier-portal/apogee-model";

// The portal's first screen only lays out the snapshot's own amounts (owner's «Apogee» prompt, 2026-12-08).
describe("supplier portal first screen", () => {
  it("the balance with its cents apart, the minus kept", () => {
    expect(splitMoney(-750)).toEqual(["−750", ".00"]);
    expect(splitMoney(7607836.5)).toEqual(["7,607,836", ".50"]);
    expect(splitMoney(0)).toEqual(["0", ".00"]);
  });
  it("bars: booking cost by check-in + payments by date, empty slices low and dim", () => {
    const bars = activityBars(
      {
        currency: "EGP",
        period: { from: "2026-12-01", to: "2026-12-08" },
        register: [
          { checkIn: "2026-12-01", total: 100 },
          { checkIn: "2026-12-07", total: 100 },
        ] as never,
        payments: [{ date: "2026-12-07", amount: 900 }] as never,
      },
      8,
    );
    expect(bars).toHaveLength(8);
    expect(bars[0]!.empty).toBe(false);
    expect(bars[6]!.pct).toBe(100);
    expect(bars[6]!.title).toBe("EGP 1,000.00");
    expect(bars[3]).toEqual({ pct: 4, empty: true, title: "" });
  });
  it("five dates across the period", () => {
    expect(axisDays("2026-12-01", "2026-12-09", 5)).toEqual([
      "01/12",
      "03/12",
      "05/12",
      "07/12",
      "09/12",
    ]);
  });
});
