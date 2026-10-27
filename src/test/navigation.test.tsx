import { describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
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
