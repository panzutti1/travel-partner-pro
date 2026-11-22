import { describe, expect, it } from "vitest";
import { customerSince, trips } from "@/features/customers/summary";
import type { CustomerProfile } from "@/features/customers/model";

const b = (id: string, group: string | null, start: string, end: string, cancelled = false) => ({
  reservation_id: id,
  group_id: group,
  start,
  end,
  cancelled,
});

describe("customer tiles: trips and «عميل من»", () => {
  it("a trip runs from its first service's day to its last one (R26-00766…769)", () => {
    const t = trips([
      b("a", "g", "2026-11-25", "2026-11-30"),
      b("b", "g", "2026-11-26", "2026-11-28"),
      b("c", "g", "2026-11-26", "2026-11-30"),
      b("d", "g", "2026-11-27", "2026-11-28"),
      b("x", null, "2026-12-10", "2026-12-12", true),
    ]);
    expect(t).toEqual([{ start: "2026-11-25", end: "2026-11-30", services: 4 }]);
  });

  it("a customer since his registration when he registered before his first booking", () => {
    const p = {
      party: { created_at: "2026-11-18T11:51:00+00:00" },
      stats: { first_booked: "2026-11-22T21:23:00+00:00" },
    } as unknown as CustomerProfile;
    expect(customerSince(p)).toBe("2026-11-18");
  });
});
