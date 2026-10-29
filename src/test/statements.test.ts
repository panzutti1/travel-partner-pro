import { describe, expect, it } from "vitest";
import { detail, ledger } from "./statement-fixture";
import { bookingRows, guestsOf, moveLabel, totals } from "@/features/statements/model";
import { buildStatementWorkbook } from "@/features/statements/excel";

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
  it("has the four sheets with totals", async () => {
    const wb = await buildStatementWorkbook(detail, ledger);
    expect(wb.worksheets.map((w) => w.name)).toEqual([
      "الملخص",
      "كشف الحساب",
      "الحجوزات",
      "التحويلات",
    ]);
    const s = wb.getWorksheet("الملخص")!;
    const last = s.getRow(4 + 11 - 1);
    expect(last.getCell(1).value).toBe("الرصيد: مستحق على العميل");
    expect(last.getCell(2).value).toBe(50100);
    const b = wb.getWorksheet("الحجوزات")!;
    expect(b.getRow(5).getCell(11).value).toBe("أحمد سمير، منى علي");
    expect(b.getRow(8).getCell(1).value).toBe("الإجمالي");
    expect(b.getRow(8).getCell(13).value).toBe(74100);
    const m = wb.getWorksheet("التحويلات")!;
    expect(m.getRow(5).getCell(8).value).toBe("FT2630155872");
    expect(m.getRow(5).getCell(10).value).toBe("R26-00102 (20,000)");
    expect(m.views[0]).toMatchObject({ rightToLeft: true });
  });
});
