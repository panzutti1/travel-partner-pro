import { describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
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
  await screen.findAllByRole("navigation", { name: "أقسام الشركة" });
  return router;
}
/** The desktop rail (the phone bar is the second nav with the same name). */
const rail = () => within(screen.getAllByRole("navigation", { name: "أقسام الشركة" })[0]!);
const phoneBar = () => within(screen.getAllByRole("navigation", { name: "أقسام الشركة" })[1]!);
/** The panel beside the rail: the chosen department's pages only. */
const panel = (dept: string) => within(screen.getByRole("navigation", { name: dept }));
const open = async (dept: string) => {
  fireEvent.click(rail().getByRole("button", { name: dept }));
  return within(await screen.findByRole("navigation", { name: dept }));
};
const current = (el: HTMLElement) => el.closest("a")?.getAttribute("aria-current");

describe("menu: departments on a rail, their pages beside it", () => {
  it("a sales user sees only the departments they can open", async () => {
    await renderShell("/workspace", [
      "workspace.view",
      "reservations.view",
      "reservations.create",
      "customers.view",
    ]);
    expect(rail().getByRole("button", { name: "المبيعات" })).toBeTruthy();
    expect(rail().queryByRole("button", { name: "الحجوزات" })).toBeNull();
    expect(rail().queryByRole("button", { name: "الحسابات والمالية" })).toBeNull();
    const sales = await open("المبيعات");
    expect(sales.queryByText("إنشاء حجز")).toBeNull();
    expect((await open("موردين وعملاء")).getByText("كل العملاء")).toBeTruthy();
    expect(screen.queryByText("تسعير البيع")).toBeNull();
    expect(screen.queryByText("حجز فنادق")).toBeNull();
  });

  it("sales and bookings are two departments; the page's department opens by itself", async () => {
    await renderShell("/booking-stages", ["workspace.view", "hotel_bookings.manage"]);
    const bookings = panel("الحجوزات");
    // the stages live on one sheet now: one menu item, no item per stage
    expect(current(bookings.getByText("كل الحجوزات"))).toBe("page");
    expect(bookings.queryByText("مستني المورد")).toBeNull();
    expect(bookings.getByText("كشف الوصول")).toBeTruthy();
    expect(bookings.getByText("الإقامة الحالية")).toBeTruthy();
    expect(bookings.queryByText("إنشاء حجز")).toBeNull();
    const sales = await open("المبيعات");
    expect(sales.getByText("إنشاء حجز")).toBeTruthy();
    expect(sales.getByText("إنشاء عروض")).toBeTruthy();
    expect(sales.queryByText("أرصدة العملاء والائتمان")).toBeNull();
    expect(sales.queryByText("كل الحجوزات")).toBeNull();
    expect(rail().queryByRole("button", { name: "الحسابات والمالية" })).toBeNull();
    expect(screen.queryByText("تحصيل الحجوزات")).toBeNull();
  });

  it("finance: desk, collections, payables — and no booking departments", async () => {
    await renderShell("/payables", [
      "workspace.view",
      "receipts.create",
      "finance.view",
      "transfer_requests.execute",
    ]);
    const fin = panel("الحسابات والمالية");
    expect(fin.getByText("لوحة الحسابات")).toBeTruthy();
    expect(fin.getByText("تحصيل الحجوزات")).toBeTruthy();
    expect(current(fin.getByText("مستحقات الدفع"))).toBe("page");
    expect(rail().queryByRole("button", { name: "الحجوزات" })).toBeNull();
    cleanup();
    await renderShell("/workspace", ["workspace.view", "receipts.create"]);
    const cashier = await open("الحسابات والمالية");
    expect(cashier.getByText("تحصيل الحجوزات")).toBeTruthy();
    expect(cashier.getByText("أرصدة العملاء والائتمان")).toBeTruthy();
    expect(cashier.queryByText("تأكيد التحويلات")).toBeNull();
    expect(cashier.queryByText("لوحة الحسابات")).toBeNull();
  });

  it("a department with one page opens it straight away", async () => {
    const router = await renderShell("/workspace", ["workspace.view"]);
    fireEvent.click(rail().getByRole("button", { name: "الطلبات" }));
    await vi.waitFor(() => expect(router.state.location.pathname).toBe("/transfer-requests"));
    expect(current(panel("الطلبات").getByText("طلبات التحويل"))).toBe("page");
    cleanup();
    await renderShell("/workspace", ["workspace.view", "transfer_requests.execute"]);
    expect((await open("الحسابات والمالية")).getByText("التحويلات")).toBeTruthy();
  });

  it("contracting pages and detail pages are marked in their department", async () => {
    await renderShell("/hotel", [
      "workspace.view",
      "finance.view",
      "sell_prices.manage",
      "cash_accounts.view",
    ]);
    expect(current(panel("التعاقدات").getByText("الفنادق"))).toBe("page");
    expect((await open("الحسابات والمالية")).getByText("تسعير البيع")).toBeTruthy();
  });

  it("«موردين وعملاء»: suppliers and customers; services stay in contracting", async () => {
    await renderShell("/suppliers", [
      "workspace.view",
      "suppliers.view",
      "suppliers.create",
      "customers.view",
      "hotel_bookings.manage",
      "rates.manage",
    ]);
    const p = panel("موردين وعملاء");
    expect(current(p.getByText("كل الموردين"))).toBe("page");
    for (const x of ["إضافة مورد", "كل العملاء"]) expect(p.getByText(x)).toBeTruthy();
    // inside each customer's page now (owner 2026-11-24)
    for (const x of ["سجل العملاء والجهات", "أرصدة العملاء والائتمان", "كشوف الحساب"])
      expect(p.queryByText(x)).toBeNull();
    expect(p.queryByText("العروض والباقات")).toBeNull();
    const c = await open("التعاقدات");
    for (const x of ["إضافة مورد", "خدمات الموردين", "العروض والباقات", "إضافة خدمة", "الفنادق"])
      expect(c.getByText(x)).toBeTruthy();
    expect(c.queryByText("كل الموردين")).toBeNull();
  });

  it("company settings: admin and the general manager, not sales", async () => {
    await renderShell("/company", ["workspace.view", "settings.edit"]);
    expect(current(panel("الإعدادات والإدارة").getByText("إعدادات الشركة"))).toBe("page");
    cleanup();
    await renderShell("/workspace", ["workspace.view", "settings.view"]);
    expect((await open("الإعدادات والإدارة")).getByText("إعدادات الشركة")).toBeTruthy();
    cleanup();
    await renderShell("/workspace", ["workspace.view", "hotel_bookings.manage"]);
    // everyone sees «البيانات المرجعية» there, not the company settings
    expect((await open("الإعدادات والإدارة")).queryByText("إعدادات الشركة")).toBeNull();
  });

  it("the panel closes to the rail alone, remembers it, and a department opens it again", async () => {
    localStorage.removeItem("vx.nav.mini");
    await renderShell("/booking-stages", ["workspace.view", "hotel_bookings.manage"]);
    fireEvent.click(screen.getByRole("button", { name: "تصغير القائمة" }));
    expect(await screen.findByRole("button", { name: "فتح القائمة" })).toBeTruthy();
    expect(localStorage.getItem("vx.nav.mini")).toBe("1");
    expect(screen.queryByRole("navigation", { name: "الحجوزات" })).toBeNull();
    cleanup();
    await renderShell("/booking-stages", ["workspace.view", "hotel_bookings.manage"]);
    expect(screen.getByRole("button", { name: "فتح القائمة" })).toBeTruthy();
    expect((await open("المبيعات")).getByText("إنشاء حجز")).toBeTruthy();
    expect(localStorage.getItem("vx.nav.mini")).toBe("0");
    localStorage.removeItem("vx.nav.mini");
  });

  it("phones: departments at the bottom, pages slide up", async () => {
    await renderShell("/workspace", ["workspace.view", "hotel_bookings.manage"]);
    fireEvent.click(phoneBar().getByRole("button", { name: "الحجوزات" }));
    const sheet = within(await screen.findByRole("dialog"));
    expect(sheet.getByText("كشف الوصول")).toBeTruthy();
    expect(sheet.getByText("كل الحجوزات")).toBeTruthy();
  });

  it("the account menu holds the name and sign-out", async () => {
    await renderShell("/workspace", ["workspace.view"]);
    fireEvent.click(screen.getAllByRole("button", { name: "حسابي" })[0]!);
    expect(await screen.findByText("تسجيل الخروج")).toBeTruthy();
    expect(screen.getByText("مؤشراتي")).toBeTruthy();
  });
});
