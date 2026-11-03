import { describe, expect, it } from "vitest";
import {
  agingTotals,
  bucketOf,
  firstShortfall,
  groupCustomers,
  reminderText,
  weekly,
  type CollectionNote,
  type Forecast,
  type Receivable,
} from "@/features/receivables/model";

const r = (p: Partial<Receivable>): Receivable => ({
  reservation_id: p.ref ?? "x",
  ref: "R1",
  customer_id: "c1",
  customer_name: "أحمد",
  payment_mode: "cash",
  is_demo: false,
  phone: "01001112233",
  currency: "EGP",
  due: 1000,
  paid: 0,
  outstanding: 1000,
  start_date: "2026-11-01",
  end_date: "2026-11-03",
  status: "confirmed",
  days_late: 2,
  title: "Marriott",
  created_by_name: null,
  ...p,
});

describe("aging", () => {
  it("puts money in buckets by days since the service day", () => {
    expect(bucketOf(-3)).toBe("upcoming");
    expect(bucketOf(0)).toBe("upcoming");
    expect(bucketOf(12)).toBe("d30");
    expect(bucketOf(45)).toBe("d60");
    expect(bucketOf(75)).toBe("d90");
    expect(bucketOf(120)).toBe("d90p");
  });
  it("groups per customer, oldest first, with the latest promise and reminder", () => {
    const notes: CollectionNote[] = [
      {
        id: "n2",
        party_id: "c1",
        kind: "reminder",
        promised_date: null,
        amount: null,
        currency: null,
        refs: [],
        note: "",
        created_at: "2026-11-02T10:00:00Z",
        created_by_name: null,
      },
      {
        id: "n1",
        party_id: "c1",
        kind: "promise",
        promised_date: "2026-11-10",
        amount: 500,
        currency: "EGP",
        refs: [],
        note: "",
        created_at: "2026-11-01T10:00:00Z",
        created_by_name: null,
      },
      {
        id: "n0",
        party_id: "c1",
        kind: "promise",
        promised_date: "2026-10-01",
        amount: 500,
        currency: "EGP",
        refs: [],
        note: "",
        created_at: "2026-09-01T10:00:00Z",
        created_by_name: null,
      },
    ];
    const g = groupCustomers(
      [
        r({ ref: "R1", days_late: 2 }),
        r({ ref: "R2", days_late: 40, outstanding: 300 }),
        r({
          ref: "R3",
          customer_id: "c2",
          customer_name: "سارة",
          days_late: -5,
          outstanding: 700,
          status: "pending_confirmation",
        }),
      ],
      notes,
      "2026-11-03",
    );
    expect(g.map((c) => c.name)).toEqual(["أحمد", "سارة"]);
    expect(g[0]).toMatchObject({ total: 1300, late: 1300, buckets: { d30: 1000, d60: 300 } });
    expect(g[0]?.promise?.promised_date).toBe("2026-11-10");
    expect(g[0]?.lastReminder?.id).toBe("n2");
    expect(g[1]).toMatchObject({ late: 0, tentative: 700 });
    expect(agingTotals(g)).toMatchObject({
      upcoming: 700,
      d30: 1000,
      d60: 300,
      total: 2000,
      late: 1300,
    });
  });
  it("writes the WhatsApp reminder with the bookings, the total and the bank", () => {
    const [c] = groupCustomers(
      [r({ ref: "R1" }), r({ ref: "R2", outstanding: 250 })],
      [],
      "2026-11-03",
    );
    const t = reminderText(c!, "النيل للسياحة", [{ bank: "CIB", number: "1000233" }], (d) => d);
    expect(t).toContain("أهلاً أحمد");
    expect(t).toContain("R2 — Marriott (2026-11-01): 250 جنيه");
    expect(t).toContain("الإجمالي: 1,250 جنيه");
    expect(t).toContain("CIB: 1000233");
  });
});

describe("cash forecast", () => {
  const f: Forecast = {
    today: "2026-11-03",
    horizon: "2027-01-26",
    opening: { EGP: 10000 },
    beyond: {},
    items: [
      {
        date: "2026-11-03",
        kind: "customer",
        amount: 5000,
        currency: "EGP",
        ref: "R1",
        label: "",
        late: true,
        promised: false,
        id: "1",
      },
      {
        date: "2026-11-05",
        kind: "supplier",
        amount: -12000,
        currency: "EGP",
        ref: "R1",
        label: "",
        late: false,
        promised: false,
        id: "2",
      },
      {
        date: "2026-11-12",
        kind: "expense",
        amount: -6000,
        currency: "EGP",
        ref: "",
        label: "إيجار",
        late: false,
        promised: false,
        id: "3",
      },
      {
        date: "2026-11-12",
        kind: "customer",
        amount: 4000,
        currency: "EGP",
        ref: "R9",
        label: "",
        late: false,
        promised: false,
        tentative: true,
        id: "4",
      },
      {
        date: "2026-11-12",
        kind: "customer",
        amount: 99,
        currency: "USD",
        ref: "R8",
        label: "",
        late: false,
        promised: false,
        id: "5",
      },
    ],
  };
  it("rolls the balance week by week", () => {
    const w = weekly(f, "EGP", { tentative: true, weeks: 3 });
    expect(w.map((x) => [x.start, x.inflow, x.outflow, x.closing])).toEqual([
      ["2026-11-03", 5000, 12000, 3000],
      ["2026-11-10", 4000, 6000, 1000],
      ["2026-11-17", 0, 0, 1000],
    ]);
    expect(firstShortfall(w)).toBeNull();
  });
  it("can leave provisional bookings out and warns about a shortfall", () => {
    const w = weekly(f, "EGP", { tentative: false, weeks: 2 });
    expect(w[1]?.closing).toBe(-3000);
    expect(firstShortfall(w)?.start).toBe("2026-11-10");
  });
});
