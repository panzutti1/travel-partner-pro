import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import {
  filterReceipts,
  readReceipts,
  receiptFor,
  receiptTotals,
} from "@/features/cash-receipts/model";
import { CashReceiptPaper } from "@/features/cash-receipts/CashReceiptPaper";
import { DEFAULT_COMPANY } from "@/features/company/api";

const list = readReceipts([
  {
    id: "1",
    ref: "RC26-00106",
    kind: "receipt",
    date: "2026-11-15",
    amount: 5000,
    currency: "EGP",
    status: "posted",
    account: "خزنة القاهرة",
    payer: "علياء",
    customer: { id: "c", name: "علياء", code: "IND-0019", phone: "01066920447" },
    by: "Moaz",
    bookings: [{ reservation_id: "r", ref: "R26-00558", title: "توليب الجلالة", amount: 5000 }],
  },
  {
    id: "2",
    ref: "RC26-00107",
    kind: "receipt",
    date: "2026-11-16",
    amount: 300,
    currency: "EGP",
    status: "reversed",
    account: "خزنة الغردقة",
    payer: "x",
    bookings: [],
  },
]);

describe("cash receipts", () => {
  it("reads, says what it was for, filters and totals posted only", () => {
    expect(receiptFor(list[0]!)).toBe("حجز رقم R26-00558 — توليب الجلالة");
    expect(filterReceipts(list, "0106", "").map((r) => r.ref)).toEqual(["RC26-00106"]);
    expect(filterReceipts(list, "", "خزنة الغردقة")).toHaveLength(1);
    expect(receiptTotals(list)).toEqual({ EGP: 5000 });
  });

  it("the paper carries the amount, the sentence and the stamp warning", () => {
    const html = renderToStaticMarkup(<CashReceiptPaper r={list[0]!} company={DEFAULT_COMPANY} />);
    expect(html).toContain("إيصال استلام نقدية");
    expect(html).toContain("لا يُعتد بهذا الإيصال إلا بوجود ختم الشركة");
    expect(html).toContain("علياء");
    expect(html).toContain("5,000");
    expect(
      renderToStaticMarkup(<CashReceiptPaper r={list[1]!} company={DEFAULT_COMPANY} />),
    ).toContain("ملغي");
  });
});
