import { describe, expect, it } from "vitest";
import {
  GRID_DEFAULT,
  fold,
  gridCounts,
  perNight,
  viewRows,
  type GridItem,
} from "@/features/rooming-grid/grid";

const r = (no: number, p: Partial<GridItem> = {}): GridItem => ({
  id: String(no),
  no,
  type: "دبل",
  name: "",
  phone: "",
  kids: 0,
  total: null,
  ...p,
});
const rows = [
  r(1, { name: "إبراهيم عمر", phone: "0100", total: 6000 }),
  r(2, { name: "عبدالرحمن", type: "سويت", total: 9000, kids: 1 }),
  r(3, { type: "تريبل", total: 7500 }),
  r(4, { name: "أحمد", total: null }),
];

describe("rooms table — search, filter, sort", () => {
  it("folds Arabic forms and digits", () => {
    expect(fold("إبراهيم")).toBe(fold("ابراهيم"));
    expect(fold("غرفة ٣")).toBe("غرفه 3");
  });
  it("searches name, phone, type and room number", () => {
    const find = (q: string) => viewRows(rows, { ...GRID_DEFAULT, q }).map((x) => x.no);
    expect(find("ابراهيم")).toEqual([1]);
    expect(find("0100")).toEqual([1]);
    expect(find("سويت")).toEqual([2]);
    expect(find("غرفة 3")).toEqual([3]);
    expect(find("")).toEqual([1, 2, 3, 4]);
  });
  it("filters unnamed / named / kids and counts them", () => {
    const f = (filter: "unnamed" | "named" | "kids") =>
      viewRows(rows, { ...GRID_DEFAULT, filter }).map((x) => x.no);
    expect(f("unnamed")).toEqual([3]);
    expect(f("named")).toEqual([1, 2, 4]);
    expect(f("kids")).toEqual([2]);
    expect(gridCounts(rows)).toEqual({ all: 4, unnamed: 1, named: 3, kids: 1 });
  });
  it("sorts by price with unpriced rooms last, either way", () => {
    const s = (desc: boolean) =>
      viewRows(rows, { ...GRID_DEFAULT, sort: "price", desc }).map((x) => x.no);
    expect(s(false)).toEqual([1, 3, 2, 4]);
    expect(s(true)).toEqual([2, 3, 1, 4]);
  });
  it("sorts by name with empty names last, and by number descending", () => {
    expect(
      viewRows(rows, { ...GRID_DEFAULT, sort: "name" })
        .map((x) => x.no)
        .at(-1),
    ).toBe(3);
    expect(viewRows(rows, { ...GRID_DEFAULT, desc: true }).map((x) => x.no)).toEqual([4, 3, 2, 1]);
  });
  it("one sheet for every period: search by period, sort by date", () => {
    const two = [
      r(1, { room: 1, period: 1, checkIn: "2026-11-25", name: "علي" }),
      r(2, { room: 1, period: 2, checkIn: "2026-11-20", name: "منى" }),
      r(3, { room: 2, period: 2, checkIn: "2026-11-20" }),
    ];
    expect(viewRows(two, { ...GRID_DEFAULT, q: "فترة 2" }).map((x) => x.no)).toEqual([2, 3]);
    expect(viewRows(two, { ...GRID_DEFAULT, q: "منى" }).map((x) => x.no)).toEqual([2]);
    expect(viewRows(two, { ...GRID_DEFAULT, sort: "date" }).map((x) => x.no)).toEqual([2, 3, 1]);
  });
  it("finds rooms by arrival date (any way it is typed) and by the room's shown name", () => {
    const two = [
      r(1, { checkIn: "2026-11-25", checkOut: "2026-11-30", also: "دبل" }),
      r(2, { checkIn: "2026-12-03", checkOut: "2026-12-05", also: "سنجل" }),
    ];
    const q = (t: string) => viewRows(two, { ...GRID_DEFAULT, q: t }).map((x) => x.no);
    expect(q("25/11")).toEqual([1]);
    expect(q("2026-12-03")).toEqual([2]);
    expect(q("٣ ديسمبر")).toEqual([2]);
    expect(q("نوفمبر")).toEqual([1]);
    expect(q("سنجل")).toEqual([2]);
  });
  it("per-night price", () => {
    expect(perNight(6000, 5)).toBe(1200);
    expect(perNight(null, 5)).toBeNull();
    expect(perNight(100, 0)).toBeNull();
  });
});
