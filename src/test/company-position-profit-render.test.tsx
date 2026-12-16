// Smoke test: «تحليل الربح» (redesign 2026-12-16) renders net profit, the three top-5 cards and the details drawer from ledger-shaped data (queries mocked, no network).
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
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
        from >= "2026-11"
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
        const now = from >= "2026-11";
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
    // net = the income statement: 1550 − 1300 − 120
    expect(await screen.findByText("EGP 130.00")).toBeTruthy();
    expect(screen.getByText("المقارنة غير متاحة")).toBeTruthy();
    expect(screen.getByText(/أبرز نتيجة/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "آخر 30 يوم" }).getAttribute("aria-pressed")).toBe(
      "true",
    );
    // removed filters
    expect(screen.queryByRole("button", { name: "هذا الشهر" })).toBeNull();
    expect(screen.queryByRole("button", { name: "هذه السنة" })).toBeNull();
    for (const t of ["أرباح العملاء", "أرباح الموردين", "أرباح الخدمات"])
      expect(screen.getByRole("heading", { name: t })).toBeTruthy();
    // profit only: no revenue / cost figures
    expect(screen.queryByText(/الإيرادات/)).toBeNull();
    expect(screen.queryByText(/التكلفة/)).toBeNull();
    const customers = screen.getByRole("region", { name: "أرباح العملاء" });
    expect(within(customers).getByText("شركة النيل")).toBeTruthy();
    expect(within(customers).getByText("EGP 400.00")).toBeTruthy();
    expect(within(customers).getByText("EGP -200.00").className).toContain("red");

    fireEvent.click(within(customers).getByRole("button", { name: /عرض التفاصيل الكاملة/ }));
    expect(await screen.findByText("تفاصيل أرباح العملاء")).toBeTruthy();
    expect(screen.getByText(/عرض 1 – 2 من 2 عميل/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText("بحث بالاسم"), { target: { value: "احمد" } });
    expect(screen.getByText(/عرض 1 – 1 من 1 عميل/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText("بحث بالاسم"), { target: { value: "zzz" } });
    expect(screen.getByText("لا توجد نتائج")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "مسح البحث" }));
    fireEvent.click(screen.getByRole("tab", { name: "الخدمات" }));
    expect(screen.getByText("تفاصيل أرباح الخدمات")).toBeTruthy();
    expect(screen.getByText(/من 2 خدمة/)).toBeTruthy();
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
