import { describe, expect, it } from "vitest";
import { collectState } from "@/features/payments/SupplierCollectStrip";

const plan = (o: Record<string, unknown>) => ({ currency: "EGP", total: 1000, ...o });

describe("collectState — الدفع عند المورد on every service", () => {
  it("offers it on any owing service, planning before sending", () => {
    expect(collectState({ stage: "awaiting", outstanding: 500 })).toEqual({
      kind: "none",
      canRecord: false,
    });
    expect(collectState({ stage: "confirmed", outstanding: 500 })).toEqual({
      kind: "none",
      canRecord: true,
    });
  });
  it("after check-in it can still be recorded", () => {
    expect(collectState({ stage: "checked_in", outstanding: 300 })).toEqual({
      kind: "none",
      canRecord: true,
    });
  });
  it("shows a planned amount", () => {
    expect(
      collectState({
        stage: "hotel_confirmation",
        outstanding: 800,
        payment_plan: plan({ hotel_amount: 600 }),
      }),
    ).toEqual({ kind: "planned", amount: 600, canRecord: true });
  });
  it("shows what was recorded even when nothing is owed any more", () => {
    expect(
      collectState({
        stage: "checked_in",
        outstanding: 0,
        payment_plan: plan({
          hotel_amount: 1500,
          hotel_recorded: { ref: "DP26-00001", amount: 1500, date: "2026-11-22" },
        }),
      }),
    ).toEqual({ kind: "recorded", amount: 1500, ref: "DP26-00001", date: "2026-11-22" });
  });
  it("hides on cancelled or settled bookings", () => {
    expect(collectState({ stage: "cancelled", outstanding: 500 }).kind).toBe("hidden");
    expect(collectState({ stage: "confirmed", outstanding: 0 }).kind).toBe("hidden");
  });
});

import { ourShare } from "@/features/payments/SupplierCollectStrip";
describe("ourShare — what is left for us (the supplier collects the rest)", () => {
  it("takes the planned part off what we collect", () => {
    expect(
      ourShare({
        stage: "confirmed",
        outstanding: 14000,
        payment_plan: { currency: "EGP", total: 14000, hotel_amount: 14000 },
      }),
    ).toEqual({ atSupplier: 14000, ours: 0 });
    expect(
      ourShare({
        stage: "confirmed",
        outstanding: 14000,
        payment_plan: { currency: "EGP", total: 14000, hotel_amount: 9000 },
      }),
    ).toEqual({ atSupplier: 9000, ours: 5000 });
  });
  it("nothing planned → all of it is ours", () => {
    expect(ourShare({ stage: "confirmed", outstanding: 800 })).toEqual({ atSupplier: 0, ours: 800 });
  });
});
