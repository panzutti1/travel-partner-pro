import { describe, expect, it } from "vitest";
import type { Custody } from "@/features/custody/api";
import { addDays, boardTotals, daysLeft, filterBoard, matchesBoard, room } from "@/features/custody/model";

const c = (p: Partial<Custody>): Custody => ({
  id: "x", ref: "CU26-0001", user_id: "u", user_name: "أحمد", amount: 1000, currency: "EGP", purpose: "مأمورية",
  due_on: "2026-12-09", given_on: "2026-12-02", status: "open", overdue: false, request_ref: "TR-1", request_status: "executed",
  document_ref: "EX-1", spent: 0, returned: 0, pending: 0, pending_count: 0, left: 1000, closed_at: null, close_note: "",
  created_at: "2026-12-02T10:00:00Z", ...p,
});

describe("«العهدة» (owner 2026-12-02)", () => {
  it("days left and what may still be recorded", () => {
    expect(daysLeft(c({}), "2026-12-02")).toBe(7);
    expect(daysLeft(c({ due_on: "2026-11-30" }), "2026-12-02")).toBe(-2);
    expect(addDays("2026-12-28", 7)).toBe("2027-01-04");
    expect(room(c({ left: 1000, pending: 300 }))).toBe(700);
    expect(room(c({ left: 100, pending: 300 }))).toBe(0);
  });
  it("filters and cards", () => {
    const rows = [
      c({ id: "a", left: 400, pending: 200, pending_count: 1 }),
      c({ id: "b", user_id: "v", user_name: "منى", overdue: true, left: 250, given_on: "2026-11-02" }),
      c({ id: "c", status: "settled", left: 0 }),
      c({ id: "d", status: "requested", left: 0, given_on: null }),
    ];
    expect(rows.filter((x) => matchesBoard(x, "late")).map((x) => x.id)).toEqual(["b"]);
    expect(rows.filter((x) => matchesBoard(x, "review")).map((x) => x.id)).toEqual(["a"]);
    expect(rows.filter((x) => matchesBoard(x, "requested")).map((x) => x.id)).toEqual(["d"]);
    expect(filterBoard(rows, "all", "منى", "").map((x) => x.id)).toEqual(["b"]);
    const t = boardTotals(rows, "2026-12-02");
    expect([t.open, t.openCount, t.late, t.lateCount, t.review, t.reviewCount]).toEqual([650, 2, 250, 1, 200, 1]);
    expect([t.givenMonth, t.givenMonthCount]).toEqual([2000, 2]);
  });
});
