import { describe, expect, it } from "vitest";
import {
  billDraftProblem,
  billDraftTotals,
  guessColumns,
  headerRow,
  mappingProblem,
  parseAmount,
  parseDate,
  pivotExpenses,
  spendAccounts,
  toBankRows,
} from "@/features/finance-controls/model";
import type { Account } from "@/features/ledger/model";

describe("bank statement import", () => {
  it("reads amounts the way banks write them", () => {
    expect(parseAmount("1,234.50")).toBe(1234.5);
    expect(parseAmount("(1,234.50)")).toBe(-1234.5);
    expect(parseAmount("-15")).toBe(-15);
    expect(parseAmount("1.234,50")).toBe(1234.5);
    expect(parseAmount("500.00 DR")).toBe(-500);
    expect(parseAmount("EGP 2,000")).toBe(2000);
    expect(Number.isNaN(parseAmount(""))).toBe(true);
    expect(parseAmount(42)).toBe(42);
  });
  it("reads dates day-first, ISO, Excel serials and month names", () => {
    expect(parseDate("03/11/2026")).toBe("2026-11-03");
    expect(parseDate("2026-11-03")).toBe("2026-11-03");
    expect(parseDate("3-11-26")).toBe("2026-11-03");
    expect(parseDate("03 Nov 2026")).toBe("2026-11-03");
    expect(parseDate(46329)).toBe("2026-11-03");
    expect(parseDate(new Date(Date.UTC(2026, 10, 3)))).toBe("2026-11-03");
    expect(parseDate("الإجمالي")).toBe("");
  });
  it("finds the header row and guesses the columns (Arabic or English)", () => {
    const rows = [
      ["CIB — كشف حساب"],
      [],
      ["التاريخ", "البيان", "رقم العملية", "مدين", "دائن", "الرصيد"],
      ["01/11/2026", "تحويل من شركة النيل", "TRX-881", "", "18,500.00", "120,000.00"],
      ["02/11/2026", "رسوم", "", "15.00", "", "119,985.00"],
      ["", "الإجمالي", "", "15.00", "18,500.00", ""],
    ];
    const h = headerRow(rows);
    expect(h).toBe(2);
    const map = guessColumns(rows[h]!.map(String));
    expect(map).toMatchObject({
      date: 0,
      description: 1,
      reference: 2,
      debit: 3,
      credit: 4,
      balance: 5,
    });
    expect(mappingProblem(map)).toBeNull();
    const out = toBankRows(rows.slice(h + 1), map);
    expect(out.skipped).toBe(1);
    expect(out.rows).toEqual([
      {
        date: "2026-11-01",
        description: "تحويل من شركة النيل",
        reference: "TRX-881",
        amount: 18500,
        balance: 120000,
      },
      { date: "2026-11-02", description: "رسوم", reference: "", amount: -15, balance: 119985 },
    ]);
  });
  it("works with a single signed amount column", () => {
    const map = guessColumns(["Date", "Description", "Amount"]);
    expect(map).toMatchObject({ date: 0, description: 1, amount: 2 });
    expect(toBankRows([["2026-11-01", "x", "-200"]], map).rows[0]?.amount).toBe(-200);
    expect(mappingProblem({ description: 1 })).toMatch("التاريخ");
  });
});

describe("expenses", () => {
  it("pivots spending by account and cost centre", () => {
    const p = pivotExpenses([
      { account_id: "rent", cost_center_id: "c1", month: "2026-10-01", amount: 1000 },
      { account_id: "rent", cost_center_id: "c1", month: "2026-11-01", amount: 1000 },
      { account_id: "ads", cost_center_id: "c2", month: "2026-11-01", amount: 3000 },
      { account_id: "ads", cost_center_id: null, month: "2026-11-01", amount: 500 },
    ]);
    expect(p.cols).toEqual(["c1", "c2", ""]);
    expect(p.lines[0]).toEqual({ account: "ads", cells: [0, 3000, 500], total: 3500 });
    expect(p.colTotals).toEqual([2000, 3000, 500]);
    expect(p.total).toBe(5500);
  });
  it("offers expense accounts and fixed assets only", () => {
    const a = (id: string, code: string, type: string, parent: string | null, group = false) =>
      ({
        id,
        code,
        name: id,
        type,
        parent_id: parent,
        is_group: group,
        is_active: true,
      }) as Account;
    const list = spendAccounts([
      a("g15", "15", "asset", null, true),
      a("pc", "1510", "asset", "g15"),
      a("cust", "1200", "asset", null),
      a("rent", "6200", "expense", null),
      a("rev", "4100", "revenue", null),
    ]);
    expect(list.map((x) => x.id)).toEqual(["pc", "rent"]);
  });
});

describe("supplier bills", () => {
  const l = (expected: number | null, billed: string, picked = true) => ({
    line_id: "x",
    expected,
    billed,
    picked,
  });
  it("totals what is ticked and counts differences", () => {
    const t = billDraftTotals([
      l(1400, "1500"),
      l(800, "800"),
      l(500, "500", false),
      l(null, "300"),
    ]);
    expect(t).toEqual({ count: 3, billed: 2600, expected: 2200, diff: 400, diffs: 2 });
  });
  it("says what is missing", () => {
    expect(billDraftProblem("", "2026-11-03", [l(1, "1")])).toMatch("رقم");
    expect(billDraftProblem("INV-1", "2026-11-03", [l(1, "1", false)])).toMatch("علّم");
    expect(billDraftProblem("INV-1", "2026-11-03", [l(1, "")])).toMatch("مبلغ");
    expect(billDraftProblem("INV-1", "2026-11-03", [l(1, "1")])).toBeNull();
  });
});
