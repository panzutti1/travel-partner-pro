import { useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { FileText, Plus, Upload } from "lucide-react";
import { toast } from "sonner";
import { useAuth, TEAM } from "@/lib/auth";
import { useAction, useRows } from "@/lib/data";
import { newKey, rpc, storage } from "@/lib/sb";
import { downloadCsv } from "@/lib/settings";
import { date, money, todayISO } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { DataTable, ErrorBox, Field, Loading, NativeSelect, PageHeader, SelectField, Stat, StatusPill, TextField } from "@/components/app/ui";
import { FormDialog } from "@/components/app/FormDialog";

export const Route = createFileRoute("/_app/expenses")({
  head: () => ({ meta: [
    { title: "Expenses — Valley X" },
    { name: "description", content: "Valley X expenses workspace for travel operations." },
    { property: "og:title", content: "Expenses — Valley X" },
    { property: "og:description", content: "Valley X expenses workspace for travel operations." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary" },
  ] }),
  component: ExpensesPage,
});

type Expense = {
  id: string;
  ref: string;
  account_id: string;
  expense_date: string;
  amount: number;
  currency: string;
  supplier_name: string;
  description: string;
  receipt_path: string | null;
  status: string;
  rejection_reason: string | null;
  paid_on: string | null;
  submitted_by: string;
  account?: { name: string } | null;
  submitter?: { full_name: string } | null;
  bank?: { bank_name: string } | null;
};
type Category = { id: string; code: string; name: string };
type Account = { id: string; bank_name: string; account_name: string };

function ExpensesPage() {
  const { can, session } = useAuth();
  const [view, setView] = useState("open");
  const [adding, setAdding] = useState(false);
  const [rejecting, setRejecting] = useState<Expense | null>(null);
  const [paying, setPaying] = useState<Expense | null>(null);
  const q = useRows<Expense>(
    "expenses",
    "expenses",
    "select=*,account:gl_accounts(name),submitter:profiles!expenses_submitted_by_fkey(full_name),bank:bank_accounts(bank_name)&order=expense_date.desc",
  );
  const decide = useAction<{ _id: string; _approve: boolean; _reason: string | null }>("decide_expense", {
    success: "Decision recorded",
    refresh: ["expenses"],
    onDone: () => setRejecting(null),
  });
  const isApprover = can("finance_manager");
  const isPayer = can(...TEAM.finance);
  const all = q.data ?? [];
  const rows = useMemo(
    () =>
      all.filter((x) =>
        view === "open" ? ["submitted", "approved"].includes(x.status) : view === "mine" ? x.submitted_by === session?.user.id : view === "all" ? true : x.status === view,
      ),
    [all, view, session],
  );
  const month = todayISO().slice(0, 7);
  const monthApproved = all.filter((x) => ["approved", "paid"].includes(x.status) && x.expense_date.startsWith(month)).reduce((s, x) => s + Number(x.amount), 0);

  return (
    <>
      <PageHeader
        title="Expenses"
        description="Anyone can submit an expense with its receipt. A finance manager approves it, which puts it in the P&L, and finance pays it from a bank account."
        actions={
          <>
            <Button
              variant="outline"
              onClick={() =>
                downloadCsv(
                  `expenses-${todayISO()}`,
                  ["Ref", "Date", "Category", "Supplier", "Description", "Amount", "Currency", "Status"],
                  rows.map((x) => [x.ref, x.expense_date, x.account?.name, x.supplier_name, x.description, x.amount, x.currency, x.status]),
                )
              }
            >
              Export CSV
            </Button>
            <Button onClick={() => setAdding(true)}>
              <Plus className="size-4" /> Submit expense
            </Button>
          </>
        }
      />
      <div className="mb-6 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Waiting for approval" value={all.filter((x) => x.status === "submitted").length} tone={all.some((x) => x.status === "submitted") ? "warn" : undefined} />
        <Stat label="Approved, not paid" value={money(all.filter((x) => x.status === "approved").reduce((s, x) => s + Number(x.amount), 0))} />
        <Stat label="Approved this month" value={money(monthApproved)} />
        <Stat label="Rejected" value={all.filter((x) => x.status === "rejected").length} />
      </div>
      {q.isLoading ? (
        <Loading />
      ) : q.error ? (
        <ErrorBox error={q.error} />
      ) : (
        <DataTable
          rows={rows}
          search={(x) => `${x.ref} ${x.description} ${x.supplier_name} ${x.account?.name}`}
          toolbar={
            <NativeSelect value={view} onChange={(e) => setView(e.target.value)} className="w-auto" aria-label="Show">
              <option value="open">Open (to approve or pay)</option>
              <option value="mine">Submitted by me</option>
              <option value="submitted">Waiting for approval</option>
              <option value="approved">Approved, not paid</option>
              <option value="paid">Paid</option>
              <option value="rejected">Rejected</option>
              <option value="all">All</option>
            </NativeSelect>
          }
          columns={[
            { key: "ref", header: "Ref.", cell: (x) => x.ref },
            { key: "date", header: "Date", cell: (x) => date(x.expense_date), sortValue: (x) => x.expense_date },
            { key: "cat", header: "Category", cell: (x) => x.account?.name ?? "—" },
            {
              key: "desc",
              header: "Description",
              cell: (x) => (
                <span>
                  {x.description}
                  <span className="block text-xs text-muted-foreground">
                    {x.supplier_name && `${x.supplier_name} · `}by {x.submitter?.full_name || "—"}
                  </span>
                  {x.rejection_reason && <span className="block text-xs text-bad">{x.rejection_reason}</span>}
                </span>
              ),
            },
            { key: "amt", header: "Amount", align: "right", cell: (x) => money(x.amount, x.currency), sortValue: (x) => Number(x.amount) },
            { key: "st", header: "Status", cell: (x) => <StatusPill status={x.status === "submitted" ? "pending_approval" : x.status} /> },
            {
              key: "act",
              header: "",
              cell: (x) => (
                <div className="flex justify-end gap-1.5">
                  {x.receipt_path && (
                    <Button
                      size="sm"
                      variant="ghost"
                      aria-label="Open receipt"
                      onClick={() =>
                        storage
                          .signedUrl(x.receipt_path!)
                          .then((u) => window.open(u, "_blank", "noopener"))
                          .catch((e) => toast.error(e.message))
                      }
                    >
                      <FileText className="size-4" />
                    </Button>
                  )}
                  {isApprover && x.status === "submitted" && x.submitted_by !== session?.user.id && (
                    <>
                      <Button size="sm" variant="outline" onClick={() => setRejecting(x)}>
                        Reject
                      </Button>
                      <Button size="sm" onClick={() => decide.mutate({ _id: x.id, _approve: true, _reason: null })}>
                        Approve
                      </Button>
                    </>
                  )}
                  {isPayer && x.status === "approved" && (
                    <Button size="sm" onClick={() => setPaying(x)}>
                      Pay
                    </Button>
                  )}
                </div>
              ),
            },
          ]}
          empty={<p className="rounded-md border border-dashed py-10 text-center text-sm text-muted-foreground">No expenses in this list.</p>}
        />
      )}
      {adding && <SubmitDialog onClose={() => setAdding(false)} />}
      {paying && <PayDialog expense={paying} onClose={() => setPaying(null)} />}
      {rejecting && (
        <RejectDialog
          busy={decide.isPending}
          onClose={() => setRejecting(null)}
          onSubmit={(r) => decide.mutate({ _id: rejecting.id, _approve: false, _reason: r })}
        />
      )}
    </>
  );
}

function SubmitDialog({ onClose }: { onClose: () => void }) {
  const cats = useRows<Category>("gl", "gl_accounts", "select=id,code,name&is_expense_category=eq.true&is_active=eq.true&order=code");
  const [key] = useState(newKey);
  const [f, setF] = useState({ account_id: "", amount: "", expense_date: todayISO(), supplier_name: "", description: "" });
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = useAction<{ p: Record<string, unknown> }>("submit_expense", {
    success: "Expense submitted for approval",
    refresh: ["expenses"],
    onDone: onClose,
  });
  async function go() {
    setBusy(true);
    try {
      const path = file ? await storage.upload("expenses", file) : null;
      submit.mutate({ p: { ...f, receipt_path: path, idempotency_key: key } });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Upload failed");
    } finally {
      setBusy(false);
    }
  }
  return (
    <FormDialog open onOpenChange={(o) => !o && onClose()} title="Submit an expense" submitLabel="Submit for approval" busy={busy || submit.isPending} onSubmit={go}>
      <SelectField label="Category" value={f.account_id} onChange={(e) => setF({ ...f, account_id: e.target.value })} required>
        <option value="">Choose a category</option>
        {(cats.data ?? []).map((c) => (
          <option key={c.id} value={c.id}>
            {c.name}
          </option>
        ))}
      </SelectField>
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField label="Amount (EGP)" type="number" min={0.01} step="0.01" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} required />
        <TextField label="Date" type="date" value={f.expense_date} onChange={(e) => setF({ ...f, expense_date: e.target.value })} required />
      </div>
      <TextField label="Paid to (supplier)" value={f.supplier_name} onChange={(e) => setF({ ...f, supplier_name: e.target.value })} />
      <Field label="What was it for">
        <Textarea rows={2} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} required />
      </Field>
      <Field label="Receipt">
        <label className="flex h-9 cursor-pointer items-center gap-2 rounded-md border border-dashed px-3 text-sm hover:border-primary/50">
          <Upload className="size-4 text-muted-foreground" />
          <span className="truncate">{file ? file.name : "Choose a file"}</span>
          <input type="file" accept="image/*,application/pdf" className="sr-only" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
        </label>
      </Field>
    </FormDialog>
  );
}

