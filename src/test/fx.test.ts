import { describe, expect, it } from "vitest";
import {
  exchangeRate,
  historyTable,
  lastMonthEnd,
  rateChange,
  revalTotals,
  toAccount,
  toBooking,
  type RevalRow,
} from "@/features/fx/model";
import { ALL_CUR, entryAmount, entryInView } from "@/features/ledger/model";
import { emptyPay, paySummary, payProblem, type LinePay } from "@/features/new-booking/payment";

describe("exchange rates", () => {
  it("converts both ways and rounds to cents", () => {
    expect(toBooking(5000, 55.4154)).toBe(90.23);
    expect(toAccount(90.23, 55.4154)).toBe(5000.13);
  });
  it("shows the change against the previous rate", () => {
    expect(rateChange(55, 50)).toBe(10);
    expect(rateChange(null, 50)).toBeNull();
  });
  it("lays the history out one day per row, newest first", () => {
    const t = historyTable(
      [
        { currency: "USD", date: "2026-11-02", rate: 50, source: "auto" },
        { currency: "USD", date: "2026-11-03", rate: 51, source: "manual" },
        { currency: "SAR", date: "2026-11-03", rate: 13.6, source: "auto" },
      ],
      ["USD", "SAR"],
    );
    expect(t.map((r) => r.date)).toEqual(["2026-11-03", "2026-11-02"]);
    expect(t[0]!.cells[0]).toEqual({ rate: 51, source: "manual" });
    expect(t[1]!.cells[1]).toBeNull();
  });
  it("revaluation: gains and losses net out", () => {
    const row = (diff: number) => ({ diff }) as RevalRow;
    expect(revalTotals([row(40), row(-60)])).toEqual({ net: -20, gain: 40, loss: 60 });
  });
  it("the usual revaluation date is the end of last month", () => {
    expect(lastMonthEnd("2026-11-03")).toBe("2026-10-31");
    expect(lastMonthEnd("2026-03-15")).toBe("2026-02-28");
    expect(lastMonthEnd("2026-01-01")).toBe("2025-12-31");
  });
  it("an exchange shows the rate it got and its gap to the day's rate", () => {
    expect(exchangeRate(1000, 20, 0.02)).toEqual({ rate: 0.02, gap: 0 });
    expect(exchangeRate(100, 5400, 55)).toEqual({ rate: 54, gap: -1.82 });
    expect(exchangeRate(0, 10, 1)).toEqual({ rate: null, gap: null });
  });
});

describe("books in pounds", () => {
  const e = {
    total: 1500,
    lines: [
      { currency: "EGP", debit: 1500 },
      { currency: "USD", debit: 30 },
      { currency: "EGP", debit: 10, fx_currency: "USD" },
    ],
  };
  it("«ALL» uses the pound total, one currency its own debits (revaluation lines left out)", () => {
    expect(entryAmount(e, ALL_CUR)).toBe(1500);
    expect(entryAmount(e, "USD")).toBe(30);
    expect(entryAmount(e, "EGP")).toBe(1500);
  });
  it("a revaluation-only entry shows only in «ALL»", () => {
    const reval = { lines: [{ currency: "EGP", fx_currency: "USD" }] };
    expect(entryInView(reval, ALL_CUR)).toBe(true);
    expect(entryInView(reval, "EGP")).toBe(false);
  });
});

describe("paying a dollar booking in pounds («حجز جديد»)", () => {
  const rows: LinePay[] = [
    {
      key: 1,
      total: 100,
      currency: "USD",
      terms: null,
      arrivalOk: false,
      hotelCap: 0,
    },
  ];
  it("counts the pounds at the day's rate", () => {
    const pay = {
      ...emptyPay(),
      now: true,
      transfer: { amount: "2500", account: "a", method: "m", ref: "1" },
    };
    const s = paySummary(rows, pay, "USD", 0, { transfer: 50, cash: 1 });
    expect(s.transfer).toBe(50);
    expect(s.now).toBe(50);
  });
  it("more than the booking in pounds is his balance (owner 2026-12-08); a missing rate is refused", () => {
    const pay = {
      ...emptyPay(),
      now: true,
      transfer: { amount: "5100", account: "a", method: "m", ref: "1" },
    };
    expect(payProblem(rows, pay, "USD", 0, { transfer: 50, cash: 1 })).toBeNull();
    expect(paySummary(rows, pay, "USD", 0, { transfer: 50, cash: 1 }).extra).toBe(2);
    expect(payProblem(rows, pay, "USD", 0, { transfer: 0, cash: 1 })).toMatch(/سعر صرف/);
    const ok = {
      ...emptyPay(),
      now: true,
      transfer: { amount: "5000", account: "a", method: "m", ref: "1" },
    };
    expect(payProblem(rows, ok, "USD", 0, { transfer: 50, cash: 1 })).toBeNull();
  });
});

describe("paying in another currency", () => {
  it("flags an amount far from the day's rate", async () => {
    const { FX_MAX_GAP } = await import("@/features/fx/model");
    // 8,000 SAR at 14.6052 ≈ 116,841.6 EGP; the bank took 118,000 (≈ +1%)
    const ok = exchangeRate(8000, 118000, 14.6052);
    expect(ok.gap).toBeCloseTo(0.99, 1);
    expect(Math.abs(ok.gap ?? 0) > FX_MAX_GAP).toBe(false);
    // typed riyals instead of pounds
    const typo = exchangeRate(8000, 8000, 14.6052);
    expect(Math.abs(typo.gap ?? 0) > FX_MAX_GAP).toBe(true);
  });
});
