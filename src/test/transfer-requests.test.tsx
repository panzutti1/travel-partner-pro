import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from "@tanstack/react-router";

const row = (over: Record<string, unknown>) => ({
  id: "q1",
  ref: "TQ26-00001",
  purpose: "customer_withdrawal",
  category: "",
  department: "المبيعات",
  status: "pending",
  currency: "EGP",
  amount: 3000,
  description: "العميل طلب سحب جزء من رصيده",
  source_kind: "bank",
  source_account_id: null,
  source_account_name: null,
  approved_account_id: null,
  approved_account_name: null,
  payee_name: "أحمد",
  payee_bank: "CIB",
  payee_account: "EG12",
  party_id: "p1",
  party_name: "عميل كريديت",
  reservation_id: null,
  booking_ref: null,
  booking_kind: null,
  booking_title: null,
  booking_stage: null,
  requested_by_name: "Booker",
  created_at: "2026-10-28T10:00:00Z",
  mine: false,
  decided_by_name: null,
  decided_at: null,
  decision_note: "",
  executed_by_name: null,
  executed_at: null,
  document_ref: null,
  paid_from: null,
  transfer_ref: null,
  receiver: null,
  receipt_path: "",
  refund_due: false,
  refund_ref: null,
  refunded_at: null,
  available: 15000,
  ...over,
});

let perms: string[] = [];
let rows: Record<string, Record<string, unknown>[]> = {};
vi.mock("@/lib/auth", () => ({ useAuth: () => ({ allows: (p: string) => perms.includes(p) }) }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/features/transfer-requests/api", async (orig) => {
  const real = await orig<typeof import("@/features/transfer-requests/api")>();
  return {
    ...real,
    requestsQuery: (scope: string, q: string) => ({
      queryKey: ["tr", "list", scope, q],
      queryFn: async () => rows[scope] ?? [],
    }),
  };
});

import { fireEvent } from "@testing-library/react";
import { Route } from "@/routes/_authenticated/transfer-requests";
import { Route as TransfersRoute } from "@/routes/_authenticated/transfers";

function show(path: string) {
  const root = createRootRoute();
  const requests = createRoute({
    getParentRoute: () => root,
    path: "/transfer-requests",
    validateSearch: Route.options.validateSearch,
    ...(Route.options.component ? { component: Route.options.component } : {}),
  });
  const transfers = createRoute({
    getParentRoute: () => root,
    path: "/transfers",
    validateSearch: TransfersRoute.options.validateSearch,
    ...(TransfersRoute.options.component ? { component: TransfersRoute.options.component } : {}),
  });
  const extra = ["/hotel-bookings", "/service-bookings"].map((p) =>
    createRoute({ getParentRoute: () => root, path: p }),
  );
  const router = createRouter({
    routeTree: root.addChildren([requests, transfers, ...extra]),
    history: createMemoryHistory({ initialEntries: [path] }),
  });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <RouterProvider router={router as never} />
    </QueryClientProvider>,
  );
}

afterEach(cleanup);

describe("transfer requests as a sheet", () => {
  it("general manager: approvals as rows with «موافقة»; a row opens the full request (balance, رفض)", async () => {
    perms = ["workspace.view", "transfer_requests.approve", "transfer_requests.execute"];
    rows = { approval: [row({})] };
    show("/transfer-requests");
    fireEvent.click(await screen.findByText("TQ26-00001"));
    expect(await screen.findByText(/رصيد العميل المتاح الآن/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "رفض" })).toBeTruthy();
    expect(screen.getAllByRole("button", { name: /موافقة/ }).length).toBeGreaterThan(0);
  });

  it("a request already transferred leaves «طلبات التحويل»", async () => {
    perms = ["workspace.view", "transfer_requests.approve"];
    rows = {
      all: [row({ status: "executed", ref: "TQ26-00009" }), row({ id: "q2", ref: "TQ26-00010" })],
    };
    show("/transfer-requests?tab=all");
    expect(await screen.findByText("TQ26-00010")).toBeTruthy();
    expect(screen.queryByText("TQ26-00009")).toBeNull();
  });

  it("an employee only has «طلباتي» and can cancel a pending request of their own", async () => {
    perms = ["workspace.view"];
    rows = {
      mine: [
        row({
          mine: true,
          purpose: "other",
          category: "mission",
          party_name: null,
          available: null,
        }),
      ],
    };
    show("/transfer-requests");
    fireEvent.click(await screen.findByText("TQ26-00001"));
    expect(await screen.findByRole("button", { name: "إلغاء الطلب" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^موافقة$/ })).toBeNull();
  });
});

describe("«التحويلات»", () => {
  it("the transfer officer sees approved requests with «حوّل», not approve", async () => {
    perms = ["workspace.view", "transfer_requests.execute"];
    rows = {
      urgent: [
        row({ status: "approved", decided_at: "2026-10-28T11:00:00Z", decided_by_name: "GM" }),
      ],
    };
    show("/transfers");
    expect(await screen.findByRole("button", { name: /حوّل/ })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^موافقة$/ })).toBeNull();
  });

  it("a deposit whose booking was cancelled shows the amount due back from the hotel", async () => {
    perms = ["workspace.view", "transfer_requests.execute"];
    rows = {
      refunds: [
        row({
          purpose: "supplier_deposit",
          status: "executed",
          refund_due: true,
          reservation_id: "11111111-1111-4111-8111-111111111111",
          booking_ref: "R26-00009",
          booking_kind: "hotel",
          booking_title: "Palm",
          booking_stage: "cancelled",
          party_name: "Palm Hotel",
          document_ref: "PY26-00001",
          paid_from: "بنك",
          available: null,
        }),
      ],
    };
    show("/transfers?tab=refunds");
    expect(await screen.findByText("مستحق على المورد")).toBeTruthy();
    fireEvent.click(screen.getByText("TQ26-00001"));
    expect(await screen.findByText(/الحسابات تطالب المورد/)).toBeTruthy();
    expect(screen.getByRole("button", { name: /تسجيل استرداد من المورد/ })).toBeTruthy();
  });
});
