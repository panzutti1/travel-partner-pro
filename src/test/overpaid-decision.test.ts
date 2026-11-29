import { describe, expect, it } from "vitest";
import { overpaidProblem, overpaidRefund, type OverpaidForm } from "@/features/cancellations/model";

const base: OverpaidForm = {
  way: "",
  refund: "27600",
  source: "bank",
  cashbox: "",
  payeeName: "",
  payeeBank: "",
  payeeAccount: "",
  note: "",
};
const o = { amount: 27600, open_withdrawal: null };

describe("money back from a booking that went down — finance decides (owner 2026-11-29)", () => {
  it("needs a choice", () => {
    expect(overpaidProblem(o, base, false)).toContain("اختار");
    expect(overpaidProblem(o, { ...base, way: "balance" }, false)).toBe("");
  });
  it("refund: amount within what came back, and where to send it", () => {
    const f = { ...base, way: "refund" as const };
    expect(overpaidProblem(o, { ...f, refund: "30000" }, true)).toContain("أكبر");
    expect(overpaidProblem(o, { ...f, refund: "0" }, true)).toContain("اكتب المبلغ");
    expect(overpaidProblem(o, f, false)).toContain("حساب العميل");
    expect(overpaidProblem(o, f, true)).toBe("");
    expect(overpaidProblem(o, { ...f, source: "cashbox" }, true)).toContain("الخزينة");
    expect(overpaidProblem({ ...o, open_withdrawal: "TQ1" }, f, true)).toContain("طلب سحب مفتوح");
  });
  it("builds the refund payload", () => {
    expect(overpaidRefund({ ...base, way: "balance" })).toEqual({});
    expect(overpaidRefund({ ...base, way: "refund", refund: "٢٠٠٠٠", payeeAccount: " 55 " })).toEqual({
      amount: 20000,
      source_kind: "bank",
      source_account: "",
      payee_name: "",
      payee_bank: "",
      payee_account: "55",
    });
  });
});
