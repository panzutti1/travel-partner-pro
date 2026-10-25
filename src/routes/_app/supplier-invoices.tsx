import { useMemo, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { FileText, Plus, Upload } from "lucide-react";
import { toast } from "sonner";
import { useAuth, TEAM } from "@/lib/auth";
import { useAction, useRows } from "@/lib/data";
import { storage } from "@/lib/sb";
import { date, money, todayISO } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Textarea } from "@/components/ui/textarea";
import { DataTable, ErrorBox, Field, Loading, NativeSelect, PageHeader, SelectField, Stat, StatusPill, TextField } from "@/components/app/ui";
import { FormDialog } from "@/components/app/FormDialog";

export const Route = createFileRoute("/_app/supplier-invoices")({
  head: () => ({ meta: [
    { title: "Hotel invoices — Valley X" },
    { name: "description", content: "Valley X hotel invoices workspace for travel operations." },
    { property: "og:title", content: "Hotel invoices — Valley X" },
    { property: "og:description", content: "Valley X hotel invoices workspace for travel operations." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary" },
  ] }),
  component: SupplierInvoicesPage,
});

type Invoice = {
  id: string;
  hotel_id: string;
  invoice_no: string;
  invoice_date: string;
  due_date: string | null;
  amount: number;
  currency: string;
  expected_amount: number;
  variance: number;
  status: "matched" | "variance" | "variance_accepted" | "disputed";
  attachment_path: string | null;
  notes: string;
  decision_note: string | null;
  hotel?: { name: string } | null;
  lines?: { booking: { id: string; ref: string } | null; owed: number }[];
};

async function openDoc(path: string) {
  try {
    window.open(await storage.signedUrl(path), "_blank", "noopener");
  } catch (e) {
    toast.error(e instanceof Error ? e.message : "Could not open the file.");
  }
}

function SupplierInvoicesPage() {
  const { can } = useAuth();
  const [view, setView] = useState("open");
  const [adding, setAdding] = useState(false);
  const [deciding, setDeciding] = useState<{ inv: Invoice; accept: boolean } | null>(null);
  const q = useRows<Invoice>(
    "supplier-invoices",
    "supplier_invoices",
    "select=*,hotel:hotels(name),lines:supplier_invoice_bookings(owed,booking:bookings(id,ref))&order=invoice_date.desc,created_at.desc",
  );
  const all = q.data ?? [];
  const rows = useMemo(
    () => all.filter((i) => (view === "open" ? ["variance", "disputed"].includes(i.status) : view === "all" ? true : i.status === view)),
    [all, view],
  );
  const open = all.filter((i) => i.status === "variance");
  const disputed = all.filter((i) => i.status === "disputed");

  return (
    <>
      <PageHeader
        title="Hotel invoices"
        description="Record each hotel's invoice against the confirmed bookings it covers. Matching invoices need nothing more. A difference waits for a finance manager to accept it (it then becomes part of the cost and of what we owe) or dispute it with the hotel."
        actions={
          can(...TEAM.finance) && (
            <Button onClick={() => setAdding(true)}>
              <Plus className="size-4" /> Record a hotel invoice
            </Button>
          )
        }
      />
      <div className="mb-6 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Differences to decide" value={String(open.length)} tone={open.length ? "warn" : undefined} />
        <Stat label="Net difference waiting" value={money(open.reduce((s, i) => s + Number(i.variance), 0))} />
        <Stat label="Disputed with hotels" value={String(disputed.length)} tone={disputed.length ? "bad" : undefined} />
        <Stat label="Invoices recorded" value={String(all.length)} />
      </div>
      {q.isLoading ? (
        <Loading />
      ) : q.error ? (
        <ErrorBox error={q.error} />
      ) : (
        <DataTable
          rows={rows}
          search={(i) => `${i.invoice_no} ${i.hotel?.name ?? ""} ${(i.lines ?? []).map((l) => l.booking?.ref).join(" ")}`}
          toolbar={
            <NativeSelect value={view} onChange={(e) => setView(e.target.value)} aria-label="Show" className="w-48">
              <option value="open">Needs a decision</option>
              <option value="matched">Matched</option>
              <option value="variance_accepted">Difference accepted</option>
              <option value="disputed">Disputed</option>
              <option value="all">All invoices</option>
            </NativeSelect>
          }
          columns={[
            {
              key: "no",
              header: "Invoice",
              cell: (i) => (
                <span>
                  <span className="font-medium">{i.invoice_no}</span>
                  <span className="block text-xs text-muted-foreground">{i.hotel?.name}</span>
                </span>
              ),
            },
            { key: "date", header: "Date", cell: (i) => date(i.invoice_date), sortValue: (i) => i.invoice_date },
            {
              key: "bk",
              header: "Bookings",
              cell: (i) => (
                <span className="flex flex-wrap gap-x-2">
                  {(i.lines ?? []).map((l) =>
                    l.booking ? (
                      <Link key={l.booking.id} to="/bookings/$id" params={{ id: l.booking.id }} className="text-primary hover:underline">
                        {l.booking.ref}
                      </Link>
                    ) : null,
                  )}
                </span>
              ),
            },
            { key: "exp", header: "Expected", align: "right", cell: (i) => money(i.expected_amount, i.currency) },
            { key: "amt", header: "Invoiced", align: "right", cell: (i) => money(i.amount, i.currency), sortValue: (i) => Number(i.amount) },
            {
              key: "var",
              header: "Difference",
              align: "right",
              cell: (i) => (Number(i.variance) === 0 ? "—" : <span className={Number(i.variance) > 0 ? "text-bad" : "text-good"}>{Number(i.variance) > 0 ? "+" : ""}{money(i.variance, i.currency)}</span>),
            },
            {
              key: "st",
              header: "Status",
              cell: (i) => (
                <span>
                  <StatusPill status={i.status} />
                  {i.decision_note && <span className="block max-w-56 truncate text-xs text-muted-foreground" title={i.decision_note}>{i.decision_note}</span>}
                </span>
              ),
            },
            {
              key: "act",
              header: "",
              cell: (i) => (
                <div className="flex justify-end gap-1.5">
                  {i.attachment_path && (
                    <Button size="sm" variant="ghost" onClick={() => openDoc(i.attachment_path!)} aria-label="Open the hotel's invoice">
                      <FileText className="size-4" />
                    </Button>
                  )}
                  {["variance", "disputed"].includes(i.status) && can("finance_manager") && (
                    <>
                      {i.status === "variance" && (
                        <Button size="sm" variant="outline" onClick={() => setDeciding({ inv: i, accept: false })}>
                          Dispute
                        </Button>
                      )}
                      <Button size="sm" onClick={() => setDeciding({ inv: i, accept: true })}>
                        Accept difference
                      </Button>
                    </>
                  )}
                </div>
              ),
            },
          ]}
          empty={<p className="py-10 text-center text-sm text-muted-foreground">{view === "open" ? "No invoice differences waiting." : "No hotel invoices here."}</p>}
        />
      )}
      {adding && <RecordDialog onClose={() => setAdding(false)} />}
      {deciding && <DecideDialog inv={deciding.inv} accept={deciding.accept} onClose={() => setDeciding(null)} />}
    </>
  );
}

function DecideDialog({ inv, accept, onClose }: { inv: Invoice; accept: boolean; onClose: () => void }) {
  const [note, setNote] = useState("");
  const decide = useAction<{ _id: string; _accept: boolean; _note: string }>("decide_supplier_variance", {
    success: accept ? "Difference accepted and posted" : "Invoice marked as disputed",
    refresh: ["supplier-invoices", "hotel-balances"],
    onDone: onClose,
  });
  const v = Number(inv.variance);
  return (
    <FormDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={accept ? `Accept the difference on ${inv.invoice_no}` : `Dispute ${inv.invoice_no}`}
      description={
        accept
          ? `${v > 0 ? "Adds" : "Removes"} ${money(Math.abs(v), inv.currency)} ${v > 0 ? "to" : "from"} hotel costs and what we owe ${inv.hotel?.name}.`
          : "Nothing is posted. Settle it with the hotel; you can accept the difference later if they don't correct it."
      }
      submitLabel={accept ? "Accept and post" : "Mark as disputed"}
      destructive={!accept}
      busy={decide.isPending}
      onSubmit={() => decide.mutate({ _id: inv.id, _accept: accept, _note: note })}
    >
      <Field label={accept ? "Why it's accepted" : "What's wrong"}>
        <Textarea rows={3} value={note} onChange={(e) => setNote(e.target.value)} required placeholder={accept ? "e.g. city tax not in the contract" : "e.g. hotel charged the rack rate"} />
      </Field>
    </FormDialog>
  );
}

type Hotel = { id: string; name: string; currency: string; payment_terms_days: number };
type LedgerRow = { booking_id: string; amount: number; entry_type: string };
type Bk = { id: string; ref: string; check_in: string; check_out: string; sales_status: string; client: { name: string } | null };

function RecordDialog({ onClose }: { onClose: () => void }) {
  const hotels = useRows<Hotel>("hotels", "hotels", "select=id,name,currency,payment_terms_days&order=name");
  const [f, setF] = useState({ hotel_id: "", invoice_no: "", invoice_date: todayISO(), due_date: "", amount: "", notes: "" });
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [file, setFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const ledger = useRows<LedgerRow>(
    "hotel-balances",
    "hotel_ledger",
    `select=booking_id,amount,entry_type&hotel_id=eq.${f.hotel_id}&booking_id=not.is.null&entry_type=in.(booking_liability,adjustment,reversal)`,
    !!f.hotel_id,
  );
  const billed = useRows<{ booking_id: string }>("supplier-invoices", "supplier_invoice_bookings", "select=booking_id", !!f.hotel_id);
  const owed = useMemo(() => {
    const m = new Map<string, { owed: number; confirmed: boolean }>();
    for (const r of ledger.data ?? []) {
      const e = m.get(r.booking_id) ?? { owed: 0, confirmed: false };
      e.owed += Number(r.amount);
      if (r.entry_type === "booking_liability") e.confirmed = true;
      m.set(r.booking_id, e);
    }
    const done = new Set((billed.data ?? []).map((b) => b.booking_id));
    return [...m.entries()].filter(([id, e]) => e.confirmed && !done.has(id));
  }, [ledger.data, billed.data]);
  const ids = owed.map(([id]) => id);
  const bookings = useRows<Bk>("bookings", "bookings", `select=id,ref,check_in,check_out,sales_status,client:clients(name)&id=in.(${ids.join(",")})&order=check_in`, ids.length > 0);
  const byId = new Map((bookings.data ?? []).map((b) => [b.id, b]));
  const expected = owed.filter(([id]) => picked.has(id)).reduce((s, [, e]) => s + e.owed, 0);
  const diff = Number(f.amount || 0) - expected;
  const hotel = (hotels.data ?? []).find((h) => h.id === f.hotel_id);
  const record = useAction<{ p: Record<string, unknown> }>("record_supplier_invoice", {
    success: "Hotel invoice recorded",
    refresh: ["supplier-invoices"],
    onDone: onClose,
  });

  function toggle(id: string, on: boolean) {
    const n = new Set(picked);
    if (on) n.add(id);
    else n.delete(id);
    setPicked(n);
  }
  async function go() {
    if (picked.size === 0) {
      toast.error("Choose the bookings this invoice covers");
      return;
    }
    let path: string | null = null;
    if (file) {
      setUploading(true);
      try {
        path = await storage.upload(`supplier-invoices/${f.hotel_id}`, file);
      } catch (e) {
        toast.error(e instanceof Error ? e.message : "Upload failed");
        setUploading(false);
        return;
      }
      setUploading(false);
    }
    record.mutate({ p: { ...f, booking_ids: [...picked], attachment_path: path } });
  }

  return (
    <FormDialog
      open
      wide
      onOpenChange={(o) => !o && onClose()}
      title="Record a hotel invoice"
      description="Tick the bookings the invoice covers. We compare it with what we recorded as owed for them."
      submitLabel="Record invoice"
      busy={uploading || record.isPending}
      onSubmit={go}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <SelectField
          label="Hotel"
          value={f.hotel_id}
          onChange={(e) => {
            setF({ ...f, hotel_id: e.target.value });
            setPicked(new Set());
          }}
          required
        >
          <option value="">Choose a hotel</option>
          {(hotels.data ?? []).map((h) => (
            <option key={h.id} value={h.id}>
              {h.name}
            </option>
          ))}
        </SelectField>
        <TextField label="Hotel's invoice number" value={f.invoice_no} onChange={(e) => setF({ ...f, invoice_no: e.target.value })} required />
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        <TextField label="Invoice date" type="date" value={f.invoice_date} onChange={(e) => setF({ ...f, invoice_date: e.target.value })} required />
        <TextField label="Due date" type="date" value={f.due_date} onChange={(e) => setF({ ...f, due_date: e.target.value })} />
        <TextField label={`Amount${hotel ? ` (${hotel.currency})` : ""}`} type="number" min={0.01} step="0.01" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} required />
      </div>
      {f.hotel_id && (
        <Field label="Bookings on this invoice">
          {ledger.isLoading ? (
            <p className="text-sm text-muted-foreground">Loading confirmed bookings…</p>
          ) : owed.length === 0 ? (
            <p className="text-sm text-muted-foreground">No confirmed bookings with this hotel are waiting for an invoice.</p>
          ) : (
            <div className="max-h-56 overflow-y-auto rounded-md border">
              <label className="flex items-center gap-2 border-b bg-muted/50 px-3 py-1.5 text-xs text-muted-foreground">
                <Checkbox checked={picked.size === owed.length} onCheckedChange={(c) => setPicked(c ? new Set(ids) : new Set())} />
                Select all
              </label>
              {owed.map(([id, e]) => {
                const b = byId.get(id);
                return (
                  <label key={id} className="flex items-center gap-3 border-b px-3 py-1.5 text-sm last:border-0">
                    <Checkbox checked={picked.has(id)} onCheckedChange={(c) => toggle(id, !!c)} />
                    <span className="flex-1">
                      {b?.ref ?? "…"}
                      <span className="ml-2 text-xs text-muted-foreground">
                        {b ? `${b.client?.name ?? ""} · ${date(b.check_in)} – ${date(b.check_out)}${b.sales_status === "cancelled" ? " · cancelled" : ""}` : ""}
                      </span>
                    </span>
                    <span className="tabular">{money(e.owed, hotel?.currency)}</span>
                  </label>
                );
              })}
            </div>
          )}
        </Field>
      )}
      {picked.size > 0 && (
        <div className="tabular flex flex-wrap justify-between gap-2 rounded-md bg-muted/60 p-3 text-sm">
          <span>Expected from bookings: {money(expected, hotel?.currency)}</span>
          {f.amount && (
            <span className={Math.abs(diff) < 0.01 ? "text-good" : "text-bad"}>
              {Math.abs(diff) < 0.01 ? "Matches" : `Difference ${diff > 0 ? "+" : ""}${money(diff, hotel?.currency)} — a finance manager will decide`}
            </span>
          )}
        </div>
      )}
      <Field label="Hotel's invoice (PDF or image)">
        <label className="flex h-9 cursor-pointer items-center gap-2 rounded-md border border-dashed px-3 text-sm hover:border-primary/50">
          <Upload className="size-4 text-muted-foreground" />
          <span className="truncate">{file ? file.name : "Choose a file"}</span>
          <input type="file" accept="image/*,application/pdf" className="sr-only" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
        </label>
      </Field>
      <Field label="Notes">
        <Textarea rows={2} value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} />
      </Field>
    </FormDialog>
  );
}
