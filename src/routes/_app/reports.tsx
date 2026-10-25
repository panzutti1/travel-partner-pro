import { useState, type ReactNode } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useRpcQuery } from "@/lib/data";
import { downloadCsv } from "@/lib/settings";
import { humanize, money, num, todayISO } from "@/lib/format";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ErrorBox, Loading, PageHeader, Stat, TextField } from "@/components/app/ui";

export const Route = createFileRoute("/_app/reports")({
  head: () => ({ meta: [
    { title: "Reports — Valley X" },
    { name: "description", content: "Valley X reports workspace for travel operations." },
    { property: "og:title", content: "Reports — Valley X" },
    { property: "og:description", content: "Valley X reports workspace for travel operations." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary" },
  ] }),
  component: ReportsPage,
});

type PL = { account_id: string; code: string; name: string; account_type: "revenue" | "expense"; amount: number };
type TB = { account_id: string; code: string; name: string; account_type: string; debit: number; credit: number; balance: number };
type CF = { txn_type: string; cash_in: number; cash_out: number };
type RA = { client_id: string; client_name: string; current_due: number; d1_30: number; d31_60: number; d61_90: number; d90_plus: number; total: number };
type PA = { hotel_id: string; hotel_name: string; not_due: number; d1_30: number; d31_60: number; d61_90: number; d90_plus: number; total: number };

function ReportsPage() {
  const [from, setFrom] = useState(`${todayISO().slice(0, 4)}-01-01`);
  const [to, setTo] = useState(todayISO());
  return (
    <>
      <PageHeader title="Reports" description="Built from the posted ledger. The basis is the accounting date of each entry." />
      <div className="mb-4 flex flex-wrap items-end gap-3">
        <TextField label="From" type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="w-40" />
        <TextField label="To" type="date" value={to} onChange={(e) => setTo(e.target.value)} className="w-40" />
      </div>
      <Tabs defaultValue="pl">
        <TabsList className="flex-wrap">
          <TabsTrigger value="pl">Profit & loss</TabsTrigger>
          <TabsTrigger value="tb">Trial balance</TabsTrigger>
          <TabsTrigger value="cf">Cash flow</TabsTrigger>
          <TabsTrigger value="ar">Receivables aging</TabsTrigger>
          <TabsTrigger value="ap">Payables aging</TabsTrigger>
        </TabsList>
        <TabsContent value="pl" className="mt-4">
          <ProfitLoss from={from} to={to} />
        </TabsContent>
        <TabsContent value="tb" className="mt-4">
          <TrialBalance to={to} />
        </TabsContent>
        <TabsContent value="cf" className="mt-4">
          <CashFlow from={from} to={to} />
        </TabsContent>
        <TabsContent value="ar" className="mt-4">
          <Aging kind="ar" />
        </TabsContent>
        <TabsContent value="ap" className="mt-4">
          <Aging kind="ap" />
        </TabsContent>
      </Tabs>
    </>
  );
}

function ReportShell({ title, onExport, children }: { title: string; onExport?: () => void; children: ReactNode }) {
  return (
    <section className="rounded-lg border bg-card">
      <header className="flex items-center justify-between border-b px-4 py-3">
        <h2 className="text-[0.95rem] font-semibold">{title}</h2>
        {onExport && (
          <Button size="sm" variant="outline" onClick={onExport}>
            Export CSV
          </Button>
        )}
      </header>
      <div className="overflow-x-auto">{children}</div>
    </section>
  );
}

function ProfitLoss({ from, to }: { from: string; to: string }) {
  const q = useRpcQuery<PL[]>("journal", "profit_and_loss", { _from: from, _to: to });
  if (q.isLoading) return <Loading />;
  if (q.error) return <ErrorBox error={q.error} />;
  const rows = q.data ?? [];
  const rev = rows.filter((r) => r.account_type === "revenue");
  const cost = rows.filter((r) => r.account_type === "expense" && r.code < "6000");
  const opex = rows.filter((r) => r.account_type === "expense" && r.code >= "6000");
  const sum = (x: PL[]) => x.reduce((s, r) => s + Number(r.amount), 0);
  const gross = sum(rev) - sum(cost);
  const net = gross - sum(opex);
  return (
    <>
      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Revenue" value={money(sum(rev))} />
        <Stat label="Cost of stays & cancellations" value={money(sum(cost))} />
        <Stat label="Gross profit" value={money(gross)} />
        <Stat label="Net profit" value={money(net)} tone={net < 0 ? "bad" : undefined} />
      </div>
      <ReportShell
        title={`Profit & loss · ${from} to ${to}`}
        onExport={() =>
          downloadCsv(`profit-and-loss-${from}-to-${to}`, ["Section", "Code", "Account", "Amount"], [
            ...rev.map((r) => ["Revenue", r.code, r.name, r.amount]),
            ["Revenue", "", "Total revenue", sum(rev)],
            ...cost.map((r) => ["Cost of sales", r.code, r.name, r.amount]),
            ["", "", "Gross profit", gross],
            ...opex.map((r) => ["Operating expenses", r.code, r.name, r.amount]),
            ["", "", "Net profit", net],
          ])
        }
      >
        <table className="tabular w-full text-sm">
          <tbody>
            <Section title="Revenue" rows={rev} total={sum(rev)} />
            <Section title="Cost of sales" rows={cost} total={sum(cost)} />
            <TotalRow label="Gross profit" value={gross} strong />
            <Section title="Operating expenses" rows={opex} total={sum(opex)} />
            <TotalRow label="Net profit" value={net} strong tone={net < 0 ? "bad" : "good"} />
          </tbody>
        </table>
      </ReportShell>
      <p className="mt-2 text-xs text-muted-foreground">
        Revenue appears when it is recognised (see Company settings), not when a booking is sold or paid. Have your accountant review the treatment of taxes.
      </p>
    </>
  );
}

function Section({ title, rows, total }: { title: string; rows: PL[]; total: number }) {
  return (
    <>
      <tr className="border-b bg-muted/40">
        <td colSpan={2} className="px-4 py-2 font-semibold">
          {title}
        </td>
      </tr>
      {rows.length === 0 && (
        <tr className="border-b">
          <td colSpan={2} className="px-4 py-2 text-muted-foreground">
            Nothing in this period
          </td>
        </tr>
      )}
      {rows.map((r) => (
        <tr key={r.account_id} className="border-b">
          <td className="px-4 py-1.5 pl-8">
            <span className="mr-2 text-muted-foreground">{r.code}</span>
            {r.name}
          </td>
          <td className="px-4 py-1.5 text-right">{num(r.amount)}</td>
        </tr>
      ))}
      <TotalRow label={`Total ${title.toLowerCase()}`} value={total} />
    </>
  );
}

function TotalRow({ label, value, strong, tone }: { label: string; value: number; strong?: boolean; tone?: "good" | "bad" }) {
  return (
    <tr className={cn("border-b", strong && "bg-muted/60")}>
      <td className={cn("px-4 py-2", strong ? "font-semibold" : "font-medium")}>{label}</td>
      <td className={cn("px-4 py-2 text-right", strong && "font-semibold", tone === "bad" && "text-bad", tone === "good" && "text-good")}>{num(value)}</td>
    </tr>
  );
}

function TrialBalance({ to }: { to: string }) {
  const q = useRpcQuery<TB[]>("journal", "trial_balance", { _to: to });
  if (q.isLoading) return <Loading />;
  if (q.error) return <ErrorBox error={q.error} />;
  const rows = (q.data ?? []).filter((r) => Number(r.debit) || Number(r.credit));
  const d = rows.reduce((s, r) => s + Number(r.debit), 0);
  const c = rows.reduce((s, r) => s + Number(r.credit), 0);
  return (
    <ReportShell
      title={`Trial balance as of ${to}`}
      onExport={() =>
        downloadCsv(`trial-balance-${to}`, ["Code", "Account", "Type", "Debits", "Credits", "Balance"], rows.map((r) => [r.code, r.name, r.account_type, r.debit, r.credit, r.balance]))
      }
    >
      <table className="tabular w-full text-sm">
        <thead>
          <tr className="border-b bg-muted/50 text-left text-[0.78rem] text-muted-foreground">
            <th className="px-4 py-2 font-medium">Account</th>
            <th className="px-4 py-2 font-medium">Type</th>
            <th className="px-4 py-2 text-right font-medium">Total debits</th>
            <th className="px-4 py-2 text-right font-medium">Total credits</th>
            <th className="px-4 py-2 text-right font-medium">Balance</th>
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 && (
            <tr>
              <td colSpan={5} className="px-4 py-8 text-center text-muted-foreground">
                No posted entries yet.
              </td>
            </tr>
          )}
          {rows.map((r) => (
            <tr key={r.account_id} className="border-b">
              <td className="px-4 py-1.5">
                <span className="mr-2 text-muted-foreground">{r.code}</span>
                {r.name}
              </td>
              <td className="px-4 py-1.5 text-muted-foreground">{humanize(r.account_type)}</td>
              <td className="px-4 py-1.5 text-right">{num(r.debit)}</td>
              <td className="px-4 py-1.5 text-right">{num(r.credit)}</td>
              <td className="px-4 py-1.5 text-right">{num(r.balance)}</td>
            </tr>
          ))}
          <tr className="bg-muted/60 font-semibold">
            <td className="px-4 py-2" colSpan={2}>
              Totals {Math.abs(d - c) < 0.005 ? "· balanced" : "· NOT BALANCED"}
            </td>
            <td className="px-4 py-2 text-right">{num(d)}</td>
            <td className="px-4 py-2 text-right">{num(c)}</td>
            <td />
          </tr>
        </tbody>
      </table>
    </ReportShell>
  );
}

