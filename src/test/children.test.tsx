import { describe, expect, it } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import {
  bandText,
  bandsToRows,
  bandsWithMargin,
  newBandRow,
  parseBands,
  rowsToBands,
} from "@/features/operations/child-bands";
import { ChildrenPicker, readyAges } from "@/features/hotel-bookings/ChildrenPicker";
import { docLines, roomKids } from "@/features/documents/model";
import { SAMPLE_BOOKING } from "@/features/documents/sample";
import type { BookingDetail } from "@/features/hotel-bookings/api";

describe("children's prices by age (season bands)", () => {
  it("reads bands and turns them back into rows", () => {
    const bands = parseBands([
      { child_no: 1, age_from: 0, age_to: 5.99, price: 0 },
      { child_no: 1, age_from: 6, age_to: 11.99, price: 350, min_price: 300 },
      { bad: true },
    ]);
    expect(bands).toHaveLength(2);
    const rows = bandsToRows(bands);
    expect(rows[1]).toMatchObject({ child: "1", from: "6", to: "11.99", price: "350", min: "300" });
    expect(bandText(bands[0]!, (n) => `${n} ج`)).toBe("الطفل الأول · 0–5.99 سنة: مجاني");
  });

  it("validates rows: ages, price, minimums and overlaps", () => {
    expect(() => rowsToBands([newBandRow({ from: "6", to: "5", price: "1" })], false)).toThrow(
      /السن/,
    );
    expect(() => rowsToBands([newBandRow({ from: "0", to: "5.99" })], false)).toThrow(/السعر/);
    expect(() =>
      rowsToBands([newBandRow({ from: "0", to: "11.99", price: "300", min: "400" })], true),
    ).toThrow(/الحد الأدنى/);
    expect(() =>
      rowsToBands(
        [
          newBandRow({ from: "0", to: "6", price: "0" }),
          newBandRow({ from: "5", to: "11.99", price: "200" }),
        ],
        false,
      ),
    ).toThrow(/متداخلة/);
    const ok = rowsToBands(
      [
        newBandRow({ child: "2", from: "0", to: "11.99", price: "500" }),
        newBandRow({ from: "0", to: "5.99", price: "0", min: "0" }),
        newBandRow(),
      ],
      false,
    );
    expect(ok.map((b) => b.child_no)).toEqual([1, 2]);
    expect(ok[0]).not.toHaveProperty("min_price");
  });

  it("sell bands from cost bands with a margin keep free children free", () => {
    const rows = bandsWithMargin(
      [
        { child_no: 1, age_from: 0, age_to: 5.99, price: 0 },
        { child_no: 1, age_from: 6, age_to: 11.99, price: 200 },
      ],
      (b) => String((b ?? 0) * 1.25),
      (b) => String(Math.round((b ?? 0) * 1.1)),
    );
    expect(rows[0]).toMatchObject({ price: "0", min: "" });
    expect(rows[1]).toMatchObject({ price: "250", min: "220" });
  });
});

describe("children in the booking", () => {
  it("picker adds a child, asks for the age, and removes it", () => {
    let ages: (number | null)[] = [];
    const { rerender } = render(
      <ChildrenPicker ages={ages} max={2} onChange={(v) => (ages = v)} />,
    );
    fireEvent.click(screen.getByText("طفل"));
    expect(ages).toEqual([null]);
    rerender(<ChildrenPicker ages={ages} max={2} onChange={(v) => (ages = v)} />);
    fireEvent.change(screen.getByLabelText("سن الطفل 1"), { target: { value: "4" } });
    expect(ages).toEqual([4]);
    rerender(<ChildrenPicker ages={[4, 9]} max={2} onChange={(v) => (ages = v)} />);
    expect(screen.queryByText("طفل")).toBeNull();
    expect(readyAges([[4], []])).toEqual([[4]]);
    expect(readyAges([[null]])).toBeNull();
  });

  it("invoice adds a children line per room type; voucher lists them by room", () => {
    const b: BookingDetail = {
      ...SAMPLE_BOOKING,
      due: 42800,
      rooms: [{ ...SAMPLE_BOOKING.rooms[0]!, child_ages: [[4, 9], [5]] }],
      children: {
        count: 3,
        sell_total: 1700,
        lines: [
          {
            room_code: "DBL",
            room_name: "دبل",
            room_no: 1,
            age: 9,
            child_no: 1,
            sell: 700,
            min: 600,
          },
          {
            room_code: "DBL",
            room_name: "دبل",
            room_no: 1,
            age: 4,
            child_no: 2,
            sell: 1000,
            min: 1000,
          },
          { room_code: "DBL", room_name: "دبل", room_no: 2, age: 5, child_no: 1, sell: 0, min: 0 },
        ],
      },
    };
    const lines = docLines(b);
    expect(lines.at(-1)).toEqual({
      description: "أطفال في غرف دبل — Steigenberger Aldau",
      detail: "سن 9 و5 و4 · 3 ليالي · نصف إقامة",
      qty: 3,
      unit: 566.67,
      total: 1700,
    });
    expect(roomKids(b.rooms[0]!.child_ages)).toEqual([
      "غرفة 1: طفلين (سن 9 و4)",
      "غرفة 2: طفل (سن 5)",
    ]);
  });
});
