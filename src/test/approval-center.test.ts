import { describe, expect, it } from "vitest";
import {
  catCounts,
  emptyFilters,
  filterItems,
  forGm,
  forScope,
  impactOf,
  kpis,
  priorityOf,
  sortItems,
  toItems,
  vsYesterday,
  type ApprovalItem,
} from "@/features/gm/approvals";
import type { GmInbox } from "@/features/gm/api";

const now = Date.parse("2026-11-30T10:00:00Z");
const today = "2026-11-30";

const inbox = {
  transfers: [
    {
      id: "t1",
      ref: "TR-1",
      purpose: "supplier_deposit",
      category: "",
      amount: 15000,
      currency: "EGP",
      description: "دفعة أولى",
      payee: null,
      bank: null,
      source: "",
      party: "Desert Rose",
      booking: null,
      reservation_id: null,
      by: "محمود",
      at: "2026-11-30T08:00:00Z",
    },
  ],
  checks: [
    {
      doc: "d1",
      kind: "transfer",
      ref: "RC-1",
      amount: 1000,
      currency: "EGP",
      account: "CIB",
      method: null,
      transfer_ref: "X9",
      doc_date: today,
      customer: "روز",
      booking: "R1",
      reservation_id: "r1",
      by: "سارة",
      at: "2026-11-27T08:00:00Z",
    },
    {
      doc: "d2",
      kind: "transfer",
      ref: "RC-2",
      amount: 500,
      currency: "EGP",
      account: "CIB",
      method: null,
      transfer_ref: "X9",
      doc_date: today,
      customer: "روز",
      booking: "R2",
      reservation_id: "r2",
      by: "سارة",
      at: "2026-11-27T08:00:00Z",
    },
    {
      doc: "d3",
      kind: "cashbox",
      ref: "RC-3",
      amount: 200,
      currency: "USD",
      account: "خزنة",
      method: null,
      transfer_ref: null,
      doc_date: today,
      customer: "علي",
      booking: "R3",
      reservation_id: "r3",
      by: "هند",
      at: "2026-11-30T09:00:00Z",
    },
  ],
  late_pay: [
    {
      reservation_id: "r9",
      ref: "R9",
      customer: "x",
      currency: "EGP",
      late_count: 1,
      late_amount: 300,
      first_date: "2026-11-20",
      way: "",
      days: 10,
      left: 300,
    },
  ],
  leaves: [
    {
      id: "l1",
      kind: "annual",
      from: "2026-12-20",
      to: "2026-12-22",
      days: 3,
      reason: "سفر",
      who: "كريم",
      user_id: "u",
      at: "2026-11-30T09:30:00Z",
      manager: null,
    },
  ],
} as unknown as GmInbox;

describe("approval center", () => {
  const items = toItems(inbox);
  const pri = (it: ApprovalItem) => priorityOf(it, today, now);

  it("one row per request: a transfer paying two bookings is one, cashbox apart, every category counted", () => {
    expect(items.map((x) => x.cat)).toEqual([
      "transfers",
      "checks",
      "cashbox",
      "late_pay",
      "leaves",
    ]);
    expect(items[1]?.amount).toBe(1500);
    const c = catCounts(items);
    expect([c.all, c.checks, c.cashbox, c.bills]).toEqual([5, 1, 1, 0]);
  });

  it("priority from the day it concerns and how long it waited", () => {
    expect(pri(items[0]!)).toBe("normal");
    expect(pri(items[1]!)).toBe("urgent"); // waited 3 days
    expect(priorityOf({ at: "2026-11-30T09:00:00Z", day: "2026-12-01" }, today, now)).toBe(
      "urgent",
    );
    expect(priorityOf({ at: "2026-11-30T09:00:00Z", day: "2026-12-05" }, today, now)).toBe(
      "medium",
    );
  });

  it("KPIs leave alerts out and keep currencies apart", () => {
    expect(kpis(items, pri)).toEqual({ pending: 4, value: { EGP: 16500, USD: 200 }, urgent: 2 });
  });

  it("search, filters and sorting", () => {
    expect(filterItems(items, { ...emptyFilters(), q: "روز" }, pri).map((x) => x.key)).toEqual([
      "ck:d1",
    ]);
    expect(filterItems(items, { ...emptyFilters(), cat: "leaves" }, pri)).toHaveLength(1);
    expect(filterItems(items, { ...emptyFilters(), priority: "urgent" }, pri)).toHaveLength(3);
    expect(sortItems(items, "amount", "desc", pri)[0]?.key).toBe("tr:t1");
  });

  it("compares with yesterday only when yesterday had decisions", () => {
    expect(vsYesterday(6, 5)).toBe(20);
    expect(vsYesterday(6, 0)).toBeNull();
  });

  it("financial impact uses each queue's own figures", () => {
    expect(impactOf(items[0]!)).toEqual({
      currency: "EGP",
      rows: [{ label: "المبلغ المطلوب الآن", value: 15000, tone: "good" }],
    });
    expect(impactOf(items[4]!)).toBeNull(); // a leave has no money
  });
});

describe("approval center: only what waits for the general manager", () => {
  it("drops other people's queues and the bills within cost", () => {
    const d = {
      transfers: [
        {
          id: "t1",
          ref: "TQ-1",
          amount: 100,
          currency: "EGP",
          by: "x",
          party: "p",
          payee: null,
          description: "",
          at: "2026-11-30T08:00:00Z",
          reservation_id: null,
        },
      ],
      checks: [
        {
          doc: "d3",
          kind: "cashbox",
          ref: "RC-3",
          amount: 200,
          currency: "USD",
          account: "خزنة",
          method: null,
          transfer_ref: null,
          doc_date: "2026-11-30",
          customer: "علي",
          booking: "R3",
          reservation_id: "r3",
          by: "هند",
          at: "2026-11-30T09:00:00Z",
        },
      ],
      bills: [
        {
          id: "b1",
          gm_only: true,
          billed: 660,
          cost: 600,
          currency: "EGP",
          supplier: "s",
          invoice_no: "I1",
          at: "2026-11-30T08:00:00Z",
          status: "pending",
        },
        {
          id: "b2",
          gm_only: false,
          billed: 500,
          cost: 600,
          currency: "EGP",
          supplier: "s",
          invoice_no: "I2",
          at: "2026-11-30T08:00:00Z",
          status: "pending",
        },
      ],
    } as unknown as GmInbox;
    const got = forGm(toItems(d));
    expect(got.map((x) => x.cat)).toEqual(["transfers", "bills"]);
    expect(catCounts(got).all).toBe(2);
    const fin = forScope(toItems(d), "finance");
    expect(fin.map((x) => x.cat)).toEqual(["cashbox", "bills", "bills"]);
    expect(forScope(toItems(d), "bookings")).toEqual([]);
  });

  it("the staff tab keeps leaves and attendance only", () => {
    const d = {
      transfers: [
        {
          id: "t1",
          ref: "TQ-1",
          amount: 100,
          currency: "EGP",
          by: "x",
          party: "p",
          payee: null,
          description: "",
          at: "2026-11-30T08:00:00Z",
          reservation_id: null,
        },
      ],
      leaves: [
        {
          id: "l1",
          kind: "annual",
          from: "2026-12-20",
          to: "2026-12-22",
          days: 3,
          reason: "سفر",
          who: "كريم",
          user_id: "u",
          at: "2026-11-30T09:30:00Z",
          manager: null,
        },
      ],
    } as unknown as GmInbox;
    expect(forScope(toItems(d), "hr").map((x) => x.cat)).toEqual(["leaves"]);
  });
});
