import { describe, expect, it } from "vitest";
import { inPhases, unitIsRoom, type ManifestRow } from "@/features/manifest/model";
import { lineStatus } from "@/features/manifest/marks";

// fix 2026-11-27: the counts of «كشف الوصول» / «قيد التنفيذ» didn't match the rows shown
const today = "2026-11-27";
const row = (p: Partial<ManifestRow>) =>
  ({
    kind: "hotel",
    external: false,
    service_kind: "hotel",
    start: "2026-11-25",
    end: "2026-11-30",
    no_show_at: null,
    leg: null,
    stage: "confirmed",
    rooms_total: 0,
    rooms_in: 0,
    ...p,
  }) as ManifestRow;

describe("manifest phases", () => {
  it("a booking checked in as a whole (no room marks) is running, not hidden", () => {
    expect(inPhases(row({ stage: "checked_in", rooms_total: 4, rooms_in: 0 }), today)).toEqual([
      "running",
    ]);
  });
  it("every room marked in leaves the arrivals even before the final check-in", () => {
    expect(inPhases(row({ rooms_total: 34, rooms_in: 34 }), today)).toEqual(["running"]);
  });
  it("some rooms in: both lists", () => {
    expect(inPhases(row({ stage: "hotel_confirmation", rooms_total: 3, rooms_in: 1 }), today)).toEqual(
      ["arrivals", "running"],
    );
  });
});

describe("a hotel is «مكتملة» on its check-out day (owner 2026-12-02)", () => {
  const inn = { stage: "checked_in", rooms_total: 2, rooms_in: 2 };
  it("contracted and outside hotels move on the check-out day itself", () => {
    expect(inPhases(row({ ...inn, end: "2026-11-28" }), today)).toEqual(["running"]);
    expect(inPhases(row({ ...inn, end: today }), today)).toEqual(["done"]);
    expect(
      inPhases(row({ ...inn, kind: "service", external: true, rooms_total: 0, end: today }), today),
    ).toEqual(["done"]);
  });
  it("an umrah program still waits until its last day is over", () => {
    expect(
      inPhases(
        row({ stage: "checked_in", kind: "service", service_kind: "umrah", rooms_total: 0, end: today }),
        today,
      ),
    ).toEqual(["running"]);
  });
});

describe("line status", () => {
  it("a line whose rooms all went in counts as «اتسكن»", () => {
    expect(lineStatus(row({}), { total: 6, in: 6 }, today)).toBe("in");
  });
  it("otherwise the booking's own status", () => {
    expect(lineStatus(row({}), { total: 6, in: 2 }, today)).toBe("late");
    expect(lineStatus(row({ stage: "checked_in" }), { total: 0, in: 0 }, today)).toBe("in");
  });
  it("rooms vs people", () => {
    expect(unitIsRoom(row({}))).toBe(true);
    expect(unitIsRoom(row({ kind: "service", external: true }))).toBe(true);
    expect(unitIsRoom(row({ kind: "service", external: false }))).toBe(false);
  });
});
