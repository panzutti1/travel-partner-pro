import { describe, expect, it } from "vitest";
import {
  NO_INCOME_FILTERS,
  filterIncome,
  incomeKpis,
  incomeReportRows,
  incomeWhy,
  sortIncome,
  type IncomeRow,
} from "@/features/other-income/model";

const r = (o: Partial<IncomeRow>): IncomeRow => ({
  id: o.ref ?? "x",
  ref: "OI26-00001",
  date: "2026-12-01",
  amount: 100,
  currency: "EGP",
  status: "posted",
  account_id: "a",
  account: "فوايد بنكية",
  cash: "حساب الشركة CIB",
  cost_center: null,
  payer: "البنك الأهلي",
  notes: "",
  receipt_path: "",
  asset: null,
  ...o,
});
const rows = [
  r({ ref: "OI26-00001", amount: 3000 }),
  r({ ref: "OI26-00002", amount: 1000, account: "عمولات", payer: "فندق توليب", notes: "عمولة أكتوبر", cash: "الخزينة الرئيسية" }),
  r({ ref: "OI26-00003", amount: 6000, account: "بيع أصول", asset: "FA-0003", payer: "", date: "2026-12-04" }),
  r({ ref: "OI26-00004", amount: 500, status: "reversed" }),
];

describe("other income page", () => {
  it("cards: live only, biggest item and its share", () => {
    const k = incomeKpis(rows);
    expect(k.total).toEqual({ EGP: 10000 });
    expect(k.count).toBe(3);
    expect(k.avg.EGP).toBeCloseTo(3333.33, 2);
    expect(k.top).toEqual({ item: "بيع أصول", amount: 6000, share: 60 });
    expect(k.cancelled).toBe(1);
  });
  it("filters work together", () => {
    expect(filterIncome(rows, { ...NO_INCOME_FILTERS, item: "عمولات" })).toHaveLength(1);
    expect(filterIncome(rows, { ...NO_INCOME_FILTERS, cash: "حساب الشركة CIB" })).toHaveLength(3);
    expect(filterIncome(rows, { ...NO_INCOME_FILTERS, payer: "اكتوبر" })).toHaveLength(1);
    expect(filterIncome(rows, { ...NO_INCOME_FILTERS, ref: "FA-0003" })).toHaveLength(1);
    expect(filterIncome(rows, { ...NO_INCOME_FILTERS, item: "عمولات", cash: "حساب الشركة CIB" })).toHaveLength(0);
  });
  it("sorting, the line's text and the report", () => {
    expect(sortIncome(rows, { key: "amount", dir: "desc" })[0]!.ref).toBe("OI26-00003");
    expect(sortIncome(rows, { key: "date", dir: "desc" })[0]!.ref).toBe("OI26-00003");
    expect(incomeWhy(rows[2]!)).toBe("بيع الأصل FA-0003");
    expect(incomeWhy(rows[0]!)).toBe("فوايد بنكية");
    expect(incomeReportRows(rows)[3]![8]).toBe("ملغي");
  });
});
