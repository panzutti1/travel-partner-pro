import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { detail, ledger } from "./statement-fixture";
import {
  aging,
  bookingPays,
  leadOf,
  paperModel,
  payText,
  priceLines,
  statementFileName,
} from "@/features/statements/paper";
import type { ExtraLine, StayLine, StatementDetail } from "@/features/statements/api";
import { StatementPaper, dayEn, fillPages, rangeEn } from "@/features/statements/StatementPaper";
import { DEFAULT_COMPANY } from "@/features/company/api";

const stay = detail.bookings[0]!.lines[0] as StayLine;

describe("statement paper", () => {
  it("summary: bookings, money (refund nets out), closing and number", () => {
    const m = paperModel(detail, ledger, "2026-11-19");
    expect(m).toMatchObject({
      opening: 0,
      charged: 74100,
      paid: 24000,
      discounts: 0,
      closing: 50100,
    });
    expect(m.number).toBe("ST-CU-0021-261029");
    expect(m.payments).toHaveLength(2);
    expect(m.payments[1]!.refund).toBe(true);
    expect(m.ledger[0]).toMatchObject({ debit: 0, credit: 25000, balance: -25000 });
  });

  it("price lines per room type add up to the booking line, with a settlement line", () => {
    const l: StayLine = {
      ...stay,
      total: 41100,
      rooms: [
        { type: "دبل", code: "DBL", qty: 2, names: null, total: 24000 },
        { type: "تربل", code: "TRP", qty: 1, names: null, total: 15000 },
      ],
      addons: { extras: [{ name: "عشاء", sell: 1500, cost: 900 }], customer_discount: 400 },
    };
    const rows = priceLines(l, "customer");
    expect(rows[0]).toEqual({ desc: "غرف دبل", qty: 2, unit: 4000, nights: 3, total: 24000 });
    expect(rows.map((r) => r.desc)).toEqual([
      "غرف دبل",
      "غرف تربل",
      "عشاء",
      "خصم",
      "تسوية السعر المتفق عليه",
    ]);
    expect(rows.reduce((s, r) => s + r.total, 0)).toBe(41100);
    // the supplier side reads the cost of the extras
    expect(priceLines(l, "supplier").find((r) => r.desc === "عشاء")!.total).toBe(900);
  });

  it("outside hotel: weekday / weekend nights from the room lines; cancelled = fee only", () => {
    const x: ExtraLine = {
      kind: "extra",
      title: "فندق",
      service_kind: "hotel",
      date: "2026-12-01",
      persons: 2,
      names: null,
      status: "confirmed",
      confirmation: null,
      total: 5000,
      details: {
        hotel_name: "Rixos",
        nights: 3,
        weekend_nights: 1,
        room_lines: [{ room: "دبل", qty: 1, sell_night: 1500, sell_weekend: 2000 }],
      },
    } as ExtraLine;
    expect(priceLines(x, "customer")).toEqual([
      { desc: "غرف دبل", qty: 1, unit: 1666.67, nights: 3, total: 5000 },
    ]);
    expect(priceLines({ ...x, cancelled: true, total: 700 }, "customer")).toEqual([
      { desc: "رسوم إلغاء — Rixos", qty: 1, unit: 700, nights: null, total: 700 },
    ]);
  });

  it("how money came, aging by due date, lead guest", () => {
    expect(payText(detail.moves[0]!, "customer")).toBe("تحويل بنكي — بنك CIB · مرجع FT2630155872");
    expect(bookingPays(detail.bookings[0]!, detail)).toEqual([
      expect.objectContaining({ amount: 20000, ref: "RC26-00040", refund: false }),
    ]);
    const a = aging(detail, "2026-11-20");
    expect(a[1]!.amount).toBe(33000 + 21100); // both late 11–18 days
    expect(leadOf(detail.bookings[0]!)).toMatch(/^أحمد سمير/);
    expect(statementFileName("CU-0021", "2026-11-19")).toBe("Statement-CU-0021-261119.pdf");
  });

  it("customer paper: cover, overview, register, payments — never a stage or hotel kind", () => {
    const { container } = render(
      <StatementPaper d={detail} rows={ledger} company={DEFAULT_COMPANY} today="2026-11-19" />,
    );
    const text = container.textContent ?? "";
    expect(screen.getAllByText("كشف حساب العميل").length).toBeGreaterThan(0);
    expect(text).toContain("سجل الحجوزات");
    expect(text).toContain("سجل المدفوعات والتسوية");
    expect(text).toContain("R26-00102");
    expect(text).not.toMatch(/خارجي|داخلي|مستني المورد|hotel_confirmation|مؤكد|تحت المراجعة/);
    // the pages carry the PDF mark (cover, overview, ≥1 register, ≥1 payments)
    expect(container.querySelectorAll("[data-pdf-page]").length).toBeGreaterThanOrEqual(4);
  });

  it("supplier paper: supplier words", () => {
    const sup: StatementDetail = { ...detail, side: "supplier" };
    const { container } = render(
      <StatementPaper d={sup} rows={ledger} company={DEFAULT_COMPANY} today="2026-11-19" />,
    );
    expect(container.textContent).toContain("كشف حساب المورد");
    expect(container.textContent).toContain("إجمالي المستحق للمورد");
  });

  it("dates, ranges and page filling", () => {
    expect(dayEn("2026-11-17")).toBe("17 NOV 2026");
    expect(rangeEn("2026-11-15", "2026-11-20")).toBe("15 – 20 NOV 2026");
    expect(rangeEn("2026-10-28", "2026-11-03")).toBe("28 OCT – 3 NOV 2026");
    expect(fillPages([10, 10, 10, 10, 10], 25)).toEqual([[0, 1], [2, 3], [4]]);
    expect(fillPages([], 25)).toEqual([[]]);
  });
});
