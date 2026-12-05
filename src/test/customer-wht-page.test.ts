import { describe, expect, it } from "vitest";
import { periodRowOk, type CustWhtPeriodRow } from "@/features/wht/customer";

const row = (p: Partial<CustWhtPeriodRow>): CustWhtPeriodRow => ({
  reservation_id: "r",
  ref: "R26-1",
  start: "2026-12-05",
  due: 10800,
  paid: 3400,
  owed: 7400,
  withheld_gross: 0,
  gross: 10800,
  quote: { "1": 94.73, "3": 284.21, "5": 473.68 },
  ...p,
});

describe("«خصم على فترة» for a customer", () => {
  it("a booking still owing at least the tax can be withheld on", () => {
    expect(periodRowOk(row({}), 3)).toBe(true);
  });
  it("already withheld (no tax left) is skipped", () => {
    expect(periodRowOk(row({ quote: { "1": 0, "3": 0, "5": 0 } }), 3)).toBe(false);
  });
  it("paid almost in full (owes less than the tax) is skipped", () => {
    expect(periodRowOk(row({ owed: 200 }), 3)).toBe(false);
    expect(periodRowOk(row({ owed: 200 }), 1)).toBe(true);
  });
});
