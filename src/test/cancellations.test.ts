import { describe, expect, it } from "vitest";
import {
  parseFee,
  readCancellation,
  settleMath,
  settlePayload,
  settleProblem,
  startForm,
  type Cancellation,
} from "@/features/cancellations/model";
import { DESK_TABS, isDeskTab, tabCount } from "@/features/gm/api";

const base: Cancellation = readCancellation({
  reservation_id: "r1",
  ref: "R26-1",
  status: "pending",
  currency: "EGP",
  customer_id: "c1",
  customer: "عميل",
  title: "فندق",
  kind: "service",
  supplier_id: "s1",
  supplier: "مورد",
  start: "2026-12-01",
  sell: "2000",
  cost: "1400",
  paid: "1500",
  supplier_paid: "0",
  proposed_customer_fee: "0",
  proposed_supplier_fee: "0",
  customer_fee: "0",
  supplier_fee: "0",
  kept: "0",
  balance: "1500",
  open_withdrawal: null,
  reason: "x",
  at: "2026-11-18T10:00:00Z",
  by: "Booker",
  way: null,
  refund_amount: null,
  note: "",
  request_ref: null,
  decided_at: null,
  decided_by: null,
});

describe("parseFee", () => {
  it("accepts zero, blank and Arabic digits", () => {
    expect(parseFee("0")).toBe(0);
    expect(parseFee("")).toBe(0);
    expect(parseFee("٣٠٠")).toBe(300);
    expect(parseFee("1,250.5")).toBe(1250.5);
  });
  it("refuses words and negatives", () => {
    expect(parseFee("abc")).toBeNull();
    expect(parseFee("-5")).toBeNull();
  });
});

describe("settleMath", () => {
  it("no fee: everything goes back, all of it refundable", () => {
    expect(settleMath(base, 0)).toEqual({
      back: 1500,
      owes: 0,
      balanceAfter: 1500,
      maxRefund: 1500,
    });
  });
  it("a fee above what was paid is owed", () => {
    const m = settleMath(base, 1800);
    expect(m.back).toBe(0);
    expect(m.owes).toBe(300);
    expect(m.maxRefund).toBe(0);
  });
  it("a fee kept on the booking moves back with a lower fee", () => {
    const c = { ...base, kept: 500, balance: 1000 };
    expect(settleMath(c, 200).maxRefund).toBe(1300);
  });
});

describe("settleProblem", () => {
  it("needs a way", () => {
    expect(settleProblem(base, startForm(base), false)).toMatch(/هتعمل إيه/);
  });
  it("keeping the balance is enough", () => {
    expect(settleProblem(base, { ...startForm(base), way: "balance" }, false)).toBeNull();
  });
  it("a refund needs an account unless one is saved, and stays within what came back", () => {
    const f = { ...startForm(base), way: "refund" as const, refund: "1500" };
    expect(settleProblem(base, f, false)).toMatch(/رقم حساب/);
    expect(settleProblem(base, f, true)).toBeNull();
    expect(settleProblem(base, { ...f, refund: "1600" }, true)).toMatch(/أقصى/);
    expect(settleProblem(base, { ...f, source: "cashbox" }, false)).toMatch(/الخزينة/);
  });
  it("fees within price and cost", () => {
    expect(
      settleProblem(base, { ...startForm(base), cfee: "2500", way: "balance" }, false),
    ).toMatch(/سعر الحجز/);
    expect(
      settleProblem(base, { ...startForm(base), sfee: "1500", way: "balance" }, false),
    ).toMatch(/تكلفة/);
  });
  it("builds the payload", () => {
    const p = settlePayload({
      ...startForm(base),
      cfee: "100",
      way: "refund",
      refund: "1400",
      payeeAccount: " 123 ",
    });
    expect(p.customerFee).toBe(100);
    expect(p.refund).toMatchObject({ amount: 1400, source_kind: "bank", payee_account: "123" });
  });
});

describe("GM desk «الإلغاء»", () => {
  it("is its own department with a count", () => {
    expect(isDeskTab("cancels")).toBe(true);
    expect(DESK_TABS.find((t) => t.tab === "cancels")?.label).toBe("الإلغاء");
    expect(tabCount({ cancels: [base, base] }, "cancels")).toBe(2);
    expect(tabCount({ cancels: [base] }, "")).toBe(1);
  });
});
