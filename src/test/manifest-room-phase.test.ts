import { describe, expect, it } from "vitest";
import { blockedText, lineInPhase } from "@/features/manifest/marks";

describe("room-by-room manifest phases", () => {
  it("shows a room under «قيد التنفيذ» only once it went in", () => {
    // R26-00774: the single went in, the double and the triple did not
    expect(lineInPhase({ total: 1, in: 1 }, "running")).toBe(true);
    expect(lineInPhase({ total: 1, in: 0 }, "running")).toBe(false);
    expect(lineInPhase({ total: 1, in: 1 }, "arrivals")).toBe(false);
    expect(lineInPhase({ total: 1, in: 0 }, "arrivals")).toBe(true);
    // one name for three rooms, one went in: in both lists
    expect(lineInPhase({ total: 3, in: 1 }, "arrivals")).toBe(true);
    expect(lineInPhase({ total: 3, in: 1 }, "running")).toBe(true);
    // no room-by-room marks: follows the booking
    expect(lineInPhase({ total: 0, in: 0 }, "running")).toBe(true);
    expect(lineInPhase({ total: 0, in: 0 }, "done")).toBe(true);
  });
  it("says what a room still needs", () => {
    const t = blockedText({
      currency: "EGP",
      paid: 19650,
      used: 19650,
      left: 0,
      blocked: 1,
      rooms: [
        {
          room_type_id: "d",
          unit_idx: 0,
          name: "دبل",
          guest: "ابراهيم احمد",
          required: 17950,
          taken: 5050,
          short: 12900,
          eligible: false,
          coverage: "uncovered",
        },
      ],
    });
    expect(t).toContain("دبل (ابراهيم احمد)");
    expect(t).toContain("12,900");
  });
});
