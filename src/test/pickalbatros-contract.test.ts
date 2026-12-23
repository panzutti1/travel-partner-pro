import { describe, expect, it } from "vitest";
import { parsePickalbatros, type Page, type TextItem } from "../../supabase/functions/_shared/pickalbatros";

const item = (text: string, x: number, y: number, w = 30): TextItem => ({ text, x, y, w });
const sample: Page = {
  page: 8,
  items: [
    item("Hotel Name", 24, 40), item("Room Type", 106, 40),
    item("From", 170, 24), item("Till", 218, 24),
    item("From", 270, 24), item("Till", 318, 24), item("Gala Dinner", 766, 24),
    item("21-12-26", 168, 46), item("24-12-26", 216, 46),
    item("04-01-27", 168, 58), item("21-01-27", 216, 58),
    item("25-12-26", 268, 46), item("03-01-27", 316, 46),
    item("Pickalbatros Aqua", 16, 80, 75), item("Park Resort", 30, 94, 50),
    item("****", 38, 108),
    item("STD GV", 112, 95), item("9000.00 EGP", 181, 94, 60), item("15000.00 EGP", 281, 94, 60),
    item("Pickalbatros Aqua", 16, 120, 75), item("Blu Resort", 30, 134, 50), item("****", 38, 148),
    item("STD GV", 112, 135), item("9100.00 EGP", 181, 134, 60), item("15100.00 EGP", 281, 134, 60),
    item("X-MASS", 768, 122), item("4000.00 EGP", 763, 135, 60),
    item("Terms & Conditions", 18, 160),
    item("Rates are based on Hard All-Inclusive basis & commissionable 15% for travel agents.", 52, 172),
    item("▪ 2nd Child from 02.00 till 11.99 years old is free of charge.", 36, 185, 350),
  ],
};

describe("Pickalbatros contract preview", () => {
  it("separates two hotels' same-named rooms, expands repeated ranges, and isolates gala fees", () => {
    const result = parsePickalbatros([sample]);
    expect(result.hotels).toEqual(["Pickalbatros Aqua Park Resort", "Pickalbatros Aqua Blu Resort"]);
    expect(result.rates).toHaveLength(6);
    expect(result.rates.filter((r) => r.amount === 9000).map((r) => [r.from, r.to])).toEqual([
      ["2026-12-21", "2026-12-24"], ["2027-01-04", "2027-01-21"],
    ]);
    expect(result.rates.find((r) => r.amount === 9100)).toMatchObject({
      hotel: "Pickalbatros Aqua Blu Resort", room: "STD GV", commission: 15, page: 8,
    });
    expect(result.rates.some((r) => r.amount === 4000)).toBe(false);
    expect(result.rules).toContainEqual(expect.objectContaining({ kind: "gala", amount: 4000, percent: 0 }));
    expect(result.rules).toContainEqual(expect.objectContaining({ kind: "child", status: "review", child: 2, basis: "free" }));
  });

  it("flags an unpaired date column instead of copying its rate to a guessed period", () => {
    const malformed = { ...sample, items: sample.items.filter((i) => i.text !== "21-01-27") };
    const result = parsePickalbatros([malformed]);
    expect(result.issues).toHaveLength(1);
    expect(result.rates.map((r) => r.amount)).toEqual([15000, 15100]);
  });

  it("rejects a PDF with no supported rate table", () => {
    expect(() => parsePickalbatros([{ page: 1, items: [] }])).toThrow();
  });
});
