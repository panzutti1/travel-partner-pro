import { describe, expect, it } from "vitest";
import type { BoardRow } from "@/features/hotel-bookings/api";
import type { Payable } from "@/features/finance-desk/api";
import {
  byCurrency,
  collectRows,
  dueBucket,
  dueText,
  groupPayables,
} from "@/features/finance-desk/model";

const T = "2026-10-29";
const pay = (p: Partial<Payable>): Payable =>
  ({
    reservation_id: "r",
    ref: "R26-1",
    kind: "hotel",
    stage: "confirmed",
    title: "Moaz Resort",
    customer_name: "شركة",
    start_date: "2026-11-05",
    supplier_id: "s1",
    supplier_name: "Moaz Resort",
    supplier_phone: "",
    terms_days: 3,
    currency: "EGP",
    cost: 1000,
    paid: 0,
    requested: 0,
    remaining: 1000,
    due_date: "2026-11-02",
    due_fixed: false,
    is_demo: false,
    ...p,
  }) as Payable;

describe("finance desk model", () => {
  it("buckets due dates and words them", () => {
    expect(dueBucket("2026-10-28", T)).toBe("overdue");
    expect(dueBucket(T, T)).toBe("today");
    expect(dueBucket("2026-11-05", T)).toBe("week");
    expect(dueBucket("2026-11-06", T)).toBe("later");
    expect(dueText("2026-10-26", T)).toBe("متأخر 3 يوم");
    expect(dueText("2026-10-30", T)).toBe("بكرة");
  });

  it("groups payables per supplier and currency, most urgent first", () => {
    const g = groupPayables(
      [
        pay({ reservation_id: "a", supplier_id: "s1", due_date: "2026-11-20", remaining: 500 }),
        pay({
          reservation_id: "b",
          supplier_id: "s2",
          supplier_name: "Nile",
          due_date: "2026-10-27",
          remaining: 300,
        }),
        pay({
          reservation_id: "c",
          supplier_id: "s1",
          due_date: "2026-11-01",
          remaining: 200,
          requested: 50,
        }),
        pay({
          reservation_id: "d",
          supplier_id: "s1",
          currency: "USD",
          due_date: "2026-12-01",
          remaining: 40,
        }),
      ],
      T,
    );
    expect(g.map((x) => x.key)).toEqual(["s2:EGP", "s1:EGP", "s1:USD"]);
    expect(g[0]).toMatchObject({ worst: "overdue", overdue: 300 });
    expect(g[1]).toMatchObject({
      remaining: 700,
      requested: 50,
      nextDue: "2026-11-01",
      worst: "week",
    });
    expect(g[1]!.rows.map((r) => r.reservation_id)).toEqual(["c", "a"]);
  });

  it("collection tabs: owed after sending, late once started, refunds", () => {
    const row = (p: Partial<BoardRow>) =>
      ({
        reservation_id: p.ref,
        ref: "x",
        stage: "confirmed",
        section: "collect",
        outstanding: 100,
        start_date: "2026-11-10",
        currency: "EGP",
        ...p,
      }) as BoardRow;
    const rows = [
      row({ ref: "a" }),
      row({ ref: "b", start_date: "2026-10-29" }),
      row({ ref: "c", stage: "awaiting", section: "awaiting" }),
      row({ ref: "d", stage: "checked_in", section: "refund", outstanding: -50 }),
      row({ ref: "e", outstanding: 0, section: "confirmed" }),
    ];
    expect(collectRows(rows, "due", T).map((r) => r.ref)).toEqual(["b", "a"]);
    expect(collectRows(rows, "late", T).map((r) => r.ref)).toEqual(["b"]);
    expect(collectRows(rows, "refund", T).map((r) => r.ref)).toEqual(["d"]);
    expect(
      byCurrency(
        rows,
        (r) => r.currency,
        (r) => r.outstanding,
      ),
    ).toEqual({ EGP: 250 });
  });
});
