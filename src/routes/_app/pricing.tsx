import { useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { Plus } from "lucide-react";
import { useAuth, TEAM } from "@/lib/auth";
import { useAction, useRows } from "@/lib/data";
import type { Rate } from "@/lib/types";
import { addDays, date, money, PRICING_UNIT, todayISO } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { DataTable, ErrorBox, Loading, PageHeader, Stat, StatusPill, TextField, type Column } from "@/components/app/ui";
import { FormDialog } from "@/components/app/FormDialog";
import { RateFieldsEditor, emptyRate, type RateFields } from "@/components/forms/rate";

export const Route = createFileRoute("/_app/pricing")({
  head: () => ({ meta: [
    { title: "Hotel pricing — Valley X" },
    { name: "description", content: "Valley X hotel pricing workspace for travel operations." },
    { property: "og:title", content: "Hotel pricing — Valley X" },
    { property: "og:description", content: "Valley X hotel pricing workspace for travel operations." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary" },
  ] }),
  component: PricingPage,
});

function toFields(r: Rate): RateFields {
  return emptyRate({
    id: r.id,
    hotel_id: r.hotel_id,
    room_type: r.room_type,
    meal_plan: r.meal_plan,
    occupancy: r.occupancy,
    pricing_unit: r.pricing_unit,
    supplier_cost: String(r.supplier_cost),
    extra_charges: String(r.extra_charges),
    min_sell_price: String(r.min_sell_price),
    currency: r.currency,
    valid_from: r.valid_from,
    valid_to: r.valid_to,
    cancellation_terms: r.cancellation_terms,
    taxes_note: r.taxes_note,
    notes: r.notes,
    priority: r.priority,
    supplier_quote_ref: r.supplier_quote_ref ?? "",
  });
}

function PricingPage() {
  const { can, session } = useAuth();
  const isPricing = can(...TEAM.pricing);
  const isApprover = can(...TEAM.pricingApprove);
  const rates = useRows<Rate>("rates", "hotel_rates", "select=*,hotel:hotels(name,destination)&order=valid_from.desc");
  const hotels = useRows<{ id: string; name: string; destination: string }>("hotels", "hotels", "select=id,name,destination&status=eq.active&order=name");
  const [editing, setEditing] = useState<RateFields | null>(null);
  const [returning, setReturning] = useState<Rate | null>(null);
  const [note, setNote] = useState("");

  const save = useAction<{ p: RateFields }, string>("save_rate", { refresh: ["rates"] });
  const submit = useAction<{ _id: string }>("submit_rate", { success: "Sent for approval", refresh: ["rates"] });
  const approve = useAction<{ _id: string }>("approve_rate", { success: "Rate is now active for sales", refresh: ["rates", "requests"] });
  const archive = useAction<{ _id: string }>("archive_rate", { success: "Rate archived", refresh: ["rates"] });
  const back = useAction<{ _id: string; _note: string }>("return_rate_to_draft", {
    success: "Returned to draft",
    refresh: ["rates"],
    onDone: () => setReturning(null),
  });

  const today = todayISO();
  const groups = useMemo(() => {
    const all = rates.data ?? [];
    return {
      pending: all.filter((r) => r.status === "pending_approval"),
      active: all.filter((r) => r.status === "active"),
      expiring: all.filter((r) => r.status === "active" && r.valid_to <= addDays(today, 14)),
      draft: all.filter((r) => r.status === "draft"),
      all,
    };
  }, [rates.data, today]);

  async function saveAndMaybeSubmit(f: RateFields, andSubmit: boolean) {
    const id = await save.mutateAsync({ p: f });
    if (andSubmit) await submit.mutateAsync({ _id: id });
    setEditing(null);
  }

  const cols: Column<Rate>[] = [
    { key: "hotel", header: "Hotel", cell: (r) => r.hotel?.name ?? "—", sortValue: (r) => r.hotel?.name ?? "" },
    {
      key: "room",
      header: "Room · meal",
      cell: (r) => (
        <span>
          {r.room_type} <span className="text-muted-foreground">· {r.meal_plan} · {r.occupancy} pax</span>
        </span>
      ),
    },
    { key: "valid", header: "Valid", cell: (r) => `${date(r.valid_from)} – ${date(r.valid_to)}`, sortValue: (r) => r.valid_from },
    { key: "cost", header: "Cost", align: "right", cell: (r) => money(Number(r.supplier_cost) + Number(r.extra_charges), r.currency) },
    { key: "min", header: "Minimum price", align: "right", cell: (r) => money(r.min_sell_price, r.currency), sortValue: (r) => Number(r.min_sell_price) },
    { key: "unit", header: "Unit", cell: (r) => <span className="text-muted-foreground">{PRICING_UNIT[r.pricing_unit]}</span> },
    { key: "status", header: "Status", cell: (r) => <StatusPill status={r.status} /> },
    {
      key: "actions",
      header: "",
      cell: (r) => (
        <div className="flex justify-end gap-1.5">
          {isPricing && r.status === "draft" && (
            <>
              <Button size="sm" variant="ghost" onClick={() => setEditing(toFields(r))}>
                Edit
              </Button>
              <Button size="sm" variant="outline" onClick={() => submit.mutate({ _id: r.id })}>
                Send for approval
              </Button>
            </>
          )}
          {isApprover && r.status === "pending_approval" && (
            <>
              <Button size="sm" variant="ghost" onClick={() => (setReturning(r), setNote(""))}>
                Return
              </Button>
              <Button size="sm" onClick={() => approve.mutate({ _id: r.id })} disabled={approve.isPending}>
                Approve
              </Button>
            </>
          )}
          {isApprover && r.status === "active" && (
            <Button size="sm" variant="ghost" onClick={() => archive.mutate({ _id: r.id })}>
              Archive
            </Button>
          )}
        </div>
      ),
    },
  ];

  const table = (rows: Rate[], empty: string) => (
    <DataTable
      rows={rows}
      columns={cols}
      search={(r) => `${r.hotel?.name} ${r.hotel?.destination} ${r.room_type} ${r.meal_plan}`}
      empty={<div className="rounded-md border border-dashed px-6 py-10 text-center text-sm text-muted-foreground">{empty}</div>}
    />
  );

  return (
    <>
      <PageHeader
        title="Hotel pricing"
        description="Cost and minimum selling price per room and period. Sales can sell at or above the minimum; only managers approve rates."
        actions={
          isPricing && (
            <Button onClick={() => setEditing(emptyRate())}>
              <Plus className="size-4" /> New rate
            </Button>
          )
        }
      />
      <div className="mb-6 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Active rates" value={groups.active.length} />
        <Stat label="Waiting for approval" value={groups.pending.length} tone={groups.pending.length ? "warn" : undefined} />
        <Stat label="Expiring in 14 days" value={groups.expiring.length} tone={groups.expiring.length ? "warn" : undefined} />
        <Stat label="Drafts" value={groups.draft.length} />
      </div>
      {rates.isLoading ? (
        <Loading />
      ) : rates.error ? (
        <ErrorBox error={rates.error} />
      ) : (
        <Tabs defaultValue={groups.pending.length && isApprover ? "pending" : "active"}>
          <TabsList>
            <TabsTrigger value="pending">Waiting for approval ({groups.pending.length})</TabsTrigger>
            <TabsTrigger value="active">Active ({groups.active.length})</TabsTrigger>
            <TabsTrigger value="expiring">Expiring soon ({groups.expiring.length})</TabsTrigger>
            <TabsTrigger value="draft">Drafts ({groups.draft.length})</TabsTrigger>
            <TabsTrigger value="all">All</TabsTrigger>
          </TabsList>
          <TabsContent value="pending" className="mt-4">
            {table(groups.pending, "No rates are waiting for approval.")}
          </TabsContent>
          <TabsContent value="active" className="mt-4">
            {table(groups.active, "No active rates yet. Add a rate and send it for approval.")}
          </TabsContent>
          <TabsContent value="expiring" className="mt-4">
            {table(groups.expiring, "No active rates end in the next 14 days.")}
          </TabsContent>
          <TabsContent value="draft" className="mt-4">
            {table(groups.draft, "No drafts.")}
          </TabsContent>
          <TabsContent value="all" className="mt-4">
            {table(groups.all, "No rates yet.")}
          </TabsContent>
        </Tabs>
      )}

      {editing && (
        <RateDialog
          value={editing}
          hotels={hotels.data ?? []}
          busy={save.isPending || submit.isPending}
          onClose={() => setEditing(null)}
          onSave={saveAndMaybeSubmit}
        />
      )}
      {returning && (
        <FormDialog
          open
          onOpenChange={(o) => !o && setReturning(null)}
          title="Return rate to draft"
          description="Tell the pricing team what to change."
          submitLabel="Return to draft"
          busy={back.isPending}
          onSubmit={() => back.mutate({ _id: returning.id, _note: note })}
        >
          <TextField label="What needs changing" value={note} onChange={(e) => setNote(e.target.value)} required />
        </FormDialog>
      )}
    </>
  );
}

function RateDialog({
  value,
  hotels,
  busy,
  onClose,
  onSave,
}: {
  value: RateFields;
  hotels: { id: string; name: string; destination: string }[];
  busy: boolean;
  onClose: () => void;
  onSave: (f: RateFields, andSubmit: boolean) => Promise<void>;
}) {
  const [f, setF] = useState(value);
  const [andSubmit, setAndSubmit] = useState(true);
  return (
    <FormDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={f.id ? "Edit draft rate" : "New rate"}
      description="Rates start as drafts. A pricing manager approves them before sales can use them."
      submitLabel={andSubmit ? "Save and send for approval" : "Save draft"}
      busy={busy}
      onSubmit={() => onSave(f, andSubmit).catch(() => undefined)}
      wide
    >
      <RateFieldsEditor value={f} onChange={setF} hotels={hotels} />
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={andSubmit} onChange={(e) => setAndSubmit(e.target.checked)} className="size-4 accent-[var(--color-primary)]" />
        Send for approval now
      </label>
    </FormDialog>
  );
}
