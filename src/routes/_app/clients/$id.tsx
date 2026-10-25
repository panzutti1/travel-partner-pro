import { useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowLeft, Pencil, Printer, Undo2, Wallet } from "lucide-react";
import { useAuth, TEAM } from "@/lib/auth";
import { useAction, useRows, useRpcQuery } from "@/lib/data";
import type { BankAccount, Booking, Client } from "@/lib/types";
import { date, money, todayISO } from "@/lib/format";
import { newKey } from "@/lib/sb";
import { Button } from "@/components/ui/button";
import { DataTable, Dl, ErrorBox, Loading, PageHeader, Panel, SelectField, Stat, StatusPill, TextField } from "@/components/app/ui";
import { FormDialog } from "@/components/app/FormDialog";
import { ClientDialog } from "@/components/forms/client";

export const Route = createFileRoute("/_app/clients/$id")({
  head: () => ({ meta: [
    { title: "Client — Valley X" },
    { name: "description", content: "Valley X client workspace for travel operations." },
    { property: "og:title", content: "Client — Valley X" },
    { property: "og:description", content: "Valley X client workspace for travel operations." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary" },
  ] }),
  component: ClientPage,
});

type Summary = { prepaid_available: number; receivable: number; credit_limit: number; credit_available: number; payment_terms_days: number };
type LedgerRow = { id: number; entry_type: string; amount: number; entry_date: string; description: string; booking?: { id: string; ref: string } | null };

const ENTRY_LABEL: Record<string, string> = {
  opening: "Opening balance",
  deposit: "Prepaid deposit",
  booking_charge: "Booking",
  payment: "Payment received",
  refund: "Refund",
  adjustment: "Adjustment",
  reversal: "Cancellation",
};

function ClientPage() {
  const { id } = Route.useParams();
  const { can } = useAuth();
  const [editing, setEditing] = useState(false);
  const [depositing, setDepositing] = useState(false);
  const [refunding, setRefunding] = useState(false);
  const client = useRows<Client>("clients", "clients", `select=*&id=eq.${id}`);
  const summary = useRpcQuery<Summary[]>("client-balances", "client_account_summary", { _client: id });
  const seeLedger = can("finance_manager", "finance_employee", "sales_manager", "auditor");
  const ledger = useRows<LedgerRow>(
    "client-ledger",
    "client_ledger",
    `select=*,booking:bookings(id,ref)&client_id=eq.${id}&order=entry_date.asc,id.asc`,
    seeLedger,
  );
  const bookings = useRows<Booking>(
    "bookings",
    "bookings",
    `select=id,ref,check_in,check_out,total_sell,sales_status,payment_status,reservation_status,hotel:hotels(name)&client_id=eq.${id}&order=check_in.desc`,
  );
  const docs = useRows<{ id: string; kind: string; number: string; issue_date: string; amount: number; booking: { ref: string } | null }>(
    "documents",
    "customer_documents",
    `select=id,kind,number,issue_date,amount,booking:bookings(ref)&client_id=eq.${id}&order=created_at.desc&limit=50`,
    seeLedger,
  );
  const c = client.data?.[0];
  const s = summary.data?.[0];
  if (client.isLoading) return <Loading />;
  if (client.error) return <ErrorBox error={client.error} />;
  if (!c) return <ErrorBox error={new Error("Client not found.")} />;

  let running = 0;
  const statement = (ledger.data ?? []).map((r) => {
    running += Number(r.amount);
    return { ...r, running };
  });

  return (
    <>
      <Link to="/clients" className="mb-3 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" /> Clients
      </Link>
      <PageHeader
        title={c.name}
        description={`${c.code} · ${c.client_type === "corporate" ? "Corporate" : "Individual"}${Number(c.credit_limit) > 0 ? ` · ${c.payment_terms_days}-day terms` : ""}`}
        actions={
          <>
            {seeLedger && (
              <Button variant="outline" asChild>
                <Link to="/print/statement/$id" params={{ id: c.id }}>
                  <Printer className="size-4" /> Statement
                </Link>
              </Button>
            )}
            {can("finance_manager") && Number(s?.prepaid_available ?? 0) > 0 && (
              <Button variant="outline" onClick={() => setRefunding(true)}>
                <Undo2 className="size-4" /> Refund
              </Button>
            )}
            {can(...TEAM.finance) && (
              <Button variant="outline" onClick={() => setDepositing(true)}>
                <Wallet className="size-4" /> Record prepaid deposit
              </Button>
            )}
            {can(...TEAM.sales, ...TEAM.finance) && (
              <Button variant="outline" onClick={() => setEditing(true)}>
                <Pencil className="size-4" /> Edit
              </Button>
            )}
          </>
        }
      />
      {s && (
        <div className="mb-6 grid grid-cols-2 gap-3 md:grid-cols-4">
          <Stat label="Prepaid balance available" value={money(s.prepaid_available)} />
          <Stat label="Owes Valley X" value={money(s.receivable)} tone={Number(s.receivable) > 0 ? "warn" : undefined} />
          <Stat label="Credit limit" value={Number(s.credit_limit) > 0 ? money(s.credit_limit) : "No credit"} />
          <Stat label="Credit still available" value={Number(s.credit_limit) > 0 ? money(s.credit_available) : "—"} />
        </div>
      )}
      <div className="grid gap-6 xl:grid-cols-[1fr_22rem]">
        <div className="space-y-6">
          {seeLedger && (
            <Panel title="Account statement" bodyClassName="p-4">
              <p className="mb-3 text-xs text-muted-foreground">
                Positive balance: the client owes us. Negative balance: prepaid money we hold for the client.
              </p>
              <DataTable
                rows={statement}
                columns={[
                  { key: "date", header: "Date", cell: (r) => date(r.entry_date) },
                  {
                    key: "entry",
                    header: "Entry",
                    cell: (r) => (
                      <span>
                        {ENTRY_LABEL[r.entry_type] ?? r.entry_type}
                        {r.booking && (
                          <Link to="/bookings/$id" params={{ id: r.booking.id }} className="ml-1 text-primary hover:underline">
                            {r.booking.ref}
                          </Link>
                        )}
                      </span>
                    ),
                  },
                  { key: "amt", header: "Amount", align: "right", cell: (r) => money(r.amount) },
                  { key: "bal", header: "Balance", align: "right", cell: (r) => money(r.running) },
                ]}
                empty={<p className="py-6 text-center text-sm text-muted-foreground">No account activity yet.</p>}
              />
            </Panel>
          )}
          {seeLedger && (docs.data ?? []).length > 0 && (
            <Panel title="Invoices and credit notes" bodyClassName="p-4">
              <DataTable
                rows={docs.data ?? []}
                href={(d) => `/print/document/${d.id}`}
                columns={[
                  { key: "no", header: "Number", cell: (d) => d.number },
                  { key: "kind", header: "Type", cell: (d) => (d.kind === "invoice" ? "Invoice" : "Credit note") },
                  { key: "date", header: "Date", cell: (d) => date(d.issue_date) },
                  { key: "bk", header: "Booking", cell: (d) => d.booking?.ref ?? "—" },
                  { key: "amt", header: "Amount", align: "right", cell: (d) => (d.kind === "invoice" ? money(d.amount) : `− ${money(d.amount)}`) },
                ]}
              />
            </Panel>
          )}
          <Panel title="Bookings" bodyClassName="p-4">
            <DataTable
              rows={bookings.data ?? []}
              href={(b) => `/bookings/${b.id}`}
              columns={[
                { key: "ref", header: "Booking", cell: (b) => b.ref },
                { key: "hotel", header: "Hotel", cell: (b) => b.hotel?.name ?? "—" },
                { key: "dates", header: "Stay", cell: (b) => `${date(b.check_in)} – ${date(b.check_out)}` },
                { key: "total", header: "Total", align: "right", cell: (b) => money(b.total_sell) },
                { key: "pay", header: "Payment", cell: (b) => <StatusPill status={b.payment_status} /> },
                { key: "res", header: "Hotel", cell: (b) => <StatusPill status={b.reservation_status} /> },
              ]}
              empty={<p className="py-6 text-center text-sm text-muted-foreground">No bookings for this client yet.</p>}
            />
          </Panel>
        </div>
        <Panel title="Details">
          <Dl
            items={[
              ["Contact", c.contact_name || "—"],
              ["Phone", c.phone || "—"],
              ["Email", c.email || "—"],
              ["Billing address", c.billing_address || "—"],
              ["Tax registration", c.tax_id || "—"],
              ["Commercial registration", c.registration_no || "—"],
              ["Status", <StatusPill key="s" status={c.status} />],
            ]}
          />
          {c.notes && <p className="mt-4 whitespace-pre-wrap text-sm text-muted-foreground">{c.notes}</p>}
        </Panel>
      </div>
      {editing && <ClientDialog open={editing} onOpenChange={setEditing} client={c} />}
      {depositing && <DepositDialog clientId={c.id} clientName={c.name} onClose={() => setDepositing(false)} />}
      {refunding && <RefundDialog clientId={c.id} clientName={c.name} max={Number(s?.prepaid_available ?? 0)} onClose={() => setRefunding(false)} />}
    </>
  );
}

function DepositDialog({ clientId, clientName, onClose }: { clientId: string; clientName: string; onClose: () => void }) {
  const accounts = useRows<BankAccount>("bank", "bank_account_balances", "select=*&is_active=eq.true&order=bank_name");
  const [key] = useState(newKey);
  const [f, setF] = useState({ bank_account_id: "", amount: "", txn_date: todayISO(), external_ref: "" });
  const save = useAction<{ p: Record<string, unknown> }>("client_deposit", {
    success: "Deposit recorded. The client's prepaid balance is updated.",
    refresh: ["client-balances", "client-ledger", "bank"],
    onDone: onClose,
  });
  return (
    <FormDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={`Prepaid deposit from ${clientName}`}
      description="Money the client sends in advance. It sits as their prepaid balance, not as revenue, until bookings use it."
      submitLabel="Record deposit"
      busy={save.isPending}
      onSubmit={() => save.mutate({ p: { ...f, client_id: clientId, idempotency_key: key } })}
    >
      <SelectField label="Received in account" value={f.bank_account_id} onChange={(e) => setF({ ...f, bank_account_id: e.target.value })} required>
        <option value="">Choose an account</option>
        {(accounts.data ?? []).map((a) => (
          <option key={a.id} value={a.id}>
            {a.bank_name} — {a.account_name}
          </option>
        ))}
      </SelectField>
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField label="Amount (EGP)" type="number" min={0.01} step="0.01" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} required />
        <TextField label="Date received" type="date" value={f.txn_date} onChange={(e) => setF({ ...f, txn_date: e.target.value })} required />
      </div>
      <TextField label="Bank reference" value={f.external_ref} onChange={(e) => setF({ ...f, external_ref: e.target.value })} />
    </FormDialog>
  );
}

