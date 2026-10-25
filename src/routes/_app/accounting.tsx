import { Fragment, useMemo, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Plus, Trash2 } from "lucide-react";
import { useAuth, TEAM } from "@/lib/auth";
import { useAction, useRows } from "@/lib/data";
import { newKey, rpc } from "@/lib/sb";
import { downloadCsv } from "@/lib/settings";
import { date, humanize, money, num, todayISO } from "@/lib/format";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { DataTable, ErrorBox, Field, Loading, NativeSelect, PageHeader, SelectField, StatusPill, TextField } from "@/components/app/ui";
import { FormDialog } from "@/components/app/FormDialog";

export const Route = createFileRoute("/_app/accounting")({
  head: () => ({ meta: [
    { title: "Accounting — Valley X" },
    { name: "description", content: "Valley X accounting workspace for travel operations." },
    { property: "og:title", content: "Accounting — Valley X" },
    { property: "og:description", content: "Valley X accounting workspace for travel operations." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary" },
  ] }),
  component: AccountingPage,
});

type GlAccount = { id: string; code: string; name: string; account_type: string; system_key: string | null; is_expense_category: boolean; is_active: boolean };
type Line = { id: number; account_id: string; debit: number; credit: number; memo: string; account?: { code: string; name: string } | null };
type Entry = {
  id: string;
  ref: string;
  entry_date: string;
  description: string;
  source: string;
  status: string;
  booking_id: string | null;
  reversal_of: string | null;
  lines: Line[];
  booking?: { ref: string } | null;
};
type GlRow = { entry_id: string; ref: string; entry_date: string; description: string; memo: string; debit: number; credit: number; running: number; booking_id: string | null };

const SOURCE_LABEL: Record<string, string> = {
  booking: "Booking",
  customer_collection: "Collection",
  client_deposit: "Client deposit",
  supplier_payment: "Hotel payment",
  internal_transfer: "Transfer",
  bank_fee: "Bank fee",
  expense: "Expense",
  refund: "Refund",
  cancellation: "Cancellation",
  recognition: "Revenue recognition",
  opening: "Opening balance",
  manual: "Manual",
  reversal: "Reversal",
};

function AccountingPage() {
  const { can } = useAuth();
  const canBook = can(...TEAM.bookkeeping);
  const accounts = useRows<GlAccount>("gl", "gl_accounts", "select=*&order=code");
  return (
    <>
      <PageHeader
        title="Accounting"
        description="Double-entry ledger. Bookings, payments, transfers, expenses and cancellations post here automatically; every entry balances and posted entries are never edited."
      />
      <Tabs defaultValue="journal">
        <TabsList>
          <TabsTrigger value="journal">Journal</TabsTrigger>
          <TabsTrigger value="ledger">General ledger</TabsTrigger>
          <TabsTrigger value="accounts">Chart of accounts</TabsTrigger>
        </TabsList>
        <TabsContent value="journal" className="mt-4">
          <Journal accounts={accounts.data ?? []} canBook={canBook} />
        </TabsContent>
        <TabsContent value="ledger" className="mt-4">
          <Ledger accounts={accounts.data ?? []} />
        </TabsContent>
        <TabsContent value="accounts" className="mt-4">
          <Accounts accounts={accounts.data ?? []} loading={accounts.isLoading} canBook={canBook} />
        </TabsContent>
      </Tabs>
    </>
  );
}

function Journal({ accounts, canBook }: { accounts: GlAccount[]; canBook: boolean }) {
  const [from, setFrom] = useState(`${todayISO().slice(0, 7)}-01`);
  const [to, setTo] = useState(todayISO());
  const [source, setSource] = useState("all");
  const [open, setOpen] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [reversing, setReversing] = useState<Entry | null>(null);
  const q = useRows<Entry>(
    "journal",
    "journal_entries",
    `select=*,booking:bookings(ref),lines:journal_lines(id,account_id,debit,credit,memo,account:gl_accounts(code,name))&entry_date=gte.${from}&entry_date=lte.${to}&order=entry_date.desc,ref.desc&limit=500`,
  );
  const post = useAction<{ _id: string }>("post_journal", { success: "Entry posted", refresh: ["journal"] });
  const rows = (q.data ?? []).filter((e) => source === "all" || e.source === source);
  return (
    <>
      <div className="mb-3 flex flex-wrap items-end gap-3">
        <TextField label="From" type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="w-40" />
        <TextField label="To" type="date" value={to} onChange={(e) => setTo(e.target.value)} className="w-40" />
        <Field label="Type" className="w-48">
          <NativeSelect value={source} onChange={(e) => setSource(e.target.value)}>
            <option value="all">All types</option>
            {Object.entries(SOURCE_LABEL).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </NativeSelect>
        </Field>
        <div className="ml-auto flex gap-2">
          <Button
            variant="outline"
            onClick={() =>
              downloadCsv(
                `journal-${from}-to-${to}`,
                ["Entry", "Date", "Description", "Type", "Status", "Account", "Debit", "Credit", "Memo"],
                rows.flatMap((e) => e.lines.map((l) => [e.ref, e.entry_date, e.description, e.source, e.status, `${l.account?.code} ${l.account?.name}`, l.debit, l.credit, l.memo])),
              )
            }
          >
            Export CSV
          </Button>
          {canBook && (
            <Button onClick={() => setAdding(true)}>
              <Plus className="size-4" /> Manual entry
            </Button>
          )}
        </div>
      </div>
      {q.isLoading ? (
        <Loading />
      ) : q.error ? (
        <ErrorBox error={q.error} />
      ) : rows.length === 0 ? (
        <p className="rounded-md border border-dashed py-10 text-center text-sm text-muted-foreground">No journal entries in this period.</p>
      ) : (
        <div className="overflow-x-auto rounded-lg border bg-card">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b bg-muted/50 text-left text-[0.78rem] text-muted-foreground">
                <th className="px-3 py-2 font-medium">Entry</th>
                <th className="px-3 py-2 font-medium">Date</th>
                <th className="px-3 py-2 font-medium">Description</th>
                <th className="px-3 py-2 font-medium">Type</th>
                <th className="px-3 py-2 text-right font-medium">Amount</th>
                <th className="px-3 py-2 font-medium">Status</th>
                <th className="px-3 py-2" />
              </tr>
            </thead>
            <tbody>
              {rows.map((e) => {
                const total = e.lines.reduce((s, l) => s + Number(l.debit), 0);
                const expanded = open === e.id;
                return (
                  <Fragment key={e.id}>
                    <tr className={cn("border-b hover:bg-muted/40", expanded && "bg-muted/40")}>
                      <td className="px-3 py-2">
                        <button type="button" className="font-medium text-primary hover:underline" onClick={() => setOpen(expanded ? null : e.id)} aria-expanded={expanded}>
                          {e.ref}
                        </button>
                      </td>
                      <td className="px-3 py-2 whitespace-nowrap">{date(e.entry_date)}</td>
                      <td className="px-3 py-2">
                        {e.description}
                        {e.booking_id && e.booking && (
                          <Link to="/bookings/$id" params={{ id: e.booking_id }} className="ml-1 text-primary hover:underline">
                            {e.booking.ref}
                          </Link>
                        )}
                      </td>
                      <td className="px-3 py-2 text-muted-foreground">{SOURCE_LABEL[e.source] ?? humanize(e.source)}</td>
                      <td className="tabular px-3 py-2 text-right">{num(total)}</td>
                      <td className="px-3 py-2">
                        <StatusPill status={e.status === "posted" ? "verified" : e.status === "reversed" ? "cancelled" : "draft"} className="capitalize" />
                      </td>
                      <td className="px-3 py-2">
                        <div className="flex justify-end gap-1.5">
                          {canBook && e.status === "draft" && e.source === "manual" && (
                            <Button size="sm" onClick={() => post.mutate({ _id: e.id })}>
                              Post
                            </Button>
                          )}
                          {canBook && e.status === "posted" && e.source === "manual" && (
                            <Button size="sm" variant="ghost" onClick={() => setReversing(e)}>
                              Reverse
                            </Button>
                          )}
                        </div>
                      </td>
                    </tr>
                    {expanded && (
                      <tr className="border-b bg-muted/20">
                        <td colSpan={7} className="px-3 py-3">
                          <table className="tabular w-full text-[0.82rem]">
                            <thead>
                              <tr className="text-left text-muted-foreground">
                                <th className="py-1 font-medium">Account</th>
                                <th className="py-1 font-medium">Memo</th>
                                <th className="py-1 text-right font-medium">Debit</th>
                                <th className="py-1 text-right font-medium">Credit</th>
                              </tr>
                            </thead>
                            <tbody>
                              {e.lines.map((l) => (
                                <tr key={l.id}>
                                  <td className={cn("py-1", Number(l.credit) > 0 && "pl-6")}>
                                    {l.account?.code} {l.account?.name}
                                  </td>
                                  <td className="py-1 text-muted-foreground">{l.memo}</td>
                                  <td className="py-1 text-right">{Number(l.debit) ? num(l.debit) : ""}</td>
                                  <td className="py-1 text-right">{Number(l.credit) ? num(l.credit) : ""}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {adding && <ManualEntryDialog accounts={accounts} onClose={() => setAdding(false)} />}
      {reversing && <ReverseDialog entry={reversing} onClose={() => setReversing(null)} />}
    </>
  );
}

type DraftLine = { account_id: string; debit: string; credit: string; memo: string };

function ManualEntryDialog({ accounts, onClose }: { accounts: GlAccount[]; onClose: () => void }) {
  const [key] = useState(newKey);
  const [entryDate, setEntryDate] = useState(todayISO());
  const [description, setDescription] = useState("");
  const [postNow, setPostNow] = useState(true);
  const [lines, setLines] = useState<DraftLine[]>([
    { account_id: "", debit: "", credit: "", memo: "" },
    { account_id: "", debit: "", credit: "", memo: "" },
  ]);
  const save = useAction<{ p: Record<string, unknown> }>("save_manual_journal", {
    success: postNow ? "Entry posted" : "Draft saved",
    refresh: ["journal"],
    onDone: onClose,
  });
  const d = lines.reduce((s, l) => s + Number(l.debit || 0), 0);
  const c = lines.reduce((s, l) => s + Number(l.credit || 0), 0);
  const balanced = d > 0 && Math.abs(d - c) < 0.005;
  const setLine = (i: number, k: keyof DraftLine, v: string) => setLines((ls) => ls.map((l, j) => (j === i ? { ...l, [k]: v } : l)));
  return (
    <FormDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title="Manual journal entry"
      description="For adjustments the system doesn't post itself: accruals, depreciation, corrections. Debits must equal credits."
      submitLabel={postNow ? "Post entry" : "Save draft"}
      busy={save.isPending}
      onSubmit={() => save.mutate({ p: { idempotency_key: key, entry_date: entryDate, description, post: postNow, lines } })}
      wide
    >
      <div className="grid gap-4 sm:grid-cols-[10rem_1fr]">
        <TextField label="Date" type="date" value={entryDate} onChange={(e) => setEntryDate(e.target.value)} required />
        <TextField label="Description" value={description} onChange={(e) => setDescription(e.target.value)} required />
      </div>
      <div className="space-y-2">
        <div className="grid grid-cols-[1fr_7rem_7rem_2rem] gap-2 text-[0.78rem] text-muted-foreground">
          <span>Account</span>
          <span className="text-right">Debit</span>
          <span className="text-right">Credit</span>
          <span />
        </div>
        {lines.map((l, i) => (
          <div key={i} className="grid grid-cols-[1fr_7rem_7rem_2rem] gap-2">
            <NativeSelect value={l.account_id} onChange={(e) => setLine(i, "account_id", e.target.value)} required aria-label={`Line ${i + 1} account`}>
              <option value="">Choose an account</option>
              {accounts.filter((a) => a.is_active).map((a) => (
                <option key={a.id} value={a.id}>
                  {a.code} {a.name}
                </option>
              ))}
            </NativeSelect>
            <Input type="number" min={0} step="0.01" value={l.debit} onChange={(e) => setLine(i, "debit", e.target.value)} className="text-right" aria-label={`Line ${i + 1} debit`} disabled={!!Number(l.credit)} />
            <Input type="number" min={0} step="0.01" value={l.credit} onChange={(e) => setLine(i, "credit", e.target.value)} className="text-right" aria-label={`Line ${i + 1} credit`} disabled={!!Number(l.debit)} />
            <Button type="button" variant="ghost" size="icon" aria-label="Remove line" onClick={() => setLines((ls) => ls.filter((_, j) => j !== i))} disabled={lines.length <= 2}>
              <Trash2 className="size-4" />
            </Button>
          </div>
        ))}
        <div className="grid grid-cols-[1fr_7rem_7rem_2rem] gap-2 border-t pt-2 text-sm">
          <button type="button" className="justify-self-start text-primary hover:underline" onClick={() => setLines((ls) => [...ls, { account_id: "", debit: "", credit: "", memo: "" }])}>
            Add a line
          </button>
          <span className="tabular text-right font-medium">{num(d)}</span>
          <span className="tabular text-right font-medium">{num(c)}</span>
          <span />
        </div>
        <p className={cn("text-sm", balanced ? "text-good" : "text-bad")}>{balanced ? "Balanced." : `Out of balance by ${num(Math.abs(d - c))}.`}</p>
      </div>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={postNow} onChange={(e) => setPostNow(e.target.checked)} className="size-4 accent-[var(--color-primary)]" />
        Post now (posted entries can only be corrected by reversing them)
      </label>
    </FormDialog>
  );
}

function ReverseDialog({ entry, onClose }: { entry: Entry; onClose: () => void }) {
  const [reason, setReason] = useState("");
  const [d, setD] = useState(todayISO());
  const reverse = useAction<{ _id: string; _date: string; _reason: string }>("reverse_journal", {
    success: "Reversal posted",
    refresh: ["journal"],
    onDone: onClose,
  });
  return (
    <FormDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={`Reverse ${entry.ref}`}
      description="Posts a new entry with debits and credits swapped. The original stays in the ledger, marked reversed."
      submitLabel="Post reversal"
      busy={reverse.isPending}
      onSubmit={() => reverse.mutate({ _id: entry.id, _date: d, _reason: reason })}
    >
      <TextField label="Reversal date" type="date" value={d} onChange={(e) => setD(e.target.value)} required />
      <Field label="Reason">
        <Textarea rows={2} value={reason} onChange={(e) => setReason(e.target.value)} required />
      </Field>
    </FormDialog>
  );
}

function Ledger({ accounts }: { accounts: GlAccount[] }) {
  const [acct, setAcct] = useState("");
  const [from, setFrom] = useState(`${todayISO().slice(0, 4)}-01-01`);
  const [to, setTo] = useState(todayISO());
  const q = useQuery({
    queryKey: ["journal", "gl", acct, from, to],
    queryFn: () => rpc<GlRow[]>("general_ledger", { _account: acct, _from: from, _to: to }),
    enabled: !!acct,
  });
  const a = accounts.find((x) => x.id === acct);
  return (
    <>
      <div className="mb-3 flex flex-wrap items-end gap-3">
        <SelectField label="Account" value={acct} onChange={(e) => setAcct(e.target.value)} className="w-72">
          <option value="">Choose an account</option>
          {accounts.map((x) => (
            <option key={x.id} value={x.id}>
              {x.code} {x.name}
            </option>
          ))}
        </SelectField>
        <TextField label="From" type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="w-40" />
        <TextField label="To" type="date" value={to} onChange={(e) => setTo(e.target.value)} className="w-40" />
        {q.data && q.data.length > 0 && (
          <Button
            variant="outline"
            className="ml-auto"
            onClick={() =>
              downloadCsv(
                `ledger-${a?.code}-${from}-to-${to}`,
                ["Date", "Entry", "Description", "Memo", "Debit", "Credit", "Balance"],
                (q.data ?? []).map((r) => [r.entry_date, r.ref, r.description, r.memo, r.debit, r.credit, r.running]),
              )
            }
          >
            Export CSV
          </Button>
        )}
      </div>
      {!acct ? (
        <p className="rounded-md border border-dashed py-10 text-center text-sm text-muted-foreground">Choose an account to see its movements and running balance.</p>
      ) : q.isLoading ? (
        <Loading />
      ) : q.error ? (
        <ErrorBox error={q.error} />
      ) : (
        <DataTable
          rows={q.data ?? []}
          columns={[
            { key: "d", header: "Date", cell: (r) => date(r.entry_date) },
            { key: "ref", header: "Entry", cell: (r) => r.ref },
            {
              key: "desc",
              header: "Description",
              cell: (r) => (
                <span>
                  {r.description}
                  {r.memo && <span className="block text-xs text-muted-foreground">{r.memo}</span>}
                </span>
              ),
            },
            { key: "dr", header: "Debit", align: "right", cell: (r) => (Number(r.debit) ? num(r.debit) : "") },
            { key: "cr", header: "Credit", align: "right", cell: (r) => (Number(r.credit) ? num(r.credit) : "") },
            { key: "bal", header: "Balance", align: "right", cell: (r) => money(r.running) },
          ]}
          empty={<p className="rounded-md border border-dashed py-10 text-center text-sm text-muted-foreground">No movements on this account in the period.</p>}
        />
      )}
    </>
  );
}

function Accounts({ accounts, loading, canBook }: { accounts: GlAccount[]; loading: boolean; canBook: boolean }) {
  const [editing, setEditing] = useState<Partial<GlAccount> | null>(null);
  const groups = useMemo(() => {
    const order = ["asset", "liability", "equity", "revenue", "expense"];
    return order.map((t) => ({ type: t, rows: accounts.filter((a) => a.account_type === t) }));
  }, [accounts]);
  if (loading) return <Loading />;
  return (
    <>
      {canBook && (
        <div className="mb-3 flex justify-end">
          <Button onClick={() => setEditing({ account_type: "expense", is_active: true })}>
            <Plus className="size-4" /> Add account
          </Button>
        </div>
      )}
      <div className="grid gap-4 lg:grid-cols-2">
        {groups.map((g) => (
          <div key={g.type} className="rounded-lg border bg-card">
            <div className="border-b px-4 py-2.5 text-sm font-semibold">{humanize(g.type)}s</div>
            <ul className="divide-y text-sm">
              {g.rows.map((a) => (
                <li key={a.id} className="flex items-center gap-3 px-4 py-2">
                  <span className="tabular w-12 text-muted-foreground">{a.code}</span>
                  <span className={cn("flex-1", !a.is_active && "text-muted-foreground line-through")}>{a.name}</span>
                  {a.system_key && <span className="text-[0.7rem] text-muted-foreground">used automatically</span>}
                  {canBook && (
                    <Button size="sm" variant="ghost" onClick={() => setEditing(a)}>
                      Edit
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      {editing && <AccountDialog account={editing} onClose={() => setEditing(null)} />}
    </>
  );
}

function AccountDialog({ account, onClose }: { account: Partial<GlAccount>; onClose: () => void }) {
  const [f, setF] = useState(account);
  const save = useAction<{ p: Partial<GlAccount> }>("save_gl_account", { success: "Account saved", refresh: ["gl"], onDone: onClose });
  const isNew = !account.id;
  return (
    <FormDialog open onOpenChange={(o) => !o && onClose()} title={isNew ? "Add an account" : `Edit ${account.code}`} submitLabel="Save account" busy={save.isPending} onSubmit={() => save.mutate({ p: f })}>
      <div className="grid gap-4 sm:grid-cols-[7rem_1fr]">
        <TextField label="Code" value={f.code ?? ""} onChange={(e) => setF({ ...f, code: e.target.value })} required disabled={!isNew} />
        <TextField label="Name" value={f.name ?? ""} onChange={(e) => setF({ ...f, name: e.target.value })} required />
      </div>
      {isNew && (
        <SelectField label="Type" value={f.account_type} onChange={(e) => setF({ ...f, account_type: e.target.value })}>
          <option value="asset">Asset</option>
          <option value="liability">Liability</option>
          <option value="equity">Equity</option>
          <option value="revenue">Revenue</option>
          <option value="expense">Expense</option>
        </SelectField>
      )}
      {(f.account_type === "expense" || account.is_expense_category) && (
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={!!f.is_expense_category} onChange={(e) => setF({ ...f, is_expense_category: e.target.checked })} className="size-4 accent-[var(--color-primary)]" />
          Show as a category when staff submit expenses
        </label>
      )}
      {!isNew && !account.system_key && (
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={!!f.is_active} onChange={(e) => setF({ ...f, is_active: e.target.checked })} className="size-4 accent-[var(--color-primary)]" />
          Active
        </label>
      )}
    </FormDialog>
  );
}
