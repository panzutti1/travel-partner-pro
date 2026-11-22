import { describe, expect, it } from "vitest";
import { hasError, hasWork } from "@/features/hotel-bookings/GroupRooming";
import type { Planned } from "@/features/hotel-bookings/GroupRooming";

const planned = (over: Record<string, unknown> = {}, plan: Record<string, unknown> = {}) =>
  ({
    v: {},
    plan: { issues: [], changed: 0, kidsChanged: 0, added: [], ...plan },
    dates: { kind: "none" },
    retype: null,
    extRetype: null,
    adds: [],
    ...over,
  }) as unknown as Planned;

describe("group sheet save gate", () => {
  it("a period that already has the sheet's names has no work and no error", () => {
    const p = planned({}, { issues: [{ level: "warn", message: "مفيش أي تغيير" }] });
    expect(hasError(p)).toBe(false);
    expect(hasWork(p)).toBe(false);
  });
  it("an extra room or new dates are work even when no name changed", () => {
    expect(hasWork(planned({ adds: [{}] }))).toBe(true);
    expect(hasWork(planned({ dates: { kind: "period" } }))).toBe(true);
  });
  it("a real error blocks", () => {
    expect(hasError(planned({}, { issues: [{ level: "error", message: "x" }] }))).toBe(true);
  });
});
