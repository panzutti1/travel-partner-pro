import { describe, expect, it } from "vitest";
import { inboxCount } from "@/features/gm/api";
import { inboxSections, monthName } from "@/features/gm/GmDesk";

describe("general manager's desk", () => {
  const d = {
    transfers: [{ id: "t" } as never, { id: "u" } as never],
    bills: [],
    leaves: [{ id: "l" } as never],
    budgets: [{ year: 2027, at: "", notes: "" }],
    payroll: [{ month: "2026-10" }],
    year_close: [],
  };
  it("counts every waiting thing", () => {
    expect(inboxCount(d)).toBe(5);
    expect(inboxCount(undefined)).toBe(0);
    expect(inboxCount({})).toBe(0);
  });
  it("shows only the parts the user may decide, in order", () => {
    expect(inboxSections(d).map((s) => [s.key, s.count])).toEqual([
      ["transfers", 2],
      ["bills", 0],
      ["leaves", 1],
      ["money", 2],
    ]);
    expect(inboxSections({})).toEqual([]);
  });
  it("names months in Arabic", () => {
    expect(monthName("2026-10")).toBe("أكتوبر 2026");
  });
});
