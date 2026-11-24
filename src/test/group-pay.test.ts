import { describe, expect, it } from "vitest";
import { splitPayment } from "@/features/hotel-bookings/group-pay";

describe("splitPayment", () => {
  const m = [
    { id: "a", ours: 1000 },
    { id: "b", ours: 500 },
    { id: "c", ours: 0 },
    { id: "d", ours: 700 },
  ];
  it("covers the first service before the next ones", () => {
    expect(splitPayment(600, m)).toEqual([{ id: "a", amount: 600 }]);
  });
  it("spreads the rest in order and skips what owes nothing", () => {
    expect(splitPayment(2000, m)).toEqual([
      { id: "a", amount: 1000 },
      { id: "b", amount: 500 },
      { id: "d", amount: 500 },
    ]);
  });
  it("never takes more than is owed", () => {
    expect(splitPayment(9999, m).reduce((a, x) => a + x.amount, 0)).toBe(2200);
  });
});
