import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import {
  filterPayments,
  paymentFor,
  paymentTotals,
  readPayments,
} from "@/features/cash-payments/model";
import { CashPaymentPaper } from "@/features/cash-payments/CashPaymentPaper";
import { DEFAULT_COMPANY } from "@/features/company/api";

const list = readPayments([
  {
    id: "1",
    ref: "PY26-00001",
    kind: "supplier_payment",
    date: "2026-11-16",
    amount: 5000,
    currency: "EGP",
    status: "posted",
    account: "خزنة القاهرة",
    payee: "فندق توليب",
    party: { id: "s", name: "فندق توليب", code: "SUP-1", phone: "01000000000" },
    by: "Moaz",
    bookings: [{ reservation_id: "r", ref: "R26-00558", title: "توليب الجلالة", amount: 5000 }],
  },
  {
    id: "2",
    ref: "EX26-00001",
    kind: "expense",
    date: "2026-11-17",
    amount: 300,
    currency: "EGP",
    status: "reversed",
    account: "خزنة الغردقة",
    payee: "هيثم",
    notes: "مرتب شهر اكتوبر",
    bookings: [],
  },
]);

describe("cash payments", () => {
  it("reads, says what it was for, filters and totals posted only", () => {
    expect(paymentFor(list[0]!)).toBe("حجز رقم R26-00558 — توليب الجلالة");
    expect(paymentFor(list[1]!)).toBe("مرتب شهر اكتوبر");
    expect(filterPayments(list, "py26", "").map((r) => r.ref)).toEqual(["PY26-00001"]);
    expect(filterPayments(list, "", "خزنة الغردقة")).toHaveLength(1);
    expect(paymentTotals(list)).toEqual({ EGP: 5000 });
  });

  it("the paper is a disbursement receipt with the payee's acknowledgement and signature", () => {
    const html = renderToStaticMarkup(<CashPaymentPaper r={list[0]!} company={DEFAULT_COMPANY} />);
    expect(html).toContain("إيصال صرف نقدية");
    expect(html).toContain("توقيع المستلم");
    expect(html).toContain("فندق توليب");
    expect(html).toContain("5,000");
    expect(html).not.toContain("إيصال استلام نقدية");
    expect(
      renderToStaticMarkup(<CashPaymentPaper r={list[1]!} company={DEFAULT_COMPANY} />),
    ).toContain("ملغي");
  });
});
