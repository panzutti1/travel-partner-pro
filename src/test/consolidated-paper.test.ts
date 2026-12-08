import { describe, expect, it } from "vitest";
import { buildConsolidatedView } from "@/features/statements/consolidated-paper";
import type { CustomerView } from "@/features/statements/customer-paper";
import type { SupplierView, ViewRegRow } from "@/features/statements/supplier-paper";

const reg = (ref: string, checkIn: string, total: number, paid: number): ViewRegRow => ({
  n: 1,
  ref,
  start: true,
  name: "أحمد",
  title: "فندق",
  service: "فندق",
  checkIn,
  checkOut: "",
  roomType: "",
  meal: "",
  rooms: 1,
  countWord: "غرفة",
  nights: 2,
  total,
  paid,
  remaining: total - paid,
});
const base = {
  v: 1 as const,
  number: "1",
  party: { name: "ألفا", code: "CRP-1" },
  currency: "EGP",
  period: { from: "2026-12-01", to: "2026-12-31" },
  issued: "2026-12-08",
  bookings: 1,
};
const cust = {
  ...base,
  side: "customer",
  key: "c",
  standing: { net: 0, owes: 0, credit: 0, paid: 0 },
  register: [reg("R1", "2026-12-10", 5000, 1000)],
  totals: { total: 5000, paid: 1000, remaining: 4000 },
  payments: [
    { date: "2026-12-02", ref: "RC1", type: "دفعة", desc: "", amount: 1000, refund: false },
  ],
  recon: {
    opening: 0,
    charged: 5000,
    openingDue: 0,
    additions: 0,
    paid: 1000,
    discounts: 0,
    wht: 0,
    closing: 4000,
  },
} as CustomerView;
const sup = {
  ...base,
  key: "s",
  standing: { insurance: 0, net: 0, owesUs: 0, weOwe: 0, coming: 0, comingRefs: [] },
  register: [reg("R2", "2026-12-05", 3000, 500)],
  totals: { total: 3000, paid: 500, remaining: 2500 },
  payments: [
    { date: "2026-12-03", ref: "PY1", type: "دفعة", desc: "", amount: 500, refund: false },
  ],
  recon: {
    opening: 0,
    charged: 3000,
    openingDue: 0,
    additions: 0,
    paid: 500,
    discounts: 0,
    wht: 0,
    closing: 2500,
  },
} as SupplierView;

describe("كشف حساب موحّد (owner 2026-12-08)", () => {
  it("one register with مبيعات as debit and مشتريات as credit, by date", () => {
    const v = buildConsolidatedView(cust, sup);
    expect(v.register.map((r) => [r.ref, r.kind, r.debit, r.credit])).toEqual([
      ["R2", "purchase", 0, 3000],
      ["R1", "sale", 5000, 0],
    ]);
    expect(v.regTotals).toEqual({ debit: 5000, credit: 3000, paid: 1500, remaining: 6500 });
  });
  it("payments: his payment is credit, ours to him is debit; closing = 4000 − 2500", () => {
    const v = buildConsolidatedView(cust, sup);
    expect(v.payments.map((p) => [p.word, p.debit, p.credit])).toEqual([
      ["سداد منكم", 0, 1000],
      ["مدفوع لكم", 500, 0],
    ]);
    expect(v.closing).toBe(1500);
    expect(v.standing.net).toBe(1500);
  });
});
