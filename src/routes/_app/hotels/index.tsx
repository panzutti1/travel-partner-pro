import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { Plus } from "lucide-react";
import { useAuth, TEAM } from "@/lib/auth";
import { useRows } from "@/lib/data";
import { Button } from "@/components/ui/button";
import { DataTable, ErrorBox, Loading, PageHeader, StatusPill } from "@/components/app/ui";
import { HotelDialog, type Hotel } from "@/components/forms/hotel";

export const Route = createFileRoute("/_app/hotels/")({
  head: () => ({ meta: [
    { title: "Hotels — Valley X" },
    { name: "description", content: "Valley X hotels workspace for travel operations." },
    { property: "og:title", content: "Hotels — Valley X" },
    { property: "og:description", content: "Valley X hotels workspace for travel operations." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary" },
  ] }),
  component: HotelsPage,
});

function HotelsPage() {
  const { can } = useAuth();
  const [open, setOpen] = useState(false);
  const q = useRows<Hotel>("hotels", "hotels", "select=*&order=name");
  const editable = can(...TEAM.pricing);
  return (
    <>
      <PageHeader
        title="Hotels"
        description="Contracted hotels have negotiated rates; non-contracted hotels are priced per request."
        actions={
          editable && (
            <Button onClick={() => setOpen(true)}>
              <Plus className="size-4" /> Add hotel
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
          rows={q.data ?? []}
          search={(h) => `${h.code} ${h.name} ${h.destination}`}
          href={(h) => `/hotels/${h.id}`}
          columns={[
            { key: "name", header: "Hotel", cell: (h) => h.name, sortValue: (h) => h.name },
            { key: "code", header: "Code", cell: (h) => h.code },
            { key: "dest", header: "Destination", cell: (h) => h.destination, sortValue: (h) => h.destination },
            { key: "type", header: "Type", cell: (h) => (h.is_contracted ? "Contracted" : "Per request") },
            { key: "terms", header: "Payment terms", cell: (h) => `${h.payment_terms_days} days` },
            { key: "status", header: "Status", cell: (h) => <StatusPill status={h.status} /> },
          ]}
        />
      )}
      {open && <HotelDialog open={open} onOpenChange={setOpen} />}
    </>
  );
}
