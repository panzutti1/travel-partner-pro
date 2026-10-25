import { useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowLeft, Pencil } from "lucide-react";
import { useAuth, TEAM } from "@/lib/auth";
import { useRows } from "@/lib/data";
import type { Rate } from "@/lib/types";
import { date, money, PRICING_UNIT } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { DataTable, Dl, ErrorBox, Loading, PageHeader, Panel, Stat, StatusPill } from "@/components/app/ui";
import { HotelDialog, type Hotel } from "@/components/forms/hotel";

export const Route = createFileRoute("/_app/hotels/$id")({
  head: () => ({ meta: [
    { title: "Hotel — Valley X" },
    { name: "description", content: "Valley X hotel workspace for travel operations." },
    { property: "og:title", content: "Hotel — Valley X" },
    { property: "og:description", content: "Valley X hotel workspace for travel operations." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary" },
  ] }),
  component: HotelPage,
});

type LedgerRow = {
  id: number;
  entry_type: string;
  amount: number;
  entry_date: string;
  due_date: string | null;
  description: string;
  booking?: { ref: string; id: string } | null;
};

function HotelPage() {
  const { id } = Route.useParams();
  const { can } = useAuth();
  const [editing, setEditing] = useState(false);
  const hotel = useRows<Hotel>("hotels", "hotels", `select=*&id=eq.${id}`);
  const rates = useRows<Rate>("rates", "hotel_rates", `select=*&hotel_id=eq.${id}&order=valid_from.desc`);
  const canLedger = can("finance_manager", "finance_employee", "reservation_manager", "auditor");
  const ledger = useRows<LedgerRow>(
    "hotel-ledger",
    "hotel_ledger",
    `select=*,booking:bookings(ref,id)&hotel_id=eq.${id}&order=entry_date.asc,id.asc`,
    canLedger,
  );
  const h = hotel.data?.[0];
  if (hotel.isLoading) return <Loading />;
  if (hotel.error) return <ErrorBox error={hotel.error} />;
  if (!h) return <ErrorBox error={new Error("Hotel not found, or you do not have access to it.")} />;

  let running = 0;
  const statement = (ledger.data ?? []).map((r) => {
    running += Number(r.amount);
    return { ...r, running };
  });
  const payable = running;
  const today = new Date().toISOString().slice(0, 10);
  const overdue = (ledger.data ?? [])
    .filter((r) => r.entry_type === "booking_liability" && r.due_date && r.due_date < today)
    .reduce((s, r) => s + Number(r.amount), 0);

  return (
    <>
      <Link to="/hotels" className="mb-3 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" /> Hotels
      </Link>
      <PageHeader
        title={h.name}
        description={`${h.destination} · ${h.is_contracted ? "Contracted" : "Priced per request"} · ${h.payment_terms_days}-day payment terms`}
        actions={
          can(...TEAM.pricing) && (
            <Button variant="outline" onClick={() => setEditing(true)}>
              <Pencil className="size-4" /> Edit hotel
            </Button>
          )
        }
      />
      {canLedger && (
        <div className="mb-6 grid grid-cols-2 gap-3 md:grid-cols-3">
          <Stat label="We owe this hotel" value={money(payable, h.currency)} />
          <Stat label="Of which past due" value={money(Math.min(overdue, Math.max(payable, 0)), h.currency)} tone={overdue > 0 && payable > 0 ? "bad" : undefined} />
          <Stat label="Active rates" value={(rates.data ?? []).filter((r) => r.status === "active").length} />
        </div>
      )}
      <div className="grid gap-6 xl:grid-cols-[1fr_22rem]">
        <div className="space-y-6">
          <Panel title="Rates" bodyClassName="p-0">
            <div className="p-4">
              <DataTable
                rows={rates.data ?? []}
                columns={[
                  { key: "room", header: "Room · meal", cell: (r) => `${r.room_type} · ${r.meal_plan} · ${r.occupancy} pax` },
                  { key: "valid", header: "Valid", cell: (r) => `${date(r.valid_from)} – ${date(r.valid_to)}` },
                  { key: "min", header: "Minimum", align: "right", cell: (r) => money(r.min_sell_price, r.currency) },
                  { key: "unit", header: "Unit", cell: (r) => <span className="text-muted-foreground">{PRICING_UNIT[r.pricing_unit]}</span> },
                  { key: "status", header: "Status", cell: (r) => <StatusPill status={r.status} /> },
                ]}
                empty={<p className="py-6 text-center text-sm text-muted-foreground">No rates for this hotel yet.</p>}
              />
            </div>
          </Panel>
          {canLedger && (
            <Panel title="Supplier statement" bodyClassName="p-0">
              <div className="p-4">
                <DataTable
                  rows={statement}
                  columns={[
                    { key: "date", header: "Date", cell: (r) => date(r.entry_date) },
                    {
                      key: "desc",
                      header: "Entry",
                      cell: (r) => (
                        <span>
                          {r.description}
                          {r.booking && (
                            <Link to="/bookings/$id" params={{ id: r.booking.id }} className="ml-1 text-primary hover:underline">
                              {r.booking.ref}
                            </Link>
                          )}
                        </span>
                      ),
                    },
                    { key: "due", header: "Due", cell: (r) => (r.due_date ? date(r.due_date) : "") },
                    { key: "amt", header: "Amount", align: "right", cell: (r) => money(r.amount, h.currency) },
                    { key: "bal", header: "Balance", align: "right", cell: (r) => money(r.running, h.currency) },
                  ]}
                  empty={<p className="py-6 text-center text-sm text-muted-foreground">No entries yet. Liabilities appear when a booking is confirmed with this hotel.</p>}
                />
              </div>
            </Panel>
          )}
        </div>
        <Panel title="Contact">
          <Dl
            items={[
              ["Code", h.code],
              ["Category", h.category || "—"],
              ["Contact", h.contact_name || "—"],
              ["Phone", h.phone || "—"],
              ["Email", h.email || "—"],
              ["Address", h.address || "—"],
              ["Contract", h.is_contracted ? `${h.contract_ref ?? "—"} (${date(h.contract_start)} – ${date(h.contract_end)})` : "None"],
              ["Status", <StatusPill key="s" status={h.status} />],
            ]}
          />
          {h.notes && <p className="mt-4 whitespace-pre-wrap text-sm text-muted-foreground">{h.notes}</p>}
        </Panel>
      </div>
      {editing && <HotelDialog open={editing} onOpenChange={setEditing} hotel={h} />}
    </>
  );
}
