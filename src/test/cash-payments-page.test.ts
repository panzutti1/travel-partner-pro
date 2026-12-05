import { describe, expect, it } from "vitest";
import {
  NO_PAYMENT_FILTERS,
  activePaymentFilters,
  applyPaymentFilters,
  paymentKpis,
  sortPayments,
} from "@/features/cash-payments/model";

const p = (o: Record<string, unknown>) =>
  ({
    id: "x",
    ref: "PV26-0001",
    kind: "supplier_payment",
    date: "2026-12-01",
    amount: 100,
    currency: "EGP",
    status: "posted",
    account: "الخزينة الرئيسية",
    method: "cash",
    payee: "فندق توليب",
    party: { id: "s", name: "فندق توليب", code: "S1", phone: "01000000000" },
    by: "أحمد",
    notes: "",
    bookings: [{ reservation_id: "r", ref: "R26-00558", title: "", amount: 100 }],
    ...o,
  }) as never;

const rows = [
  p({ id: "1", amount: 1000 }),
  p({
    id: "2",
    kind: "expense",
    payee: "علية — مرتب",
    party: null,
    bookings: [],
    amount: 7000,
    by: "منى",
    ref: "EX26-0002",
  }),
  p({ id: "3", status: "reversed", amount: 500, ref: "PV26-0003" }),
  p({
    id: "4",
    kind: "customer_refund",
    account: "خزنة الغردقة",
    amount: 250,
    ref: "PV26-0004",
    date: "2026-12-03",
  }),
];

describe("cash payments page", () => {
  it("cards leave cancelled out", () => {
    const k = paymentKpis(rows);
    expect(k).toMatchObject({ count: 3, cancelled: 1 });
    expect(k.total).toEqual({ EGP: 8250 });
    expect(k.avg).toEqual({ EGP: 2750 });
  });
  it("filters", () => {
    const ids = (f: object) =>
      applyPaymentFilters(rows, { ...NO_PAYMENT_FILTERS, ...f }).map((x: { id: string }) => x.id);
    expect(ids({ kind: "expense" })).toEqual(["2"]);
    expect(ids({ account: "خزنة الغردقة" })).toEqual(["4"]);
    expect(ids({ ref: "r26-00558" })).toEqual(["1", "3", "4"]);
    expect(ids({ payee: "عليه" })).toEqual(["2"]);
    expect(ids({ by: "منى" })).toEqual(["2"]);
    expect(activePaymentFilters({ ...NO_PAYMENT_FILTERS, kind: "expense", by: "x" })).toBe(2);
  });
  it("sorts", () => {
    expect(
      sortPayments(rows, { key: "amount", dir: "desc" }).map((x: { id: string }) => x.id),
    ).toEqual(["2", "1", "3", "4"]);
    expect(sortPayments(rows, { key: "date", dir: "desc" })[0]).toMatchObject({ id: "4" });
  });
});
