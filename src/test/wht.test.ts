import { describe, expect, it } from "vitest";
import { noticeData, noticeGaps, periodWords, whtBase, whtCalc, type WhtNotice } from "@/features/wht/model";

describe("withholding tax maths (owner 2026-11-30)", () => {
  it("VAT-inclusive price: 100 → 87.72 → 2.63 → transfer 97.37", () => {
    expect(whtBase(100)).toBe(87.72);
    expect(whtCalc(100, 3)).toBe(2.63);
    expect(Math.round((100 - whtCalc(100, 3)) * 100) / 100).toBe(97.37);
  });
  it("the company's own notice: 8,600 → 226.31 (piasters cut, not rounded)", () => {
    expect(whtBase(8600)).toBe(7543.86);
    expect(whtCalc(8600, 3)).toBe(226.31);
  });
  it("price without VAT or another rate", () => {
    expect(whtCalc(100, 3, false)).toBe(3);
    expect(whtCalc(1000, 1)).toBe(8.77);
    expect(whtCalc(1000, 5)).toBe(43.85);
    expect(whtCalc(1000, 3)).toBe(26.31);
  });
  it("never rounds up", () => {
    for (const g of [1, 37, 99.99, 1234.56, 50000, 1072000]) {
      const exact = (Math.round((g / 1.14) * 100) / 100) * 0.03;
      expect(whtCalc(g, 3)).toBeLessThan(exact + 1e-9);
      expect(exact - whtCalc(g, 3)).toBeLessThan(0.0100001);
    }
  });
});

describe("notice wording", () => {
  it("period in words", () => {
    expect(periodWords("2026-01-01", "2026-12-31")).toBe("عام 2026");
    expect(periodWords("2026-11-01", "2026-11-30")).toBe("شهر نوفمبر 2026");
    expect(periodWords("2026-02-01", "2026-11-30")).toBe("الفترة من 2026/02/01 إلى 2026/11/30");
  });
  it("a final notice becomes a paper", () => {
    const n = {
      id: "x",
      no: "2026/0001",
      scope: "period",
      reservation_ref: null,
      date_from: "2026-01-01",
      date_to: "2026-12-31",
      gross: "8600.00",
      base: "7543.86",
      amount: "226.31",
      rate: "3.00",
      supplier_name: "اورينت تورز",
      supplier_tax_id: "200/046/926",
      status: "final",
      void_reason: null,
      issued_at: "2026-11-11T10:00:00Z",
      issued_by_name: null,
      entries: [],
      company: { name: "x", legal_name: "", tax_id: "", commercial_registration: "", logo_path: null },
    } as unknown as WhtNotice;
    const d = noticeData(n);
    expect(d.amount).toBe(226.31);
    expect(d.about).toBe("عن عام 2026");
    expect(d.date).toBe("2026-11-11");
    expect(d.preliminary).toBe(false);
  });
  it("lists what a proper notice is missing", () => {
    expect(noticeGaps({ name: "", legal_name: "", tax_id: "", commercial_registration: "", logo_path: null }, "")).toHaveLength(3);
    expect(noticeGaps({ name: "", legal_name: "", tax_id: "1", commercial_registration: "2", logo_path: null }, "3")).toHaveLength(0);
  });
});
