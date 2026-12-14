import { describe, expect, it } from "vitest";
import type { CustomerRow } from "@/features/customers/model";
import type { SupplierRow } from "@/features/suppliers/model";
import {
  filterPartners,
  mergePartners,
  partnerCounts,
  partnerTotals,
} from "@/features/partners/model";

const cust = (p: Partial<CustomerRow>): CustomerRow => ({
  id: "c",
  code: "C1",
  name: "عميل",
  is_individual: false,
  is_supplier: false,
  status: "active",
  is_demo: false,
  category: null,
  contact: null,
  payment_mode: "cash",
  credit_limit: 0,
  currency: "EGP",
  bookings: 0,
  live: 0,
  last_date: null,
  last_booked: null,
  sold: {},
  owes: {},
  balance: 0,
  late: 0,
  ...p,
});
const sup = (p: Partial<SupplierRow>): SupplierRow => ({
  id: "s",
  code: "S1",
  name: "مورد",
  category: null,
  types: [],
  is_customer: false,
  is_individual: false,
  status: "active",
  is_demo: false,
  contact: null,
  hotels: [],
  services: [],
  offers: 0,
  contracted: false,
  bookings: 0,
  live: 0,
  last_date: null,
  owed: {},
  ...p,
});

describe("«كل العملاء والموردين» (owner 2026-12-02)", () => {
  const rows = mergePartners(
    [
      cust({
        id: "a",
        name: "أحمد",
        bookings: 2,
        done: 1,
        sold: { EGP: 1000 },
        sold_done: { EGP: 600 },
        owes: { EGP: 400 },
        owes_done: { EGP: 100 },
        opening_owes: { EGP: 50 },
        balance: 30,
        late: 1,
      }),
      cust({ id: "both", name: "روز", bookings: 1, owes: { EGP: 500 } }),
    ],
    [
      sup({
        id: "both",
        name: "روز",
        bookings: 3,
        done: 3,
        owed: { EGP: 200 },
        bought: { EGP: 900 },
        bought_done: { EGP: 900 },
        ours: { EGP: { balance: 10, insurance: 70 } },
      }),
      sup({ id: "z", name: "فندق", bookings: 5, owed: {}, ours: {} }),
    ],
  );
  it("one row for a party that is both, with the net", () => {
    expect(rows).toHaveLength(3);
    const b = rows.find((r) => r.id === "both")!;
    expect(b.side).toBe("both");
    expect(b.bookings).toBe(4);
    expect(b.net).toEqual({ EGP: 300 });
  });
  it("filters and counts", () => {
    const late = new Set<string>();
    const c = partnerCounts(rows, false, late);
    expect([c.all, c.customers, c.suppliers, c.both]).toEqual([2, 2, 1, 1]);
    // «فندق»: past bookings but no money / balance / insurance = hidden; insurance only = shown;
    // a reader who cannot see the money is never judged on it = shown
    const more = mergePartners(
      [],
      [
        sup({ id: "z", name: "فندق", bookings: 5, owed: {}, ours: {} }),
        sup({
          id: "ins",
          name: "مورد تأمين",
          owed: {},
          ours: { EGP: { balance: 0, insurance: 40 } },
        }),
        sup({ id: "blind", name: "مورد مخفي الأرقام", owed: null }),
      ],
    );
    const ids = filterPartners(more, {
      q: "",
      filter: "all",
      sort: "name",
      demo: false,
      lateSup: late,
    }).map((r) => r.id);
    expect(ids).not.toContain("z");
    expect(ids.sort()).toEqual(["blind", "ins"]);
    expect(
      filterPartners(rows, { q: "", filter: "all", sort: "name", demo: false, lateSup: late })
        .map((r) => r.id)
        .sort(),
    ).toEqual(["a", "both"]);
    expect(
      filterPartners(rows, {
        q: "احمد",
        filter: "all",
        sort: "name",
        demo: false,
        lateSup: late,
      }).map((r) => r.id),
    ).toEqual(["a"]);
  });
  it("cards split done / not yet", () => {
    const t = partnerTotals(
      rows,
      [
        {
          supplier_id: "both",
          currency: "EGP",
          remaining: 40,
          due_date: "2026-11-01",
          stage: "confirmed",
        },
      ],
      "2026-12-02",
    );
    expect(t.sold).toEqual({ EGP: 1000 });
    expect(t.soldLive).toEqual({ EGP: 400 });
    expect(t.owesUs).toEqual({ EGP: 900 });
    expect(t.owesUsDone).toEqual({ EGP: 100 });
    expect(t.owesUsOpen).toEqual({ EGP: 50 });
    expect(t.owesUsLive).toEqual({ EGP: 750 });
    expect(t.weOwe).toEqual({ EGP: 200 });
    expect(t.net).toEqual({ EGP: 700 });
    expect(t.bought).toEqual({ EGP: 900 });
    expect(t.insurance).toEqual({ EGP: 70 });
    expect(t.supLateLive).toEqual({ EGP: 40 });
    expect([t.bookings, t.done, t.live, t.custLate]).toEqual([3, 1, 2, 1]);
    // owner 2026-12-08: net = customers' debts + ours with suppliers (balance + insurance) − customers' balance −
    // what we owe suppliers after check-in (+ openings)
    const n = (m: Record<string, number>) => m["EGP"] ?? 0;
    expect(n(t.ourAll)).toBe(n(t.ourBalance) + n(t.insurance));
    expect(n(t.weOweNow)).toBe(n(t.weOweDone) + n(t.weOweOpen));
    expect(n(t.netAll)).toBe(n(t.owesUs) + n(t.ourAll) - n(t.custBalance) - n(t.weOweNow));
  });
});
