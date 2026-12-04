import { describe, expect, it } from "vitest";
import {
  emptyPay,
  installmentSums,
  installmentsProblem,
  payPayload,
  payProblem,
  paySummary,
  restorePay,
  splitEvenly,
  type Installment,
  type LinePay,
} from "@/features/new-booking/payment";
import { rowsToEdit } from "@/features/hotel-bookings/CustomerDue";
import { tabCount } from "@/features/gm/api";

const today = "2026-11-18";
const row = (over: Partial<LinePay> = {}): LinePay => ({
  key: 1,
  total: 3000,
  currency: "EGP",
  terms: null,
  arrivalOk: true,
  hotelCap: 0,
  ...over,
});
const inst = (date: string, amount: number, way: Installment["way"], key = 1): Installment => ({
  key,
  date,
  amount: String(amount),
  way,
});

describe("customer instalments («على كذا دفعة»)", () => {
  it("splits evenly, cents on the last, dates up to the day before the trip", () => {
    const r = splitEvenly(1000, 3, today, "2026-12-18");
    expect(r.map((x) => x.amount)).toEqual(["333.33", "333.33", "333.34"]);
    expect(r[0]!.date).toBe(today);
    expect(r[2]!.date).toBe("2026-12-17");
    expect(installmentSums(r).total).toBe(1000);
  });

  it("without a trip date they are a month apart; keeps picked ways", () => {
    const r = splitEvenly(900, 3, today, "", [inst(today, 1, "cash")]);
    expect(r.map((x) => x.date)).toEqual(["2026-11-18", "2026-12-18", "2027-01-17"]);
    expect(r.every((x) => x.way === "cash")).toBe(true);
  });

  it("checks count, dates, amounts and the total", () => {
    expect(installmentsProblem([inst(today, 100, "cash")], 100, today)).toMatch(/دفعتين/);
    expect(
      installmentsProblem([inst("2026-11-01", 50, "cash"), inst(today, 50, "cash", 2)], 100, today),
    ).toMatch(/النهارده/);
    expect(
      installmentsProblem([inst(today, 50, "cash"), inst(today, 40, "cash", 2)], 100, today),
    ).toMatch(/فاضل 10/);
    expect(
      installmentsProblem([inst(today, 50, "cash"), inst(today, 60, "cash", 2)], 100, today),
    ).toMatch(/أكبر/);
    expect(
      installmentsProblem([inst(today, 50, "cash"), inst(today, 50, "hotel", 2)], 100, today, [
        "cash",
      ]),
    ).toMatch(/مش متاحة/);
    expect(
      installmentsProblem([inst(today, 50, "cash"), inst(today, 50, "transfer", 2)], 100, today),
    ).toBeNull();
  });

  it("pay later on instalments: arrival rows become the line's arrival part, payload carries them", () => {
    const pay = {
      ...emptyPay(),
      split: true,
      installments: [inst("2026-11-20", 1000, "transfer"), inst("2026-12-10", 2000, "arrival", 2)],
      arrivalBox: "cairo",
    };
    const s = paySummary([row()], pay, "EGP", 0);
    expect(s.split).toBe(true);
    expect(s.arrival).toBe(2000);
    expect(s.later).toBe(1000);
    expect(payProblem([row()], pay, "EGP", 0, undefined, today)).toBeNull();
    const p = payPayload([row()], pay, "EGP", 0, { transfer: 1, cash: 1 }, "m");
    expect(p.lines).toEqual({ 1: { arrival: 2000, hotel: 0, box: "cairo" } });
    expect(p.group).toMatchObject({
      due_date: "",
      rest_way: "",
      installments: [{ amount: 1000 }, { way: "arrival" }],
    });
  });

  it("arrival beyond what the lines allow is refused", () => {
    const pay = {
      ...emptyPay(),
      split: true,
      installments: [inst(today, 1000, "transfer"), inst(today, 2000, "arrival", 2)],
    };
    expect(payProblem([row({ arrivalOk: false })], pay, "EGP", 0, undefined, today)).toMatch(
      /مش متاحة/,
    );
  });

  it("part now, the rest on instalments", () => {
    const pay = {
      ...emptyPay(),
      now: true,
      cash: { amount: "1000", account: "a", receiver: "أحمد" },
      split: true,
      installments: [inst("2026-11-25", 1000, "transfer"), inst("2026-12-05", 1000, "cash", 2)],
    };
    expect(paySummary([row()], pay, "EGP", 0).rest).toBe(2000);
    expect(payProblem([row()], pay, "EGP", 0, undefined, today)).toBeNull();
    const g = payPayload([row()], pay, "EGP", 0, { transfer: 1, cash: 1 }, "m").group as Record<
      string,
      unknown
    >;
    expect((g["installments"] as unknown[]).length).toBe(2);
    expect(g["rest_way"]).toBe("");
  });

  it("two currencies keep one date (no split)", () => {
    const pay = { ...emptyPay(), split: true, dueDate: "2026-11-30", installments: [] };
    const rows = [row(), row({ key: 2, currency: "USD", total: 100 })];
    expect(paySummary(rows, pay, "EGP", 0).split).toBe(false);
    expect(payProblem(rows, pay, "EGP", 0, undefined, today)).toBeNull();
  });

  it("old one-date drafts and payloads stay the same", () => {
    const pay = restorePay({ now: false, dueDate: "2026-11-30" } as never);
    expect(pay.split).toBe(false);
    expect(payPayload([row()], pay, "EGP", 0, { transfer: 1, cash: 1 }, "m")).toEqual({
      lines: {},
      group: { payments: [], due_date: "2026-11-30", rest_way: "" },
    });
  });

  it("editing on the booking page starts from what is left of each unpaid instalment", () => {
    const rows = rowsToEdit({
      anchor: "a",
      currency: "EGP",
      reservations: ["r"],
      total: 2000,
      paid: 900,
      left: 1100,
      owed: 1100,
      next: { date: "2026-11-20", way: "transfer", left: 100 },
      late_count: 0,
      late_amount: 0,
      items: [
        {
          id: "1",
          seq: 1,
          date: "2026-11-20",
          amount: 1000,
          way: "transfer",
          note: "",
          paid: 900,
          left: 100,
          status: "partial",
        },
        {
          id: "2",
          seq: 2,
          date: "2026-12-20",
          amount: 1000,
          way: "cash",
          note: "",
          paid: 0,
          left: 1000,
          status: "due",
        },
      ],
    });
    expect(rows.map((r) => r.amount)).toEqual(["100", "1000"]);
  });

  it("late instalments count on the GM desk's bookings", () => {
    expect(tabCount({ late_pay: [{} as never, {} as never] }, "bookings")).toBe(2);
  });
});
