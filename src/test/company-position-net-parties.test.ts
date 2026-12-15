import { describe, expect, it } from "vitest";
import { netBoth, netCustomers, netSuppliers } from "@/features/company-position/model";

describe("«التفاصيل» after netting", () => {
  it("customers: one amount, zero parties dropped, net kept", () => {
    const rows = netCustomers([
      { id: "a", name: "بوتاجاسكو", debt: 1727982, credit: 163325, prepaid: 0, net: 1564657 },
      { id: "b", name: "دائن", debt: 100, credit: 400, prepaid: 300, net: -300 },
      { id: "c", name: "صفر", debt: 50, credit: 50, prepaid: 0, net: 0 },
    ]);
    expect(rows.map((r) => [r.id, r.owes, r.holds])).toEqual([
      ["a", 1564657, 0],
      ["b", 0, 300],
    ]);
  });

  it("suppliers: balance nets against owed, insurance apart", () => {
    const [r] = netSuppliers([
      {
        id: "s",
        name: "رواية",
        owed: 54,
        held: 7583560,
        insurance: 7583560,
        balance: 0,
        net: 7583506,
      },
      { id: "z", name: "صفر", owed: 0, held: 0, insurance: 0, balance: 0, net: 0 },
    ]);
    expect(rows(r)).toEqual([54, 0, 7583560]);
    function rows(x: typeof r) {
      return [x!.owe, x!.left, x!.insurance];
    }
    const [m] = netSuppliers([
      { id: "m", name: "مقاصة", owed: 30, held: 100, insurance: 0, balance: 100, net: 70 },
    ]);
    expect([m!.owe, m!.left]).toEqual([0, 70]);
  });

  it("customer-suppliers: equal both ways = zero = hidden", () => {
    expect(
      netBoth([
        {
          id: "x",
          name: "بانتو",
          debt: 4850,
          credit: 0,
          owed: 4850,
          balance: 0,
          insurance: 0,
          net: 0,
        },
        {
          id: "y",
          name: "GBS",
          debt: 0,
          credit: 0,
          owed: 117770,
          balance: 0,
          insurance: 0,
          net: -117770,
        },
      ]).map((r) => [r.id, r.ours, r.theirs]),
    ).toEqual([["y", 0, 117770]]);
  });
});
