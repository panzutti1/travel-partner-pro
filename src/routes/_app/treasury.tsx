import { useMemo, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowLeftRight, Building2, Plus } from "lucide-react";
import { useAuth, TEAM } from "@/lib/auth";
import { useAction, useRows } from "@/lib/data";
import { newKey } from "@/lib/sb";
import type { BankAccount } from "@/lib/types";
import { date, humanize, money, todayISO } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { DataTable, ErrorBox, Loading, NativeSelect, PageHeader, SelectField, Stat, TextField } from "@/components/app/ui";
import { FormDialog } from "@/components/app/FormDialog";

export const Route = createFileRoute("/_app/treasury")({
  head: () => ({ meta: [
    { title: "Bank & treasury — Valley X" },
    { name: "description", content: "Valley X bank & treasury workspace for travel operations." },
    { property: "og:title", content: "Bank & treasury — Valley X" },
    { property: "og:description", content: "Valley X bank & treasury workspace for travel operations." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary" },
  ] }),
  component: TreasuryPage,
});

type Txn = {
  id: string;
  is_reconciled: boolean;
  ref: string;
  bank_account_id: string;
  direction: "in" | "out";
  amount: number;
  txn_type: string;
  txn_date: string;
  external_ref: string;
  description: string;
  booking?: { id: string; ref: string } | null;
  client?: { name: string } | null;
  hotel?: { name: string } | null;
};

function TreasuryPage() {
  const { can } = useAuth();
  const canAct = can(...TEAM.finance);
  const accounts = useRows<BankAccount>("bank", "bank_account_balances", "select=*&order=bank_name");
  const txns = useRows<Txn>(
    "bank",
    "bank_transactions",
    "select=*,booking:bookings(id,ref),client:clients(name),hotel:hotels(name)&order=txn_date.desc,created_at.desc&limit=300",
  );
  const [acct, setAcct] = useState("all");
  const [onlyOpen, setOnlyOpen] = useState(false);
  const reconcile = useAction<{ _ids: string[]; _value: boolean }>("set_reconciled", { refresh: ["bank"] });
  const [dialog, setDialog] = useState<null | "account" | "transfer" | "supplier" | { statement: BankAccount }>(null);
  const shown = useMemo(
    () => (txns.data ?? []).filter((t) => (acct === "all" || t.bank_account_id === acct) && (!onlyOpen || !t.is_reconciled)),
    [txns.data, acct, onlyOpen],
  );
  const acctName = useMemo(() => new Map((accounts.data ?? []).map((a) => [a.id, a.bank_name])), [accounts.data]);
  const total = (accounts.data ?? []).filter((a) => a.is_active).reduce((s, a) => s + Number(a.book_balance), 0);
  const month = todayISO().slice(0, 7);
  const monthIn = (txns.data ?? []).filter((t) => t.direction === "in" && t.txn_type !== "internal_transfer" && t.txn_date.startsWith(month)).reduce((s, t) => s + Number(t.amount), 0);
  const monthOut = (txns.data ?? []).filter((t) => t.direction === "out" && t.txn_type !== "internal_transfer" && t.txn_date.startsWith(month)).reduce((s, t) => s + Number(t.amount), 0);

  if (accounts.isLoading) return <Loading />;
  if (accounts.error) return <ErrorBox error={accounts.error} />;

  return (
    <>
      <PageHeader
        title="Bank & treasury"
        description="Balances come from opening balances plus posted movements. Payments still waiting for verification are not included."
        actions={
          canAct && (
            <>
              {can("finance_manager") && (
                <Button variant="outline" onClick={() => setDialog("account")}>
                  <Plus className="size-4" /> Add account
                </Button>
              )}
              <Button variant="outline" onClick={() => setDialog("transfer")}>
                <ArrowLeftRight className="size-4" /> Transfer between accounts
              </Button>
              <Button onClick={() => setDialog("supplier")}>
                <Building2 className="size-4" /> Pay a hotel
              </Button>
            </>
          )
        }
      />
      <div className="mb-6 grid grid-cols-2 gap-3 md:grid-cols-3">
        <Stat label="Cash across all accounts" value={money(total)} />
        <Stat label="Received this month" value={money(monthIn)} />
        <Stat label="Paid out this month" value={money(monthOut)} />
      </div>
      <div className="mb-8 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {(accounts.data ?? []).map((a) => {
          const diff = a.statement_balance != null ? Number(a.statement_balance) - Number(a.book_balance) : null;
          return (
            <div key={a.id} className="rounded-lg border bg-card p-4">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="font-medium">{a.bank_name}</div>
                  <div className="text-xs text-muted-foreground">
                    {a.account_name} {a.account_last4 && `· ••${a.account_last4}`} · {a.code}
                  </div>
                </div>
                {!a.is_active && <span className="text-xs text-muted-foreground">Inactive</span>}
              </div>
              <div className="tabular mt-3 text-2xl font-semibold">{money(a.book_balance, a.currency)}</div>
              <div className="mt-1 text-xs text-muted-foreground">
                {a.statement_balance != null ? (
                  <>
                    Bank statement {money(a.statement_balance, a.currency)} on {date(a.statement_date)}
                    {diff !== 0 && <span className="text-bad"> · differs by {money(diff, a.currency)}</span>}
                  </>
                ) : (
                  "No bank statement balance entered"
                )}
              </div>
              {(a as BankAccount & { unreconciled_count?: number }).unreconciled_count ? (
                <div className="mt-1 text-xs text-[oklch(0.45_0.11_65)]">
                  {(a as BankAccount & { unreconciled_count?: number }).unreconciled_count} movements not yet matched to the statement
                </div>
              ) : null}
              {can("finance_manager") && (
                <button type="button" className="mt-2 text-xs text-primary hover:underline" onClick={() => setDialog({ statement: a })}>
                  Enter statement balance
                </button>
              )}
            </div>
          );
        })}
        {(accounts.data ?? []).length === 0 && (
          <div className="rounded-lg border border-dashed p-6 text-sm text-muted-foreground md:col-span-2 xl:col-span-3">
            No bank accounts yet. A finance manager adds them with their opening balance; a cash box can be added the same way.
          </div>
        )}
      </div>
      <h2 className="mb-3 text-base font-semibold">Movements</h2>
      <DataTable
        rows={shown}
        search={(t) => `${t.ref} ${t.description} ${t.external_ref} ${t.client?.name ?? ""} ${t.hotel?.name ?? ""} ${t.booking?.ref ?? ""}`}
        toolbar={
          <>
            <NativeSelect value={acct} onChange={(e) => setAcct(e.target.value)} className="w-auto" aria-label="Account">
              <option value="all">All accounts</option>
              {(accounts.data ?? []).map((a) => (
                <option key={a.id} value={a.id}>
                  {a.bank_name} — {a.account_name}
                </option>
              ))}
            </NativeSelect>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={onlyOpen} onChange={(e) => setOnlyOpen(e.target.checked)} className="size-4 accent-[var(--color-primary)]" />
              Only movements not matched to the bank statement
            </label>
          </>
        }
        columns={[
          { key: "date", header: "Date", cell: (t) => date(t.txn_date), sortValue: (t) => t.txn_date },
          { key: "ref", header: "Ref.", cell: (t) => t.ref },
          { key: "acct", header: "Account", cell: (t) => acctName.get(t.bank_account_id) ?? "—" },
          { key: "type", header: "Type", cell: (t) => humanize(t.txn_type) },
          {
            key: "who",
            header: "Details",
            cell: (t) => (
              <span>
                {t.description}
                {t.booking && (
                  <Link to="/bookings/$id" params={{ id: t.booking.id }} className="ml-1 text-primary hover:underline">
                    {t.booking.ref}
                  </Link>
                )}
                {t.external_ref && <span className="block text-xs text-muted-foreground">Bank ref {t.external_ref}</span>}
              </span>
            ),
          },
          {
            key: "in",
            header: "In",
            align: "right",
            cell: (t) => (t.direction === "in" ? <span className="text-good">{money(t.amount)}</span> : ""),
          },
          { key: "out", header: "Out", align: "right", cell: (t) => (t.direction === "out" ? money(t.amount) : "") },
          {
            key: "rec",
            header: "On statement",
            cell: (t) =>
              canAct ? (
                <label className="flex items-center gap-1.5 text-xs">
                  <input
                    type="checkbox"
                    checked={t.is_reconciled}
                    onChange={(e) => reconcile.mutate({ _ids: [t.id], _value: e.target.checked })}
                    className="size-4 accent-[var(--color-primary)]"
                    aria-label={`Matched to bank statement: ${t.ref}`}
                  />
                  {t.is_reconciled ? "Matched" : ""}
                </label>
              ) : t.is_reconciled ? (
                "Matched"
              ) : (
                ""
              ),
          },
        ]}
        empty={<p className="rounded-md border border-dashed py-10 text-center text-sm text-muted-foreground">No movements yet.</p>}
      />

      {dialog === "account" && <AccountDialog onClose={() => setDialog(null)} />}
      {dialog === "transfer" && <TransferDialog accounts={accounts.data ?? []} onClose={() => setDialog(null)} />}
      {dialog === "supplier" && <SupplierDialog accounts={accounts.data ?? []} onClose={() => setDialog(null)} />}
      {dialog && typeof dialog === "object" && <StatementDialog account={dialog.statement} onClose={() => setDialog(null)} />}
    </>
  );
}

