import { describe, expect, it } from "vitest";
import {
  aging,
  agingKey,
  batchReceipt,
  byDay,
  coverByParty,
  monthGrid,
  shiftMonth,
  statementCheques,
} from "@/features/cheques/model";

import type { Cheque } from "@/features/cheques/api";

const chq = (p: Partial<Cheque>): Cheque =>
  ({
    id: "c",
    ref: "CHQ26-00001",
    batch_id: "b",
    party_id: "p",
    party: "روز",
    reservation_id: null,
    booking: null,
    currency: "EGP",
    amount: 1000,
    cheque_no: "1",
    bank: "مصر",
    drawer: "",
    due_date: "2026-12-30",
    crossed: false,
    image: null,
    status: "in_hand",
    bounce_count: 0,
    bounce_fee: 0,
    fee_due: false,
    batch_at: "2026-11-30T08:00:00Z",
    days: 30,
    alert: null,
    ...p,
  }) as Cheque;

describe("cheques — phase 1 completed", () => {
  it("makes one receipt per batch, without cancelled or unconfirmed cheques", () => {
    const list = [
      chq({ id: "1", ref: "CHQ26-00003", due_date: "2027-01-30", amount: 500 }),
      chq({ id: "2", ref: "CHQ26-00002", due_date: "2026-12-30", amount: 700, status: "cleared" }),
      chq({ id: "3", ref: "CHQ26-00004", status: "cancelled" }),
      chq({ id: "4", ref: "CHQ26-00009", batch_id: "other" }),
    ];
    const r = batchReceipt(list, "b")!;
    expect(r.cheques.map((c) => c.id)).toEqual(["2", "1"]);
    expect(r.total).toBe(1200);
    expect(r.number).toBe("CHQ26-00002-2");
    expect(batchReceipt(list, "none")).toBeNull();
  });

  it("puts what is coming into periods; deposited cheques are due already", () => {
    expect([0, -3, 5, 7, 8, 30, 31, 60, 61, 90, 91].map(agingKey)).toEqual([
      "late",
      "late",
      "w1",
      "w1",
      "m1",
      "m1",
      "m2",
      "m2",
      "m3",
      "m3",
      "later",
    ]);
    const a = aging([
      chq({ days: 3, amount: 100 }),
      chq({ days: 45, amount: 200, status: "deposited" }),
      chq({ days: 45, amount: 300 }),
      chq({ days: 10, amount: 999, status: "bounced" }),
      chq({ days: 10, amount: 50, currency: "USD" }),
    ]);
    const egp = a.find((x) => x.currency === "EGP")!.buckets;
    expect(egp.w1).toEqual({ amount: 100, count: 1 });
    expect(egp.late).toEqual({ amount: 200, count: 1 });
    expect(egp.m2).toEqual({ amount: 300, count: 1 });
    expect(a.find((x) => x.currency === "USD")!.buckets.m1.amount).toBe(50);
  });

  it("draws a month Saturday first", () => {
    const w = monthGrid("2026-12"); // 1 Dec 2026 is a Tuesday
    expect(w[0]).toEqual([
      null,
      null,
      null,
      "2026-12-01",
      "2026-12-02",
      "2026-12-03",
      "2026-12-04",
    ]);
    expect(w.flat().filter(Boolean)).toHaveLength(31);
    expect(w.every((x) => x.length === 7)).toBe(true);
    expect(shiftMonth("2026-12", 1)).toBe("2027-01");
    expect(shiftMonth("2026-01", -1)).toBe("2025-12");
  });

  it("groups the calendar by due date (no cleared / bounced ones)", () => {
    const m = byDay([
      chq({ id: "1", due_date: "2026-12-05" }),
      chq({ id: "2", due_date: "2026-12-05", status: "deposited" }),
      chq({ id: "3", due_date: "2026-12-05", status: "cleared" }),
      chq({ id: "4", due_date: "2026-12-06", status: "bounced" }),
    ]);
    expect(m.get("2026-12-05")?.map((c) => c.id)).toEqual(["1", "2"]);
    expect(m.has("2026-12-06")).toBe(false);
  });

  it("covers per customer and currency, bounced apart", () => {
    const m = coverByParty([
      chq({ amount: 100 }),
      chq({ amount: 50, status: "registered" }),
      chq({ amount: 70, status: "bounced" }),
      chq({ amount: 90, status: "cleared" }),
      chq({ amount: 10, party_id: "q" }),
    ]);
    expect(m.get("p|EGP")).toEqual({ amount: 150, count: 2, bounced: 70 });
    expect(m.get("q|EGP")?.amount).toBe(10);
  });

  it("shows on the statement only cheques received and not cleared, in its currency", () => {
    const cs = statementCheques(
      [
        chq({ id: "1", due_date: "2027-01-01" }),
        chq({ id: "2", due_date: "2026-12-01", status: "bounced" }),
        chq({ id: "3", status: "registered" }),
        chq({ id: "4", status: "cleared" }),
        chq({ id: "5", currency: "USD" }),
      ],
      "EGP",
    );
    expect(cs.map((c) => c.id)).toEqual(["2", "1"]);
  });
});
