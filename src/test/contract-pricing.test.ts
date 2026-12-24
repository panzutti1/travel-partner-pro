import { describe, it, expect } from "vitest";
import { simulateRate } from "../features/corporate/contractPricing";
import type { Rate } from "../../supabase/functions/_shared/pickalbatros";

const rate: Rate = {
  hotel: "White Beach", room: "STD PV", page: 2, from: "2026-12-21", to: "2026-12-24",
  amount: 11500, currency: "EGP", commission: 15, meal: "Hard All-Inclusive",
  unit: "DBL_OR_UNIT", status: "explicit", source: "11500.00 EGP",
};

describe("contract pricing preview", () => {
  it("does not assume the cost basis or the channel markup", () => {
    expect(simulateRate(rate, { cost: "", internal: "10", corporate: "" }, []).cost).toBeNull();
    expect(simulateRate(rate, { cost: "gross", internal: "0", corporate: "" }, []))
      .toEqual({ cost: 11500, internal: 11500, corporate: null, review: false });
  });

  it("deducts supplier commission once and separates the two channels", () => {
    expect(simulateRate(rate, { cost: "net", internal: "10", corporate: "5" }, []))
      .toEqual({ cost: 9775, internal: 10752.5, corporate: 10263.75, review: false });
  });

  it("blocks an ambiguous commission only within the affected scope", () => {
    const rules = [{ page: 2, text: "Exception", hotel: rate.hotel, room: rate.room,
      status: "review" as const, kind: "commission" as const }];
    const pricing = { cost: "net" as const, internal: "10", corporate: "5" };
    expect(simulateRate(rate, pricing, rules).cost).toBeNull();
    expect(simulateRate({ ...rate, room: "STD SV" }, pricing, rules).cost).toBe(9775);
    expect(simulateRate({ ...rate, commission: null }, pricing, []).review).toBe(true);
  });
});