function RefundDialog({ clientId, clientName, max, onClose }: { clientId: string; clientName: string; max: number; onClose: () => void }) {
  const accounts = useRows<BankAccount>("bank", "bank_account_balances", "select=*&is_active=eq.true&order=bank_name");
  const [key] = useState(newKey);
  const [f, setF] = useState({ bank_account_id: "", amount: String(max), txn_date: todayISO(), external_ref: "", reason: "" });
  const save = useAction<{ p: Record<string, unknown> }>("refund_client", {
    success: "Refund recorded",
    refresh: ["client-balances", "client-ledger", "bank"],
    onDone: onClose,
  });
  return (
    <FormDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={`Refund ${clientName}`}
      description={`Pays back money we hold for the client. Up to ${money(max)} is available.`}
      submitLabel="Record refund"
      destructive
      busy={save.isPending}
      onSubmit={() => save.mutate({ p: { ...f, client_id: clientId, idempotency_key: key } })}
    >
      <SelectField label="Paid from" value={f.bank_account_id} onChange={(e) => setF({ ...f, bank_account_id: e.target.value })} required>
        <option value="">Choose an account</option>
        {(accounts.data ?? []).map((a) => (
          <option key={a.id} value={a.id}>
            {a.bank_name} — {a.account_name} ({money(a.book_balance, a.currency)})
          </option>
        ))}
      </SelectField>
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField label="Amount" type="number" min={0.01} max={max} step="0.01" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} required />
        <TextField label="Date" type="date" value={f.txn_date} onChange={(e) => setF({ ...f, txn_date: e.target.value })} required />
      </div>
      <TextField label="Bank reference" value={f.external_ref} onChange={(e) => setF({ ...f, external_ref: e.target.value })} />
      <TextField label="Reason" value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} required placeholder="e.g. unused prepaid balance at contract end" />
    </FormDialog>
  );
}
