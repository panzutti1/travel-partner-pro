import { describe, expect, it } from "vitest";
import { readOpening } from "@/features/master-data/opening";

describe("readOpening", () => {
  it("blank is no opening balance", () => {
    expect(readOpening("")).toBe(0);
    expect(readOpening("  ")).toBe(0);
  });
  it("reads amounts with commas and Arabic digits", () => {
    expect(readOpening("100")).toBe(100);
    expect(readOpening("12,500.50")).toBe(12500.5);
    expect(readOpening("١٠٠")).toBe(100);
    expect(readOpening("١٬٢٠٠٫٥")).toBe(1200.5);
  });
  it("refuses zero, negatives and text", () => {
    expect(readOpening("0")).toBeNaN();
    expect(readOpening("-100")).toBeNaN();
    expect(readOpening("abc")).toBeNaN();
    expect(readOpening("1.234")).toBeNaN();
  });
});
