import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  customerSideBalance,
  customerStanding,
  type CustomerView,
} from "@/features/statements/customer-paper";
import {
  portalSnapshot,
  readerBalance,
  readerCells,
  readerClosing,
  snapSide,
} from "@/features/supplier-portal/model";

// The customer's statement and link (owner 2026-12-08: «نفس الشغل … لكل العملاء»): his words, his figures, no
// sign on the balance, and nothing but the paper's own keys can leave (the server's `cp_keys_ok`).
const view: CustomerView = {
  v: 1,
  side: "customer",
  key: "k",
  number: "ST-IND-1",
  party: { name: "x", code: "IND-1" },
  currency: "EGP",
  period: { from: "2026-12-01", to: "2026-12-07" },
  issued: "2026-12-07",
  standing: customerStanding(1200, 0, 500),
  bookings: 1,
  register: [
    {
      n: 1,
      ref: "R26-1",
      start: true,
      name: "أحمد",
      title: "فندق",
      service: "فندق",
      checkIn: "2026-12-04",
      checkOut: "2026-12-07",
      roomType: "دبل",
      meal: "",
      rooms: 1,
      countWord: "غرفة",
      nights: 3,
      total: 1700,
      paid: 500,
      remaining: 1200,
    },
  ],
  totals: { total: 1700, paid: 500, remaining: 1200 },
  payments: [{ date: "2026-12-01", ref: "RC-1", type: "دفعة", desc: "x", amount: 500, refund: false }],
  recon: { opening: 0, charged: 1700, openingDue: 0, additions: 0, paid: 500, discounts: 0, wht: 0, closing: 1200 },
};
const snap = portalSnapshot(view, { name: "لوكيشن ترافيل", name_en: "Location Travel", logo_path: null });

describe("customer statement and link", () => {
  it("every key of a customer's snapshot is on the server's customer whitelist — no cost or supplier key", () => {
    const sql = readFileSync("supabase/migrations/20261208013033_customer_portal.sql", "utf8");
    const allowed = new Set(
      [...sql.match(/allowed text\[\] := ARRAY\[([\s\S]*?)\];/)![1]!.matchAll(/'([^']+)'/g)].map((m) => m[1]),
    );
    const keys = new Set<string>();
    const walk = (x: unknown) => {
      if (Array.isArray(x)) x.forEach(walk);
      else if (x && typeof x === "object")
        for (const [k, y] of Object.entries(x)) {
          keys.add(k);
          walk(y);
        }
    };
    walk(snap);
    expect([...keys].filter((k) => !allowed.has(k))).toEqual([]);
    for (const k of ["cost", "sell", "profit", "supplier", "insurance", "weOwe", "owesUs", "under", "cost_night"])
      expect(allowed.has(k)).toBe(false);
  });

  it("he owes us → «رصيد مستحق عليكم لصالح شركة …» (orange); he has credit → «رصيد دائن لكم لدى شركة …» (green)", () => {
    const owes = customerSideBalance(1200, "لوكيشن ترافيل");
    expect(owes).toMatchObject({ value: 1200, due: "company", ar: "رصيد مستحق عليكم لصالح شركة لوكيشن ترافيل" });
    const credit = customerSideBalance(-300, "لوكيشن ترافيل");
    expect(credit).toMatchObject({ value: -300, due: "supplier", ar: "رصيد دائن لكم لدى شركة لوكيشن ترافيل" });
    expect(customerSideBalance(0.001, "x").due).toBe("none");
  });

  it("the customer page's figures: net = owes − unspent credit", () => {
    expect(customerStanding(1200, 200, 500)).toEqual({ net: 1000, owes: 1200, credit: 200, paid: 500 });
    expect(customerStanding(null, 300, 0)).toEqual({ net: -300, owes: 0, credit: 300, paid: 0 });
  });

  it("the link reads the customer's side; old supplier links stay the supplier's", () => {
    expect(snapSide(snap)).toBe("customer");
    expect(snapSide({})).toBe("supplier");
    expect(readerBalance(snap, "لوكيشن ترافيل").ar).toBe("رصيد مستحق عليكم لصالح شركة لوكيشن ترافيل");
    expect(readerClosing(snap, "لوكيشن ترافيل").value).toBe(1200);
    expect(readerCells(snap)).toEqual({ toHim: 0, fromHim: 1200, fourth: 500 });
  });
});
