// Phase 1 financial corrections (audit 2026-11-22): supplier money kept apart, no truncated totals.
import { describe, expect, it } from "vitest";
import { owedToUsParts, PENALTY_STATE } from "@/features/suppliers/model";

describe("«مستحق دفع لينا» split into its three meanings (B3)", () => {
  it("keeps the free balance, the overpaid and his customer debt apart — never the insurance", () => {
    expect(
      owedToUsParts({
        insurance: [{ currency: "EGP", balance: 7000, overpaid: 200 }],
        pools: [{ currency: "EGP", balance: 5000, insurance: 2000 }],
        balances: {
          customer: [
            // Rose Travel: owes 251,950 on bookings and has 120,000 with us → 131,950 after his balance
            {
              currency: "EGP",
              charged: 478150,
              received: 346200,
              remaining: 251950,
              net_balance: 131950,
            },
          ],
          supplier: [],
        },
      }),
    ).toEqual({ balance: { EGP: 5000 }, overpaid: { EGP: 200 }, asCustomer: { EGP: 131950 } });
  });
  it("drops zeros and a customer who owes nothing after his balance", () => {
    expect(
      owedToUsParts({
        insurance: [{ currency: "USD", balance: 0, overpaid: 0 }],
        pools: [],
        balances: {
          customer: [
            { currency: "EGP", charged: 0, received: 0, remaining: 100, net_balance: -50 },
          ],
          supplier: [],
        },
      }),
    ).toEqual({ balance: {}, overpaid: {}, asCustomer: {} });
  });
  it("names every cancellation-fee state", () => {
    for (const k of ["approved", "adjusted", "waived", "pending", "legacy"])
      expect(PENALTY_STATE[k]).toBeTruthy();
  });
});
