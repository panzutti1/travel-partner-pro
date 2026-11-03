import { describe, expect, it } from "vitest";
import {
  balanceSheet,
  buildTree,
  draftProblem,
  draftTotals,
  emptyLine,
  flatten,
  fmt,
  groupProfit,
  incomeStatement,
  monthEnd,
  monthsBetween,
  natural,
  nextCode,
  periods,
  profitTotals,
  readLedgerSearch,
  toCsv,
  withRunning,
  type Account,
  type LedgerLine,
  type ProfitRow,
} from "@/features/ledger/model";

const acc = (code: string, type: string, p: Partial<Account> = {}): Account => ({
  id: `a${code}`,
  code,
  name: `حساب ${code}`,
  type,
  parent_id: null,
  is_group: false,
  system_key: null,
  is_cash: false,
  is_active: true,
  notes: "",
  balance: 0,
  lines: 0,
  ...p,
});

// A tiny chart: cash (bank) / customers / suppliers / capital / revenue / cost / salaries
const chart: Account[] = [
  acc("1", "asset", { is_group: true, system_key: "assets" }),
  acc("11", "asset", { is_group: true, parent_id: "a1", system_key: "cash" }),
  acc("112001", "asset", { parent_id: "a11", is_cash: true, name: "بنك CIB" }),
  acc("1200", "asset", { parent_id: "a1", system_key: "customers", name: "العملاء" }),
  acc("2", "liability", { is_group: true }),
  acc("2100", "liability", { parent_id: "a2", system_key: "suppliers", name: "الموردين" }),
  acc("3", "equity", { is_group: true }),
  acc("3100", "equity", { parent_id: "a3", name: "رأس المال" }),
  acc("4", "revenue", { is_group: true }),
  acc("4100", "revenue", { parent_id: "a4", system_key: "rev_stay", name: "إيرادات الفنادق" }),
  acc("5", "cost", { is_group: true }),
  acc("5100", "cost", { parent_id: "a5", system_key: "cost_stay", name: "تكلفة الفنادق" }),
  acc("6", "expense", { is_group: true }),
  acc("6100", "expense", { parent_id: "a6", name: "مرتبات" }),
];

describe("chart of accounts", () => {
  it("groups sum what is under them", () => {
    const tree = buildTree(
      chart,
      new Map([
        ["a112001", 700],
        ["a1200", 300],
      ]),
    );
    const flat = flatten(tree);
    expect(flat.find((n) => n.id === "a1")?.total).toBe(1000);
    expect(flat.find((n) => n.id === "a11")?.total).toBe(700);
    expect(flat.find((n) => n.id === "a112001")?.depth).toBe(2);
    expect(flatten(tree, new Set(["a1"])).some((n) => n.id === "a1200")).toBe(false);
  });
  it("shows balances on the account's own side", () => {
    expect(natural("asset", 500)).toBe(500);
    expect(natural("revenue", -500)).toBe(500);
    expect(natural("liability", -200)).toBe(200);
  });
  it("suggests the next free code under a group", () => {
    expect(
      nextCode(
        chart.find((a) => a.code === "6")!,
        chart,
      ),
    ).toBe("6200");
    expect(nextCode(acc("61", "expense", { is_group: true }), chart)).toBe("6110");
  });
});

describe("income statement", () => {
  it("revenue − cost = gross; − expenses = net, per month", () => {
    const pl = incomeStatement(
      chart,
      [
        { account_id: "a4100", month: "2026-10-01", amount: -2000 },
        { account_id: "a5100", month: "2026-10-01", amount: 1400 },
        { account_id: "a4100", month: "2026-11-01", amount: -1000 },
        { account_id: "a6100", month: "2026-11-01", amount: 500 },
      ],
      "2026-10-01",
      "2026-11-30",
    );
    expect(pl.months).toEqual(["2026-10-01", "2026-11-01"]);
    expect(pl.revenue).toBe(3000);
    expect(pl.gross).toBe(1600);
    expect(pl.net).toBe(1100);
    expect(pl.grossMonths).toEqual([600, 1000]);
    expect(pl.netMonths).toEqual([600, 500]);
    expect(pl.margin).toBe(36.67);
  });
  it("lists months across a year end", () => {
    expect(monthsBetween("2026-11-15", "2027-02-01")).toEqual([
      "2026-11-01",
      "2026-12-01",
      "2027-01-01",
      "2027-02-01",
    ]);
    expect(monthEnd("2028-02-01")).toBe("2028-02-29");
  });
});

