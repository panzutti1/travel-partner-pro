import { useMemo, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { Plus } from "lucide-react";
import { useAuth, TEAM } from "@/lib/auth";
import { useRows } from "@/lib/data";
import type { Booking } from "@/lib/types";
import { date, money } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { DataTable, ErrorBox, Loading, NativeSelect, PageHeader, StatusPill } from "@/components/app/ui";

export const Route = createFileRoute("/_app/bookings/")({
  head: () => ({ meta: [
    { title: "Bookings — Valley X" },
    { name: "description", content: "Valley X bookings workspace for travel operations." },
    { property: "og:title", content: "Bookings — Valley X" },
    { property: "og:description", content: "Valley X bookings workspace for travel operations." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary" },
  ] }),
  validateSearch: (s: Record<string, unknown>): { view?: string } =>
    typeof s['view'] === "string" ? { view: s['view'] } : {},
  component: BookingsPage,
});

const VIEWS: Record<string, { label: string; test: (b: Booking) => boolean }> = {
  all: { label: "All bookings", test: () => true },
  drafts: { label: "Drafts & returned", test: (b) => ["draft", "returned"].includes(b.sales_status) },
  finance: { label: "In finance review", test: (b) => b.sales_status === "finance_review" },
  hotel: {
    label: "Waiting on hotel",
    test: (b) => b.sales_status === "approved" && !["confirmed", "cancelled"].includes(b.reservation_status),
  },
  confirmed: { label: "Hotel confirmed", test: (b) => b.reservation_status === "confirmed" },
  due: {
    label: "Payment still due",
    test: (b) => b.sales_status === "approved" && ["unpaid", "partially_paid", "overdue", "pending_verification"].includes(b.payment_status),
  },
  cancelled: { label: "Cancelled or rejected", test: (b) => ["cancelled", "rejected"].includes(b.sales_status) },
};

function BookingsPage() {
  const { can } = useAuth();
  const search = Route.useSearch();
  const [view, setView] = useState(search.view && VIEWS[search.view] ? search.view : "all");
  const q = useRows<Booking>(
    "bookings",
    "bookings",
    "select=*,client:clients(name,code,client_type),hotel:hotels(name,destination,phone,email,contact_name),sales:profiles!bookings_sales_employee_id_fkey(full_name,email)&order=created_at.desc",
  );
  const rows = useMemo(() => (q.data ?? []).filter((b) => VIEWS[view]?.test(b) ?? true), [q.data, view]);
  const showProfit = can(...TEAM.sales, ...TEAM.finance, "auditor");

  return (
    <>
      <PageHeader
        title="Bookings"
        description={can("sales_employee") && !can(...TEAM.seeAllBookings) ? "Your bookings and where each one stands." : "Every booking and where it stands."}
        actions={
          can(...TEAM.sales) && (
            <Button asChild>
              <Link to="/bookings/new">
                <Plus className="size-4" /> New booking
              </Link>
            </Button>
          )
        }
      />
      {q.isLoading ? (
        <Loading />
      ) : q.error ? (
        <ErrorBox error={q.error} />
      ) : (
        <DataTable
          rows={rows}
          search={(b) => `${b.ref} ${b.client?.name} ${b.hotel?.name} ${b.hotel?.destination} ${b.guest_names} ${b.hotel_confirmation_ref ?? ""}`}
          href={(b) => `/bookings/${b.id}`}
          toolbar={
            <NativeSelect value={view} onChange={(e) => setView(e.target.value)} className="w-auto" aria-label="Show">
              {Object.entries(VIEWS).map(([k, v]) => (
                <option key={k} value={k}>
                  {v.label} ({(q.data ?? []).filter(v.test).length})
                </option>
              ))}
            </NativeSelect>
          }
          columns={[
            { key: "ref", header: "Booking", cell: (b) => b.ref, sortValue: (b) => b.ref },
            { key: "client", header: "Client", cell: (b) => b.client?.name ?? "—", sortValue: (b) => b.client?.name ?? "" },
            {
              key: "hotel",
              header: "Hotel",
              cell: (b) => (
                <span>
                  {b.hotel?.name}
                  <span className="block text-xs text-muted-foreground">{b.room_type} · {b.rooms} room{b.rooms > 1 ? "s" : ""}</span>
                </span>
              ),
            },
            {
              key: "stay",
              header: "Check-in",
              cell: (b) => (
                <span className="whitespace-nowrap">
                  {date(b.check_in)}
                  <span className="block text-xs text-muted-foreground">{b.nights} night{b.nights > 1 ? "s" : ""}</span>
                </span>
              ),
              sortValue: (b) => b.check_in,
            },
            { key: "total", header: "Total", align: "right", cell: (b) => money(b.total_sell, b.currency), sortValue: (b) => Number(b.total_sell) },
            ...(showProfit
              ? [
                  {
                    key: "profit",
                    header: "Profit",
                    align: "right" as const,
                    cell: (b: Booking) => money(b.gross_profit, b.currency),
                    sortValue: (b: Booking) => Number(b.gross_profit),
                  },
                ]
              : []),
            { key: "sales", header: "Sales", cell: (b) => b.sales?.full_name || "—" },
            {
              key: "status",
              header: "Approval · payment · hotel",
              cell: (b) => (
                <div className="flex flex-wrap gap-1">
                  <StatusPill status={b.sales_status} />
                  {b.sales_status === "approved" && <StatusPill status={b.payment_status} />}
                  {b.sales_status === "approved" && <StatusPill status={b.reservation_status} />}
                </div>
              ),
            },
          ]}
        />
      )}
    </>
  );
}
