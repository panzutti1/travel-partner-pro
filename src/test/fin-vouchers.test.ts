import { describe, expect, it } from "vitest";
import {
  NO_VOUCHER_FILTERS,
  counts,
  filterVouchers,
  flowOf,
  sortVouchers,
  voucherKpis,
  voucherReportRows,
  voucherState,
  voucherWhy,
  type Voucher,
} from "@/features/fin-vouchers/model";

const v = (p: Partial<Voucher>): Voucher => ({
  id: p.ref ?? "x",
  ref: "RC26-00001",
  kind: "receipt",
  status: "posted",
  doc_date: "2026-12-05",
  party_id: null,
  party_name: null,
  supplier_name: null,
  account_name: "خزنة الشركة",
  to_account_name: null,
  method_name: "نقدي",
  currency: "EGP",
  amount: 100,
  allocated: 0,
  transfer_ref: null,
  counterparty_name: null,
  notes: null,
  reversal_of_ref: null,
  reversed_by_ref: null,
  created_at: "2026-12-05T10:00:00Z",
  ...p,
});

const LIST: Voucher[] = [
  v({ ref: "RC26-00025", amount: 60000, party_name: "لوكيشن وسط البلد", notes: "تحصيل حجز" }),
  v({ ref: "PY26-00019", kind: "supplier_payment", amount: 200000, party_name: "دوم مارينا" }),
  v({ ref: "EX26-00035", kind: "expense", amount: 60000 }),
  v({ ref: "OI26-00004", kind: "other_income", amount: 307.89 }),
  v({ ref: "SR26-00001", kind: "supplier_refund", amount: 1000, currency: "USD" }),
  v({ ref: "DP26-00006", kind: "direct_payment", amount: 111400, account_name: null }),
  v({ ref: "OB26-00020", kind: "opening_balance", amount: 200000 }),
  v({ ref: "TR26-00001", kind: "account_transfer", amount: 9000, to_account_name: "CIB" }),
  v({ ref: "RC26-00024", status: "reversed", amount: 3400, reversed_by_ref: "RV26-00001" }),
  v({ ref: "RV26-00001", kind: "reversal", amount: 3400, reversal_of_ref: "RC26-00024" }),
  v({ ref: "PY26-00020", kind: "supplier_payment", status: "draft", amount: 5000 }),
  v({ ref: "CR26-00001", kind: "customer_refund", status: "cancelled", amount: 700 }),
];

describe("fin vouchers model", () => {
  it("counts only posted money moving in or out, per currency", () => {
    const k = voucherKpis(LIST);
    expect(k.count).toBe(12);
    expect(k.in).toEqual({ EGP: 60307.89, USD: 1000 });
    expect(k.out).toEqual({ EGP: 260000 });
    expect(k.net).toEqual({ EGP: -199692.11, USD: 1000 });
    expect(k.inCount).toBe(3);
    expect(k.outCount).toBe(2);
  });

  it("a pressed card lists exactly the vouchers of its total", () => {
    const inList = LIST.filter((x) => counts(x) && flowOf(x) === "in");
    expect(inList.map((x) => x.ref)).toEqual(["RC26-00025", "OI26-00004", "SR26-00001"]);
    expect(voucherKpis(inList).in).toEqual(voucherKpis(LIST).in);
    const outList = LIST.filter((x) => counts(x) && flowOf(x) === "out");
    expect(voucherKpis(outList).out).toEqual(voucherKpis(LIST).out);
  });

  it("direct payments, transfers, openings and reversals have no direction", () => {
    expect(flowOf({ kind: "direct_payment" })).toBeNull();
    expect(flowOf({ kind: "account_transfer" })).toBeNull();
    expect(flowOf({ kind: "opening_balance" })).toBeNull();
    expect(flowOf({ kind: "reversal" })).toBeNull();
    expect(flowOf({ kind: "customer_refund" })).toBe("out");
  });

  it("filters combine and the search folds Arabic letters", () => {
    expect(filterVouchers(LIST, { ...NO_VOUCHER_FILTERS, q: "مارينا" }).map((x) => x.ref)).toEqual(["PY26-00019"]);
    expect(filterVouchers(LIST, { ...NO_VOUCHER_FILTERS, q: "لوكيشن وسط" }).length).toBe(1);
    expect(filterVouchers(LIST, { ...NO_VOUCHER_FILTERS, q: "rc26-00024" }).map((x) => x.ref)).toEqual([
      "RC26-00024",
      "RV26-00001",
    ]);
    expect(filterVouchers(LIST, { ...NO_VOUCHER_FILTERS, account: "CIB" }).map((x) => x.ref)).toEqual(["TR26-00001"]);
    expect(filterVouchers(LIST, { ...NO_VOUCHER_FILTERS, flow: "in", status: "posted" }).length).toBe(3);
    expect(filterVouchers(LIST, { ...NO_VOUCHER_FILTERS, flow: "none" }).length).toBe(4);
    expect(filterVouchers(LIST, { ...NO_VOUCHER_FILTERS, kind: "supplier_payment", status: "draft" }).length).toBe(1);
  });

  it("sorts by amount and ref", () => {
    const s = sortVouchers(LIST, { key: "amount", dir: "desc" });
    expect(s[0]!.amount).toBe(200000);
    const r = sortVouchers(LIST, { key: "ref", dir: "asc" });
    expect(r[0]!.ref).toBe("CR26-00001");
  });

  it("states, description and report rows", () => {
    expect(voucherState({ status: "posted" }).label).toBe("مُرحّل");
    expect(voucherState({ status: "reversed" }).tone).toBe("bad");
    expect(voucherState({ status: "draft" }).tone).toBe("wait");
    expect(voucherWhy(LIST[9]!)).toBe("عكس RC26-00024");
    const rows = voucherReportRows(LIST.slice(0, 1));
    expect(rows[0]).toEqual([1, "RC26-00025", "2026-12-05", "سند قبض", "لوكيشن وسط البلد", "خزنة الشركة", "تحصيل حجز", "نقدي", "", "مُرحّل", "EGP", 60000]);
  });
});