function PayDialog({ expense, onClose }: { expense: Expense; onClose: () => void }) {
  const accounts = useQuery({ queryKey: ["accounts-list"], queryFn: () => rpc<Account[]>("list_receiving_accounts") });
  const [f, setF] = useState({ bank_account_id: "", paid_on: todayISO(), external_ref: "" });
  const pay = useAction<{ _id: string; p: typeof f }>("pay_expense", { success: "Expense paid", refresh: ["expenses", "bank"], onDone: onClose });
  return (
    <FormDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={`Pay ${expense.ref} · ${money(expense.amount, expense.currency)}`}
      description={expense.description}
      submitLabel="Record payment"
      busy={pay.isPending}
      onSubmit={() => pay.mutate({ _id: expense.id, p: f })}
    >
      <SelectField label="Pay from" value={f.bank_account_id} onChange={(e) => setF({ ...f, bank_account_id: e.target.value })} required>
        <option value="">Choose an account</option>
        {(accounts.data ?? []).map((a) => (
          <option key={a.id} value={a.id}>
            {a.bank_name} — {a.account_name}
          </option>
        ))}
      </SelectField>
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField label="Date paid" type="date" value={f.paid_on} onChange={(e) => setF({ ...f, paid_on: e.target.value })} required />
        <TextField label="Bank reference" value={f.external_ref} onChange={(e) => setF({ ...f, external_ref: e.target.value })} />
      </div>
    </FormDialog>
  );
}

function RejectDialog({ busy, onClose, onSubmit }: { busy: boolean; onClose: () => void; onSubmit: (r: string) => void }) {
  const [r, setR] = useState("");
  return (
    <FormDialog open onOpenChange={(o) => !o && onClose()} title="Reject expense" submitLabel="Reject" destructive busy={busy} onSubmit={() => onSubmit(r)}>
      <Field label="Reason">
        <Textarea rows={3} value={r} onChange={(e) => setR(e.target.value)} required />
      </Field>
    </FormDialog>
  );
}
