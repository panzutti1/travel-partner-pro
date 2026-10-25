import { useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { Plus } from "lucide-react";
import { useAuth, TEAM } from "@/lib/auth";
import { useAction, useRows } from "@/lib/data";
import type { PriceRequest } from "@/lib/types";
import { date, nightsBetween } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { DataTable, ErrorBox, Field, Loading, PageHeader, StatusPill } from "@/components/app/ui";
import { FormDialog } from "@/components/app/FormDialog";
import { NewPriceRequestDialog } from "@/components/forms/price-request";
import { RateFieldsEditor, emptyRate, type RateFields } from "@/components/forms/rate";

export const Route = createFileRoute("/_app/price-requests")({
  head: () => ({ meta: [
    { title: "Price requests — Valley X" },
    { name: "description", content: "Valley X price requests workspace for travel operations." },
    { property: "og:title", content: "Price requests — Valley X" },
    { property: "og:description", content: "Valley X price requests workspace for travel operations." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary" },
  ] }),
  component: PriceRequestsPage,
});

const OPEN = ["submitted", "under_review", "more_info_required"];

function PriceRequestsPage() {
  const { can, session } = useAuth();
  const isPricing = can(...TEAM.pricing);
  const isSales = can(...TEAM.sales);
  const [creating, setCreating] = useState(false);
  const [responding, setResponding] = useState<PriceRequest | null>(null);
  const [noteFor, setNoteFor] = useState<{ r: PriceRequest; status: string } | null>(null);
  const q = useRows<PriceRequest>(
    "requests",
    "price_requests",
    "select=*,hotel:hotels(name),client:clients(name),requester:profiles!price_requests_requested_by_fkey(full_name)&order=created_at.desc",
  );
  const rows = q.data ?? [];
  const mine = rows.filter((r) => r.requested_by === session?.user.id);
  const open = rows.filter((r) => OPEN.includes(r.status));

  const review = useAction<{ _id: string; _status: string; _note: string | null }>("update_price_request_status", {
    success: "Request updated",
    refresh: ["requests"],
    onDone: () => setNoteFor(null),
  });

  const columns = [
    { key: "ref", header: "Request", cell: (r: PriceRequest) => r.ref, sortValue: (r: PriceRequest) => r.ref },
    {
      key: "where",
      header: "Hotel / destination",
      cell: (r: PriceRequest) => r.hotel?.name ?? r.destination,
    },
    {
      key: "stay",
      header: "Stay",
      cell: (r: PriceRequest) => `${date(r.check_in)} · ${nightsBetween(r.check_in, r.check_out)} nights`,
      sortValue: (r: PriceRequest) => r.check_in,
    },
    {
      key: "room",
      header: "Rooms",
      cell: (r: PriceRequest) => `${r.rooms} × ${r.room_type} · ${r.meal_plan} · ${r.adults}+${r.children}`,
    },
    { key: "by", header: "Requested by", cell: (r: PriceRequest) => r.requester?.full_name ?? "—" },
    { key: "due", header: "Answer by", cell: (r: PriceRequest) => date(r.response_deadline), sortValue: (r: PriceRequest) => r.response_deadline ?? "" },
    { key: "status", header: "Status", cell: (r: PriceRequest) => <StatusPill status={r.status} /> },
    {
      key: "actions",
      header: "",
      cell: (r: PriceRequest) => (
        <div className="flex justify-end gap-1.5">
          {isPricing && OPEN.includes(r.status) && (
            <>
              {r.status === "submitted" && (
                <Button size="sm" variant="ghost" onClick={() => review.mutate({ _id: r.id, _status: "under_review", _note: null })}>
                  Start review
                </Button>
              )}
              <Button size="sm" variant="ghost" onClick={() => setNoteFor({ r, status: "more_info_required" })}>
                Ask for info
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setNoteFor({ r, status: "rejected" })}>
                Decline
              </Button>
              <Button size="sm" onClick={() => setResponding(r)}>
                Give price
              </Button>
            </>
          )}
          {r.requested_by === session?.user.id && r.status === "more_info_required" && (
            <Button size="sm" variant="outline" onClick={() => setNoteFor({ r, status: "submitted" })}>
              Add info
            </Button>
          )}
          {r.requested_by === session?.user.id && r.status === "approved" && (
            <Button size="sm" asChild>
              <Link to="/bookings/new" search={{ ...(r.hotel_id ? { hotel: r.hotel_id } : {}), in: r.check_in, out: r.check_out, ...(r.client_id ? { client: r.client_id } : {}) }}>
                Create booking
              </Link>
            </Button>
          )}
        </div>
      ),
    },
  ];

  return (
    <>
      <PageHeader
        title="Special price requests"
        description="When no active rate covers a hotel or dates, sales asks the pricing team. Nobody invents a price."
        actions={
          isSales && (
            <Button onClick={() => setCreating(true)}>
              <Plus className="size-4" /> New request
            </Button>
          )
        }
      />
      {q.isLoading ? (
        <Loading />
      ) : q.error ? (
        <ErrorBox error={q.error} />
      ) : (
        <Tabs defaultValue={isPricing ? "open" : "mine"}>
          <TabsList>
            {isPricing && <TabsTrigger value="open">Open ({open.length})</TabsTrigger>}
            {isSales && <TabsTrigger value="mine">My requests ({mine.length})</TabsTrigger>}
            <TabsTrigger value="all">All</TabsTrigger>
          </TabsList>
          {isPricing && (
            <TabsContent value="open" className="mt-4">
              <DataTable rows={open} columns={columns} search={(r) => `${r.ref} ${r.hotel?.name ?? ""} ${r.destination}`} />
            </TabsContent>
          )}
          {isSales && (
            <TabsContent value="mine" className="mt-4">
              <DataTable rows={mine} columns={columns} search={(r) => `${r.ref} ${r.hotel?.name ?? ""} ${r.destination}`} />
            </TabsContent>
          )}
          <TabsContent value="all" className="mt-4">
            <DataTable rows={rows} columns={columns} search={(r) => `${r.ref} ${r.hotel?.name ?? ""} ${r.destination}`} />
          </TabsContent>
        </Tabs>
      )}
      {creating && <NewPriceRequestDialog onClose={() => setCreating(false)} />}
      {responding && <RespondDialog request={responding} onClose={() => setResponding(null)} />}
      {noteFor && (
        <NoteDialog
          title={
            noteFor.status === "rejected"
              ? `Decline ${noteFor.r.ref}`
              : noteFor.status === "submitted"
                ? `Add information to ${noteFor.r.ref}`
                : `Ask for more information on ${noteFor.r.ref}`
          }
          submitLabel={noteFor.status === "rejected" ? "Decline request" : noteFor.status === "submitted" ? "Send back to pricing" : "Ask sales"}
          busy={review.isPending}
          onClose={() => setNoteFor(null)}
          onSubmit={(note) => review.mutate({ _id: noteFor.r.id, _status: noteFor.status, _note: note })}
        />
      )}
    </>
  );
}

function NoteDialog({
  title,
  submitLabel,
  busy,
  onClose,
  onSubmit,
}: {
  title: string;
  submitLabel: string;
  busy: boolean;
  onClose: () => void;
  onSubmit: (note: string) => void;
}) {
  const [note, setNote] = useState("");
  return (
    <FormDialog open onOpenChange={(o) => !o && onClose()} title={title} submitLabel={submitLabel} busy={busy} onSubmit={() => onSubmit(note)}>
      <Field label="Message">
        <Textarea rows={3} value={note} onChange={(e) => setNote(e.target.value)} required />
      </Field>
    </FormDialog>
  );
}

function RespondDialog({ request, onClose }: { request: PriceRequest; onClose: () => void }) {
  const hotels = useRows<{ id: string; name: string; destination: string }>("hotels", "hotels", "select=id,name,destination&status=eq.active&order=name");
  const [f, setF] = useState<RateFields>(
    emptyRate({
      hotel_id: request.hotel_id ?? "",
      room_type: request.room_type,
      meal_plan: request.meal_plan,
      occupancy: Math.max(1, request.adults + request.children),
      valid_from: request.check_in,
      valid_to: request.check_out ? new Date(Date.parse(`${request.check_out}T00:00:00Z`) - 86400000).toISOString().slice(0, 10) : "",
    }),
  );
  const [note, setNote] = useState("");
  const respond = useAction<{ _id: string; p: Record<string, unknown> }>("respond_price_request", {
    success: "Price sent for manager approval. Sales is notified once it's approved.",
    refresh: ["requests", "rates"],
    onDone: onClose,
  });
  return (
    <FormDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={`Price for ${request.ref}`}
      description={`${request.rooms} × ${request.room_type}, ${date(request.check_in)} to ${date(request.check_out)}. ${request.requirements}`}
      submitLabel="Send for approval"
      busy={respond.isPending}
      onSubmit={() => respond.mutate({ _id: request.id, p: { ...f, response_notes: note } })}
      wide
    >
      <RateFieldsEditor value={f} onChange={setF} hotels={hotels.data ?? []} lockHotelRoom={!!request.hotel_id} />
      <Field label="Note to sales">
        <Textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Availability, release dates, conditions…" />
      </Field>
    </FormDialog>
  );
}