function AccountDialog({ onClose }: { onClose: () => void }) {
  const [f, setF] = useState({ code: "", bank_name: "", account_name: "Valley X", account_last4: "", currency: "EGP", opening_balance: "0", opening_date: todayISO() });
  const save = useAction<{ p: typeof f }>("save_bank_account", { success: "Account added", refresh: ["bank", "accounts-list"], onDone: onClose });
  return (
    <FormDialog open onOpenChange={(o) => !o && onClose()} title="Add a bank account" description="Never enter online-banking passwords here. The last four digits are enough to tell accounts apart." submitLabel="Add account" busy={save.isPending} onSubmit={() => save.mutate({ p: f })}>
      <div className="grid gap-4 sm:grid-cols-[8rem_1fr]">
        <TextField label="Code" value={f.code} onChange={(e) => setF({ ...f, code: e.target.value })} required placeholder="CIB-01" />
        <TextField label="Bank" value={f.bank_name} onChange={(e) => setF({ ...f, bank_name: e.target.value })} required placeholder="CIB" />
      </div>
      <div className="grid gap-4 sm:grid-cols-[1fr_8rem_6rem]">
        <TextField label="Account name" value={f.account_name} onChange={(e) => setF({ ...f, account_name: e.target.value })} required />
        <TextField label="Last 4 digits" value={f.account_last4} maxLength={4} onChange={(e) => setF({ ...f, account_last4: e.target.value.replace(/\D/g, "") })} />
        <SelectField label="Currency" value={f.currency} onChange={(e) => setF({ ...f, currency: e.target.value })}>
          <option>EGP</option>
          <option>USD</option>
          <option>EUR</option>
        </SelectField>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField label="Opening balance" type="number" step="0.01" value={f.opening_balance} onChange={(e) => setF({ ...f, opening_balance: e.target.value })} />
        <TextField label="As of" type="date" value={f.opening_date} onChange={(e) => setF({ ...f, opening_date: e.target.value })} />
      </div>
    </FormDialog>
  );
}