const CF_LABEL: Record<string, string> = {
  customer_collection: "Collections from clients",
  client_deposit: "Prepaid deposits from clients",
  supplier_payment: "Payments to hotels",
  expense_payment: "Expenses paid",
  refund: "Refunds to clients",
  bank_fee: "Bank fees",
};

function CashFlow({ from, to }: { from: string; to: string }) {
  const q = useRpcQuery<CF[]>("bank", "cash_flow", { _from: from, _to: to });
  if (q.isLoading) return <Loading />;
  if (q.error) return <ErrorBox error={q.error} />;
  const rows = q.data ?? [];
  const tin = rows.reduce((s, r) => s + Number(r.cash_in), 0);
  const tout = rows.reduce((s, r) => s + Number(r.cash_out), 0);
  return (
    <ReportShell
      title={`Cash flow · ${from} to ${to}`}
      onExport={() => downloadCsv(`cash-flow-${from}-to-${to}`, ["Type", "Cash in", "Cash out"], rows.map((r) => [CF_LABEL[r.txn_type] ?? r.txn_type, r.cash_in, r.cash_out]))}
    >
      <table className="tabular w-full text-sm">
        <thead>
          <tr className="border-b bg-muted/50 text-left text-[0.78rem] text-muted-foreground">
            <th className="px-4 py-2 font-medium">Movement</th>
            <th className="px-4 py-2 text-right font-medium">Cash in</th>
            <th className="px-4 py-2 text-right font-medium">Cash out</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.txn_type} className="border-b">
              <td className="px-4 py-1.5">{CF_LABEL[r.txn_type] ?? humanize(r.txn_type)}</td>
              <td className="px-4 py-1.5 text-right">{Number(r.cash_in) ? num(r.cash_in) : ""}</td>
              <td className="px-4 py-1.5 text-right">{Number(r.cash_out) ? num(r.cash_out) : ""}</td>
            </tr>
          ))}
          <tr className="border-b bg-muted/40 font-medium">
            <td className="px-4 py-2">Totals</td>
            <td className="px-4 py-2 text-right">{num(tin)}</td>
            <td className="px-4 py-2 text-right">{num(tout)}</td>
          </tr>
          <tr className="bg-muted/60 font-semibold">
            <td className="px-4 py-2">Net cash movement</td>
            <td colSpan={2} className={cn("px-4 py-2 text-right", tin - tout < 0 && "text-bad")}>
              {num(tin - tout)}
            </td>
          </tr>
        </tbody>
      </table>
      <p className="px-4 py-2 text-xs text-muted-foreground">Transfers between Valley X accounts are not cash flow and are left out.</p>
    </ReportShell>
  );
}

