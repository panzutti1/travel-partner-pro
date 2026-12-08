import { describe, expect, it } from "vitest";
import { cardTotals, change, filterAccounts, isInternal } from "@/features/cash-balances/model";
import type { AccountSummary, CashPeriod } from "@/features/finance/api";

const acc = (over: Partial<AccountSummary>): AccountSummary =>
  ({
    id: "a1",
    code: "CAIRO-CASH",
    name: "الخزينة الرئيسية",
    kind: "cashbox",
    currency: "EGP",
    is_active: true,
    balance: 1000,
    inflow: 0,
    outflow: 0,
    movements: 1,
    last_movement: null,
    ...over,
  }) as AccountSummary;
const per = (
  id: string,
  inflow: number,
  outflow: number,
  n: number,
  pi = 0,
  po = 0,
  pn = 0,
): CashPeriod => ({
  account_id: id,
  inflow,
  outflow,
  movements: n,
  prev_inflow: pi,
  prev_outflow: po,
  prev_movements: pn,
});

describe("cash balances board (owner 2026-12-05)", () => {
  const list = [
    acc({}),
    acc({ id: "a2", code: "CIB-1", name: "بنك CIB", kind: "bank", balance: 5000 }),
    acc({ id: "a3", code: "NET-EGP", name: "مقاصة", kind: "bank", balance: 900 }),
    acc({ id: "a4", code: "VOD", name: "فودافون", kind: "wallet", balance: 0, is_active: false }),
  ];
  const period = new Map([
    ["a1", per("a1", 300, 100, 3, 200, 50, 2)],
    ["a2", per("a2", 700, 0, 1, 300, 0, 1)],
    ["a3", per("a3", 99999, 99999, 40)],
  ]);

  it("cards leave the internal NET accounts out", () => {
    expect(isInternal(list[2]!)).toBe(true);
    const t = cardTotals(list, period);
    expect(t.balance).toEqual({ EGP: 6000 });
    expect(t.inflow).toEqual({ EGP: 1000 });
    expect(t.outflow).toEqual({ EGP: 100 });
    expect(t.movements).toBe(4);
    expect(t.prevMovements).toBe(3);
    expect(change(1000, 500)).toBe(100);
    expect(change(5, 0)).toBeNull();
  });

  it("filters: kind, status, search, moved, internal", () => {
    const base = {
      q: "",
      kind: "",
      status: "active" as const,
      currency: "",
      moved: false,
      internal: true,
    };
    expect(filterAccounts(list, base, period).map((a) => a.id)).toEqual(["a1", "a2", "a3"]);
    expect(filterAccounts(list, { ...base, internal: false }, period).map((a) => a.id)).toEqual([
      "a1",
      "a2",
    ]);
    expect(filterAccounts(list, { ...base, kind: "bank" }, period).map((a) => a.id)).toEqual([
      "a2",
      "a3",
    ]);
    expect(filterAccounts(list, { ...base, status: "" }, period).length).toBe(4);
    expect(filterAccounts(list, { ...base, status: "inactive" }, period).map((a) => a.id)).toEqual([
      "a4",
    ]);
    expect(filterAccounts(list, { ...base, q: "الخزينه" }, period).map((a) => a.id)).toEqual([
      "a1",
    ]);
    expect(
      filterAccounts(list, { ...base, status: "", moved: true }, period).map((a) => a.id),
    ).toEqual(["a1", "a2", "a3"]);
  });

  it("the cards follow the shown accounts; NET-… only when they alone are shown (owner 2026-12-08)", () => {
    const shown = [
      acc({ id: "s", code: "CAIRO-CASH", balance: 500 }),
      acc({ id: "n", code: "NET-EGP", balance: 70 }),
    ];
    expect(cardTotals(shown, undefined).balance).toEqual({ EGP: 500 });
    expect(cardTotals([shown[1]!], undefined, { internal: true }).balance).toEqual({ EGP: 70 });
    expect(cardTotals([], undefined).balance).toEqual({});
  });
});
