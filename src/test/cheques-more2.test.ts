import { describe, expect, it } from "vitest";
import {
  agingOf,
  BOUNCE_WAY_LABEL,
  chequeDate,
  chequeFigures,
  customerDue,
  LEAF_DEFAULT,
  readLayout,
  supplierDue,
  supplierStatementCheques,
} from "@/features/cheques/model";
import { customerRows, reportSummary, supplierRows } from "@/features/cheques/report";
import { weekly, withSupplierCheques, type Forecast } from "@/features/receivables/model";
import { toItems } from "@/features/gm/approvals";
import type { Cheque } from "@/features/cheques/api";
import type { SupplierCheque } from "@/features/cheques/supplier-api";
import type { GmInbox } from "@/features/gm/api";

const scq = (p: Partial<SupplierCheque>): SupplierCheque =>
  ({
    id: "s1",
    ref: "SCQ26-1",
    kind: "own",
    party_id: "sup",
    party: "فندق النيل",
    reservation_id: null,
    booking: null,
    currency: "EGP",
    amount: 5000,
    account_id: "acc",
    account: "بنك مصر",
    cheque_no: "000102",
    bank: "بنك مصر",
    due_date: "2026-12-05",
    payee: "فندق النيل",
    note: "",
    status: "issued",
    status_note: null,
    by: "سارة",
    at: "2026-11-30T08:00:00Z",
    days: 5,
    alert: null,
    customer: null,
    bounce_count: 0,
    bounced_on: null,
    bounce_way: null,
    bounce_note: null,
    ...p,
  }) as SupplierCheque;
const chq = (p: Partial<Cheque>): Cheque =>
  ({
    id: "c",
    ref: "CHQ26-1",
    party: "روز",
    party_id: "p",
    currency: "EGP",
    amount: 1000,
    cheque_no: "1",
    bank: "مصر",
    drawer: "",
    due_date: "2026-12-10",
    status: "in_hand",
    days: 10,
    at: "2026-11-20T08:00:00Z",
    booking: null,
    bounce_count: 0,
    bounce_fee: 0,
    ...p,
  }) as Cheque;

const fc = (): Forecast => ({
  today: "2026-12-01",
  horizon: "2027-02-23",
  opening: { EGP: 100000 },
  beyond: {},
  items: [
    {
      date: "2026-12-01",
      kind: "supplier",
      amount: -3000,
      currency: "EGP",
      ref: "R1",
      label: "فندق النيل",
      late: true,
      promised: false,
      id: "res1",
    },
    {
      date: "2026-12-20",
      kind: "supplier",
      amount: -10000,
      currency: "EGP",
      ref: "R1",
      label: "فندق النيل",
      late: false,
      promised: false,
      id: "res1",
    },
    {
      date: "2026-12-03",
      kind: "supplier",
      amount: -8000,
      currency: "EGP",
      ref: "R2",
      label: "فندق النيل",
      late: false,
      promised: false,
      id: "res2",
    },
    {
      date: "2026-12-02",
      kind: "customer",
      amount: 6000,
      currency: "EGP",
      ref: "R9",
      label: "روز",
      late: false,
      promised: false,
      id: "res9",
    },
  ],
});

