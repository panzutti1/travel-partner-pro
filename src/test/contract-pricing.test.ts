import { describe, it, expect } from "vitest";
import { contractPrice } from "../features/corporate/contractPricing";
import type { Rate } from "../../supabase/functions/_shared/pickalbatros";

const rate: Rate = {
  hotel: "White Beach", room: "STD PV", page: 2, from: "2026-12-21", to: "2026-12-24",
  amount: 11500, currency: "EGP", commission: 15, meal: "Hard All-Inclusive",
  unit: "DBL_OR_UNIT", status: "explicit", source: "11500.00 EGP",
};

describe("Pickalbatros contract price", () => {
  it("sells at the sheet price and deducts the commission once from cost", () => {
    expect(contractPrice(rate, [])).toEqual({ profit: 1725, cost: 9775, internal: 11500, corporate: 11500 });
    expect(contractPrice({ ...rate, amount: 19000 }, []))
      .toEqual({ profit: 2850, cost: 16150, internal: 19000, corporate: 19000 });
  });

  it("distinguishes a zero commission from an unknown commission", () => {
    expect(contractPrice({ ...rate, commission: 0 }, [])?.cost).toBe(11500);
    expect(contractPrice({ ...rate, commission: null }, [])).toBeNull();
    expect(contractPrice({ ...rate, commission: 101 }, [])).toBeNull();
  });

  it("blocks only the affected room when a commission is ambiguous", () => {
    const rules = [{ page: 2, text: "Exception", hotel: rate.hotel, room: rate.room,
      status: "review" as const, kind: "commission" as const }];
    expect(contractPrice(rate, rules)).toBeNull();
    expect(contractPrice({ ...rate, room: "STD SV" }, rules)?.cost).toBe(9775);
  });

  it("keeps the final price balanced to the nearest piastre", () => {
    expect(contractPrice({ ...rate, amount: 100.05 }, []))
      .toEqual({ profit: 15.01, cost: 85.04, internal: 100.05, corporate: 100.05 });
  });
});
