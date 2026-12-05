import { describe, expect, it } from "vitest";
import {
  NO_FILTERS,
  activeFilters,
  applyFilters,
  changePct,
  pageOfList,
  prevWindow,
  receiptKpis,
  receiptState,
  sortReceipts,
  type CashReceipt,
} from "@/features/cash-receipts/model";
import { reportRows } from "@/features/cash-receipts/export";

const r = (o: Partial<CashReceipt>): CashReceipt => ({
  id: o.ref ?? "x",
  ref: "R26-00001",
  kind: "receipt",
  date: "2026-12-03",
  amount: 100,
  currency: "EGP",
  status: "posted",
  account: "خزينة الشركة الرئيسية",
  method: "نقدي",
  payer: "نابل هورس",
  receiver: null,
  customer: { id: "c", name: "نابل هورس", code: "C1", phone: "0111140904" },
  by: "Moaz Wael",
  notes: "",
  check: null,
  bookings: [],
  ...o,
});

const list = [
  r({ ref: "R26-00017", amount: 15450, date: "2026-12-03" }),
  r({ ref: "0126-00001", amount: 50000, date: "2026-12-01", kind: "other_income", payer: "تمويل من مستر عاطف", customer: null, by: "عاطف البيه", account: "الخزينة الرئيسية للفنادق" }),
  r({ ref: "R26-00020", amount: 999, status: "reversed" }),
];

describe("cash receipts page", () => {
  it("cards count only live receipts", () => {
    const k = receiptKpis(list);
    expect(k.total).toEqual({ EGP: 65450 });
    expect(k.count).toBe(2);
    expect(k.avg).toEqual({ EGP: 32725 });
    expect(k.cancelled).toBe(1);
  });
  it("filters work together (Arabic letters folded)", () => {
    expect(applyFilters(list, { ...NO_FILTERS, kind: "other_income" }).map((x) => x.ref)).toEqual(["0126-00001"]);
    expect(applyFilters(list, { ...NO_FILTERS, payer: "عاطف" })).toHaveLength(1);
    expect(applyFilters(list, { ...NO_FILTERS, ref: "00017", by: "Moaz Wael" })).toHaveLength(1);
    expect(applyFilters(list, { ...NO_FILTERS, payer: "0111140" })).toHaveLength(2);
    expect(activeFilters({ ...NO_FILTERS, ref: "1", by: "x" })).toBe(2);
  });
  it("the previous window has the same length", () => {
    expect(prevWindow("2026-12-01", "2026-12-05")).toEqual({ from: "2026-11-26", to: "2026-11-30" });
    expect(prevWindow("2026-12-05", "2026-12-01")).toBeNull();
    expect(changePct(150, 100)).toBe(50);
    expect(changePct(5, 0)).toBeNull();
    expect(changePct(5, undefined)).toBeNull();
  });
  it("sorting and pages", () => {
    expect(sortReceipts(list, { key: "amount", dir: "desc" })[0]!.ref).toBe("0126-00001");
    expect(sortReceipts(list, { key: "date", dir: "asc" })[0]!.ref).toBe("0126-00001");
    const many = Array.from({ length: 53 }, (_, i) => i);
    expect(pageOfList(many, 3, 25)).toMatchObject({ page: 3, pages: 3, start: 50 });
    expect(pageOfList(many, 3, 25).rows).toHaveLength(3);
    expect(pageOfList(many, 9, 25).page).toBe(3);
    expect(pageOfList([], 1, 25)).toMatchObject({ page: 1, pages: 1, rows: [] });
  });
  it("state and report rows", () => {
    expect(receiptState(list[0]!).label).toBe("معتمد");
    expect(receiptState(list[2]!).label).toBe("ملغي");
    expect(receiptState(r({ check: "pending" })).label).toBe("مستني تأكيد الخزنة");
    expect(reportRows(list)[1]).toEqual([2, "2026-12-01", "0126-00001", "إيراد تاني", "تمويل من مستر عاطف", "", "إيراد", "الخزينة الرئيسية للفنادق", "عاطف البيه", "معتمد", "EGP", 50000]);
  });
});
