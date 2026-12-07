import { describe, expect, it } from "vitest";
import { moveRows } from "@/features/suppliers/moves";
import type { StatementDetail, StatementMove } from "@/features/statements/api";

const mv = (ref: string, date: string, over: Partial<StatementMove> = {}): StatementMove => ({
  id: ref,
  ref,
  kind: "supplier_payment",
  date,
  created_at: date,
  status: "posted",
  reversal_of: null,
  direction: "out",
  amount: 1000,
  method: "تحويل بنكي",
  method_kind: "bank_transfer",
  account: "حساب الشركة CIB",
  account_kind: "bank",
  transfer_ref: "FT1",
  counterparty: "",
  notes: "",
  check: null,
  bookings: [{ ref: "R26-00017", amount: 1000 }],
  by: "عاطف",
  ...over,
});

describe("supplier money moves (owner 2026-12-07)", () => {
  it("newest first, planned collections left out, internal netting account hidden", () => {
    const d = {
      side: "supplier",
      currency: "EGP",
      moves: [
        mv("PY1", "2026-12-01"),
        mv("PY2", "2026-12-07", {
          account: "حساب المقاصة الداخلي (EGP)",
          method: "مقاصة (عميل/مورد)",
        }),
        mv("plan-x", "2026-12-21", { status: "planned", planned: true }),
      ],
    } as unknown as StatementDetail;
    const rows = moveRows(d);
    expect(rows.map((r) => r.ref)).toEqual(["PY2", "PY1"]);
    expect(rows[0]!.account).toBe("");
    expect(rows[1]).toMatchObject({
      direction: "دفعناله",
      account: "حساب الشركة CIB",
      bookings: "R26-00017",
    });
  });
});
