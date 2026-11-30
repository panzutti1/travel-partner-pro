import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from "@tanstack/react-router";

const row = (over: Record<string, unknown>) => ({
  document_id: "d1",
  ref: "RC26-00001",
  doc_date: "2026-10-27",
  amount: 3000,
  currency: "EGP",
  account_name: "بنك CIB",
  bank_name: "CIB",
  account_number: "1234",
  method: "تحويل بنكي",
  transfer_ref: "TR-777",
  recorded_by: "Booker",
  recorded_at: "2026-10-27T10:00:00Z",
  own: false,
  reservation_id: "11111111-1111-4111-8111-111111111111",
  booking_ref: "R26-00001",
  customer_name: "عميل",
  customer_phone: "0100",
  hotel_name: "Palm",
  cover_path: "",
  check_in: "2026-10-30",
  check_out: "2026-11-01",
  status: "pending",
  reviewed_by: null,
  reviewed_at: null,
  note: "",
  reversal_ref: null,
  ...over,
});

vi.mock("@/lib/auth", () => ({
  useAuth: () => ({ allows: (p: string) => p === "transfers.verify" }),
}));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/features/gm/api", () => ({ gmKeys: { inbox: ["gm", "inbox"] } }));
vi.mock("@/features/hotel-bookings/api", () => ({
  hbKeys: { all: ["hb"] },
  verifyTransfer: async () => undefined,
  transferChecksQuery: (status: string) => ({
    queryKey: ["hb", "transfers", status],
    queryFn: async () =>
      status === "pending"
        ? [row({}), row({ document_id: "d2", transfer_ref: "TR-OWN", own: true })]
        : [],
  }),
}));

import { Route } from "@/routes/_authenticated/transfer-checks";

describe("transfer verification page", () => {
  it("lists pending transfers with the booking and lets finance confirm or reject any of them", async () => {
    const root = createRootRoute();
    const page = createRoute({
      getParentRoute: () => root,
      path: "/transfer-checks",
      validateSearch: Route.options.validateSearch,
      ...(Route.options.component ? { component: Route.options.component } : {}),
    });
    const hb = createRoute({ getParentRoute: () => root, path: "/hotel-bookings" });
    const router = createRouter({
      routeTree: root.addChildren([page, hb]),
      history: createMemoryHistory({ initialEntries: ["/transfer-checks"] }),
    });
    render(
      <QueryClientProvider client={new QueryClient()}>
        <RouterProvider router={router as never} />
      </QueryClientProvider>,
    );
    // the «طلبات التحويل» look: both transfers in the table, the picked one in the panel with its two answers
    expect((await screen.findAllByText("TR-777")).length).toBeGreaterThan(0);
    expect(screen.getAllByText("TR-OWN").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Palm").length).toBe(1);
    expect(screen.getAllByRole("button", { name: /وصل التحويل/ }).length).toBe(1);
    expect(screen.getAllByRole("button", { name: /لم يصل/ }).length).toBe(1);
  });
});
