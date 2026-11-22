import { describe, expect, it } from "vitest";
import { splitLegs } from "./api";
import { inPhases, type ManifestRow } from "./model";

const base = {
  reservation_id: "r1",
  kind: "service",
  stage: "confirmed",
  start: "2026-11-25",
  end: "2026-11-28",
  return_date: "2026-11-28",
  return_in_at: null,
} as unknown as ManifestRow;

describe("round-trip legs", () => {
  it("splits one booking into a go and a return row", () => {
    const rows = splitLegs(base, "2026-11-20", "2026-12-01");
    expect(rows.map((r) => [r.leg, r.start, r.end])).toEqual([
      ["go", "2026-11-25", "2026-11-25"],
      ["return", "2026-11-28", "2026-11-28"],
    ]);
  });
  it("go done → go completed, return still waits", () => {
    const rows = splitLegs({ ...base, stage: "checked_in" }, "2026-11-20", "2026-12-01");
    expect(inPhases(rows[0]!, "2026-11-29")).toEqual(["done"]);
    expect(inPhases(rows[1]!, "2026-11-29")).toEqual(["arrivals"]);
  });
  it("both done → both completed", () => {
    const rows = splitLegs(
      { ...base, stage: "checked_in", return_in_at: "2026-11-28T10:00:00Z" },
      "2026-11-20",
      "2026-12-01",
    );
    expect(rows.map((r) => inPhases(r, "2026-11-29"))).toEqual([["done"], ["done"]]);
  });
  it("one-way and hotels stay one row", () => {
    expect(splitLegs({ ...base, return_date: null }, "2026-11-20", "2026-12-01")).toHaveLength(1);
    expect(splitLegs({ ...base, kind: "hotel" }, "2026-11-20", "2026-12-01")).toHaveLength(1);
  });
  it("drops a leg outside the window", () => {
    expect(splitLegs(base, "2026-11-27", "2026-12-01").map((r) => r.leg)).toEqual(["return"]);
  });
});
