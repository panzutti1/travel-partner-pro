import { createFileRoute } from "@tanstack/react-router";
import { useRows } from "@/lib/data";
import { addDays, date, money, todayISO } from "@/lib/format";
import { Party, PrintDoc, PrintState, PrintTable, Totals } from "@/components/print/PrintDoc";

type Search = { from?: string; to?: string };

export const Route = createFileRoute("/print/statement/$id")({
  head: () => ({ meta: [
    { title: "Statement of account — Valley X" },
    { name: "description", content: "Valley X statement of account workspace for travel operations." },
    { property: "og:title", content: "Statement of account — Valley X" },
    { property: "og:description", content: "Valley X statement of account workspace for travel operations." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary" },
  ] }),
  validateSearch: (s: Record<string, unknown>): Search => ({
    ...(typeof s['from'] === "string" ? { from: s['from'] } : {}),
    ...(typeof s['to'] === "string" ? { to: s['to'] } : {}),
  }),
  component: StatementPrint,
});

type Client = { id: string; name: string; code: string; billing_address: string; tax_id: string; credit_limit: number; payment_terms_days: number };
type Row = {
  id: number;
  entry_type: string;
  amount: number;
  entry_date: string;
  description: string;
  booking: { ref: string } | null;
  payment: { ref: string } | null;
};
type Doc = { ledger_entry_id: number; number: string };

const LABEL: Record<string, string> = {
  opening: "Opening balance",
  deposit: "Prepaid deposit received",
  booking_charge: "Invoice",
  payment: "Payment received",
  refund: "Refund paid",
  adjustment: "Booking change",
  reversal: "Cancellation credit",
};

function StatementPrint() {
  const { id } = Route.useParams();
  const search = Route.useSearch();
  const to = search.to ?? todayISO();
  const from = search.from ?? addDays(to, -90);
  const client = useRows<Client>("clients", "clients", `select=id,name,code,billing_address,tax_id,credit_limit,payment_terms_days&id=eq.${id}`);
  const ledger = useRows<Row>(
    "client-ledger",
    "client_ledger",
    `select=id,entry_type,amount,entry_date,description,booking:bookings(ref),payment:payments(ref)&client_id=eq.${id}&entry_date=lte.${to}&order=entry_date.asc,id.asc`,
  );
  const docs = useRows<Doc>("documents", "customer_documents", `select=ledger_entry_id,number&client_id=eq.${id}`);
  const c = client.data?.[0];
  if (!c || ledger.isLoading) return <PrintState loading={client.isLoading || ledger.isLoading} error={client.error ?? ledger.error} missing={!c} />;

  const all = ledger.data ?? [];
  const docNo = new Map((docs.data ?? []).map((d) => [d.ledger_entry_id, d.number]));
  const opening = all.filter((r) => r.entry_date < from).reduce((s, r) => s + Number(r.amount), 0);
  let running = opening;
  const period = all.filter((r) => r.entry_date >= from);
  const rows = period.map((r) => {
    running += Number(r.amount);
    const a = Number(r.amount);
    const doc = docNo.get(r.id) ?? r.payment?.ref ?? "";
    return [
      date(r.entry_date),
      <div key="d">
        <span className="font-medium">{LABEL[r.entry_type] ?? r.entry_type}</span>
        {r.booking && <span className="text-neutral-600"> · {r.booking.ref}</span>}
        {r.description && <div className="text-[11px] text-neutral-500">{r.description}</div>}
      </div>,
      doc,
      a > 0 ? money(a) : "",
      a < 0 ? money(-a) : "",
      money(running),
    ];
  });
  const closing = running;
  const charges = period.filter((r) => Number(r.amount) > 0).reduce((s, r) => s + Number(r.amount), 0);
  const credits = period.filter((r) => Number(r.amount) < 0).reduce((s, r) => s - Number(r.amount), 0);

  return (
    <PrintDoc
      title="Statement of account"
      meta={[
        ["Period", `${date(from)} – ${date(to)}`],
        ["Client code", c.code],
      ]}
    >
      <div className="mb-6 grid grid-cols-2 gap-6">
        <Party label="Client" name={c.name} lines={[c.billing_address, c.tax_id && `Tax reg. ${c.tax_id}`]} />
        <div className="text-right text-[12px] text-neutral-600">
          {Number(c.credit_limit) > 0 && (
            <>
              <div>Credit limit {money(c.credit_limit)}</div>
              <div>Payment terms {c.payment_terms_days} days</div>
            </>
          )}
        </div>
      </div>
      <PrintTable
        head={[
          { label: "Date" },
          { label: "Details" },
          { label: "Document" },
          { label: "Charges", right: true },
          { label: "Credits", right: true },
          { label: "Balance", right: true },
        ]}
        rows={[[date(from), <span key="o" className="font-medium">Balance brought forward</span>, "", "", "", money(opening)], ...rows]}
      />
      <Totals
        rows={[
          { k: "Opening balance", v: money(opening) },
          { k: "Charges in period", v: money(charges) },
          { k: "Payments and credits", v: `− ${money(credits)}` },
          { k: closing >= 0 ? "Balance due to us" : "Credit balance in your favour", v: money(Math.abs(closing)), strong: true },
        ]}
      />
      <p className="mt-6 text-[12px] text-neutral-600">
        Please check this statement and tell us within 15 days if anything differs from your records. Otherwise it will be taken as agreed.
      </p>
    </PrintDoc>
  );
}
