import { describe, expect, it } from "vitest";
import { collectionAmount, fitTargets, targetProblem, type CollectionOption } from "@/features/new-booking/collection-targets";
import { emptyPay, payPayload, payProblem, paySummary, restorePay, type LinePay } from "@/features/new-booking/payment";
const option = (key: string, supplier: string, total: number): CollectionOption => ({ key, supplier_id: supplier, supplier_key: supplier, supplier_name: supplier, title: key, period: "", currency: "EGP", total, planned: 0 });
const rows: LinePay[] = [
  { key: 1, total: 1000, currency: "EGP", terms: null, arrivalOk: true, hotelCap: 1000, collector: option("1", "A", 1000) },
  { key: 2, total: 600, currency: "EGP", terms: null, arrivalOk: true, hotelCap: 600, collector: option("2", "B", 600) },
];
const target = (key: string, amount: string, supplierId = "A") => ({ key, amount, supplierId });
const base = () => ({ ...emptyPay(), collectionScoped: true, dueDate: "2099-01-01" });
describe("explicit collecting supplier", () => {
  it("1000 at A + 600 with us leaves B's supplier plan at zero", () => {
    const pay = { ...base(), split: true, installments: [
      { key: 1, date: "2099-01-01", amount: "1000", way: "hotel" as const, targets: [target("1", "1000")] },
      { key: 2, date: "2099-01-02", amount: "600", way: "transfer" as const },
    ] };
    const s = paySummary(rows, pay, "EGP", 0);
    expect(s.parts[1]?.hotel).toBe(1000); expect(s.parts[2]?.hotel ?? 0).toBe(0); expect(s.later).toBe(600);
    expect(payProblem(rows, pay, "EGP", 0)).toBeNull();
    expect(payPayload(rows, pay, "EGP", 0, { transfer: 1, cash: 1 }, "cash").group).toMatchObject({ collection_explicit: true, collection_items: [{ targets: [{ line_index: 0, supplier_id: "A", amount: 1000 }] }, { way: "transfer", amount: 600 }] });
  });
  it("card order does not choose the collecting supplier", () => {
    const pay = { ...base(), restWay: "hotel" as const, laterAmount: "600", laterTargets: [target("2", "600", "B")] };
    const s = paySummary([...rows].reverse(), pay, "EGP", 0);
    expect(s.parts[1]?.hotel ?? 0).toBe(0); expect(s.parts[2]?.hotel).toBe(600); expect(s.planDebt).toBe(1000);
  });
  it("two suppliers retain separate amounts on separate instalments", () => {
    const s = paySummary(rows, { ...base(), split: true, installments: [{ key: 1, date: "2099-01-01", amount: "1000", way: "hotel", targets: [target("1", "1000")] }, { key: 2, date: "2099-01-02", amount: "600", way: "hotel", targets: [target("2", "600", "B")] }] }, "EGP", 0);
    expect(s.parts[1]?.hotel).toBe(1000); expect(s.parts[2]?.hotel).toBe(600);
  });
  it("a supplier with two periods receives only the chosen period", () => {
    const periods = rows.map((r) => ({ ...r, collector: option(String(r.key), "A", r.total ?? 0) }));
    const s = paySummary(periods, { ...base(), restWay: "hotel", laterAmount: "600", laterTargets: [target("2", "600")] }, "EGP", 0);
    expect(s.parts[1]?.hotel ?? 0).toBe(0); expect(s.parts[2]?.hotel).toBe(600);
  });
  it("actual payment at B never lands on A", () => {
    const s = paySummary(rows, { ...base(), now: true, supplier: { amount: "600", targets: [target("2", "600", "B")] }, restWay: "transfer" }, "EGP", 0);
    expect(s.parts[1]?.supplierNow ?? 0).toBe(0); expect(s.parts[2]?.supplierNow).toBe(600);
  });
  it("missing supplier cannot be submitted", () => expect(payProblem(rows, { ...base(), restWay: "hotel" }, "EGP", 0)).toBe("اختار عند أنهي مورد، وحدد مبلغ كل خدمة"));
  it("foreign supplier and removed service are rejected", () => {
    expect(targetProblem([target("1", "1000", "B")], 1000, rows.flatMap((r) => r.collector ? [r.collector] : []))).toBe("الخدمة أو المورد اتغير — راجع توزيع الدفعة");
    expect(targetProblem([target("3", "1000")], 1000, [option("1", "A", 1000)])).not.toBeNull();
  });
  it("planned extra stays outside the service price and retains the chosen target", () => {
    const p = payPayload(rows, { ...base(), restWay: "hotel", laterAmount: "1800", laterTargets: [target("1", "1800")] }, "EGP", 0, { transfer: 1, cash: 1 }, "cash");
    expect(p.lines[1]?.hotel).toBe(1000); expect(p.lines[2]?.hotel ?? 0).toBe(0);
    expect(p.group).toMatchObject({ collection_items: [{ amount: 1800, targets: [{ line_index: 0, amount: 1800 }] }] });
  });
  it("targets must add up exactly to the payment, in cents", () => {
    expect(targetProblem([target("1", "999.99")], 1000)).not.toBeNull();
    expect(targetProblem([target("1", "1000")], 1000)).toBeNull();
  });
  it("restoring a draft preserves supplier and service identifiers", () => {
    const p = restorePay({ ...base(), laterTargets: [target("2", "600", "B")], installments: [{ key: 1, date: "2099-01-01", amount: "600", way: "hotel", targets: [target("2", "600", "B")] }] });
    expect(p.laterTargets).toEqual([target("2", "600", "B")]); expect(p.installments[0]?.targets).toEqual([target("2", "600", "B")]);
  });
  it("Arabic digits and trimmed schedules retain the chosen service", () => {
    expect(collectionAmount("١٬٢٠٠.٥٠")).toBe(1200.5); expect(fitTargets([target("1", "1200")], 1000)).toEqual([target("1", "1000")]);
  });
});