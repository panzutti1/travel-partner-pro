import { describe, expect, it } from "vitest";
import { supplierStanding } from "@/features/suppliers/model";
import { collectedLine, registerBookings } from "@/features/statements/supplier-paper";

// The supplier statement PDF takes «التأمين / الرصيد الإجمالي / عليه لينا / علينا» from the supplier page's own
// computation (owner 2026-12-07: «زي صفحة المورد في السيستم») — these are روايه ان الغردقه's figures on 2026-12-07.
const profile = {
  pools: [{ balance: 0, currency: "EGP", insurance: 7607836 }],
  opening: [{ owed: 2400, total: 7332, currency: "EGP" }],
  bookings: [
    {
      ref: "R26-00027",
      cost: 27000,
      currency: "EGP",
      cancelled: false,
      checked_in: false,
      at_supplier: 0,
      reservation_id: "a",
    },
    {
      ref: "R26-00029",
      cost: 18000,
      currency: "EGP",
      cancelled: false,
      checked_in: true,
      at_supplier: 0,
      reservation_id: "b",
    },
    {
      ref: "R26-00017",
      cost: 18000,
      currency: "EGP",
      cancelled: false,
      checked_in: true,
      at_supplier: 0,
      reservation_id: "c",
    },
  ],
};
const settle = [
  {
    status: "ok",
    currency: "EGP",
    our_credit: 0,
    supplier_payable: 25350,
    supplier_remaining_expected: 25350,
  },
  {
    status: "ok",
    currency: "EGP",
    our_credit: 0,
    supplier_payable: 0,
    supplier_remaining_expected: 0,
  },
  {
    status: "ok",
    currency: "EGP",
    our_credit: 0,
    supplier_payable: 0,
    supplier_remaining_expected: 0,
  },
];

describe("supplierStanding (supplier page cards = statement PDF)", () => {
  it("gives the page's four figures", () => {
    const s = supplierStanding(profile as never, settle as never);
    expect(s.insurance).toEqual({ EGP: 7607836 });
    expect(s.after.now).toEqual({ EGP: 750 });
    expect(s.after.ahead).toEqual({});
    expect(s.after.future).toEqual({ EGP: 27000 });
    expect(s.net).toEqual({ EGP: -750 });
  });
  it("our free balance with him is in the net, the insurance is not (owner 2026-12-24)", () => {
    const pools = [{ balance: 5000000, currency: "EGP", insurance: 7500000 }];
    const s = supplierStanding({ ...profile, pools } as never, settle as never);
    expect(s.after.ahead).toEqual({ EGP: 5000000 });
    expect(s.after.now).toEqual({ EGP: 750 });
    expect(s.net).toEqual({ EGP: 4999250 });
    expect(s.total).toEqual({ EGP: 4972250 });
    expect(s.advance).toEqual({});
    // no bookings and no opening: the balance alone
    const only = supplierStanding({ bookings: [], opening: [], pools } as never, []);
    expect(only.net).toEqual({ EGP: 5000000 });
  });
  it("leaves out a currency whose cost is incomplete", () => {
    const s = supplierStanding(
      profile as never,
      [{ status: "missing_cost", currency: "EGP" }] as never,
    );
    expect(s.incomplete.has("EGP")).toBe(true);
    expect(s.net).toEqual({});
  });
  it("paid ahead = he owes us", () => {
    const s = supplierStanding(
      { ...profile, opening: [] } as never,
      [{ status: "ok", currency: "EGP", our_credit: 3000, supplier_payable: 0 }] as never,
    );
    expect(s.after.ahead).toEqual({ EGP: 30000 });
    expect(s.net).toEqual({ EGP: 30000 });
  });
});

describe("supplier statement register (owner 2026-12-08)", () => {
  it("leaves out bookings not checked in yet, keeps cancelled ones", () => {
    const list = [
      { ref: "A", status: "confirmed", checked_in: true },
      { ref: "B", status: "confirmed", checked_in: false },
      { ref: "C", status: "cancelled", checked_in: false },
      { ref: "D", status: "confirmed" },
    ];
    expect(registerBookings(list).map((b) => b.ref)).toEqual(["A", "C", "D"]);
  });
  it("writes the small line only for a booking paid at the supplier", () => {
    expect(collectedLine(undefined, "EGP")).toBe("");
    expect(collectedLine({ amount: 0, extra: 0 }, "EGP")).toBe("");
    expect(collectedLine({ amount: 15450, extra: 0 }, "EGP")).toBe(
      "تم السداد لدى المورد EGP 15,450.00",
    );
    expect(collectedLine({ amount: 21000, extra: 3000 }, "EGP")).toBe(
      "تم السداد لدى المورد EGP 21,000.00 — منها EGP 3,000.00 زيادة عن التكلفة لصالحنا",
    );
  });
});

