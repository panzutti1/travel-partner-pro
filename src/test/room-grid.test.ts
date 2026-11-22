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
  it("per-night price", () => {
    expect(perNight(6000, 5)).toBe(1200);
    expect(perNight(null, 5)).toBeNull();
    expect(perNight(100, 0)).toBeNull();
  });
});
