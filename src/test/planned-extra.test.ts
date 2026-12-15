// A PLANNED amount above the booking (owner 2026-12-15): «حسابه 1000 … ممكن أحط إن العميل هيدفع بعدين 1200 والـ 200
// يحصل فيها نفس اللي بيحصل للفلوس الزيادة». The extra is said, sent apart from the plan, and becomes his balance only
// when he pays it (server: 20261215220642_planned_extra).
import { describe, expect, it } from "vitest";
import {
  emptyPay,
  installmentsProblem,
  payPayload,
  payProblem,
  paySummary,
  restorePay,
  trimInstallments,
  type LinePay,
} from "@/features/new-booking/payment";
import { dueProblem, planOf } from "@/features/new-booking/PaidAndDue";
import { planFit } from "@/features/payments/PlanBlock";

const rows: LinePay[] = [
  { key: 1, total: 1000, currency: "EGP", terms: null, arrivalOk: true, hotelCap: 1000 },
];
const fx = { transfer: 1, cash: 1 };
const today = "2026-12-15";

describe("«هيدفع بعدين» above the booking", () => {
  it("1,200 later by transfer on a 1,000 booking: 200 planned as his balance", () => {
    const pay = {
      ...emptyPay(),
      restWay: "transfer" as const,
      dueDate: "2026-12-20",
      laterAmount: "1200",
    };
    expect(paySummary(rows, pay, "EGP", 0)).toMatchObject({
      rest: 1000,
      planExtra: 200,
      planWay: "transfer",
    });
    expect(payProblem(rows, pay, "EGP", 0, fx, today)).toBeNull();
    expect(payPayload(rows, pay, "EGP", 0, fx, "cash").group).toEqual({
      payments: [],
      due_date: "2026-12-20",
      rest_way: "transfer",
      extra_planned: 200,
      extra_way: "transfer",
      extra_currency: "EGP",
    });
  });
  it("empty = the rest; less than the rest is refused; the extra needs a way", () => {
    const pay = { ...emptyPay(), restWay: "transfer" as const, dueDate: "2026-12-20" };
    expect(paySummary(rows, pay, "EGP", 0).planExtra).toBe(0);
    expect(payProblem(rows, { ...pay, laterAmount: "900" }, "EGP", 0, fx, today)).toMatch(
      /أقل من الباقي/,
    );
    expect(
      payProblem(rows, { ...pay, restWay: "", laterAmount: "1200" }, "EGP", 0, fx, today),
    ).toMatch(/الزيادة هتتدفع إزاي/);
  });
  it("on arrival: the plan keeps the booking's price, the extra asks for the cashbox too", () => {
    const pay = {
      ...emptyPay(),
      restWay: "arrival" as const,
      dueDate: "2026-12-20",
      laterAmount: "1300",
    };
    expect(paySummary(rows, pay, "EGP", 0)).toMatchObject({
      arrival: 1000,
      planExtra: 300,
      planWay: "arrival",
    });
    expect(payProblem(rows, pay, "EGP", 0, fx, today)).toMatch(/خزنة/);
    const ok = { ...pay, arrivalBox: "box1" };
    expect(payProblem(rows, ok, "EGP", 0, fx, today)).toBeNull();
    const pp = payPayload(rows, ok, "EGP", 0, fx, "cash");
    expect(pp.lines[1]).toEqual({ arrival: 1000, hotel: 0, box: "box1" });
    expect(pp.group).toMatchObject({ extra_planned: 300, extra_way: "arrival", extra_box: "box1" });
  });
  it("part now, the rest later with more", () => {
    const pay = {
      ...emptyPay(),
      now: true,
      cash: { amount: "500", account: "c", receiver: "أحمد" },
      restWay: "cash" as const,
      dueDate: "2026-12-20",
      laterAmount: "700",
    };
    expect(paySummary(rows, pay, "EGP", 0)).toMatchObject({ now: 500, rest: 500, planExtra: 200 });
    expect(payProblem(rows, pay, "EGP", 0, fx, today)).toBeNull();
  });
  it("an old draft without the field still works", () => {
    expect(restorePay({ now: false } as never).laterAmount).toBe("");
  });
});

describe("a schedule above what is left", () => {
  const inst = [
    { key: 1, date: "2026-12-20", amount: "600", way: "transfer" as const },
    { key: 2, date: "2026-12-28", amount: "600", way: "cash" as const },
  ];
  it("the latest payment is cut, the cut part is the extra (same as the server)", () => {
    expect(trimInstallments(inst, 1000)).toEqual({
      rows: [inst[0], { ...inst[1], amount: "400" }],
      extra: 200,
      way: "cash",
    });
    expect(trimInstallments(inst, 1500).extra).toBe(0);
    expect(installmentsProblem(inst, 1000, today, undefined, true)).toBeNull();
    expect(installmentsProblem(inst, 1000, today)).toMatch(/أكبر من الباقي/);
  });
  it("at booking: sent cut, with the extra", () => {
    const pay = { ...emptyPay(), split: true, installments: inst };
    expect(payProblem(rows, pay, "EGP", 0, fx, today)).toBeNull();
    expect(payPayload(rows, pay, "EGP", 0, fx, "cash").group).toMatchObject({
      installments: [
        { date: "2026-12-20", amount: 600, way: "transfer" },
        { date: "2026-12-28", amount: 400, way: "cash" },
      ],
      extra_planned: 200,
      extra_way: "cash",
    });
  });
  it("cut down to one payment: saved as one date", () => {
    const pay = {
      ...emptyPay(),
      split: true,
      installments: [
        { key: 1, date: "2026-12-20", amount: "1000", way: "transfer" as const },
        { key: 2, date: "2026-12-28", amount: "300", way: "cash" as const },
      ],
    };
    expect(payPayload(rows, pay, "EGP", 0, fx, "cash").group).toEqual({
      payments: [],
      due_date: "2026-12-20",
      rest_way: "transfer",
      extra_planned: 300,
      extra_way: "cash",
      extra_currency: "EGP",
    });
  });
  it("on the booking page: one payment may be more, never less", () => {
    const one = [{ key: 1, date: "2026-12-20", amount: "1200", way: "transfer" as const }];
    expect(dueProblem(one, 1000, today)).toBeNull();
    expect(planOf(one, 1000)).toMatchObject({ extra: 200, way: "transfer" });
    expect(dueProblem([{ ...one[0]!, amount: "800" }], 1000, today)).toMatch(/الباقي كله/);
    expect(dueProblem(inst, 1000, today)).toBeNull();
    expect(planOf(inst, 1000)).toMatchObject({ extra: 200, way: "cash" });
  });
});

describe("arrival / supplier plan above what is left", () => {
  it("cut from the supplier's part first, then arrival (= the server)", () => {
    expect(planFit(0, 1200, 1000)).toEqual({ arrival: 0, hotel: 1000, extra: 200 });
    expect(planFit(1100, 100, 1000)).toEqual({ arrival: 1000, hotel: 0, extra: 200 });
    expect(planFit(500, 400, 1000)).toEqual({ arrival: 500, hotel: 400, extra: 0 });
  });
});
