// Paying LESS than the booking (owner 2026-12-16: «حجز 10,000 … يدفع أقل 8,000 … الـ 2,000 هتبقى مديونية على
// العميل»): the part not planned stays owed with no date (server: 20261216170000_planned_debt).
import { describe, expect, it } from "vitest";
import {
  emptyPay,
  installmentsProblem,
  payPayload,
  payProblem,
  paySummary,
  planOf,
  type LinePay,
} from "@/features/new-booking/payment";
import { dueProblem } from "@/features/new-booking/PaidAndDue";

const rows: LinePay[] = [
  { key: 1, total: 10000, currency: "EGP", terms: null, arrivalOk: true, hotelCap: 10000 },
];
const fx = { transfer: 1, cash: 1 };

describe("planned debt", () => {
  it("«هيدفع بعدين» 8,000 on 10,000: 2,000 debt, the date covers 8,000", () => {
    const pay = {
      ...emptyPay(),
      now: false,
      restWay: "transfer" as const,
      dueDate: "2099-01-01",
      laterAmount: "8000",
    };
    const s = paySummary(rows, pay, "EGP", 0, fx);
    expect(s.planDebt).toBe(2000);
    expect(s.planRest).toBe(8000);
    expect(payProblem(rows, pay, "EGP", 0, fx, "2026-12-16")).toBeNull();
    expect(payPayload(rows, pay, "EGP", 0, fx, "m").group).toMatchObject({
      debt_planned: 2000,
      rest_way: "transfer",
    });
  });

  it("0 later: all of it is debt, no date or way needed", () => {
    const pay = { ...emptyPay(), now: false, restWay: "" as const, dueDate: "", laterAmount: "0" };
    expect(payProblem(rows, pay, "EGP", 0, fx, "2026-12-16")).toBeNull();
    expect(payPayload(rows, pay, "EGP", 0, fx, "m").group).toMatchObject({
      debt_planned: 10000,
      rest_way: "",
      due_date: "",
    });
  });

  it("a schedule below what is left is fine, the rest is debt", () => {
    const inst = [
      { key: 1, date: "2099-01-01", amount: "3000", way: "transfer" as const },
      { key: 2, date: "2099-02-01", amount: "5000", way: "cash" as const },
    ];
    expect(installmentsProblem(inst, 10000, "2026-12-16", undefined, true, true)).toBeNull();
    expect(installmentsProblem(inst, 10000, "2026-12-16")).toContain("فاضل");
    expect(planOf(inst, 10000)).toMatchObject({ debt: 2000, extra: 0 });
  });

  it("the booking file: one payment below what is left", () => {
    const one = [{ key: 1, date: "2099-01-01", amount: "8000", way: "transfer" as const }];
    expect(dueProblem(one, 10000, "2026-12-16")).toBeNull();
    expect(planOf(one, 10000)).toMatchObject({ debt: 2000, extra: 0 });
    expect(planOf([{ ...one[0]!, amount: "" }], 10000)).toMatchObject({ debt: 0 });
  });
});
