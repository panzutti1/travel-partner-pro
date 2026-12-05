import { describe, expect, it } from "vitest";
import {
  NO_EXPENSE_FILTERS,
  activeExpenseFilters,
  applyExpenseFilters,
  dueRecurring,
  expenseKpis,
  sortExpenses,
} from "@/features/expenses/model";

const e = (o: Record<string, unknown>) =>
  ({
    id: "x",
    ref: "EX26-0001",
    doc_date: "2026-12-01",
    status: "posted",
    amount: 100,
    currency: "EGP",
    payee: "",
    notes: "",
    receipt_path: "",
    cash_account_id: "c",
    cash_account_name: "الخزينة الرئيسية",
    account_id: "rent",
    cost_center_id: null,
    cost_center_name: null,
    request_ref: null,
    request_text: null,
    request_receipt: null,
    created_by_name: null,
    ...o,
  }) as never;

const rows = [
  e({ id: "1", amount: 20000, notes: "إيجار ديسمبر", payee: "المالك" }),
  e({
    id: "2",
    account_id: "salary",
    amount: 7000,
    payee: "علية الحسيني",
    cost_center_id: "cai",
    ref: "EX26-0002",
  }),
  e({ id: "3", account_id: "salary", amount: 6500, status: "reversed", ref: "EX26-0003" }),
  e({
    id: "4",
    account_id: "ads",
    amount: 50,
    currency: "USD",
    cash_account_name: "CIB-924",
    ref: "EX26-0004",
    doc_date: "2026-12-04",
  }),
];
const name = (id: string) =>
  ({ rent: "6100 إيجار", salary: "6200 مرتبات", ads: "6300 إعلانات" })[id] ?? "";

describe("expenses page", () => {
  it("cards: live total per currency, count, biggest item in EGP", () => {
    const k = expenseKpis(rows);
    expect(k.total).toEqual({ EGP: 27000, USD: 50 });
    expect(k).toMatchObject({ count: 3, cancelled: 1, top: { account: "rent", amount: 20000 } });
  });
  it("filters", () => {
    const ids = (f: object, cur = "ALL") =>
      applyExpenseFilters(rows, { ...NO_EXPENSE_FILTERS, ...f }, cur, name).map(
        (x: { id: string }) => x.id,
      );
    expect(ids({}, "USD")).toEqual(["4"]);
    expect(ids({ account: "salary" })).toEqual(["2", "3"]);
    expect(ids({ center: "-" })).toEqual(["1", "3", "4"]);
    expect(ids({ center: "cai" })).toEqual(["2"]);
    expect(ids({ cash: "CIB-924" })).toEqual(["4"]);
    expect(ids({ status: "reversed" })).toEqual(["3"]);
    expect(ids({ q: "مرتبات" })).toEqual(["2", "3"]);
    expect(ids({ q: "ايجار" })).toEqual(["1"]);
    expect(activeExpenseFilters({ ...NO_EXPENSE_FILTERS, q: "x", status: "posted" })).toBe(2);
  });
  it("sort and due fixed expenses", () => {
    expect(
      sortExpenses(rows, { key: "amount", dir: "desc" }).map((x: { id: string }) => x.id),
    ).toEqual(["1", "2", "3", "4"]);
    expect(sortExpenses(rows, { key: "date", dir: "desc" })[0]).toMatchObject({ id: "4" });
    const d = dueRecurring([
      { id: "a", is_active: true, due: true, amount: 5000, currency: "EGP" },
      { id: "b", is_active: false, due: true, amount: 300, currency: "EGP" },
      { id: "c", is_active: true, due: false, amount: 900, currency: "EGP" },
    ] as never);
    expect(d.count).toBe(1);
    expect(d.total).toEqual({ EGP: 5000 });
  });
});
