import { useMemo, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { Download } from "lucide-react";
import { useRows } from "@/lib/data";
import { downloadCsv } from "@/lib/settings";
import { addDays, date, money, todayISO } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { DataTable, ErrorBox, Loading, NativeSelect, PageHeader, Stat, TextField } from "@/components/app/ui";

export const Route = createFileRoute("/_app/invoices")({
  head: () => ({ meta: [
    { title: "Invoices — Valley X" },
    { name: "description", content: "Valley X invoices workspace for travel operations." },
    { property: "og:title", content: "Invoices — Valley X" },
    { property: "og:description", content: "Valley X invoices workspace for travel operations." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary" },
  ] }),
  component: InvoicesPage,
});

type Doc = {
  id: string;
  kind: "invoice" | "credit_note";
  number: string;
  issue_date: string;
  due_date: string | null;
  amount: number;
  currency: string;
  description: string;
  client: { id: string; name: string; tax_id: string } | null;
  booking: { id: string; ref: string } | null;
};

function InvoicesPage() {
  const [from, setFrom] = useState(addDays(todayISO(), -30));
  const [to, setTo] = useState(todayISO());
  const [kind, setKind] = useState("all");
  const q = useRows<Doc>(
    "documents",
    "customer_documents",
    `select=*,client:clients(id,name,tax_id),booking:bookings(id,ref)&issue_date=gte.${from}&issue_date=lte.${to}&order=issue_date.desc,number.desc`,
  );
  const rows = useMemo(() => (q.data ?? []).filter((d) => kind === "all" || d.kind === kind), [q.data, kind]);
  const inv = (q.data ?? []).filter((d) => d.kind === "invoice").reduce((s, d) => s + Number(d.amount), 0);
  const cn = (q.data ?? []).filter((d) => d.kind === "credit_note").reduce((s, d) => s + Number(d.amount), 0);

  return (
    <>
      <PageHeader
        title="Invoices and credit notes"
        description="Issued automatically: an invoice when finance approves a booking or a change raises its price, a credit note when a change lowers it or the booking is cancelled. Numbers run in sequence and can't be edited."
        actions={
          <Button
            variant="outline"
            onClick={() =>
              downloadCsv(
                `invoices-${from}-to-${to}`,
                ["Number", "Type", "Date", "Due", "Client", "Client tax reg.", "Booking", "Amount", "Currency"],
                rows.map((d) => [
                  d.number,
                  d.kind === "invoice" ? "Invoice" : "Credit note",
                  d.issue_date,
                  d.due_date ?? "",
                  d.client?.name ?? "",
                  d.client?.tax_id ?? "",
                  d.booking?.ref ?? "",
                  d.kind === "invoice" ? d.amount : -d.amount,
                  d.currency,
                ]),
              )
            }
          >
            <Download className="size-4" /> Export
          </Button>
        }
      />
      <div className="mb-6 grid grid-cols-2 gap-3 md:grid-cols-3">
        <Stat label="Invoiced in period" value={money(inv)} />
        <Stat label="Credited in period" value={money(cn)} />
        <Stat label="Net sales billed" value={money(inv - cn)} />
      </div>
      {q.isLoading ? (
        <Loading />
      ) : q.error ? (
        <ErrorBox error={q.error} />
      ) : (
        <DataTable
          rows={rows}
          href={(d) => `/print/document/${d.id}`}
          search={(d) => `${d.number} ${d.client?.name ?? ""} ${d.booking?.ref ?? ""}`}
          toolbar={
            <div className="flex flex-wrap items-end gap-2">
              <TextField label="From" type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="w-40" />
              <TextField label="To" type="date" value={to} onChange={(e) => setTo(e.target.value)} className="w-40" />
              <NativeSelect value={kind} onChange={(e) => setKind(e.target.value)} aria-label="Type" className="w-40">
                <option value="all">All documents</option>
                <option value="invoice">Invoices</option>
                <option value="credit_note">Credit notes</option>
              </NativeSelect>
            </div>
          }
          columns={[
            { key: "no", header: "Number", cell: (d) => d.number, sortValue: (d) => d.number },
            { key: "kind", header: "Type", cell: (d) => (d.kind === "invoice" ? "Invoice" : "Credit note") },
            { key: "date", header: "Date", cell: (d) => date(d.issue_date), sortValue: (d) => d.issue_date },
            {
              key: "client",
              header: "Client",
              cell: (d) =>
                d.client ? (
                  <Link to="/clients/$id" params={{ id: d.client.id }} className="hover:underline">
                    {d.client.name}
                  </Link>
                ) : (
                  "—"
                ),
            },
            {
              key: "bk",
              header: "Booking",
              cell: (d) =>
                d.booking ? (
                  <Link to="/bookings/$id" params={{ id: d.booking.id }} className="text-primary hover:underline">
                    {d.booking.ref}
                  </Link>
                ) : (
                  "—"
                ),
            },
            {
              key: "amt",
              header: "Amount",
              align: "right",
              cell: (d) => (d.kind === "invoice" ? money(d.amount, d.currency) : `− ${money(d.amount, d.currency)}`),
              sortValue: (d) => (d.kind === "invoice" ? Number(d.amount) : -Number(d.amount)),
            },
          ]}
          empty={<p className="py-10 text-center text-sm text-muted-foreground">No invoices or credit notes in this period.</p>}
        />
      )}
    </>
  );
}
