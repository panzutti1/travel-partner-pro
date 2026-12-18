import { describe, expect, it } from "vitest";
import {
  isNotCompanyMoney,
  isPartnerLoan,
  partnerOwed,
  readPartnerLoans,
  repayProblem,
} from "@/features/partner-loan/model";
import { cardTotals } from "@/features/cash-balances/model";
import { accountCards } from "@/features/cash-accounts/model";
import type { AccountSummary } from "@/features/finance/api";

describe("partner loan («حساب تمويل الشريك»)", () => {
  it("is told by its PL- code", () => {
    expect(isPartnerLoan({ code: "PL-ATEF" })).toBe(true);
    expect(isPartnerLoan({ code: "CIB-01" })).toBe(false);
    expect(isPartnerLoan(null)).toBe(false);
    expect(isNotCompanyMoney({ code: "NET-EGP" })).toBe(true);
    expect(isNotCompanyMoney({ code: "PL-ATEF" })).toBe(true);
    expect(isNotCompanyMoney({ code: "SAFE" })).toBe(false);
  });

  it("shows what the company owes as a plain number", () => {
    expect(partnerOwed(-70000)).toBe(70000);
    expect(partnerOwed(0)).toBe(0);
    expect(partnerOwed(5)).toBe(0);
  });

  it("never repays more than the debt", () => {
    expect(repayProblem(0, 100)).not.toBe("");
    expect(repayProblem(150, 100)).toContain("أكبر");
    expect(repayProblem(100, 100)).toBe("");
  });

  it("reads the server list", () => {
    const [l] = readPartnerLoans([
      {
        id: "a",
        code: "PL-ATEF",
        name: "عاطف",
        currency: "EGP",
        owed: "700",
        lent: 1050,
        repaid: 350,
        movements: 4,
      },
    ]);
    expect(l).toMatchObject({
      owed: 700,
      lent: 1050,
      repaid: 350,
      movements: 4,
      is_active: true,
      last_move: null,
    });
    expect(readPartnerLoans(null)).toEqual([]);
  });

  it("stays out of the company's cash totals", () => {
    const acc = (id: string, code: string, balance: number) =>
      ({
        id,
        code,
        name: code,
        kind: "wallet",
        currency: "EGP",
        balance,
        is_active: true,
      }) as unknown as AccountSummary;
    const t = cardTotals([acc("1", "SAFE", 1000), acc("2", "PL-ATEF", -70000)], undefined);
    expect(t.balance["EGP"]).toBe(1000);
    const c = accountCards(
      [
        {
          id: "1",
          code: "SAFE",
          name: "خزنة",
          kind: "cashbox",
          currency: "EGP",
          is_active: true,
          bank_name: null,
        },
        {
          id: "2",
          code: "PL-ATEF",
          name: "عاطف",
          kind: "wallet",
          currency: "EGP",
          is_active: true,
          bank_name: null,
        },
      ] as never,
      new Map([
        ["1", 1000],
        ["2", -70000],
      ]),
    );
    expect(c.total["EGP"]).toBe(1000);
    expect(c.active).toBe(1);
  });
});
