import { describe, expect, it } from "vitest";
import { inboxCount, isDeskTab, tabCount } from "@/features/gm/api";
import { checkWho, deskLayout, monthName } from "@/features/gm/GmDesk";

describe("general manager's desk", () => {
  const d = {
    transfers: [{ id: "t" } as never, { id: "u" } as never],
    checks: [{ doc: "c" } as never],
    bills: [],
    credit: [],
    leaves: [{ id: "l" } as never],
    budgets: [{ year: 2027, at: "", notes: "" }],
    payroll: [{ month: "2026-10" }],
    year_close: [],
  };
  it("counts every waiting thing, per department", () => {
    expect(inboxCount(d)).toBe(6);
    expect(tabCount(d, "requests")).toBe(2);
    expect(tabCount(d, "finance")).toBe(3);
    expect(tabCount(d, "bookings")).toBe(0);
    expect(tabCount(d, "hr")).toBe(1);
    expect(inboxCount(undefined)).toBe(0);
    expect(inboxCount({})).toBe(0);
  });
  it("lays out only the departments and sections the user may decide", () => {
    expect(deskLayout(d, "").map((x) => [x.tab, x.sections])).toEqual([
      ["requests", ["transfers"]],
      ["finance", ["checks", "bills", "money"]],
      ["bookings", ["credit"]],
      ["hr", ["leaves"]],
    ]);
    expect(deskLayout(d, "hr").map((x) => x.tab)).toEqual(["hr"]);
    expect(deskLayout({}, "")).toEqual([]);
  });
  it("knows its tabs", () => {
    expect(isDeskTab("finance")).toBe(true);
    expect(isDeskTab("nope")).toBe(false);
  });
  it("names months in Arabic", () => {
    expect(monthName("2026-10")).toBe("أكتوبر 2026");
  });
});

describe("money check: who else confirms (owner 2026-12-02)", () => {
  it("names the account's responsible employee, otherwise finance", () => {
    expect(checkWho({ custodian: "مارينا" })).toBe("مسؤول الحساب (مارينا)");
    expect(checkWho({ custodian: null })).toBe("الحسابات");
    expect(checkWho({})).toBe("الحسابات");
  });
});
