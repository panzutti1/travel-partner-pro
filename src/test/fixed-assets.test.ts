import { describe, expect, it } from "vitest";
import {
  autoAccum,
  lastMonthEnd,
  lifeLabel,
  monthlyAmount,
  monthsBetween,
  monthsLeft,
  totals,
  usedShare,
  type Asset,
} from "@/features/fixed-assets/model";

const asset = (p: Partial<Asset>): Asset => ({
  id: "a",
  code: "FA-0001",
  name: "x",
  account_id: "c",
  category: "c",
  account_code: "1510",
  cost: 36000,
  salvage: 0,
  life_months: 36,
  in_service: "2026-08-10",
  source: "purchase",
  document_ref: null,
  document_status: "posted",
  opening_accum: 0,
  opening_as_of: null,
  accum: 3000,
  book_value: 33000,
  last_month: "2026-10-01",
  next_amount: 1000,
  ends_on: "2029-07-31",
  serial: "",
  location: "",
  custodian_id: null,
  custodian: null,
  notes: "",
  status: "active",
  disposed_on: null,
  disposal_reason: "",
  ...p,
});

describe("fixed assets model", () => {
  it("counts months and labels lives", () => {
    expect(monthsBetween("2024-11-01", "2026-10-31")).toBe(23);
    expect(monthsBetween("2026-11-05", "2026-11-30")).toBe(0);
    expect(lifeLabel(36)).toBe("3 سنين");
    expect(lifeLabel(12)).toBe("سنة");
    expect(lifeLabel(24)).toBe("سنتين");
    expect(lifeLabel(18)).toBe("سنة ونص");
    expect(lifeLabel(7)).toBe("7 شهر");
  });

  it("spreads cost minus salvage evenly", () => {
    expect(monthlyAmount(36000, 0, 36)).toBe(1000);
    expect(monthlyAmount(10000, 1000, 60)).toBe(150);
    expect(monthlyAmount(100, 100, 12)).toBe(0);
  });

  it("matches the server for an old asset (fa_auto_accum)", () => {
    const today = "2026-11-05";
    expect(lastMonthEnd(today)).toBe("2026-10-31");
    expect(lastMonthEnd("2026-01-15")).toBe("2025-12-31");
    // bought 24 months ago: 600,000 over 5 years → 240,000, 36 months left
    expect(autoAccum(600000, 0, 60, "2024-11-01", today)).toBe(240000);
    expect(monthsLeft(60, "2024-11-01", today)).toBe(36);
    // older than its life: fully depreciated
    expect(autoAccum(30000, 0, 36, "2020-01-01", today)).toBe(30000);
    expect(monthsLeft(36, "2020-01-01", today)).toBe(0);
    // bought this month: nothing yet
    expect(autoAccum(30000, 0, 36, "2026-11-02", today)).toBe(0);
    expect(monthsLeft(36, "2026-11-02", today)).toBe(36);
  });

  it("totals active assets only", () => {
    const t = totals([
      asset({}),
      asset({ status: "disposed", cost: 999, accum: 999, book_value: 0, next_amount: 0 }),
    ]);
    expect(t).toEqual({ count: 1, cost: 36000, accum: 3000, book: 33000, monthly: 1000 });
    expect(usedShare(asset({}))).toBeCloseTo(1 / 12);
    expect(usedShare(asset({ accum: 40000 }))).toBe(1);
  });
});
