import { describe, expect, it } from "vitest";
import { linesTotal, netLines, netSide, shownNet, zeroNet } from "@/features/party-net/model";
import { copySheets, sheetName } from "@/features/party-net/combined-excel";
import type { NetCurrency } from "@/features/party-net/api";

const c = (p: Partial<NetCurrency>): NetCurrency => ({
  currency: "EGP",
  cust_owes: 0,
  cust_pending: 0,
  cust_credit: 0,
  sup_owed: 0,
  our_balance: 0,
  our_insurance: 0,
  net: 0,
  nettable: 0,
  ...p,
});

describe("customer + supplier net (owner 2026-11-22)", () => {
  it("who owes whom", () => {
    expect(netSide({ net: 111650 })).toBe("him");
    expect(netSide({ net: -6600 })).toBe("us");
    expect(netSide({ net: 0.001 })).toBe("even");
  });
  it("the lines add up to the net and skip zeros; insurance stays out", () => {
    const rose = c({
      cust_owes: 251950,
      cust_credit: 100000,
      sup_owed: 40300,
      our_insurance: 5000,
      net: 111650,
    });
    expect(netLines(rose).map((l) => l.key)).toEqual(["cust_owes", "sup_owed", "cust_credit"]);
    expect(linesTotal(rose)).toBe(rose.net);
    const nile = c({ cust_owes: 5400, sup_owed: 12000, our_balance: 0, net: -6600 });
    expect(linesTotal(nile)).toBe(-6600);
  });
  it("planned collection at the supplier counts as paid at him (gap 1)", () => {
    const x = c({ sup_owed: 16000, sup_planned: 12000, sup_planned_extra: 2000, net: -16000, net_expected: -2000 });
    expect(netSide(x)).toBe("us");
    expect(netLines(x).map((l) => l.key)).toEqual(["sup_owed", "sup_planned"]);
    expect(linesTotal(x)).toBe(-2000);
    expect(shownNet(x)).toBe(-2000);
  });
  it("Excel sheet names stay valid and sheets copy with their cells", async () => {
    expect(sheetName("مورد", "كشف الحساب: الحركات/الكل")).not.toMatch(/[:/]/);
    expect(sheetName("عميل", "x".repeat(40)).length).toBe(31);
    const ExcelJS = (await import("exceljs")).default;
    const a = new ExcelJS.Workbook();
    const ws = a.addWorksheet("الحجوزات");
    ws.getCell("A1").value = "رقم الحجز";
    ws.mergeCells("A2:B2");
    const b = new ExcelJS.Workbook();
    b.addWorksheet("الصافي");
    copySheets(b, a, "عميل");
    expect(b.worksheets.map((w) => w.name)).toEqual(["الصافي", "عميل - الحجوزات"]);
    expect(b.getWorksheet("عميل - الحجوزات")?.getCell("A1").value).toBe("رقم الحجز");
    const buf = await b.xlsx.writeBuffer();
    expect(buf.byteLength).toBeGreaterThan(1000);
  });
});

describe("zeroNet (settled account, combined statement still opens)", () => {
  it("is even with no lines owed", () => {
    const z = zeroNet("EGP");
    expect(z.currency).toBe("EGP");
    expect(netSide(z)).toBe("even");
    expect(shownNet(z)).toBe(0);
    expect(netLines(z).every((l) => l.amount === 0)).toBe(true);
  });
});
