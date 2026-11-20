import { describe, expect, it } from "vitest";
import { asList, customerSummary, nextStart } from "@/features/customers/summary";
import type { CustomerProfile } from "@/features/customers/model";

const b = (x: Partial<CustomerProfile["bookings"][number]>) =>
  ({
    reservation_id: "r",
    ref: "R",
    group_id: null,
    kind: "hotel",
    title: null,
    guest: null,
    start: "2026-12-01",
    end: null,
    stage: "confirmed",
    cancelled: false,
    currency: "EGP",
    due: 1000,
    paid: 0,
    owes: 1000,
    due_date: null,
    pay_way: "",
    created_at: "",
    by: null,
    owner: null,
    ...x,
  }) as CustomerProfile["bookings"][number];

describe("numbers on top of the customer page", () => {
  it("overdue, average, pending, refunds and the next arrival", () => {
    const p = {
      bookings: [
        b({ due: 1000, owes: 400, due_date: "2026-11-10", start: "2026-11-25" }),
        b({ due: 3000, owes: 0, start: "2026-12-05" }),
        b({ due: 9000, cancelled: true, start: "2026-11-22" }),
      ],
      payments: [
        { status: "posted", kind: "receipt", check: "pending", currency: "EGP", amount: 500 },
        { status: "posted", kind: "customer_refund", check: null, currency: "EGP", amount: 200 },
        { status: "reversed", kind: "receipt", check: null, currency: "EGP", amount: 999 },
      ],
    } as unknown as CustomerProfile;
    const s = customerSummary(p, "2026-11-20");
    expect(s.overdue).toEqual({ EGP: 400 });
    expect(s.overdueCount).toBe(1);
    expect(s.average).toEqual({ EGP: 2000 });
    expect(s.pending).toEqual({ EGP: 500 });
    expect(s.refunded).toEqual({ EGP: 200 });
    expect(s.next).toBe("2026-11-25");
    expect(asList({ EGP: 5 })).toEqual([{ currency: "EGP", v: 5 }]);
    expect(nextStart([], "2026-11-20")).toBeNull();
  });
});
