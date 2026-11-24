import { describe, expect, it } from "vitest";
import { balanceCap } from "@/features/hotel-bookings/PaymentsPanel";
import {
  coverageSummary,
  splitText,
  type Coverage,
  type CoverageUnit,
} from "@/features/hotel-bookings/coverage";

const unit = (p: Partial<CoverageUnit>): CoverageUnit => ({
  room_type_id: "t",
  unit_idx: 0,
  name: "دبل",
  guest: "",
  sell: 0,
  required: 0,
  at_hotel: 0,
  covered_confirmed: 0,
  covered_pending: 0,
  covered_arrival: 0,
  short: 0,
  coverage: "confirmed",
  eligible: true,
  exception_id: null,
  ...p,
});

// R26-00771 / 00772 / 00773 after 10,000 cash + a 900 transfer (server test arrival_checkin_financial.sql)
const cov: Coverage = {
  reservation_id: "r772",
  group_id: "g",
  currency: "EGP",
  credit: false,
  short: 0,
  periods: [
    {
      reservation_id: "r771",
      ref: "R26-00771",
      stage: "confirmed",
      start: "2026-11-24",
      end: null,
      provider: "إيسترن الجلالة",
      due: 24000,
      at_hotel: 24000,
      ours: 0,
      units: [unit({ at_hotel: 24000 })],
    },
    {
      reservation_id: "r772",
      ref: "R26-00772",
      stage: "confirmed",
      start: "2026-11-26",
      end: null,
      provider: "إيسترن الجلالة",
      due: 13800,
      at_hotel: 12900,
      ours: 900,
      units: [unit({ required: 900, covered_confirmed: 900 })],
    },
    {
      reservation_id: "r773",
      ref: "R26-00773",
      stage: "confirmed",
      start: "2026-12-01",
      end: null,
      provider: "إيسترن الجلالة 2",
      due: 29100,
      at_hotel: 0,
      ours: 29100,
      units: [
        unit({
          required: 29100,
          covered_confirmed: 9100,
          covered_pending: 900,
          short: 19100,
          coverage: "uncovered",
          eligible: false,
        }),
      ],
    },
  ],
};

describe("coverageSummary", () => {
  it("a period paid at the hotel never blocks; later uncovered periods are listed", () => {
    expect(coverageSummary(cov, "r771")).toMatchObject({
      shortfall: 0,
      rest: 19100,
      later: ["إيسترن الجلالة 2"],
      atHotel: 24000,
      ours: 0,
    });
    expect(coverageSummary(cov, "r772").shortfall).toBe(0);
    expect(coverageSummary(cov, "r773")).toMatchObject({ shortfall: 19100, later: [] });
  });
  it("a GM exception counts as covered", () => {
    const ex: Coverage = {
      ...cov,
      periods: cov.periods.map((p) =>
        p.reservation_id === "r773"
          ? {
              ...p,
              units: p.units.map((u) => ({
                ...u,
                coverage: "gm_exception" as const,
                eligible: true,
              })),
            }
          : p,
      ),
    };
    expect(coverageSummary(ex, "r773").shortfall).toBe(0);
  });
});

describe("splitText", () => {
  it("names the hotel and splits the total", () => {
    const t = splitText(66900, 36900, "إيسترن الجلالة", "EGP");
    expect(t).toContain("إيسترن الجلالة");
    expect(t).toContain("مباشرة");
    expect(t).toMatch(/30[,٬]?000/);
  });
  it("is empty without a hotel part", () => {
    expect(splitText(1000, 0, "x", "EGP")).toBe("");
  });
});

describe("balanceCap", () => {
  it("never above our share left or the balance", () => {
    expect(balanceCap(13800, 12900, 5000)).toBe(900); // the hotel part is not ours to collect
    expect(balanceCap(29100, 0, 10000)).toBe(10000);
    expect(balanceCap(24000, 24000, 5000)).toBe(0);
  });
});
