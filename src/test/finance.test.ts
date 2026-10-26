import { describe, expect, it } from "vitest";
import { allocationPlanError, parseAmount, sumMoney } from "@/features/finance/model";

describe("finance money helpers", () => {
  it("accepts only positive amounts with at most two decimals (no silent rounding)", () => {
    expect(parseAmount("17721.25")).toBe(17721.25);
    expect(parseAmount("1,000")).toBe(1000);
    expect(parseAmount("100.005")).toBeNull();
    expect(parseAmount("0")).toBeNull();
    expect(parseAmount("-5")).toBeNull();
    expect(parseAmount("abc")).toBeNull();
  });

  it("adds money in cents without floating point drift", () => {
    expect(sumMoney([0.1, 0.2])).toBe(0.3);
    expect(sumMoney(["20000", "17721.25", null, ""])).toBe(37721.25);
  });

  it("rejects an allocation plan larger than the document or the booking", () => {
    expect(allocationPlanError(20000, [{ amount: "17721.25", max: 37721.25 }])).toBe("");
    expect(
      allocationPlanError(100, [
        { amount: "60", max: 1000 },
        { amount: "50", max: 1000 },
      ]),
    ).toBe("مجموع التخصيص أكبر من مبلغ السند");
    expect(allocationPlanError(5000, [{ amount: "4627.51", max: 4627.5 }])).toBe(
      "مبلغ التخصيص أكبر من المتبقي على الحجز",
    );
    expect(allocationPlanError(5000, [{ amount: "1.001", max: 100 }])).not.toBe("");
  });
});