describe("balance sheet", () => {
  it("splits customers and suppliers and balances with the period profit", () => {
    // bank 1500 (receipts) − 1000 paid to supplier; customers: 1 owes 300, 1 advanced 200;
    // supplier: owed 1400 − 1000 paid; revenue 2000, cost 1400; capital 0
    const closing = new Map([
      ["a112001", 500],
      ["a1200", 100],
      ["a2100", -400],
      ["a4100", -2000],
      ["a5100", 1400],
      ["a6100", 400],
    ]);
    const bs = balanceSheet(chart, closing, [
      { account: "customers", side: "debit", parties: 1, amount: 300 },
      { account: "customers", side: "credit", parties: 1, amount: -200 },
      { account: "suppliers", side: "credit", parties: 1, amount: -400 },
    ]);
    expect(bs.totalAssets).toBe(800);
    expect(bs.totalLiabilities).toBe(600);
    expect(bs.totalEquity).toBe(200);
    expect(bs.balanced).toBe(true);
    expect(bs.assets[1]?.lines.map((l) => l.label)).toContain("مستحق على العملاء");
    expect(bs.liabilities[0]?.lines.map((l) => l.label)).toContain("دفعات مقدمة من العملاء");
  });
});

describe("manual entry", () => {
  const l = (account: string, debit = "", credit = "", party = "") => ({
    ...emptyLine(),
    account,
    debit,
    credit,
    party,
  });
  it("says what is missing before posting", () => {
    expect(
      draftProblem("", "2026-11-03", [l("a6100", "5000"), l("a3100", "", "5000")], chart),
    ).toBe("اكتب بيان القيد");
    expect(draftProblem("x", "2026-11-03", [l("a6100", "5000")], chart)).toMatch("سطرين");
    expect(
      draftProblem("x", "2026-11-03", [l("a6100", "5000"), l("a3100", "", "4000")], chart),
    ).toMatch("متوازن");
    expect(
      draftProblem("x", "2026-11-03", [l("a1200", "100"), l("a4100", "", "100")], chart),
    ).toMatch("العميل");
    expect(
      draftProblem("x", "2026-11-03", [l("a6100", "5000"), l("a3100", "", "5,000")], chart),
    ).toBeNull();
    expect(draftTotals([l("a6100", "100.5"), l("a3100", "", "100.5")]).diff).toBe(0);
  });
});

describe("account ledger", () => {
  it("runs the balance on the natural side", () => {
    const line = (debit: number, credit: number) => ({ debit, credit }) as LedgerLine;
    expect(withRunning("asset", 100, [line(50, 0), line(0, 30)]).map((r) => r.balance)).toEqual([
      150, 120,
    ]);
    expect(
      withRunning("liability", -100, [line(0, 50), line(30, 0)]).map((r) => r.balance),
    ).toEqual([150, 120]);
  });
});

describe("booking profit", () => {
  const row = (p: Partial<ProfitRow>): ProfitRow => ({
    reservation_id: p.ref ?? "r",
    ref: "R1",
    status: "confirmed",
    customer_id: "c1",
    customer_name: "أحمد",
    created_by_name: "منى",
    start_date: "2026-11-10",
    end_date: "2026-11-12",
    kinds: ["stay"],
    currency: "EGP",
    sell: 1000,
    cost: 800,
    missing_cost: 0,
    paid: 0,
    supplier_paid: 0,
    is_demo: false,
    ...p,
  });
  const rows = [
    row({ ref: "R1" }),
    row({
      ref: "R2",
      customer_id: "c2",
      customer_name: "سارة",
      sell: 500,
      cost: 600,
      kinds: ["visa"],
    }),
    row({ ref: "R3", created_by_name: "علي", start_date: "2026-12-01" }),
  ];
  it("totals and groups", () => {
    expect(profitTotals(rows)).toEqual({ sell: 2500, cost: 2200, profit: 300, margin: 12 });
    const byCustomer = groupProfit(rows, "customer");
    expect(byCustomer[0]).toMatchObject({ label: "أحمد", count: 2, profit: 400 });
    expect(byCustomer[1]).toMatchObject({ label: "سارة", profit: -100 });
    expect(groupProfit(rows, "kind").map((g) => g.label)).toEqual(["فندق", "تأشيرة"]);
    expect(groupProfit(rows, "month").map((g) => g.key)).toEqual(["2026-12", "2026-11"]);
  });
});

describe("helpers", () => {
  it("formats amounts like accountants", () => {
    expect(fmt(-1234.5)).toBe("(1,234.50)");
    expect(fmt(0)).toBe("—");
  });
  it("reads only valid search params", () => {
    expect(readLedgerSearch({ from: "2026-01-01", to: "bad", cur: "usd", account: "x" })).toEqual({
      from: "2026-01-01",
    });
  });
  it("builds periods for today", () => {
    const p = periods("2026-11-03");
    expect(p.find((x) => x.key === "prev")).toMatchObject({ from: "2026-10-01", to: "2026-10-31" });
    expect(p.find((x) => x.key === "quarter")?.from).toBe("2026-10-01");
  });
  it("writes CSV that Excel opens in Arabic", () => {
    expect(toCsv(["أ", "ب"], [["x,y", 1]])).toBe('﻿أ,ب\n"x,y",1');
  });
});
