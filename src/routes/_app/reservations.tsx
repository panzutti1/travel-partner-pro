import { useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useRows } from "@/lib/data";
import type { Booking } from "@/lib/types";
import { addDays, date, money, todayISO } from "@/lib/format";
import { DataTable, ErrorBox, Loading, NativeSelect, PageHeader, Stat, StatusPill } from "@/components/app/ui";

export const Route = createFileRoute("/_app/reservations")({
  head: () => ({ meta: [
    { title: "Reservations — Valley X" },
    { name: "description", content: "Valley X reservations workspace for travel operations." },
    { property: "og:title", content: "Reservations — Valley X" },
    { property: "og:description", content: "Valley X reservations workspace for travel operations." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary" },
  ] }),
  component: ReservationsPage,
});

const VIEWS = {
  todo: { label: "Needs action", test: (b) => ["awaiting_reservation", "contacting_hotel", "awaiting_hotel_response"].includes(b.reservation_status) },
  waiting: { label: "Waiting for the hotel", test: (b) => b.reservation_status === "awaiting_hotel_response" },
  problems: { label: "Unavailable or needs an alternative", test: (b) => ["unavailable", "alternative_required"].includes(b.reservation_status) },
  confirmed: { label: "Confirmed", test: (b) => b.reservation_status === "confirmed" },
  soon: {
    label: "Check-in within 7 days",
    test: (b) => b.check_in <= addDays(todayISO(), 7) && b.reservation_status !== "cancelled",
  },
} satisfies Record<string, { label: string; test: (b: Booking) => boolean }>;

function ReservationsPage() {
  const [view, setView] = useState("todo");
  const q = useRows<Booking>(
    "bookings",
    "bookings",
    "select=*,client:clients(name,code,client_type),hotel:hotels(name,destination,phone,email,contact_name),sales:profiles!bookings_sales_employee_id_fkey(full_name,email)&sales_status=eq.approved&order=check_in.asc",
  );
  const all = q.data ?? [];
  const rows = useMemo(() => all.filter((b) => Object.entries(VIEWS).find(([key]) => key === view)?.[1].test(b) ?? false), [all, view]);
  if (q.isLoading) return <Loading />;
  if (q.error) return <ErrorBox error={q.error} />;
  return (
    <>
      <PageHeader title="Reservations" description="Finance-approved bookings to confirm with the hotel. A booking is only confirmed once the hotel's confirmation is recorded." />
      <div className="mb-6 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Needs action" value={all.filter(VIEWS.todo.test).length} tone={all.filter(VIEWS.todo.test).length ? "warn" : undefined} />
        <Stat label="Waiting for the hotel" value={all.filter(VIEWS.waiting.test).length} />
        <Stat label="Problems" value={all.filter(VIEWS.problems.test).length} tone={all.filter(VIEWS.problems.test).length ? "bad" : undefined} />
        <Stat label="Check-in within 7 days" value={all.filter(VIEWS.soon.test).length} />
      </div>
      <DataTable
        rows={rows}
        href={(b) => `/bookings/${b.id}`}
        search={(b) => `${b.ref} ${b.hotel?.name} ${b.client?.name} ${b.guest_names} ${b.hotel_confirmation_ref ?? ""}`}
        toolbar={
          <NativeSelect value={view} onChange={(e) => setView(e.target.value)} className="w-auto" aria-label="Show">
            {Object.entries(VIEWS).map(([k, v]) => (
              <option key={k} value={k}>
                {v.label} ({all.filter(v.test).length})
              </option>
            ))}
          </NativeSelect>
        }
        columns={[
          { key: "ref", header: "Booking", cell: (b) => b.ref },
          {
            key: "hotel",
            header: "Hotel",
            cell: (b) => (
              <span>
                {b.hotel?.name}
                <span className="block text-xs text-muted-foreground">{b.hotel?.phone || b.hotel?.email}</span>
              </span>
            ),
          },
          { key: "in", header: "Check-in", cell: (b) => `${date(b.check_in)} · ${b.nights}n`, sortValue: (b) => b.check_in },
          { key: "room", header: "Rooms", cell: (b) => `${b.rooms} × ${b.room_type} · ${b.meal_plan}` },
          { key: "guests", header: "Guests", cell: (b) => b.guest_names || `${b.adults}+${b.children}` },
          { key: "cost", header: "Agreed cost", align: "right", cell: (b) => money(b.total_cost, b.currency) },
          { key: "st", header: "Hotel status", cell: (b) => <StatusPill status={b.reservation_status} /> },
          { key: "pay", header: "Payment", cell: (b) => <StatusPill status={b.payment_status} /> },
        ]}
        empty={<p className="rounded-md border border-dashed py-10 text-center text-sm text-muted-foreground">Nothing in this list.</p>}
      />
    </>
  );
}
