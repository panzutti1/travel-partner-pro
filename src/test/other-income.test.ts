import { describe, expect, it } from "vitest";
import { byAccount, incomeTotals, type IncomeRow } from "@/features/other-income/model";

const row = (p: Partial<IncomeRow>): IncomeRow => ({
  id: "x",
  ref: "OI26-00001",
  date: "2026-11-05",
  amount: 0,
  currency: "EGP",
  status: "posted",
  account_id: "a",
  account: "إيرادات أخرى",
  cash: "بنك",
  cost_center: null,
  payer: "",
  notes: "",
  receipt_path: "",
  asset: null,
  ...p,
});

describe("other income model", () => {
  it("totals what is still on the books, per currency", () => {
    expect(
      incomeTotals([
        row({ amount: 2500 }),
        row({ amount: 1000.1, status: "reversed" }),
        row({ amount: 35000, account: "أرباح بيع أصول" }),
        row({ amount: 100, currency: "USD" }),
      ]),
    ).toEqual({ EGP: 37500, USD: 100 });
  });
  it("groups by account, biggest first", () => {
    expect(
      byAccount(
        [row({ amount: 2500 }), row({ amount: 35000, account: "بيع" }), row({ amount: 500 })],
        "EGP",
      ),
    ).toEqual([
      { account: "بيع", amount: 35000 },
      { account: "إيرادات أخرى", amount: 3000 },
    ]);
  });
});
