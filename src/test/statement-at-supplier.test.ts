import { describe, expect, it } from "vitest";
import { detail } from "./statement-fixture";
import { counts, paperModel, payText } from "@/features/statements/paper";
import { customerMoney } from "@/features/statements/customer-sheet";
import { totals } from "@/features/statements/model";
import type { StatementDetail, StatementMove } from "@/features/statements/api";

// «يُسدَّد لدى مقدم الخدمة»: the server marks the booking paid and adds a planned direct payment (owner 2026-11-22).
const planned: StatementMove = {
  id: "plan-b1",
  ref: "R26-00102",
  kind: "direct_payment",
  date: "2026-11-02",
  created_at: "2026-10-29T01:00:00Z",
  status: "planned",
  reversal_of: null,
  direction: "in",
  amount: 21100,
  method: "سداد مباشر لدى مقدم الخدمة",
  method_kind: "hotel_direct",
  account: null,
  account_kind: null,
  transfer_ref: "",
  counterparty: "",
  notes: "يُسدَّد لدى مقدم الخدمة عند تنفيذ الخدمة",
  check: null,
  bookings: [{ ref: "R26-00102", amount: 21100 }],
  by: null,
  planned: true,
};

function withPlan(d: StatementDetail): StatementDetail {
  return {
    ...d,
    bookings: d.bookings.map((b) =>
      b.id === "b1" ? { ...b, paid: Number(b.paid) + 21100, at_supplier: 21100 } : b,
    ),
    moves: [...d.moves, planned],
  };
}

describe("paid at the service provider — not owed to us", () => {
  it("the planned move counts on the papers and reads as paid at the provider", () => {
    expect(counts(planned, "customer")).toBe(true);
    expect(payText(planned, "customer")).toContain("مقدم الخدمة");
    expect(customerMoney(withPlan(detail)).some((r) => r.amount === 21100)).toBe(true);
  });
  it("the balance drops by the planned part on the view and on the paper", () => {
    const before = totals(detail).balance;
    expect(totals(withPlan(detail)).balance).toBeCloseTo(before - 21100);
    // the paper lists it with the payments (its closing balance comes from the running ledger, which has the line too)
    const pays = paperModel(withPlan(detail), [], "2026-11-01").payments;
    expect(pays.some((p) => p.id === "plan-b1" && !p.refund)).toBe(true);
  });
});
