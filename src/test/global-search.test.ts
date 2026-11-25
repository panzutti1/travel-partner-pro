import { describe, expect, it } from "vitest";
import { looksLikeRef, searchable } from "@/features/search/global-search";

describe("global search", () => {
  it("asks the server for 2+ letters or any number", () => {
    expect(searchable("ر")).toBe(false);
    expect(searchable("روز")).toBe(true);
    expect(searchable("5")).toBe(true);
  });
  it("a booking number puts bookings first, a mobile number does not", () => {
    expect(looksLikeRef("R26-00662")).toBe(true);
    expect(looksLikeRef("00662")).toBe(true);
    expect(looksLikeRef("01012345678")).toBe(false);
    expect(looksLikeRef("روز ترافيل")).toBe(false);
  });
});
