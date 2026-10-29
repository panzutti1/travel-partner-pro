import { describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import {
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRouter,
} from "@tanstack/react-router";
import { FoundationShell } from "@/components/foundation/FoundationShell";

let granted: string[] = [];
vi.mock("@/lib/auth", () => ({
  useAuth: () => ({
    ready: true,
    profile: { full_name: "Test", is_active: true },
    accessRoles: [],
    allows: (p: string) => granted.includes(p),
    error: null,
    reload: () => undefined,
    signOut: async () => undefined,
  }),
}));

async function renderShell(path: string, perms: string[]) {
  granted = perms;
  const root = createRootRoute({ component: () => <FoundationShell>page</FoundationShell> });
  const router = createRouter({
    routeTree: root,
    history: createMemoryHistory({ initialEntries: [path] }),
  });
  render(<RouterProvider router={router} />);
  return within(await screen.findByRole("navigation", { name: "القائمة الرئيسية" }));
}

describe("sidebar grouped by department", () => {
  it("shows a sales user only the sales group", async () => {
    const nav = await renderShell("/workspace", [
      "workspace.view",
      "reservations.view",
      "reservations.create",
      "customers.view",
    ]);
    expect(nav.getByText("المبيعات والحجوزات")).toBeTruthy();
    expect(nav.getByText("الحجوزات")).toBeTruthy();
    expect(nav.getByText("العملاء والموردون")).toBeTruthy();
    expect(nav.queryByText("الحسابات والمالية")).toBeNull();
    expect(nav.queryByText("تسعير البيع")).toBeNull();
    expect(nav.queryByText("حجز فنادق")).toBeNull();
  });

  it("shows hotel booking to the booking team, not the finance collections", async () => {
    const team = await renderShell("/hotel-bookings", ["workspace.view", "hotel_bookings.manage"]);
    expect(team.getByText("حجز فنادق").closest("a")?.getAttribute("aria-current")).toBe("page");
    expect(team.queryByText("تحصيل الحجوزات")).toBeNull();
    expect(team.queryByText("مستحقات الدفع")).toBeNull();
  });

  it("finance menu: desk, collections, payables — and no links into the booking screens", async () => {
    const fin = await renderShell("/payables", [
      "workspace.view",
      "receipts.create",
      "finance.view",
      "transfer_requests.execute",
    ]);
    expect(fin.getByText("لوحة الحسابات")).toBeTruthy();
    expect(fin.getByText("تحصيل الحجوزات")).toBeTruthy();
    expect(fin.getByText("مستحقات الدفع").closest("a")?.getAttribute("aria-current")).toBe("page");
    expect(fin.queryByText("تحصيل ومردودات الفنادق")).toBeNull();
    expect(fin.queryByText("تحصيل الحجوزات الأخرى")).toBeNull();
    expect(fin.queryByText("حجز فنادق")).toBeNull();
    cleanup();
    const cashier = await renderShell("/workspace", ["workspace.view", "receipts.create"]);
    expect(cashier.getByText("تحصيل الحجوزات")).toBeTruthy();
    expect(cashier.queryByText("تأكيد التحويلات")).toBeNull();
    expect(cashier.queryByText("لوحة الحسابات")).toBeNull();
  });

  it("shows other bookings and customer balances to the booking team, service suppliers to contracting", async () => {
    const team = await renderShell("/service-bookings", [
      "workspace.view",
      "hotel_bookings.manage",
    ]);
    expect(team.getByText("حجوزات أخرى").closest("a")?.getAttribute("aria-current")).toBe("page");
    expect(team.getByText("أرصدة العملاء")).toBeTruthy();
    expect(team.queryByText("موردو الخدمات")).toBeNull();
    cleanup();
    const contracting = await renderShell("/workspace", ["workspace.view", "suppliers.view"]);
    expect(contracting.getByText("موردو الخدمات")).toBeTruthy();
    cleanup();
    const fin = await renderShell("/workspace", ["workspace.view", "receipts.create"]);
    expect(fin.getByText("أرصدة العملاء والائتمان")).toBeTruthy();
    expect(fin.getByText("تحصيل الحجوزات")).toBeTruthy();
  });

  it("every employee can open transfer requests; finance and the GM see «طلب تحويل عاجل»", async () => {
    const emp = await renderShell("/workspace", ["workspace.view"]);
    expect(emp.getByText("طلبات التحويل")).toBeTruthy();
    expect(emp.queryByText("طلب تحويل عاجل")).toBeNull();
    cleanup();
    const fin = await renderShell("/workspace", ["workspace.view", "transfer_requests.execute"]);
    expect(fin.getByText("طلب تحويل عاجل")).toBeTruthy();
  });

  it("shows transfer verification to finance reviewers", async () => {
    const fin = await renderShell("/transfer-checks", ["workspace.view", "transfers.verify"]);
    expect(fin.getByText("تأكيد التحويلات").closest("a")?.getAttribute("aria-current")).toBe(
      "page",
    );
    expect(fin.queryByText("حجز فنادق")).toBeNull();
  });

  it("puts finance screens under the finance group and marks detail pages", async () => {
    const nav = await renderShell("/hotel", [
      "workspace.view",
      "finance.view",
      "sell_prices.manage",
      "cash_accounts.view",
    ]);
    const headings = nav.getAllByRole("button").map((b) => b.textContent);
    expect(headings).toContain("الحسابات والمالية");
    expect(headings).toContain("التعاقدات");
    expect(nav.getByText("تسعير البيع")).toBeTruthy();
    expect(nav.getByText("الفنادق").closest("a")?.getAttribute("aria-current")).toBe("page");
  });
});
