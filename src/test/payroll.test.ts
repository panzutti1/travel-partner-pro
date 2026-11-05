import { describe, expect, it } from "vitest";
import {
  commissionState,
  monthTotals,
  mySummary,
  rateFor,
  type MyBooking,
  type PayLine,
} from "@/features/payroll/model";

const line = (p: Partial<PayLine>): PayLine => ({
  user_id: "u",
  name: "x",
  job_title: null,
  avatar_path: null,
  is_demo: false,
  base_salary: 0,
  allowance: 0,
  bonus: 0,
  deduction: 0,
  commission: 0,
  advance_recovery: 0,
  net: 0,
  adjustments: [],
  commissions: [],
  advances: [],
  ...p,
});

const booking = (p: Partial<MyBooking>): MyBooking => ({
  reservation_id: "r",
  ref: "VX-1",
  customer: "c",
  kind: "hotel",
  currency: "EGP",
  sell: 1000,
  cost: 400,
  paid: 1000,
  end_date: "2026-10-01",
  profit: 600,
  rate_pct: 12,
  expected: 72,
  earned: true,
  earned_on: "2026-10-01",
  missing_cost: false,
  cancelled: false,
  paid_in: null,
  commissioned: 0,
  ...p,
});

describe("payroll model", () => {
  it("totals the month", () => {
    const t = monthTotals([
      line({
        base_salary: 3000,
        allowance: 250,
        bonus: 1000,
        deduction: 200,
        commission: 72,
        advance_recovery: 500,
        net: 3622,
        paid: true,
      }),
      line({ base_salary: 1000.1, net: 1000.1 }),
    ]);
    expect(t).toMatchObject({
      salaries: 4000.1,
      extras: 1250,
      commission: 72,
      deductions: 200,
      advances: 500,
      net: 4622.1,
      paid: 3622,
      unpaid: 1000.1,
      people: 2,
    });
  });

  it("uses the per-kind rate before the general one", () => {
    const pay = { commission_pct: 10, commission_by_kind: { umrah: 5 } };
    expect(rateFor(pay, "umrah")).toBe(5);
    expect(rateFor(pay, "hotel")).toBe(10);
    expect(rateFor(null, "hotel")).toBe(0);
  });

  it("explains where a booking stands", () => {
    const today = "2026-11-05";
    expect(commissionState(booking({}), today)).toBe("due");
    expect(commissionState(booking({ commissioned: 72 }), today)).toBe("paid");
    expect(commissionState(booking({ commissioned: 50 }), today)).toBe("due");
    expect(commissionState(booking({ earned: false, paid: 500 }), today)).toBe("waiting_payment");
    expect(commissionState(booking({ earned: false, end_date: "2026-12-01" }), today)).toBe(
      "waiting_service",
    );
    expect(commissionState(booking({ earned: false, missing_cost: true }), today)).toBe(
      "missing_cost",
    );
    expect(commissionState(booking({ cancelled: true }), today)).toBe("cancelled");
    expect(commissionState(booking({ profit: -10, expected: 0 }), today)).toBe("no_profit");
  });

  it("sums my commissions", () => {
    const s = mySummary(
      [
        booking({ commissioned: 72 }),
        booking({ expected: 100, commissioned: 60 }),
        booking({ earned: false, paid: 0, expected: 30 }),
        booking({ cancelled: true, expected: 999 }),
      ],
      "2026-11-05",
    );
    expect(s).toEqual({ paid: 132, due: 40, waiting: 30, waitingCount: 1 });
  });
});
