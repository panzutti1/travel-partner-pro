import { describe, expect, it } from "vitest";
import { nextPayable } from "@/features/suppliers/SupplierActions";
import type { SupplierPayable } from "@/features/suppliers/model";

const row = (p: Partial<SupplierPayable>): SupplierPayable =>
  ({
    reservation_id: "r",
    ref: "R1",
    title: null,
    customer: null,
    start: null,
    currency: "EGP",
    cost: 1000,
    paid: 0,
    requested: 0,
    remaining: 1000,
    due_date: "2026-12-01",
    status: "ok",
    request_room: 1000,
    ...p,
  }) as SupplierPayable;

describe("nextPayable", () => {
  it("picks the nearest due date with room for a request", () => {
    const n = nextPayable([
      row({ ref: "A", due_date: "2026-12-05" }),
      row({ ref: "B", due_date: "2026-11-30" }),
      row({ ref: "C", due_date: "2026-11-25", request_room: 0 }),
      row({ ref: "D", due_date: "2026-11-20", status: "incomplete_cost" }),
    ]);
    expect(n?.ref).toBe("B");
  });
  it("is null when nothing can be asked", () => {
    expect(nextPayable([row({ request_room: 0 })])).toBeNull();
    expect(nextPayable(null)).toBeNull();
  });
});
