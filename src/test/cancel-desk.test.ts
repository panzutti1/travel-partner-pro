import { describe, expect, it } from "vitest";
import type { EarlyExitRequest, RoomNoShowRequest } from "@/features/manifest/api";
import type { Cancellation } from "@/features/cancellations/model";
import {
  cancelItems,
  cancelKpis,
  filterCancels,
  sortCancels,
  type CancelFilters,
} from "@/features/cancellations/cancel-desk";

const TODAY = "2026-11-30";
const cancel = (p: Partial<Cancellation>): Cancellation =>
  ({
    reservation_id: p.ref ?? "r",
    ref: "R26-1",
    status: "pending",
    currency: "EGP",
    customer: "شركة الأهرام",
    title: "فندق النيل",
    paid: 1000,
    at: "2026-11-30T08:00:00Z",
    decided_at: null,
    way: null,
    ...p,
  }) as unknown as Cancellation;
const rooms = (p: Partial<RoomNoShowRequest>): RoomNoShowRequest =>
  ({
    id: "rm1",
    reservation_id: "rr",
    ref: "R26-7",
    customer: "أحمد",
    hotel: "فندق البحر",
    currency: "EGP",
    paid: 3000,
    created_at: "2026-11-29T10:00:00Z",
    ...p,
  }) as unknown as RoomNoShowRequest;
const exit = (p: Partial<EarlyExitRequest>): EarlyExitRequest =>
  ({
    id: "ex1",
    reservation_id: "re",
    ref: "R26-9",
    customer: "منى",
    hotel: "فندق الشمس",
    room: "دبل",
    currency: "USD",
    paid: 200,
    old_out: "2026-12-02",
    ...p,
  }) as unknown as EarlyExitRequest;

const none: CancelFilters = {
  status: "",
  kind: "",
  period: "",
  custom: { from: "", to: "" },
  q: "",
};

describe("cancelItems", () => {
  it("puts the three kinds in one list and never lists a cancellation twice", () => {
    const c = cancel({ ref: "R26-1" });
    const items = cancelItems({ cancels: [c], rooms: [rooms({})], early_exits: [exit({})] }, [c]);
    expect(items.map((x) => x.kind)).toEqual(["cancel", "rooms", "exit"]);
    expect(items.find((x) => x.kind === "exit")?.title).toBe("فندق الشمس — دبل");
  });
});

describe("cancelKpis", () => {
  const items = cancelItems(
    {
      cancels: [cancel({ ref: "a", paid: 1000 })],
      rooms: [rooms({ paid: 3000 })],
      early_exits: [exit({})],
    },
    [
      cancel({ ref: "d1", status: "done", decided_at: "2026-11-30T09:00:00Z", way: "refund" }),
      cancel({ ref: "d2", status: "done", decided_at: "2026-11-30T11:00:00Z", way: "balance" }),
      cancel({ ref: "d3", status: "done", decided_at: "2026-11-27T11:00:00Z", way: "refund" }),
    ],
  );
  it("waiting count, customers' money per currency, closed and refunds today", () => {
    const k = cancelKpis(items, TODAY);
    expect(k.pending).toBe(3);
    expect(k.value).toEqual({ EGP: 4000, USD: 200 });
    expect(k.closedToday).toBe(2);
    expect(k.refundsToday).toBe(1);
  });
  it("the cards' filters show the same rows", () => {
    expect(filterCancels(items, { ...none, status: "pending" }, TODAY)).toHaveLength(3);
    expect(
      filterCancels(items, { ...none, status: "closed_today" }, TODAY).map((x) => x.ref),
    ).toEqual(["d1", "d2"]);
    expect(
      filterCancels(items, { ...none, status: "refund_today" }, TODAY).map((x) => x.ref),
    ).toEqual(["d1"]);
  });
  it("kind, search (Arabic letters folded) and period", () => {
    expect(filterCancels(items, { ...none, kind: "rooms" }, TODAY)).toHaveLength(1);
    expect(filterCancels(items, { ...none, q: "الاهرام" }, TODAY).length).toBe(4);
    expect(
      filterCancels(items, { ...none, status: "pending", period: "today" }, TODAY).map(
        (x) => x.ref,
      ),
    ).toEqual(["a"]);
  });
});

describe("sortCancels", () => {
  it("by what the customer paid", () => {
    const items = cancelItems({
      cancels: [cancel({ ref: "x", paid: 50 }), cancel({ ref: "y", paid: 900 })],
      rooms: [rooms({ paid: 300 })],
    });
    expect(sortCancels(items, "paid", "desc").map((x) => x.ref)).toEqual(["y", "R26-7", "x"]);
  });
});
