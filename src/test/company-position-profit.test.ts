import { describe, expect, it } from "vitest";
import {
  buildBooks,
  categoryOf,
  groupFacts,
  netInsight,
  normalizeName,
  pageList,
  previousPeriod,
  quickOf,
  quickRange,
  NONE,
  type LineMeta,
  type PartyTag,
  type PlRawLine,
  type ResMeta,
} from "@/features/company-position/profit";

const money = (v: number) => `EGP ${v}`;
// a recognition entry posts revenue as a credit (negative debit − credit) and cost as a debit
const rec = (
  line: string,
  res: string,
  type: "revenue" | "cost",
  amount: number,
  date = "2026-12-05",
  key: string | null = type === "revenue" ? "rev_extra" : "cost_extra",
): PlRawLine => ({
  date,
  source: "recognition",
  account_id: type,
  type,
  system_key: key,
  party_id: null,
  reservation_id: res,
  line_id: line,
  amount: type === "revenue" ? -amount : amount,
});
const lines: PlRawLine[] = [
  rec("L1", "R1", "revenue", 1000),
  rec("L1", "R1", "cost", 800),
  rec("L2", "R1", "revenue", 500, "2026-12-07"),
  rec("L2", "R1", "cost", 300, "2026-12-07"),
  rec("L3", "R2", "cost", 200, "2026-12-08"), // gift booking: cost only → a loss
  rec("L4", "R3", "revenue", 100, "2026-12-09", "rev_cancel"),
  // other income (not a booking) and an expense
  { ...rec("x", "x", "revenue", 50), source: "document", line_id: null, reservation_id: null },
  {
    ...rec("x", "x", "cost", 0),
    type: "expense",
    source: "document",
    line_id: null,
    reservation_id: null,
    amount: 120,
  },
];
const tags: PartyTag[] = [
  { line_id: "L1", side: "customer", party_id: "C1", reservation_id: "R1" },
  { line_id: "L1", side: "supplier", party_id: "S1", reservation_id: "R1" },
  { line_id: "L2", side: "customer", party_id: "C1", reservation_id: "R1" },
  { line_id: "L2", side: "supplier", party_id: "S2", reservation_id: "R1" },
  { line_id: "L3", side: "supplier", party_id: "S1", reservation_id: "R2" },
  { line_id: "L4", side: "customer", party_id: "C3", reservation_id: "R3" },
];
const meta = new Map<string, LineMeta>([
  [
    "L1",
    {
      line_id: "L1",
      kind: "extra",
      service_kind: "hotel",
      title: "فندق",
      reservation_id: "R1",
      supplier_id: "S1",
    },
  ],
  [
    "L2",
    {
      line_id: "L2",
      kind: "extra",
      service_kind: "daytrip",
      title: "سفاري",
      reservation_id: "R1",
      supplier_id: "S2",
    },
  ],
  [
    "L3",
    {
      line_id: "L3",
      kind: "stay",
      service_kind: "stay",
      title: "فندق متعاقد",
      reservation_id: "R2",
      supplier_id: "S1",
    },
  ],
  [
    "L4",
    {
      line_id: "L4",
      kind: "extra",
      service_kind: "flight",
      title: "طيران",
      reservation_id: "R3",
      supplier_id: null,
    },
  ],
]);
const res = new Map<string, ResMeta>([
  ["R1", { id: "R1", ref: "R26-1", customer_id: "C1" }],
  ["R2", { id: "R2", ref: "R26-2", customer_id: "C2" }],
  ["R3", { id: "R3", ref: "R26-3", customer_id: "C3" }],
]);

describe("profit analysis — dates", () => {
  it("only today / yesterday / last 7 / last 30", () => {
    const t = "2026-12-15";
    expect(quickRange("today", t)).toEqual({ from: t, to: t });
    expect(quickRange("yesterday", t)).toEqual({ from: "2026-12-14", to: "2026-12-14" });
    expect(quickRange("last7", t)).toEqual({ from: "2026-12-09", to: t });
    expect(quickRange("last30", t)).toEqual({ from: "2026-11-16", to: t });
    expect(quickOf("2026-11-16", t, t)).toBe("last30");
    expect(quickOf("2026-12-01", t, t)).toBeNull(); // custom range
  });
  it("previous equivalent period = same number of days right before", () => {
    expect(previousPeriod("2026-11-16", "2026-12-15")).toEqual({
      from: "2026-10-17",
      to: "2026-11-15",
    });
    expect(previousPeriod("2026-12-09", "2026-12-15")).toEqual({
      from: "2026-12-02",
      to: "2026-12-08",
    });
    expect(previousPeriod("2026-12-15", "2026-12-15")).toEqual({
      from: "2026-12-14",
      to: "2026-12-14",
    });
  });
});

