import { describe, expect, it } from "vitest";
import {
  activityText,
  custCounts,
  custTotals,
  filterActivity,
  filterCustBookings,
  filterCustomers,
  reminderText,
  waNumber,
  CUST_KIND_LABEL,
  custKind,
  matchesCust,
  type CustomerBooking,
  type CustomerRow,
} from "@/features/customers/model";

const row = (o: Partial<CustomerRow>): CustomerRow => ({
  id: "x",
  code: "C-1",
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
  ...o,
});

const rows = [
  row({
    id: "a",
    name: "شركة السويس للزيت",
    bookings: 9,
    owes: { EGP: 50000 },
    payment_mode: "credit",
    last_booked: "2026-11-17",
  }),
  row({
    id: "b",
    name: "أحمد علي",
    is_individual: true,
    bookings: 2,
    balance: 300,
    contact: { name: "أحمد", phone: "01012345678" },
    last_booked: "2026-11-10",
  }),
  row({
    id: "c",
    name: "روز ترافيل",
    bookings: 4,
    late: 1,
    owes: { EGP: 5000 },
    is_supplier: true,
    last_booked: "2026-11-18",
  }),
  row({ id: "d", name: "Demo Co", is_demo: true }),
];

describe("customers sheet", () => {
  it("filters, searches Arabic-tolerantly and by phone digits", () => {
    const f = (o: Partial<Parameters<typeof filterCustomers>[1]>) =>
      filterCustomers(rows, { q: "", filter: "all", sort: "name", demo: false, ...o }).map(
        (r) => r.id,
      );
    expect(f({})).not.toContain("d");
    expect(f({ demo: true })).toContain("d");
    expect(f({ filter: "individual" })).toEqual(["b"]);
    expect(f({ filter: "owes" }).sort()).toEqual(["a", "c"]);
    expect(f({ filter: "late" })).toEqual(["c"]);
    expect(f({ filter: "balance" })).toEqual(["b"]);
    expect(f({ filter: "supplier" })).toEqual(["c"]);
    expect(f({ q: "السويس" })).toEqual(["a"]);
    expect(f({ q: "احمد" })).toEqual(["b"]);
    expect(f({ q: "1234567" })).toEqual(["b"]);
    expect(f({ sort: "owes" })[0]).toBe("a");
    expect(f({ sort: "recent" })[0]).toBe("c");
    expect(custCounts(rows, false).all).toBe(3);
  });

  it("bookings tab filters", () => {
    const b = (o: Partial<CustomerBooking>): CustomerBooking => ({
      reservation_id: "r",
      ref: "R",
      group_id: null,
      kind: "hotel",
      title: null,
      guest: null,
      start: "2026-12-01",
      end: "2026-12-03",
      stage: "confirmed",
      cancelled: false,
      currency: "EGP",
      due: 100,
      paid: 0,
      owes: 100,
      due_date: null,
      pay_way: "",
      created_at: "2026-11-01T00:00:00Z",
      by: null,
      owner: null,
      ...o,
    });
    const list = [
      b({}),
      b({ cancelled: true }),
      b({ stage: "checked_in", start: "2026-11-01", owes: 0 }),
    ];
    expect(filterCustBookings(list, "live", "2026-11-18")).toHaveLength(1);
    expect(filterCustBookings(list, "cancelled", "2026-11-18")).toHaveLength(1);
    expect(filterCustBookings(list, "done", "2026-11-18")).toHaveLength(1);
    expect(filterCustBookings(list, "owes", "2026-11-18")).toHaveLength(1);
  });

  it("every movement reads in words", () => {
    expect(activityText({ at: "", type: "event", event: "cancelled" })).toEqual({
      title: "إلغاء الحجز",
      tone: "bad",
    });
    expect(activityText({ at: "", type: "money", kind: "receipt", status: "posted" }).tone).toBe(
      "money",
    );
    expect(
      activityText({ at: "", type: "money", kind: "receipt", status: "reversed" }).title,
    ).toMatch(/اتلغت/);
    expect(activityText({ at: "", type: "note", kind: "promise" }).title).toBe("وعد بالدفع");
    expect(
      activityText({ at: "", type: "request", kind: "customer_withdrawal", status: "pending" })
        .title,
    ).toMatch(/سحب/);
    const acts = [
      { at: "1", type: "event" as const },
      { at: "2", type: "money" as const },
      { at: "3", type: "note" as const },
      { at: "4", type: "web" as const },
    ];
    expect(filterActivity(acts, "follow")).toHaveLength(2);
    expect(filterActivity(acts, "money")).toHaveLength(1);
  });

  it("WhatsApp reminder", () => {
    expect(waNumber("010 1234 5678")).toBe("201012345678");
    expect(reminderText("أحمد", [{ currency: "EGP", v: 500 }], (n, c) => `${n} ${c}`)).toContain(
      "500 EGP",
    );
  });
});

describe("customer kinds: شركة / هيئة / فرد (owner 2026-11-19)", () => {
  it("reads the kind (older rows = company) and filters by it", () => {
    expect(custKind({ is_individual: true, kind: "authority" })).toBe("individual");
    expect(custKind({ is_individual: false })).toBe("company");
    expect(custKind({ is_individual: false, kind: "authority" })).toBe("authority");
    const r = row({ is_individual: false, kind: "authority" });
    expect(matchesCust(r, "authority")).toBe(true);
    expect(matchesCust(r, "company")).toBe(false);
    expect(CUST_KIND_LABEL[custKind(r)]).toBe("هيئة");
  });
});

describe("totals on top of «كل العملاء»", () => {
  it("sales split into carried out / expected, owed, bookings, balance and cancelled", () => {
    const t = custTotals(
      [
        row({
          sold: { EGP: 1000, USD: 50 },
          sold_done: { EGP: 400 },
          owes: { EGP: 300 },
          bookings: 3,
          done: 1,
          cancelled: 2,
        }),
        row({ sold: { EGP: 500 }, sold_done: { EGP: 500 }, bookings: 1, done: 1, balance: 700 }),
        row({ sold: { EGP: 9999 }, bookings: 9, is_demo: true }),
      ],
      false,
    );
    expect(t.sold).toEqual({ EGP: 1500, USD: 50 });
    expect(t.soldDone).toEqual({ EGP: 900 });
    expect(t.soldExpected).toEqual({ EGP: 600, USD: 50 });
    expect(t.owes).toEqual({ EGP: 300 });
    expect(t.balance).toEqual({ EGP: 700 });
    expect([t.bookings, t.done, t.live, t.cancelled, t.owing, t.withBalance]).toEqual([
      4, 2, 2, 2, 1, 1,
    ]);
  });
});
