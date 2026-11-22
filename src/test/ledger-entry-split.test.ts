import { describe, expect, it } from "vitest";
import { splitBookingEntry } from "@/features/ledger/model";

const line = (code: string, debit: number, credit: number) => ({
  code,
  debit,
  credit,
  base_debit: debit,
  base_credit: credit,
});

describe("a booking entry shown as sale + purchase (R26-00759)", () => {
  const lines = [
    line("1200", 24600, 0),
    line("5100", 24000, 0),
    line("4100", 0, 24600),
    line("2100", 0, 24000),
  ];
  it("splits into the two balanced parts with the profit under them", () => {
    const s = splitBookingEntry(lines)!;
    expect(s.parts.map((p) => [p.key, p.debit, p.credit])).toEqual([
      ["revenue", 24600, 24600],
      ["cost", 24000, 24000],
    ]);
    expect(s.profit).toBe(600);
  });
  it("an adjustment shows its effect on the profit", () => {
    const s = splitBookingEntry([
      line("4100", 1000, 0),
      line("1200", 0, 1000),
      line("2100", 700, 0),
      line("5100", 0, 700),
    ])!;
    expect(s.profit).toBe(-300);
  });
  it("anything else stays one table", () => {
    expect(splitBookingEntry([line("112002", 500, 0), line("1200", 0, 500)])).toBeNull();
    expect(splitBookingEntry([line("1200", 600, 0), line("4100", 0, 600)])).toBeNull();
  });
});
