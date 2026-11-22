import { describe, expect, it } from "vitest";
import { amendPayload } from "@/features/new-booking/amend";
import {
  hasUnits,
  linePriceIssues,
  soldFromUnits,
  unitsUnderMin,
  type HotelLine,
} from "@/features/new-booking/model";

const rooms = [
  { id: "d", name: "دبل", code: "DBL", occupancy: 2, qty: 2 },
  { id: "t", name: "تريبل", code: "TBL", occupancy: 3, qty: 1 },
];
const line = (units: Record<string, string>, over: Partial<HotelLine> = {}): HotelLine => ({
  key: 1,
  type: "hotel",
  hotelId: "h",
  checkIn: "2026-12-10",
  checkOut: "2026-12-14", // 4 nights
  meal: "BB",
  currency: "EGP",
  rooms,
  assign: {},
  sold: "",
  units,
  quoted: { total: 40000, min: 36000, ready: true, roomMin: { d: 14400, t: 7200 } },
  ...over,
});

describe("سعر البيع لكل غرفة في الليلة", () => {
  it("الإجمالي = سعر × ليالي × عدد الغرف، والباقي بسعر القائمة", () => {
    const priced = [
      { id: "d", qty: 2, total: 16000 },
      { id: "t", qty: 1, total: 8000 },
    ];
    expect(soldFromUnits({ d: "5000" }, priced, 4, 0)).toBe(2 * 5000 * 4 + 8000);
    expect(soldFromUnits({ d: "5000", t: "2500" }, priced, 4, 300)).toBe(40000 + 10000 + 300);
    expect(soldFromUnits({}, priced, 4, 0)).toBeNull();
    // دبل بسعر مكتوب ومالوش سعر قائمة: بيتحسب بسعره، والتريبل بالقائمة
    expect(soldFromUnits({ d: "5000" }, [{ id: "d", qty: 2, total: null }, priced[1]!], 4, 0)).toBe(
      2 * 5000 * 4 + 8000,
    );
  });

  it("الغرفة بدون سعر قائمة وبدون سعر مكتوب تخلي الإجمالي مجهول", () => {
    expect(
      soldFromUnits(
        { d: "5000" },
        [
          { id: "d", qty: 1, total: 1 },
          { id: "t", qty: 1, total: null },
        ],
        4,
        0,
      ),
    ).toBeNull();
  });

  it("بيرسل sell_unit لكل غرفة مكتوبة وبيشيل الإجمالي المتفق عليه", () => {
    const l = line({ d: "6300" }, { sold: "99999" });
    expect(hasUnits(l)).toBe(true);
    const p = amendPayload(l, [], false);
    expect(p.sell_total).toBeNull();
    expect(p.rooms.find((r) => r.room_type_id === "d")).toMatchObject({ sell_unit: 6300 });
    expect(p.rooms.find((r) => r.room_type_id === "t")).not.toHaveProperty("sell_unit");
  });

  it("من غير أسعار مكتوبة بيفضل الإجمالي المتفق عليه زي الأول", () => {
    const p = amendPayload(line({}, { sold: "38000" }), [], false);
    expect(p.sell_total).toBe(38000);
    expect(p.rooms[0]).not.toHaveProperty("sell_unit");
  });

  it("سعر أقل من الحد الأدنى للغرفة يتعلّم حتى لو الإجمالي فوق الحد", () => {
    // دبل: الحد الأدنى للغرفة 14400 للإقامة = 3600 في الليلة
    expect(unitsUnderMin(line({ d: "3500", t: "9000" }))).toEqual(["دبل"]);
    expect(unitsUnderMin(line({ d: "3600" }))).toEqual([]);
    expect(linePriceIssues(line({ d: "3500", t: "9000" }), [])[0]).toContain("دبل");
  });
});