function TransferDialog({ accounts, onClose }: { accounts: BankAccount[]; onClose: () => void }) {
  const [key] = useState(newKey);
  const [f, setF] = useState({ from_account_id: "", to_account_id: "", amount: "", fee: "0", txn_date: todayISO(), external_ref: "", description: "" });
  const save = useAction<{ p: Record<string, unknown> }>("bank_transfer", { success: "Transfer recorded", refresh: ["bank"], onDone: onClose });
  const opts = accounts.filter((a) => a.is_active);
  return (
    <FormDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title="Transfer between Valley X accounts"
      description="Moves money between our own accounts. It is not revenue or an expense; only a bank fee reduces total cash."
      submitLabel="Record transfer"
      busy={save.isPending}
      onSubmit={() => save.mutate({ p: { ...f, idempotency_key: key } })}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <SelectField label="From" value={f.from_account_id} onChange={(e) => setF({ ...f, from_account_id: e.target.value })} required>
          <option value="">Choose</option>
          {opts.map((a) => (
            <option key={a.id} value={a.id}>
              {a.bank_name} ({money(a.book_balance, a.currency)})
            </option>
          ))}
        </SelectField>
        <SelectField label="To" value={f.to_account_id} onChange={(e) => setF({ ...f, to_account_id: e.target.value })} required>
          <option value="">Choose</option>
          {opts.filter((a) => a.id !== f.from_account_id).map((a) => (
            <option key={a.id} value={a.id}>
              {a.bank_name}
            </option>
          ))}
        </SelectField>
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        <TextField label="Amount" type="number" min={0.01} step="0.01" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} required />
        <TextField label="Bank fee" type="number" min={0} step="0.01" value={f.fee} onChange={(e) => setF({ ...f, fee: e.target.value })} />
        <TextField label="Date" type="date" value={f.txn_date} onChange={(e) => setF({ ...f, txn_date: e.target.value })} required />
      </div>
      <TextField label="Bank reference" value={f.external_ref} onChange={(e) => setF({ ...f, external_ref: e.target.value })} />
    </FormDialog>
  );
}