describe("cheques — what was missing", () => {
  it("forecast: our cheque moves the supplier's dues to the cheque's own date", () => {
    const f = withSupplierCheques(fc(), [
      scq({ reservation_id: "res1", amount: 5000, due_date: "2026-12-15" }),
    ]);
    const sup = f.items.filter((x) => x.kind === "supplier");
    // the booking's earliest dues first: 3,000 gone, 2,000 off the 10,000
    expect(sup.map((x) => x.amount)).toEqual([-8000, -8000]);
    const c = f.items.find((x) => x.kind === "cheque");
    expect(c).toMatchObject({ date: "2026-12-15", amount: -5000, ref: "000102" });
    // the total going out is the same
    const out = (x: Forecast) => x.items.reduce((s, i) => s + i.amount, 0);
    expect(out(f)).toBe(out(fc()));
    expect(weekly(f, "EGP", { tentative: true })[2]?.byKind.cheque).toBe(-5000);
  });

  it("forecast: whole-account cheque by name, past date = today, endorsed moves no bank money", () => {
    const f = withSupplierCheques(fc(), [
      scq({ id: "a", amount: 4000, due_date: "2026-11-20" }),
      scq({ id: "e", kind: "endorsed", amount: 2500, customer: "روز", status: "pending" }),
      scq({ id: "x", amount: 9999, status: "bounced" }),
      scq({ id: "y", amount: 9999, status: "cleared" }),
    ]);
    expect(f.items.filter((x) => x.kind === "cheque").map((x) => [x.id, x.date])).toEqual([
      ["a", "2026-12-01"],
    ]);
    // 4,000 + 2,500 off the supplier's dues, earliest first; 2,500 off the customer's money
    expect(f.items.filter((x) => x.kind === "supplier").map((x) => x.amount)).toEqual([
      -4500, -10000,
    ]);
    expect(f.items.find((x) => x.kind === "customer")?.amount).toBe(3500);
  });

  it("forecast: a cheque past the horizon goes to «beyond»", () => {
    const f = withSupplierCheques(fc(), [scq({ amount: 700, due_date: "2027-05-01" })]);
    expect(f.beyond.EGP).toBe(-700);
    expect(f.items.some((x) => x.kind === "cheque")).toBe(false);
  });

  it("forecast: dues after the horizon a cheque pays come off «beyond»", () => {
    const base = { ...fc(), items: [], beyond: { EGP: -9000 } };
    const f = withSupplierCheques(base, [scq({ amount: 4000, due_date: "2026-12-15" })]);
    expect(f.beyond.EGP).toBe(-5000);
    expect(f.items.find((x) => x.kind === "cheque")?.amount).toBe(-4000);
  });

  it("supplier statement: paper shows what he holds, screen also what waits for the GM", () => {
    const list = [
      scq({ id: "p", status: "pending", due_date: "2026-12-09" }),
      scq({ id: "i", status: "issued", due_date: "2026-12-08" }),
      scq({ id: "b", status: "bounced", due_date: "2026-12-01" }),
      scq({ id: "c", status: "cleared" }),
      scq({ id: "u", status: "issued", currency: "USD" }),
    ];
    expect(supplierStatementCheques(list, "EGP").map((x) => x.id)).toEqual(["b", "i", "p"]);
    expect(supplierStatementCheques(list, "EGP", true).map((x) => x.id)).toEqual(["b", "i"]);
  });

  it("aging works for both sides", () => {
    const a = agingOf([
      supplierDue(scq({ days: -2 })),
      supplierDue(scq({ id: "2", days: 20, status: "pending" })),
      supplierDue(scq({ id: "3", days: 5, status: "cleared" })),
      customerDue(chq({ status: "deposited", days: 30 })),
    ]);
    expect(a[0]?.buckets.late).toEqual({ amount: 6000, count: 2 });
    expect(a[0]?.buckets.m1).toEqual({ amount: 5000, count: 1 });
    expect(supplierDue(scq({ status: "bounced" })).late).toBe(true);
  });

  it("the leaf: date, figures, a broken saved layout falls back", () => {
    expect(chequeDate("2026-12-05")).toBe("05/12/2026");
    expect(chequeFigures(12500)).toBe("#12,500.00#");
    expect(readLayout("{bad")).toEqual(LEAF_DEFAULT);
    expect(readLayout(JSON.stringify({ dx: 3, dy: 999 }))).toMatchObject({ dx: 3, dy: 0 });
  });

  it("the Excel report: rows by period and a summary", () => {
    const f = { from: "2026-12-01", to: "2026-12-31", by: "due" as const };
    const rows = customerRows([chq({}), chq({ id: "z", due_date: "2027-01-10" })], f);
    expect(rows.length).toBe(1);
    expect(rows[0]?.[8]).toBe(1000);
    const s = supplierRows([scq({ bounce_way: "represent", bounce_count: 1 })], f);
    expect(s[0]?.[16]).toBe(BOUNCE_WAY_LABEL.represent);
    expect(reportSummary([chq({})], [scq({}), scq({ id: "2" })], f)).toEqual([
      { side: "شيكات العملاء", status: "في الحافظة", currency: "EGP", count: 1, amount: 1000 },
      { side: "شيكاتنا للموردين", status: "مع المورد", currency: "EGP", count: 2, amount: 10000 },
    ]);
  });

  it("a bounced cheque of ours is a decision on the GM's desk", () => {
    const items = toItems({} as GmInbox, [], {
      supplier: [
        scq({ status: "bounced", bounced_on: "2026-12-01", status_note: "رصيد غير كافي" }),
      ],
    });
    expect(items[0]?.type).toBe("شيك لمورد ارتد — قرارك");
    expect(items[0]?.reason).toContain("رصيد غير كافي");
  });
});
