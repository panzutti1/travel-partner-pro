import { describe, expect, it } from "vitest";
import type { PositionNow, PositionParties, PositionPoint } from "@/features/company-position/api";
import {
  netCustomer,
  netPosition,
  netSeries,
  netSupplier,
} from "@/features/company-position/netting";
import { netCustomers } from "@/features/company-position/model";
import { sum } from "@/features/company-position/model";

const now: PositionNow = {
  day: "2026-12-15",
  assets: {
    cash: 1000,
    custody: 0,
    customers: 500,
    customers_opening: 1_727_982,
    suppliers_held: 9_000,
  },
  liabilities: {
    customers_credit: 163_325,
    customers_prepaid: 300,
    suppliers_owed: 2_000,
    suppliers_opening: 0,
    salaries: 0,
    taxes: 0,
    custody: 0,
  },
  future_supplier_cost: 0,
  missing_cost_bookings: 0,
  suppliers_split: { insurance: 8_000, free: 600, advance: 400 },
};
const parties: PositionParties = {
  today: "2026-12-15",
  customers: [
    // بوتاجاسكو: opening 1,727,982 and free credit 163,325 → owes 1,564,657 only
    {
      id: "b",
      name: "بوتاجاسكو",
      debt: 1_727_982,
      credit: 163_325,
      prepaid: 0,
      net: 1_564_657,
      bk: 0,
      opening: 1_727_982,
      free: 163_325,
    },
    // owes 500 on a started booking, 300 prepaid on another → owes 200
    {
      id: "c",
      name: "عميل",
      debt: 500,
      credit: 300,
      prepaid: 300,
      net: 200,
      bk: 500,
      opening: 0,
      free: 0,
    },
  ],
  suppliers: [
    // free 600 + advance 400 at him, we owe him 2,000 → we owe 1,000; insurance 8,000 untouched
    {
      id: "s",
      name: "مورد",
      owed: 2_000,
      held: 9_000,
      insurance: 8_000,
      balance: 1_000,
      advance: 400,
      net: 7_000,
    },
  ],
};

describe("«المقاصة» on the overview", () => {
  it("takes the smaller side off both, opening / free credit first", () => {
    const b = netCustomer(parties.customers[0]!);
    expect(b).toMatchObject({
      offset: 163_325,
      opening: 1_564_657,
      free: 0,
      debt: 1_564_657,
      credit: 0,
      net: 1_564_657,
    });
    const c = netCustomer(parties.customers[1]!);
    expect(c).toMatchObject({ offset: 300, bk: 200, prepaid: 0, net: 200 });
    const s = netSupplier(parties.suppliers[0]!);
    expect(s).toMatchObject({
      offset: 1_000,
      balance: 0,
      advance: 0,
      owed: 1_000,
      insurance: 8_000,
      held: 8_000,
    });
  });

  it("keeps the net and moves the cards by the same amount", () => {
    const n = netPosition(now, parties);
    expect(n.offset).toEqual({ customers: 163_625, suppliers: 1_000, total: 164_625 });
    expect(sum(n.now.assets)).toBe(n.gross.assets - 164_625);
    expect(sum(n.now.liabilities)).toBe(n.gross.liabilities - 164_625);
    expect(sum(n.now.assets) - sum(n.now.liabilities)).toBeCloseTo(
      n.gross.assets - n.gross.liabilities,
      2,
    );
    expect(n.now.liabilities.customers_credit).toBe(0);
    expect(n.now.assets.suppliers_held).toBe(8_000);
    expect(n.now.suppliers_split).toEqual({ insurance: 8_000, free: 0, advance: 0 });
  });

  it("matches the «التفاصيل» sheets' one amount per party", () => {
    const n = netPosition(now, parties);
    const sheet = netCustomers(parties.customers);
    for (const r of sheet) {
      const x = n.parties.customers.find((c) => c.id === r.id)!;
      expect(x.debt).toBe(r.owes);
      expect(x.credit).toBe(r.holds);
    }
  });

  it("nets today's history point and keeps a gross history gross", () => {
    const n = netPosition(now, parties);
    const pts: PositionPoint[] = [
      {
        day: "2026-11-30",
        assets: 10,
        liabilities: 4,
        net: 6,
        cash: 1,
        offset: 2,
        gross_assets: 12,
        gross_liabilities: 6,
      },
      {
        day: "2026-12-15",
        assets: n.gross.assets,
        liabilities: n.gross.liabilities,
        net: 0,
        cash: 1,
        offset: null,
      },
    ];
    const h = netSeries(pts, "2026-12-15", n);
    expect(h.netted).toBe(true);
    expect(h.series[1]!.assets).toBe(sum(n.now.assets));
    expect(h.series[0]).toEqual(pts[0]);
    const old = netSeries(
      pts.map(({ offset: _o, ...p }) => p),
      "2026-12-15",
      n,
    );
    expect(old.netted).toBe(false);
    expect(old.series[1]!.assets).toBe(n.gross.assets);
  });
});
