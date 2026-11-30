import { describe, expect, it } from "vitest";
import type { TransferRequest } from "@/features/transfer-requests/api";
import {
  cairoDay,
  filterRows,
  kpis,
  pageOf,
  periodRange,
  sortRows,
  type Filters,
} from "@/features/transfer-requests/approvals";

const row = (p: Partial<TransferRequest>): TransferRequest =>
  ({
    id: p.ref ?? "x",
    ref: "TR-1",
    amount: 100,
    currency: "EGP",
    status: "pending",
    created_at: "2026-11-30T08:00:00Z",
    decided_at: null,
    department: "المبيعات",
    payee_name: "",
    party_name: "",
    ...p,
  }) as unknown as TransferRequest;

const TODAY = "2026-11-30";
const none: Filters = { status: "", department: "", period: "", custom: { from: "", to: "" } };

describe("cairoDay", () => {
  it("uses Cairo's calendar day", () => {
    expect(cairoDay("2026-11-29T23:30:00Z")).toBe("2026-11-30");
    expect(cairoDay(null)).toBe("");
  });
});

describe("kpis", () => {
  const rows = [
    row({ ref: "a", amount: 4800 }),
    row({ ref: "b", amount: 2500 }),
    row({ ref: "c", amount: 100, currency: "USD" }),
    row({ ref: "d", status: "approved", decided_at: "2026-11-30T09:00:00Z" }),
    row({ ref: "e", status: "executed", decided_at: "2026-11-30T07:00:00Z" }),
    row({ ref: "f", status: "approved", decided_at: "2026-11-28T09:00:00Z" }),
    row({ ref: "g", status: "rejected", decided_at: "2026-11-30T10:00:00Z" }),
  ];
  it("counts pending, sums pending per currency, approvals and refusals of today", () => {
    const k = kpis(rows, TODAY);
    expect(k.pending).toBe(3);
    expect(k.value).toEqual({ EGP: 7300, USD: 100 });
    expect(k.approvedToday).toBe(2);
    expect(k.rejectedToday).toBe(1);
  });
  it("the KPI filters show the same rows", () => {
    expect(filterRows(rows, { ...none, status: "approved_today" }, TODAY).map((r) => r.ref)).toEqual([
      "d",
      "e",
    ]);
    expect(filterRows(rows, { ...none, status: "rejected_today" }, TODAY).map((r) => r.ref)).toEqual([
      "g",
    ]);
    expect(filterRows(rows, { ...none, status: "pending" }, TODAY)).toHaveLength(3);
  });
});

describe("filters", () => {
  const rows = [
    row({ ref: "a", created_at: "2026-11-30T08:00:00Z" }),
    row({ ref: "b", created_at: "2026-11-25T08:00:00Z", department: "الحسابات" }),
    row({ ref: "c", created_at: "2026-10-30T08:00:00Z" }),
  ];
  it("period and department", () => {
    expect(filterRows(rows, { ...none, period: "today" }, TODAY).map((r) => r.ref)).toEqual(["a"]);
    expect(filterRows(rows, { ...none, period: "month" }, TODAY).map((r) => r.ref)).toEqual([
      "a",
      "b",
    ]);
    expect(filterRows(rows, { ...none, department: "الحسابات" }, TODAY).map((r) => r.ref)).toEqual(
      ["b"],
    );
    expect(periodRange("week", TODAY, { from: "", to: "" })).toEqual({
      from: "2026-11-24",
      to: TODAY,
    });
  });
});

describe("sort and pages", () => {
  const rows = [
    row({ ref: "TR-2", amount: 40000, payee_name: "ب" }),
    row({ ref: "TR-1", amount: 2500, payee_name: "أ" }),
    row({ ref: "TR-3", amount: 4800, payee_name: "ج" }),
  ];
  it("by amount both ways and by request number", () => {
    expect(sortRows(rows, "amount", "desc").map((r) => r.ref)).toEqual(["TR-2", "TR-3", "TR-1"]);
    expect(sortRows(rows, "amount", "asc").map((r) => r.ref)).toEqual(["TR-1", "TR-3", "TR-2"]);
    expect(sortRows(rows, "ref", "asc").map((r) => r.ref)).toEqual(["TR-1", "TR-2", "TR-3"]);
  });
  it("pages are clamped", () => {
    const p = pageOf([1, 2, 3, 4, 5], 9, 2);
    expect(p).toEqual({ rows: [5], page: 3, pages: 3 });
  });
});
