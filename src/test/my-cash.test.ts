import { describe, expect, it } from "vitest";
import { canAnswer, fmt } from "@/features/my-cash/api";

describe("«خزنتي»", () => {
  it("answers only money still waiting", () => {
    expect(canAnswer({ status: "pending" })).toBe(true);
    expect(canAnswer({ status: "confirmed" })).toBe(false);
    expect(canAnswer({ status: "rejected" })).toBe(false);
  });
  it("formats amounts with the currency", () => {
    expect(fmt(12500.5, "EGP")).toBe("12,500.5 EGP");
  });
});
