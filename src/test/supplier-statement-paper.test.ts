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
