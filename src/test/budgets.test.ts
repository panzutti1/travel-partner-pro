import { describe, expect, it } from "vitest";
import {
  changedRows,
  grow,
  isBad,
  monthsPassed,
  rowFigures,
  spread,
  totals,
  variance,
  type BudgetAccount,
} from "@/features/budgets/model";

const z = () => Array(12).fill(0) as number[];
const acc = (p: Partial<BudgetAccount>): BudgetAccount => ({
  id: "a",
  code: "6200",
  name: "إيجار",
  type: "expense",
  is_active: true,
  budget: z(),
  actual: z(),
  last_year: z(),
  ...p,
});

describe("budgets model", () => {
  it("spreads a year evenly, cents to December", () => {
    const s = spread(100000);
    expect(s).toHaveLength(12);
    expect(s[0]).toBe(8333.33);
    expect(s[11]).toBe(8333.37);
    expect(s.reduce((a, b) => a + b, 0)).toBeCloseTo(100000, 2);
  });
  it("grows last year's actuals", () => {
    expect(grow([1000, 0, 2500, ...Array(9).fill(0)], 10).slice(0, 3)).toEqual([1100, 0, 2750]);
  });
  it("counts the months behind us", () => {
    expect(monthsPassed(2025, "2026-11-05")).toBe(12);
    expect(monthsPassed(2026, "2026-11-05")).toBe(11);
    expect(monthsPassed(2027, "2026-11-05")).toBe(0);
  });
  it("reads variance the right way for income and spending", () => {
    expect(variance("expense", 10000, 12000)).toBe(-2000);
    expect(isBad("expense", 10000, 12000)).toBe(true);
    expect(variance("revenue", 10000, 12000)).toBe(2000);
    expect(isBad("revenue", 10000, 12000)).toBe(false);
    expect(isBad("revenue", 10000, 8000)).toBe(true);
    expect(isBad("expense", 0, 500)).toBe(true);
  });
  it("adds up to the month and the year, and the net profit", () => {
    const rent = acc({
      budget: Array(12).fill(10000),
      actual: [9000, 11000, 13500, ...Array(9).fill(0)],
    });
    expect(rowFigures(rent, 3)).toEqual({
      budget: 30000,
      actual: 33500,
      variance: -3500,
      year: 120000,
      bad: true,
    });
    const rev = acc({
      id: "r",
      type: "revenue",
      budget: Array(12).fill(50000),
      actual: [60000, 40000, 50000, ...Array(9).fill(0)],
    });
    const t = totals([rent, rev], 3);
    expect(t.net).toEqual({ budget: 120000, actual: 116500 });
  });
  it("sends only the rows that changed", () => {
    const a = acc({ budget: Array(12).fill(10000) });
    expect(changedRows([a], { a: Array(12).fill(10000) })).toEqual([]);
    expect(changedRows([a], { a: [12000, ...Array(11).fill(10000)] })[0]?.months[0]).toBe(12000);
  });
});