describe("profit analysis — books", () => {
  const b = buildBooks(lines, tags, meta, res);
  it("sums by booking line and keeps the rest apart", () => {
    expect(b.revenue).toBe(1650);
    expect(b.cost).toBe(1300);
    expect(b.unlinkedRevenue).toBe(50);
    expect(b.expenses).toBe(120);
    expect(b.facts).toHaveLength(4);
    const l1 = b.facts.find((f) => f.line_id === "L1")!;
    expect(l1).toMatchObject({
      revenue: 1000,
      cost: 800,
      gross: 200,
      customer_id: "C1",
      supplier_id: "S1",
      category: "hotels",
    });
    // no customer line on the books (0 sell) → the booking's customer
    expect(b.facts.find((f) => f.line_id === "L3")!.customer_id).toBe("C2");
    expect(b.facts.find((f) => f.line_id === "L4")!.cancelled).toBe(true);
  });
  it("categories", () => {
    expect(categoryOf({ kind: "stay", service_kind: null })).toBe("hotels");
    expect(categoryOf({ kind: "transfer", service_kind: null })).toBe("transport");
    expect(categoryOf({ kind: "extra", service_kind: "visa" })).toBe("visa");
    expect(categoryOf(undefined)).toBe("unknown");
  });
  it("groups: customers, suppliers, losses", () => {
    const c = groupFacts(
      b.facts,
      (f) => f.customer_id,
      (k) => k,
    );
    expect(c.map((g) => [g.key, g.gross, g.bookings])).toEqual([
      ["C1", 400, 1],
      ["C3", 100, 1],
      ["C2", -200, 1],
    ]);
    expect(c[0]!.share).toBe(133.3); // 400 of 300 gross on bookings
    const s = groupFacts(
      b.facts,
      (f) => f.supplier_id,
      (k) => k,
    );
    expect(s.find((g) => g.key === NONE)!.revenue).toBe(100);
    expect(s.find((g) => g.key === "S1")!.cost).toBe(1000);
  });
});

describe("profit analysis — insight and drawer helpers", () => {
  const b = buildBooks(lines, tags, meta, res);
  const services = groupFacts(
    b.facts,
    (f) => f.category,
    (k) => k,
  );
  it("insight without a previous period names the biggest service", () => {
    const t = netInsight(180, null, services, null, money);
    expect(t).toContain("صافي ربح EGP 180");
    expect(t).toContain("أكبر مساهمة من trips (66.7% من مجمل الربح)");
    expect(t).toContain("لا توجد قيود في الفترة السابقة");
  });
  it("insight with a previous period gives the % and the driver", () => {
    const prev = services.map((g) => (g.key === "trips" ? { ...g, gross: 0 } : g));
    const t = netInsight(150, 100, services, prev, money);
    expect(t).toBe("ارتفع صافي الربح بنسبة 50% مقارنة بالفترة السابقة، مدفوعًا بنمو أرباح trips.");
    expect(netInsight(50, 100, services, services, money)).toContain("انخفض صافي الربح بنسبة 50%");
  });
  it("no activity", () => {
    expect(netInsight(0, null, [], null, money)).toBe("لا توجد أرباح مسجلة في هذه الفترة.");
  });
  it("Arabic-tolerant search and page numbers", () => {
    expect(normalizeName("  أحمد   إبراهيم ")).toBe(normalizeName("احمد ابراهيم"));
    expect(normalizeName("مكة")).toBe(normalizeName("مكه"));
    expect(pageList(1, 5)).toEqual([1, 2, 3, 4, 5]);
    expect(pageList(5, 10)).toEqual([1, null, 4, 5, 6, null, 10]);
    expect(pageList(1, 10)).toEqual([1, 2, null, 10]);
  });
});
