import { describe, expect, it } from "vitest";
import { mergePayments } from "@/features/documents/model";

const pay = (ref: string, amount: number, over: Record<string, unknown> = {}) => ({
  ref,
  date: "2026-11-21",
  amount,
  currency: "EGP",
  account: "CIB",
  method: "تحويل بنكي",
  transfer_ref: "987987987",
  from_balance: false,
  created_at: "2026-11-21T17:12:03.120Z",
  ...over,
});

describe("بيان الحساب: one line per payment", () => {
  it("a transfer spread over two services is one line with both receipts", () => {
    const m = mergePayments([pay("RC26-00138", 205000), pay("RC26-00139", 295000)]);
    expect(m).toHaveLength(1);
    expect(m[0]).toMatchObject({ amount: 500000, refs: ["RC26-00138", "RC26-00139"] });
  });

  it("different transfers, or cash at another moment, stay apart", () => {
    const m = mergePayments([
      pay("RC1", 100, { transfer_ref: "A" }),
      pay("RC2", 200, { transfer_ref: "B" }),
      pay("RC3", 50, { transfer_ref: "", method: "كاش", created_at: "2026-11-21T10:00:00Z" }),
      pay("RC4", 60, { transfer_ref: "", method: "كاش", created_at: "2026-11-21T10:00:00Z" }),
      pay("RC5", 70, { transfer_ref: "", method: "كاش", created_at: "2026-11-21T12:00:00Z" }),
    ]);
    expect(m.map((x) => [x.refs.join("+"), x.amount])).toEqual([
      ["RC1", 100],
      ["RC2", 200],
      ["RC3+RC4", 110],
      ["RC5", 70],
    ]);
  });
});
