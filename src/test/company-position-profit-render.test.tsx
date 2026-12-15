// Smoke test: «تحليل الربح» renders every section from ledger-shaped data (queries mocked, no network).
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider, queryOptions } from "@tanstack/react-query";
import type { ReactNode } from "react";

globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver;

vi.mock("@tanstack/react-router", () => ({
  Link: ({ children }: { children: ReactNode }) => <a>{children}</a>,
}));
vi.mock("@/features/finance/model", () => ({ todayCairo: () => "2026-12-15" }));
const ACC = [
  {
    id: "rev",
    code: "4300",
    name: "إيرادات الخدمات",
    type: "revenue",
    system_key: "rev_extra",
    parent_id: null,
  },
  {
    id: "oth",
    code: "4900",
    name: "إيرادات أخرى",
    type: "revenue",
    system_key: null,
    parent_id: null,
  },
  {
    id: "cost",
    code: "5300",
    name: "تكلفة الخدمات",
    type: "cost",
    system_key: "cost_extra",
    parent_id: null,
  },
  { id: "exp", code: "6100", name: "مرتبات", type: "expense", system_key: null, parent_id: null },
];
vi.mock("@/features/ledger/api", () => ({
  accountsQuery: () => queryOptions({ queryKey: ["acc"], queryFn: async () => ACC }),
  monthlyQuery: (from: string) =>
    queryOptions({
      queryKey: ["m", from],
      queryFn: async () =>
        from.startsWith("2026-12")
          ? [
              { account_id: "rev", month: "2026-12-01", amount: -1500 },
              { account_id: "oth", month: "2026-12-01", amount: -50 },
              { account_id: "cost", month: "2026-12-01", amount: 1300 },
              { account_id: "exp", month: "2026-12-01", amount: 120 },
            ]
          : [],
    }),
}));
vi.mock("@/features/company-position/profit-api", () => ({
  profitDataQuery: (from: string) =>
    queryOptions({
      queryKey: ["p", from],
      queryFn: async () => {
        const l = (line: string, res: string, type: string, amount: number, date: string) => ({
          date,
          source: "recognition",
          account_id: type === "revenue" ? "rev" : "cost",
          type,
          system_key: null,
          party_id: null,
          reservation_id: res,
          line_id: line,
          amount,
        });
        const now = from.startsWith("2026-12");
        return {
          lines: now
            ? [
                l("L1", "R1", "revenue", -1000, "2026-12-05"),
                l("L1", "R1", "cost", 800, "2026-12-05"),
                l("L2", "R1", "revenue", -500, "2026-12-07"),
                l("L2", "R1", "cost", 300, "2026-12-07"),
                l("L3", "R2", "cost", 200, "2026-12-08"),
                {
                  ...l("x", "x", "revenue", -50, "2026-12-05"),
                  source: "document",
                  line_id: null,
                  reservation_id: null,
                  account_id: "oth",
                },
                {
                  ...l("x", "x", "cost", 120, "2026-12-09"),
                  type: "expense",
                  source: "document",
                  line_id: null,
                  reservation_id: null,
                  account_id: "exp",
                },
              ]
            : [],
          tags: [
            { line_id: "L1", side: "customer", party_id: "C1", reservation_id: "R1" },
            { line_id: "L1", side: "supplier", party_id: "S1", reservation_id: "R1" },
            { line_id: "L2", side: "customer", party_id: "C1", reservation_id: "R1" },
            { line_id: "L3", side: "supplier", party_id: "S2", reservation_id: "R2" },
          ],
          meta: new Map([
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
                supplier_id: null,
              },
            ],
            [
              "L3",
              {
                line_id: "L3",
                kind: "extra",
                service_kind: "hotel",
                title: "هدية",
                reservation_id: "R2",
                supplier_id: "S2",
              },
            ],
          ]),
          res: new Map([
            ["R1", { id: "R1", ref: "R26-00001", customer_id: "C1" }],
            ["R2", { id: "R2", ref: "R26-00002", customer_id: "C2" }],
          ]),
          names: new Map([
            ["C1", "شركة النيل"],
            ["C2", "أحمد علي"],
            ["S1", "فندق الشروق"],
            ["S2", "فندق البحر"],
          ]),
        };
      },
    }),
}));

import { ProfitDashboard } from "@/features/company-position/ProfitDashboard";

describe("ProfitDashboard", () => {
  it("renders the sections from the books", async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <ProfitDashboard can />
      </QueryClientProvider>,
    );
    expect(await screen.findByText("الملخص التنفيذي للربح")).toBeTruthy();
    expect(screen.getByText("تحليل الربح حسب الخدمات")).toBeTruthy();
    expect(screen.getByText("تحليل الربح حسب العملاء")).toBeTruthy();
    expect(screen.getByText("تحليل الربح حسب الموردين")).toBeTruthy();
    expect(screen.getByText("التحليل الزمني للربح")).toBeTruthy();
    expect(screen.getByText("أهم الاستنتاجات والتنبيهات")).toBeTruthy();
    expect(screen.getByText("توصيات لتحسين الربحية")).toBeTruthy();
    // totals = the income statement: net 1550 − 1300 − 120
    expect(screen.getAllByText("EGP 130.00").length).toBeGreaterThan(0);
    expect(screen.getAllByText(/عميل يحقق خسارة: أحمد علي/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/غير متاح/).length).toBeGreaterThan(0);
  });
  it("asks for the permission", () => {
    render(
      <QueryClientProvider client={new QueryClient()}>
        <ProfitDashboard can={false} />
      </QueryClientProvider>,
    );
    expect(screen.getByText(/محتاج صلاحية/)).toBeTruthy();
  });
});