function Aging({ kind }: { kind: "ar" | "ap" }) {
  const q = useRpcQuery<(RA | PA)[]>(kind === "ar" ? "client-balances" : "hotel-ledger", kind === "ar" ? "receivables_aging" : "payables_aging", {});
  if (q.isLoading) return <Loading />;
  if (q.error) return <ErrorBox error={q.error} />;
  const rows = (q.data ?? []).map((r) =>
    kind === "ar"
      ? { id: (r as RA).client_id, name: (r as RA).client_name, b0: (r as RA).current_due, b1: r.d1_30, b2: r.d31_60, b3: r.d61_90, b4: r.d90_plus, total: r.total }
      : { id: (r as PA).hotel_id, name: (r as PA).hotel_name, b0: (r as PA).not_due, b1: r.d1_30, b2: r.d31_60, b3: r.d61_90, b4: r.d90_plus, total: r.total },
  );
  const sum = (k: "b0" | "b1" | "b2" | "b3" | "b4" | "total") => rows.reduce((s, r) => s + Number(r[k]), 0);
  const heads = ["Not yet due", "1–30 days late", "31–60", "61–90", "Over 90", "Total"];
  return (
    <ReportShell
      title={kind === "ar" ? "What clients owe us, by how late it is" : "What we owe hotels, by how late it is"}
      onExport={() =>
        downloadCsv(kind === "ar" ? `receivables-aging-${todayISO()}` : `payables-aging-${todayISO()}`, [kind === "ar" ? "Client" : "Hotel", ...heads], rows.map((r) => [r.name, r.b0, r.b1, r.b2, r.b3, r.b4, r.total]))
      }
    >
      <table className="tabular w-full text-sm">
        <thead>
          <tr className="border-b bg-muted/50 text-left text-[0.78rem] text-muted-foreground">
            <th className="px-4 py-2 font-medium">{kind === "ar" ? "Client" : "Hotel"}</th>
            {heads.map((h) => (
              <th key={h} className="px-4 py-2 text-right font-medium">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 && (
            <tr>
              <td colSpan={7} className="px-4 py-8 text-center text-muted-foreground">
                {kind === "ar" ? "No client owes us money." : "Nothing owed to hotels."}
              </td>
            </tr>
          )}
          {rows.map((r) => (
            <tr key={r.id} className="border-b">
              <td className="px-4 py-1.5">
                <Link to={kind === "ar" ? "/clients/$id" : "/hotels/$id"} params={{ id: r.id }} className="text-primary hover:underline">
                  {r.name}
                </Link>
              </td>
              {(["b0", "b1", "b2", "b3", "b4"] as const).map((k, i) => (
                <td key={k} className={cn("px-4 py-1.5 text-right", i >= 2 && Number(r[k]) > 0 && "text-bad")}>
                  {Number(r[k]) ? num(r[k]) : ""}
                </td>
              ))}
              <td className="px-4 py-1.5 text-right font-medium">{num(r.total)}</td>
            </tr>
          ))}
          {rows.length > 0 && (
            <tr className="bg-muted/60 font-semibold">
              <td className="px-4 py-2">Totals</td>
              {(["b0", "b1", "b2", "b3", "b4", "total"] as const).map((k) => (
                <td key={k} className="px-4 py-2 text-right">
                  {num(sum(k))}
                </td>
              ))}
            </tr>
          )}
        </tbody>
      </table>
      <p className="px-4 py-2 text-xs text-muted-foreground">
        {kind === "ar"
          ? "Late is measured from the balance due date, or the check-in date when none was set. Amounts on approved credit are included."
          : "Late is measured from each hotel's due date (check-in plus payment terms). Payments settle the oldest amounts first."}
      </p>
    </ReportShell>
  );
}