// The supplier reads his papers (PDF + portal link): his balance, his sign (owner 2026-12-08).
import {
  balanceMoney,
  supplierSideBalance,
  underForSupplier,
} from "@/features/statements/supplier-paper";
describe("supplier-side balance", () => {
  it("we owe him 750 (our net −750) → he reads +750 «رصيد مستحق لكم»", () => {
    const b = supplierSideBalance(-750, "لوكيشن ترافيل");
    expect(b.value).toBe(750);
    expect(b.ar).toBe("رصيد مستحق لكم");
    expect(balanceMoney(b.value)).toBe("750.00");
  });
  // no minus on his papers (owner 2026-12-08: «السالب دي تتفهم غلط»): the amount alone, the line under it says which way
  it("he owes us 1,200 (our net +1,200) → he reads 1,200 «رصيد مستحق لصالح شركة …», no minus", () => {
    const b = supplierSideBalance(1200, "لوكيشن ترافيل");
    expect(b.value).toBe(-1200);
    expect(b.ar).toBe("رصيد مستحق لصالح شركة لوكيشن ترافيل");
    expect(balanceMoney(b.value)).toBe("1,200.00");
    expect(b.due).toBe("company");
  });
  it("zero is settled; the paid-at-supplier line names the company", () => {
    expect(supplierSideBalance(0.001, "x").due).toBe("none");
    expect(underForSupplier("منها EGP 3,000.00 زيادة عن التكلفة لصالحنا", "لوكيشن")).toBe(
      "منها EGP 3,000.00 زيادة عن التكلفة لصالح شركة لوكيشن",
    );
  });
});

// What the customer paid AT the supplier stays on its own booking on the supplier's papers (owner 2026-12-08,
// R26-00029: collected 21,000 on an 18,000 cost; the 3,000 above went 1,350 → R26-00017 and 1,650 → R26-00027).
import { moveExcess, type ViewRegRow } from "@/features/statements/supplier-paper";
describe("supplier excess on its own booking", () => {
  const row = (ref: string, total: number, paid: number, n = 1): ViewRegRow => ({
    n, ref, start: true, name: "", title: "", service: "", checkIn: "", checkOut: "", roomType: "", meal: "",
    rooms: 1, countWord: "", nights: 1, total, paid, remaining: total - paid,
  });
  it("paid 21,000 / remaining −3,000 on R26-00029; R26-00017 gives back what it took; nothing counted twice", () => {
    const reg = [row("R26-00017", 18000, 18000), row("R26-00029", 18000, 18000, 2)];
    moveExcess(reg, [
      { from: "R26-00029", to: "R26-00017", amount: 600 },
      { from: "R26-00029", to: "R26-00017", amount: 750 },
      { from: "R26-00029", to: "R26-00027", amount: 1650 },
    ]);
    expect(reg[1]).toMatchObject({ paid: 21000, remaining: -3000 });
    expect(reg[0]).toMatchObject({ paid: 16650, remaining: 1350 });
    // the totals: what the supplier really holds = 37,650; −1,650 left = what went to the coming booking
    expect(reg.reduce((s, r) => s + r.paid, 0)).toBe(37650);
    expect(reg.reduce((s, r) => s + r.remaining, 0)).toBe(-1650);
  });
  it("a booking of several rows gives back from its last rows first, never below zero on a row", () => {
    const reg = [row("A", 100, 100, 1), { ...row("A", 50, 20, 2), start: false }, row("B", 10, 10, 3)];
    moveExcess(reg, [{ from: "B", to: "A", amount: 60 }]);
    expect(reg[1]).toMatchObject({ paid: 0, remaining: 50 });
    expect(reg[0]).toMatchObject({ paid: 60, remaining: 40 });
    expect(reg[2]).toMatchObject({ paid: 70, remaining: -60 });
  });
});

// The direct payment at the hotel shows the whole amount collected there (owner 2026-12-08): the supplier payments
// that booked the excess fold into it — same total.
import { foldExcessPayments } from "@/features/statements/supplier-paper";
describe("supplier direct payment shown in full", () => {
  const pay = (ref: string, amount: number) => ({ date: "2026-12-07", ref, type: "دفعة", desc: ref, amount, refund: false });
  it("DP26-00011 18,000 + PY26-00025 2,400 + PY26-00026 600 → one line of 21,000", () => {
    const out = foldExcessPayments(
      [pay("PY26-00004", 2532), pay("PY26-00025", 2400), pay("DP26-00011", 18000), pay("PY26-00026", 600)],
      [
        { ref: "DP26-00011", kind: "direct_payment", bookings: [{ ref: "R26-00029" }] },
        { ref: "PY26-00025", kind: "supplier_payment", bookings: [{ ref: "R26-00017" }, { ref: "R26-00027" }] },
        { ref: "PY26-00026", kind: "supplier_payment", bookings: [{ ref: "R26-00017" }] },
      ],
      [
        { from: "R26-00029", to: "R26-00017", amount: 600, doc: "PY26-00026" },
        { from: "R26-00029", to: "R26-00017", amount: 750, doc: "PY26-00025" },
        { from: "R26-00029", to: "R26-00027", amount: 1650, doc: "PY26-00025" },
      ],
    );
    expect(out.map((p) => [p.ref, p.amount])).toEqual([
      ["PY26-00004", 2532],
      ["DP26-00011", 21000],
    ]);
  });
  it("no direct payment found → nothing changes", () => {
    const list = [pay("PY26-00025", 2400)];
    expect(foldExcessPayments(list, [], [{ from: "X", to: "Y", amount: 2400, doc: "PY26-00025" }])).toEqual(list);
  });
});
