import { describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import {
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRouter,
} from "@tanstack/react-router";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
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

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    storage: { from: () => ({ getPublicUrl: () => ({ data: { publicUrl: "" } }) }) },
    from: () => ({ select: () => ({ maybeSingle: async () => ({ data: null, error: null }) }) }),
    // the top bar's chat badge, presence and notification bell read through RPCs: nothing yet
    rpc: async () => ({ data: null, error: null }),
  },
}));

async function renderShell(path: string, perms: string[]) {
  granted = perms;
  const root = createRootRoute({ component: () => <FoundationShell>page</FoundationShell> });
  const router = createRouter({
    routeTree: root,
    history: createMemoryHistory({ initialEntries: [path] }),
  });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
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
    // old screens out of the menu: الحجوزات, البحث عن فندق
    expect(nav.queryByText("الحجوزات")).toBeNull();
    expect(nav.queryByText("البحث عن فندق")).toBeNull();
    expect(nav.getByText("العملاء والموردون")).toBeTruthy();
    expect(nav.queryByText("الحسابات والمالية")).toBeNull();
    expect(nav.queryByText("تسعير البيع")).toBeNull();
    expect(nav.queryByText("حجز فنادق")).toBeNull();
  });

  it("the booking team: «إنشاء حجز» then the stages of the process, not the finance collections", async () => {
    const team = await renderShell("/booking-stages", ["workspace.view", "hotel_bookings.manage"]);
    expect(team.getByText("إنشاء حجز")).toBeTruthy();
    expect(team.getByText("حجز مبدئي").closest("a")?.getAttribute("aria-current")).toBe("page");
    expect(team.getByText("مستني المورد")).toBeTruthy();
    expect(team.getByText("مكتملة")).toBeTruthy();
    expect(team.queryByText("حجز فنادق")).toBeNull();
    expect(team.queryByText("حجوزات أخرى")).toBeNull();
    expect(team.queryByText("طلبات التسعير")).toBeNull();
    expect(team.queryByText("تحصيل الوصول")).toBeNull();
    expect(team.getByText("كشف الوصول")).toBeTruthy();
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

  it("shows customer balances to the booking team, service suppliers to contracting", async () => {
    const team = await renderShell("/booking-stages", ["workspace.view", "hotel_bookings.manage"]);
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

  it("every employee can open transfer requests; finance and the GM see «التحويلات»", async () => {
    const emp = await renderShell("/workspace", ["workspace.view"]);
    expect(emp.getByText("طلبات التحويل")).toBeTruthy();
    expect(emp.queryByText("التحويلات")).toBeNull();
    cleanup();
    const fin = await renderShell("/workspace", ["workspace.view", "transfer_requests.execute"]);
    expect(fin.getByText("التحويلات")).toBeTruthy();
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

  it("company settings: admin and the general manager (read-only), not sales", async () => {
    const admin = await renderShell("/company", ["workspace.view", "settings.edit"]);
    expect(admin.getByText("إعدادات الشركة").closest("a")?.getAttribute("aria-current")).toBe(
      "page",
    );
    cleanup();
    const gm = await renderShell("/workspace", ["workspace.view", "settings.view"]);
    expect(gm.getByText("إعدادات الشركة")).toBeTruthy();
    cleanup();
    const sales = await renderShell("/workspace", ["workspace.view", "hotel_bookings.manage"]);
    expect(sales.queryByText("إعدادات الشركة")).toBeNull();
  });

  it("the menu shrinks to icons and back, and remembers it", async () => {
    localStorage.removeItem("vx.nav.mini");
    await renderShell("/hotel-bookings", ["workspace.view", "hotel_bookings.manage"]);
    screen.getByRole("button", { name: "تصغير القائمة" }).click();
    expect(await screen.findByRole("button", { name: "فتح القائمة", pressed: true })).toBeTruthy();
    expect(localStorage.getItem("vx.nav.mini")).toBe("1");
    expect(screen.getByRole("button", { name: "المبيعات والحجوزات" })).toBeTruthy();
    cleanup();
    await renderShell("/hotel-bookings", ["workspace.view", "hotel_bookings.manage"]);
    expect(screen.getByRole("button", { name: "فتح القائمة", pressed: true })).toBeTruthy();
    localStorage.removeItem("vx.nav.mini");
  });
});
