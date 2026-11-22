import { describe, expect, it } from "vitest";
import { emptyRefund, refundPayload, refundProblem } from "@/features/new-booking/RefundPanel";

describe("amend refund details", () => {
  it("needs holder, number, bank and the pledge for a new account", () => {
    expect(refundProblem(emptyRefund)).toMatch(/اسم صاحب/);
    const r = { ...emptyRefund, holder: "أحمد", number: "123", bank: "CIB" };
    expect(refundProblem(r)).toMatch(/تتعهد/);
    expect(refundProblem({ ...r, pledge: true })).toBeNull();
  });
  it("a saved account only needs the pledge", () => {
    const r = { ...emptyRefund, accountId: "a1" };
    expect(refundProblem(r)).toMatch(/تتعهد/);
    expect(refundPayload({ ...r, pledge: true })).toEqual({ account_id: "a1", pledge: true });
  });
});
