import { describe, expect, it } from "vitest";
import { kindLabel, openingProblem, openingTotals, readOpenings } from "@/features/openings/model";
import { ledgerLines } from "@/features/statements/paper";

const d = readOpenings({
  can_add: true,
  items: [
    { id: "1", side: "customer", kind: "due", currency: "EGP", amount: "5000", date: "2026-10-01" },
    { id: "2", side: "customer", kind: "due", currency: "EGP", amount: 1500, date: "2026-10-02" },
    { id: "3", side: "customer", kind: "credit", currency: "USD", amount: 200, date: "2026-10-01", used: 50 },
    { id: "4", side: "customer", kind: "credit", currency: "EGP", amount: 900, date: "2026-10-01", cancelled_at: "2026-11-28T10:00:00Z" },
    { id: "5", side: "supplier", kind: "insurance", currency: "EGP", amount: 800, date: "2026-10-01" },
  ],
});

describe("opening balances («رصيد افتتاحي»)", () => {
  it("sums active ones per kind and currency, cancelled left out", () => {
    expect(openingTotals(d, "customer")).toEqual([
      { kind: "due", currency: "EGP", amount: 6500 },
      { kind: "credit", currency: "USD", amount: 200 },
    ]);
    expect(openingTotals(d, "supplier")).toEqual([{ kind: "insurance", currency: "EGP", amount: 800 }]);
    expect(d.items[2]?.used).toBe(50);
    expect(d.items[0]?.used).toBeNull();
  });

  it("words each kind on its side", () => {
    expect(kindLabel("customer", "due")).toBe("عليه لينا");
    expect(kindLabel("supplier", "due")).toBe("علينا له");
    expect(kindLabel("supplier", "credit")).toBe("لينا رصيد عنده");
  });

  it("needs an amount and a date not after today", () => {
    expect(openingProblem({ amount: null, date: "2026-10-01", today: "2026-11-28" })).toBe("اكتب المبلغ");
    expect(openingProblem({ amount: 10, date: "2026-12-01", today: "2026-11-28" })).toMatch(/بعد النهارده/);
    expect(openingProblem({ amount: 10, date: "2026-10-01", today: "2026-11-28" })).toBeNull();
  });

  it("an opening due on the statement is a charge called «رصيد افتتاحي»", () => {
    const [l] = ledgerLines(
      [
        {
          entry_type: "opening_due",
          entry_date: "2026-10-01",
          ref: "رصيد افتتاحي",
          description: "رصيد افتتاحي — رصيد قديم",
          charge: 5000,
          payment: 0,
          balance: 5000,
        } as never,
      ],
      "customer",
    );
    expect(l).toMatchObject({ text: "رصيد افتتاحي — رصيد قديم", debit: 5000, openingDue: true, booking: false });
  });
});