function SupplierDialog({ accounts, onClose }: { accounts: BankAccount[]; onClose: () => void }) {
  const [key] = useState(newKey);
  const hotels = useRows<{ hotel_id: string; payable: number }>("hotel-ledger", "hotel_balances", "select=*&payable=gt.0");
  const names = useRows<{ id: string; name: string }>("hotels", "hotels", "select=id,name&order=name");
  const [f, setF] = useState({ hotel_id: "", bank_account_id: "", amount: "", txn_date: todayISO(), external_ref: "", description: "" });
  const save = useAction<{ p: Record<string, unknown> }>("pay_supplier", { success: "Hotel payment recorded", refresh: ["bank", "hotel-ledger"], onDone: onClose });
  const owed = new Map((hotels.data ?? []).map((h) => [h.hotel_id, Number(h.payable)]));
  const current = owed.get(f.hotel_id) ?? 0;
  return (
    <FormDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title="Pay a hotel"
      description="Reduces what we owe the hotel and the balance of the account it's paid from."
      submitLabel="Record payment"
      busy={save.isPending}
      onSubmit={() => save.mutate({ p: { ...f, idempotency_key: key } })}
    >
      <SelectField label="Hotel" value={f.hotel_id} onChange={(e) => setF({ ...f, hotel_id: e.target.value })} required hint={f.hotel_id ? `We currently owe ${money(current)}` : undefined}>
        <option value="">Choose a hotel</option>
        {(names.data ?? []).map((h) => (
          <option key={h.id} value={h.id}>
            {h.name}
            {owed.get(h.id) ? ` — owed ${money(owed.get(h.id))}` : ""}
          </option>
        ))}
      </SelectField>
      <div className="grid gap-4 sm:grid-cols-2">
        <SelectField label="Pay from" value={f.bank_account_id} onChange={(e) => setF({ ...f, bank_account_id: e.target.value })} required>
          <option value="">Choose an account</option>
          {accounts.filter((a) => a.is_active).map((a) => (
            <option key={a.id} value={a.id}>
              {a.bank_name} ({money(a.book_balance, a.currency)})
            </option>
          ))}
        </SelectField>
        <TextField label="Amount" type="number" min={0.01} step="0.01" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} required />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField label="Date" type="date" value={f.txn_date} onChange={(e) => setF({ ...f, txn_date: e.target.value })} required />
        <TextField label="Bank reference" value={f.external_ref} onChange={(e) => setF({ ...f, external_ref: e.target.value })} />
      </div>
      <TextField label="Note" value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} placeholder="e.g. November stays" />
    </FormDialog>
  );
}

function StatementDialog({ account, onClose }: { account: BankAccount; onClose: () => void }) {
  const [f, setF] = useState({ statement_balance: account.statement_balance != null ? String(account.statement_balance) : "", statement_date: account.statement_date ?? todayISO() });
  const save = useAction<{ p: Record<string, unknown> }>("save_bank_account", { success: "Statement balance saved", refresh: ["bank"], onDone: onClose });
  return (
    <FormDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={`Statement balance · ${account.bank_name}`}
      description="Enter the balance on your latest bank statement to compare it with Valley X's book balance."
      submitLabel="Save"
      busy={save.isPending}
      onSubmit={() =>
        save.mutate({
          p: { id: account.id, bank_name: account.bank_name, account_name: account.account_name, account_last4: account.account_last4, is_active: account.is_active, ...f },
        })
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField label="Statement balance" type="number" step="0.01" value={f.statement_balance} onChange={(e) => setF({ ...f, statement_balance: e.target.value })} required />
        <TextField label="Statement date" type="date" value={f.statement_date} onChange={(e) => setF({ ...f, statement_date: e.target.value })} required />
      </div>
    </FormDialog>
  );
}
