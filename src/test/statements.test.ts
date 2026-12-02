import { describe, expect, it } from "vitest";
import { detail, ledger } from "./statement-fixture";
import { bookingRows, guestsOf, moveLabel, totals } from "@/features/statements/model";
import { buildStatementWorkbook } from "@/features/statements/excel";
import { mergeTransferMoves, type StatementMove } from "@/features/statements/api";

describe("statement model", () => {
  it("totals: bookings, money in/out, balance", () => {
    const t = totals(detail);
    expect(t).toMatchObject({
      charged: 74100,
      moneyIn: 25000,
      moneyOut: 1000,
      paid: 24000,
      balance: 50100,
      bookings: 2,
      rooms: 3,
    });
  });

  it("guests and flat rows (one per room type, money on the first row of each booking)", () => {
    expect(guestsOf(detail.bookings[0]!)).toEqual(["أحمد سمير", "منى علي", "عائلة حسن"]);
    const rows = bookingRows(detail);
    expect(rows).toHaveLength(3);
    expect(rows[0]).toMatchObject({
      ref: "R26-00102",
      roomType: "دبل",
      qty: 2,
      names: "أحمد سمير، منى علي",
      amount: 41100,
      remaining: 21100,
      meal: "نصف إقامة",
      nights: 3,
    });
    expect(rows[1]).toMatchObject({ roomType: "تربل", amount: "" });
    expect(rows[2]).toMatchObject({
      service: "طيران",
      qty: 3,
      names: "كريم، هبة، يوسف",
      status: "تأكيد من الفندق",
    });
    expect(moveLabel(detail.moves[1]!, "customer")).toBe("رد مبلغ لعميل");
  });
});

describe("statement excel", () => {
  it("customer: summary, a row per room, money — no stage / confirmation / ledger sheet", async () => {
    const wb = await buildStatementWorkbook(detail, ledger, "Valley X");
    expect(wb.worksheets.map((w) => w.name)).toEqual(["الملخص", "الحجوزات", "التحويلات"]);
    const s = wb.getWorksheet("الملخص")!;
    const labels = s.getColumn(1).values.filter(Boolean);
    expect(labels).not.toContain("نوع التعامل");
    expect(labels).not.toContain("الحد الائتماني");
    expect(labels).toContain("إجمالي قيمة الحجوزات");
    const last = s.getRow(s.rowCount);
    expect(last.getCell(1).value).toBe("الرصيد المستحق على العميل");
    expect(last.getCell(2).value).toBe(50100);
    const b = wb.getWorksheet("الحجوزات")!;
    expect(b.getRow(4).getCell(3).value).toBe("اسم مستلم الخدمة");
    const head = (b.getRow(4).values as unknown[]).join("|");
    expect(head).not.toMatch(/الحالة|رقم التأكيد/);
    // 2 DBL + 1 TRP = three rows, each with its receiver
    expect([5, 6, 7].map((r) => b.getRow(r).getCell(3).value)).toEqual([
      "أحمد سمير",
      "منى علي",
      "عائلة حسن",
    ]);
    expect(b.getRow(9).getCell(1).value).toBe("الإجمالي");
    expect(b.getRow(9).getCell(12).value).toBe(74100);
    expect(b.getRow(4).getCell(15).value).toBe("طريقة الدفع");
    expect(b.getRow(5).getCell(15).value).toBe("تحويل بنكي");
    expect(b.getRow(4).getCell(17).value).toBe("ميعاد سداد الباقي");
    const m = wb.getWorksheet("التحويلات")!;
    const mh = (m.getRow(4).values as unknown[]).join("|");
    expect(mh).not.toMatch(/حالة|على حجوزات|سجله|الاتجاه/);
    expect(m.getRow(5).getCell(1).value).toBe(1);
    expect(m.getRow(5).getCell(5).value).toBe("سداد");
    expect(m.getRow(5).getCell(9).value).toBe("FT2630155872");
    expect(m.views[0]).toMatchObject({ rightToLeft: true });
  });

  it("one bank transfer that paid several bookings is one movement", () => {
    const base = detail.moves[0]!;
    const mv = (ref: string, amount: number, booking: string, over: Partial<StatementMove> = {}) =>
      ({
        ...base,
        ref,
        amount,
        transfer_ref: "78558758758",
        reversal_of: null,
        bookings: [{ ref: booking, amount }],
        ...over,
      }) as StatementMove;
    const out = mergeTransferMoves([
      mv("RC1", 205000, "R1"),
      mv("RC2", 82200, "R2"),
      mv("RC3", 662800, "R3"),
      mv("RC4", 500, "R4", { transfer_ref: "" }),
      mv("RC5", 700, "R5", { transfer_ref: "999" }),
    ]);
    expect(out).toHaveLength(3);
    expect(out[0]).toMatchObject({ ref: "RC1 / RC2 / RC3", amount: 950000 });
    expect(out[0]!.bookings.map((b) => b.ref)).toEqual(["R1", "R2", "R3"]);
    expect(out[1]!.ref).toBe("RC4");
  });
});

describe("the supplier's file never names our customer (owner 2026-12-02)", () => {
  it("no «العميل» column, customer name nowhere in the bookings sheet", async () => {
    const sup = {
      ...detail,
      side: "supplier" as const,
      bookings: detail.bookings.map((x) => ({ ...x, customer: "روز ترافيل" })),
    };
    const wb = await buildStatementWorkbook(sup, [], "Valley X");
    const b = wb.getWorksheet("الحجوزات")!;
    const names = sup.bookings.map((x) => x.customer).filter(Boolean) as string[];
    const all: string[] = [];
    b.eachRow((r) => (r.values as unknown[]).forEach((v) => typeof v === "string" && all.push(v)));
    expect(all).not.toContain("العميل");
    expect(names.length).toBeGreaterThan(0);
    for (const n of names) expect(all.some((v) => v.includes(n))).toBe(false);
  });
  it("the request pack is named by the guest", async () => {
    const { packFileName } = await import("@/features/booking-docs/pack");
    expect(packFileName("R26-00481", "منى علي")).toBe("طلب حجز - R26-00481 - منى علي.pdf");
    expect(packFileName("R26-00481")).toBe("طلب حجز - R26-00481.pdf");
  });
});
