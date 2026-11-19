import { describe, expect, it } from "vitest";
import { discountTotals, maxDiscount, netProfit, readDiscounts } from "@/features/discounts/model";

const d = readDiscounts({
  can_add: true,
  items: [
    { id: "1", side: "customer", currency: "EGP", amount: "1000", reason: "عميل مميز", items: [] },
    { id: "2", side: "customer", currency: "EGP", amount: 500, reason: "x", items: [] },
    { id: "3", side: "supplier", currency: "USD", amount: 20, reason: "y", items: [] },
  ],
  owed: [{ side: "customer", currency: "EGP", owed: "469000" }],
});

describe("GM discounts on a whole account", () => {
  it("adds them up per side and currency", () => {
    expect(discountTotals(d, "customer")).toEqual({ EGP: 1500 });
    expect(discountTotals(d, "supplier")).toEqual({ USD: 20 });
  });

  it("net profit: a customer's discount lowers it, a supplier's raises it", () => {
    expect(netProfit([{ currency: "EGP", profit: 10000 }], d, "customer")).toEqual([
      { currency: "EGP", v: 8500 },
    ]);
    expect(netProfit([{ currency: "EGP", profit: 300 }], d, "supplier")).toEqual([
      { currency: "EGP", v: 300 },
      { currency: "USD", v: 20 },
    ]);
  });

  it("can't go above what is owed", () => {
    expect(maxDiscount(d, "customer", "EGP")).toBe(469000);
    expect(maxDiscount(d, "supplier", "EGP")).toBe(0);
  });
});
