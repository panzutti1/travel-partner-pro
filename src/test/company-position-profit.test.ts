import { describe, expect, it } from "vitest";
import {
  bigMoves,
  bucketOf,
  bucketsBetween,
  buildBooks,
  categoryOf,
  executiveInsight,
  groupFacts,
  insights,
  lossBookings,
  previousPeriod,
  quickOf,
  quickRange,
  recommendations,
  timeline,
  NONE,
  type LineMeta,
  type PartyTag,
  type PlRawLine,
  type ResMeta,
  type Story,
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
  it("quick ranges end today", () => {
    const t = "2026-12-15";
    expect(quickRange("yesterday", t)).toEqual({ from: "2026-12-14", to: "2026-12-14" });
    expect(quickRange("last7", t)).toEqual({ from: "2026-12-09", to: t });
    expect(quickRange("last30", t)).toEqual({ from: "2026-11-16", to: t });
    expect(quickRange("lastMonth", t)).toEqual({ from: "2026-11-01", to: "2026-11-30" });
    expect(quickRange("quarter", t)).toEqual({ from: "2026-10-01", to: t });
    expect(quickOf("2026-12-01", t, t)).toBe("month");
    expect(quickOf("2026-12-02", t, t)).toBeNull();
  });
  it("previous equivalent period", () => {
    expect(previousPeriod("month", "2026-12-01", "2026-12-15")).toEqual({
      from: "2026-11-01",
      to: "2026-11-15",
    });
    expect(previousPeriod("lastMonth", "2026-11-01", "2026-11-30")).toEqual({
      from: "2026-10-01",
      to: "2026-10-31",
    });
    expect(previousPeriod("last7", "2026-12-09", "2026-12-15")).toEqual({
      from: "2026-12-02",
      to: "2026-12-08",
    });
    expect(previousPeriod(null, "2026-12-15", "2026-12-15")).toEqual({
      from: "2026-12-14",
      to: "2026-12-14",
    });
  });
  it("buckets (weeks start on Saturday)", () => {
    expect(bucketOf("2026-12-15", "week")).toBe("2026-12-12"); // Tuesday → Saturday 12th
    expect(bucketOf("2026-12-12", "week")).toBe("2026-12-12");
    expect(bucketOf("2026-11-30", "quarter")).toBe("2026-Q4");
    expect(bucketsBetween("2026-12-01", "2026-12-15", "week")).toEqual([
      "2026-11-28",
      "2026-12-05",
      "2026-12-12",
    ]);
    expect(bucketsBetween("2026-11-30", "2027-02-01", "month")).toEqual([
      "2026-11",
      "2026-12",
      "2027-01",
      "2027-02",
    ]);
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
    expect(lossBookings(b.facts).map((x) => [x.ref, x.gross])).toEqual([["R26-2", -200]]);
  });
  it("timeline by day + net", () => {
    const pts = timeline(lines, "2026-12-05", "2026-12-09", "day");
    expect(pts.map((p) => p.net)).toEqual([130, 0, 200, -200, 100]);
    const only = timeline(lines, "2026-12-05", "2026-12-09", "day", new Set(["L1"]));
    expect(only[0]).toMatchObject({ revenue: 1000, cost: 800, expenses: 0 });
    expect(bigMoves(pts, money)[0]).toMatchObject({ label: "8/12", delta: -400 });
  });
});

describe("profit analysis — story", () => {
  const now = { revenue: 1180, cost: 900, gross: 280, expenses: 176, net: 104 };
  const prev = { revenue: 1000, cost: 700, gross: 300, expenses: 200, net: 100 };
  it("executive sentence from the figures", () => {
    expect(executiveInsight(now, prev, money)).toBe(
      "ارتفع إجمالي الإيرادات بنسبة 18%، لكن صافي الربح ارتفع بنسبة 4% فقط نتيجة زيادة تكلفة الموردين (من 70% إلى 76.3% من الإيرادات). صافي الربح EGP 104 بهامش 8.8%.",
    );
    expect(executiveInsight(now, null, money)).toContain("لا توجد قيود في الفترة السابقة");
  });
  it("alerts and recommendations come from the groups", () => {
    const b = buildBooks(lines, tags, meta, res);
    const s: Story = {
      now: { revenue: 1650, cost: 1300, gross: 350, expenses: 400, net: -50 },
      prev: { revenue: 1000, cost: 600, gross: 400, expenses: 300, net: 100 },
      services: groupFacts(
        b.facts,
        (f) => f.category,
        (k) => k,
      ),
      customers: groupFacts(
        b.facts,
        (f) => f.customer_id,
        (k) => k,
      ),
      suppliers: groupFacts(
        b.facts,
        (f) => f.supplier_id,
        (k) => k,
      ),
      prevServices: null,
      losses: lossBookings(b.facts),
      points: timeline(lines, "2026-12-05", "2026-12-09", "day"),
      gran: "day",
      topExpense: { name: "مرتبات", amount: 300 },
    };
    const it = insights(s, money);
    const titles = it.map((x) => x.title);
    expect(titles[0]).toBe("الإيرادات ترتفع والربح ينخفض");
    expect(titles).toContain("الفترة خاسرة");
    expect(titles).toContain("عميل يحقق خسارة: C2");
    expect(titles).toContain("ارتفاع تكلفة الموردين مقارنة بالإيرادات");
    expect(it.at(-1)?.level).toBe("info");
    const r = recommendations(s, money);
    expect(r.some((x) => x.startsWith("مراجعة 1 حجز تحقق خسائر"))).toBe(true);
    expect(r.some((x) => x.startsWith("تحسين توزيع المصروفات التشغيلية"))).toBe(true);
  });
});
