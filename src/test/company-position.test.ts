import { describe, expect, it } from "vitest";
import {
  cashForecastCurve,
  changePct,
  cumulativeProfit,
  filterParties,
  lineChange,
  partyStatus,
  splitParties,
  periodCompare,
  sum,
  withMovingAverage,
} from "@/features/company-position/model";

const pt = (day: string, assets: number, liabilities: number) => ({
  day,
  assets,
  liabilities,
  net: assets - liabilities,
  cash: 0,
});

describe("company position model", () => {
  it("sums a breakdown and computes the change in percent", () => {
    expect(sum({ a: 100.5, b: 200, c: 0 })).toBe(300.5);
    expect(changePct(200, 250)).toBe(25);
    expect(changePct(200, 150)).toBe(-25);
    expect(changePct(0, 50)).toBeNull();
  });
  it("line change runs from the first to the last day", () => {
    const s = [
      pt("2026-12-01", 1000, 400),
      pt("2026-12-02", 1100, 400),
      pt("2026-12-03", 1200, 500),
    ];
    expect(lineChange(s, "assets")).toMatchObject({ first: 1000, last: 1200, delta: 200, pct: 20 });
    expect(lineChange(s, "net")).toMatchObject({ first: 600, last: 700, delta: 100 });
  });
  it("cumulative profit and bookings", () => {
    const c = cumulativeProfit([
      { day: "d1", profit: 100, bookings: 1 },
      { day: "d2", profit: -30, bookings: 2 },
    ]);
    expect(c.map((x) => x.cumProfit)).toEqual([100, 70]);
    expect(c.map((x) => x.cumBookings)).toEqual([1, 3]);
  });
  it("moving average and period comparison", () => {
    const days = Array.from({ length: 14 }, (_, i) => ({
      day: `d${i}`,
      profit: i < 7 ? 10 : 20,
      bookings: 0,
    }));
    expect(withMovingAverage(days)[13]!.avg).toBe(20);
    expect(periodCompare(days, 7)).toMatchObject({ last: 140, prev: 70, pct: 100, hasPrev: true });
    expect(periodCompare(days.slice(0, 5), 7).hasPrev).toBe(false);
  });
  it("cash forecast: bookings only, collections in, supplier payments out, EGP", () => {
    const f = {
      today: "2026-12-11",
      horizon: "2027-03-05",
      opening: { EGP: 1000, USD: 5 },
      beyond: {},
      items: [
        {
          date: "2026-12-12",
          kind: "customer",
          amount: 500,
          currency: "EGP",
          ref: "",
          label: "",
          late: false,
          promised: false,
          id: "1",
        },
        {
          date: "2026-12-13",
          kind: "supplier",
          amount: -1800,
          currency: "EGP",
          ref: "",
          label: "",
          late: false,
          promised: false,
          id: "2",
        },
        {
          date: "2026-12-13",
          kind: "expense",
          amount: -999,
          currency: "EGP",
          ref: "",
          label: "",
          late: false,
          promised: false,
          id: "3",
        },
        {
          date: "2026-12-14",
          kind: "customer",
          amount: 70,
          currency: "USD",
          ref: "",
          label: "",
          late: false,
          promised: false,
          id: "4",
        },
      ],
    } as never;
    const r = cashForecastCurve(f);
    expect(r.curve.map((x) => x.balance)).toEqual([1000, 1500, -300]);
    expect(r.totalIn).toBe(500);
    expect(r.totalOut).toBe(1800);
    expect(r.end).toBe(-300);
    expect(r.lowest.day).toBe("2026-12-13");
  });
});

describe("company position parties table", () => {
  const rows = [
    { name: "أحمد إبراهيم", net: 100 },
    { name: "مؤسسة الأمل", net: -50 },
    { name: "شركة الهدى", net: 0 },
  ];
  it("classifies by the sign of the net", () => {
    expect(partyStatus(100)).toBe("pos");
    expect(partyStatus(-0.01)).toBe("neg");
    expect(partyStatus(0.001)).toBe("zero");
  });
  it("searches by name ignoring hamza / ta-marbuta and filters by status", () => {
    expect(filterParties(rows, "احمد", "all").map((r) => r.name)).toEqual(["أحمد إبراهيم"]);
    expect(filterParties(rows, "الهدي", "all")).toHaveLength(1);
    expect(filterParties(rows, "", "neg").map((r) => r.name)).toEqual(["مؤسسة الأمل"]);
    expect(filterParties(rows, "xyz", "all")).toHaveLength(0);
  });
});

describe("company position sections", () => {
  const c = (id: string, debt: number, credit = 0) => ({
    id,
    name: id,
    debt,
    credit,
    prepaid: 0,
    net: debt - credit,
  });
  const s = (id: string, owed: number, held = 0, insurance = 0) => ({
    id,
    name: id,
    owed,
    held,
    insurance,
    balance: Math.max(held - insurance, 0),
    net: held - owed,
  });
  it("puts a party in customers only, suppliers only or both by what it really has", () => {
    const r = splitParties([c("a", 100), c("both", 50, 10)], [s("b", 20), s("both", 5, 40, 30)]);
    expect(r.customersOnly.map((x) => x.id)).toEqual(["a"]);
    expect(r.suppliersOnly.map((x) => x.id)).toEqual(["b"]);
    expect(r.both).toHaveLength(1);
    // net like the «الكل» page: debt − credit + our balance − owed (insurance not netted) = 50 − 10 + 10 − 5
    expect(r.both[0]!.net).toBe(45);
  });
});
