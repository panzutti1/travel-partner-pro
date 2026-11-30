import { describe, expect, it } from "vitest";
import { form41Lines, missingTax, previousQuarter, quarterOf, quarterRange, type Form41 } from "@/features/wht/form41";

describe("نموذج 41", () => {
  it("quarters", () => {
    expect(quarterOf("2026-11-30")).toEqual({ year: 2026, quarter: 4 });
    expect(quarterOf("2026-01-01")).toEqual({ year: 2026, quarter: 1 });
    expect(previousQuarter({ year: 2026, quarter: 1 })).toEqual({ year: 2025, quarter: 4 });
    expect(previousQuarter({ year: 2026, quarter: 4 })).toEqual({ year: 2026, quarter: 3 });
    expect(quarterRange(2026, 1)).toEqual({ from: "2026-01-01", to: "2026-03-31" });
    expect(quarterRange(2028, 1)).toEqual({ from: "2028-01-01", to: "2028-03-31" });
    expect(quarterRange(2026, 2)).toEqual({ from: "2026-04-01", to: "2026-06-30" });
    expect(quarterRange(2026, 4)).toEqual({ from: "2026-10-01", to: "2026-12-31" });
  });
  it("rows for the accountant", () => {
    const f = {
      year: 2026, quarter: 4, from: "2026-10-01", to: "2026-12-31", due: "2027-01-31", total: 226.31, remitted: 0,
      payments: [], ledger_balance: 0,
      rows: [{ party_id: "a", code: "S1", name: "اورينت تورز", tax_id: "200/046/926", address: "", kind: "خدمات", rate: 3,
               count: 1, gross: 8600, base: 7543.86, amount: 226.31, first: "2026-11-11", last: "2026-11-11", notices: "2026/0001" },
             { party_id: "b", code: "S2", name: "مورد", tax_id: "", address: "", kind: "خدمات", rate: null,
               count: 2, gross: 100, base: 87.72, amount: 2.63, first: "", last: "", notices: null }],
    } as Form41;
    const l = form41Lines(f);
    expect(l[0]).toEqual([1, "اورينت تورز", "200/046/926", "", "خدمات", 1, 8600, 7543.86, "3%", 226.31, "2026/0001"]);
    expect(l[1]?.[2]).toBe("—");
    expect(l[1]?.[8]).toBe("متعدد");
    expect(missingTax(f)).toBe(1);
  });
});
