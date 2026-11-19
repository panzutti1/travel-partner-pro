import { describe, expect, it } from "vitest";
import { SAMPLE_BOOKING } from "@/features/documents/sample";
import { confirmedPayments, docTotals } from "@/features/documents/model";
import { totals } from "@/features/statements/model";

describe("a transfer counts only once finance confirms it", () => {
  const pay = SAMPLE_BOOKING.payments[0]!;
  const b = {
    ...SAMPLE_BOOKING,
    paid: Number(SAMPLE_BOOKING.paid) + 5000,
    payments: [
      ...SAMPLE_BOOKING.payments,
      { ...pay, ref: "RC-P", amount: 5000, check: "pending" as const },
    ],
  };

  it("documents leave a pending transfer out of «paid» and the payments list", () => {
    expect(docTotals(b).paid).toBe(docTotals(SAMPLE_BOOKING).paid);
    expect(confirmedPayments(b).map((p) => p.ref)).toEqual(["RC26-00040"]);
  });

  it("the customer statement doesn't count it", () => {
    const t = totals({
      side: "customer",
      bookings: [{ amount: 10000, paid: 2000, lines: [] }],
      moves: [
        { direction: "in", amount: 2000, check: "confirmed" },
        { direction: "in", amount: 5000, check: "pending" },
      ],
    } as never);
    expect(t.moneyIn).toBe(2000);
    expect(t.pending).toBe(5000);
    expect(t.balance).toBe(8000);
  });
});
