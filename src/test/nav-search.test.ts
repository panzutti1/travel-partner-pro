import { describe, expect, it } from "vitest";
import { searchScreens } from "@/components/foundation/FoundationShell";

const it_ = (label: string) => ({ label, to: "/x", icon: (() => null) as never });
const items = [
  it_("الحجوزات"),
  it_("حجز جديد"),
  it_("كل الحجوزات"),
  it_("الحسابات"),
  it_("الإلغاء"),
] as never[];

describe("screen search", () => {
  it("finds the plural from the singular root", () => {
    const r = searchScreens(items, "حجز", (l) => l).map((x) => x.label);
    expect(r).toContain("الحجوزات");
    expect(r).toContain("كل الحجوزات");
    expect(r[0]).toBe("حجز جديد");
  });
  it("folds hamza and ignores unrelated screens", () => {
    expect(searchScreens(items, "الغاء", (l) => l).map((x) => x.label)).toEqual(["الإلغاء"]);
    expect(searchScreens(items, "حجز", (l) => l).map((x) => x.label)).not.toContain("الحسابات");
  });
});
