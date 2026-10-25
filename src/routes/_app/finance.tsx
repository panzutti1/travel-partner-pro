import { useMemo } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useRows } from "@/lib/data";
import type { Booking, Client, ClientBalance } from "@/lib/types";
import { date, dateTime, humanize, money } from "@/lib/format";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { DataTable, ErrorBox, Loading, PageHeader, Stat, StatusPill } from "@/components/app/ui";

export const Route = createFileRoute("/_app/finance")({
  head: () => ({ meta: [
    { title: "Finance review — Valley X" },
    { name: "description", content: "Valley X finance review workspace for travel operations." },
    { property: "og:title", content: "Finance review — Valley X" },
    { property: "og:description", content: "Valley X finance review workspace for travel operations." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary" },
  ] }),
  component: FinancePage,
});

type PendingPayment = {
  id: string;
  ref: string;
  amount: number;
  method: string;
  paid_on: string;
  receipt_path: string | null;
  created_at: string;
  booking: { id: string; ref: string; currency: string; client: { name: string } | null } | null;
  bank: { bank_name: string } | null;
};
type HotelBal = { hotel_id: string; payable: number };
type Liability = { hotel_id: string; amount: number; due_date: string | null; hotel: { name: string } | null };

function FinancePage() {
  const SELECT =
    "select=*,client:clients(name,code,client_type),hotel:hotels(name,destination,phone,email,contact_name),sales:profiles!bookings_sales_employee_id_fkey(full_name,email)";
  const review = useRows<Booking>("bookings", "bookings", `${SELECT}&sales_status=eq.finance_review&order=submitted_at.asc`);
  const decided = useRows<Booking>("bookings", "bookings", `${SELECT}&finance_reviewed_at=not.is.null&order=finance_reviewed_at.desc&limit=30`);
  const pending = useRows<PendingPayment>(
    "bookings",
    "payments",
    "select=id,ref,amount,method,paid_on,receipt_path,created_at,booking:bookings(id,ref,currency,client:clients(name)),bank:bank_accounts(bank_name)&status=eq.pending_verification&order=created_at.asc",
  );
  const balances = useRows<ClientBalance>("client-balances", "client_balances", "select=*&receivable=gt.0");
  const clients = useRows<Client>("clients", "clients", "select=id,name,credit_limit,payment_terms_days");
  const payables = useRows<HotelBal>("hotel-ledger", "hotel_balances", "select=*&payable=gt.0");
  const liabilities = useRows<Liability>(
    "hotel-ledger",
    "hotel_ledger",
    "select=hotel_id,amount,due_date,hotel:hotels(name)&entry_type=eq.booking_liability&order=due_date.asc",
  );
  const clientName = useMemo(() => new Map((clients.data ?? []).map((c) => [c.id, c])), [clients.data]);

  const upcoming = useMemo(() => {
    const open = new Set((payables.data ?? []).map((p) => p.hotel_id));
    const byHotel = new Map<string, { name: string; next: string | null; payable: number }>();
    (liabilities.data ?? []).forEach((l) => {
      if (!open.has(l.hotel_id)) return;
      const cur = byHotel.get(l.hotel_id);
      const payable = Number((payables.data ?? []).find((p) => p.hotel_id === l.hotel_id)?.payable ?? 0);
      if (!cur) byHotel.set(l.hotel_id, { name: l.hotel?.name ?? "", next: l.due_date, payable });
    });
    return [...byHotel.entries()].map(([id, v]) => ({ id, ...v })).sort((a, b) => (a.next ?? "").localeCompare(b.next ?? ""));
  }, [payables.data, liabilities.data]);

  const totalRecv = (balances.data ?? []).reduce((s, b) => s + Number(b.receivable), 0);
  const totalPay = (payables.data ?? []).reduce((s, b) => s + Number(b.payable), 0);

  if (review.isLoading) return <Loading />;
  if (review.error) return <ErrorBox error={review.error} />;

  const bookingCols = [
    { key: "ref", header: "Booking", cell: (b: Booking) => b.ref },
    { key: "client", header: "Client", cell: (b: Booking) => b.client?.name ?? "—" },
    { key: "hotel", header: "Hotel · check-in", cell: (b: Booking) => `${b.hotel?.name} · ${date(b.check_in)}` },
    { key: "total", header: "Total", align: "right" as const, cell: (b: Booking) => money(b.total_sell, b.currency) },
    { key: "profit", header: "Profit", align: "right" as const, cell: (b: Booking) => money(b.gross_profit, b.currency) },
    {
      key: "how",
      header: "Paid by",
      cell: (b: Booking) => (
        <span className="text-xs">
          {Number(b.prepaid_amount) > 0 && <span className="block">Prepaid {money(b.prepaid_amount)}</span>}
          {Number(b.credit_amount) > 0 && <span className="block">Credit {money(b.credit_amount)}</span>}
          {Number(b.total_sell) - Number(b.prepaid_amount) - Number(b.credit_amount) > 0 && (
            <span className="block">{humanize(b.expected_payment_method ?? "transfer")}</span>
          )}
        </span>
      ),
    },
    {
      key: "flags",
      header: "Needs attention",
      cell: (b: Booking) =>
        b.below_min_requested && !b.price_exception_approved_by ? (
          <span className="text-xs text-bad">Below-minimum price not approved yet</span>
        ) : b.below_min_requested ? (
          <span className="text-xs">Price exception approved</span>
        ) : (
          ""
        ),
    },
  ];

  return (
    <>
      <PageHeader title="Finance review" description="Approve bookings before reservations contacts the hotel, and verify payments against the bank." />
      <div className="mb-6 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Bookings to review" value={(review.data ?? []).length} tone={(review.data ?? []).length ? "warn" : undefined} />
        <Stat label="Payments to verify" value={(pending.data ?? []).length} tone={(pending.data ?? []).length ? "warn" : undefined} />
        <Stat label="Clients owe us" value={money(totalRecv)} to="/finance" />
        <Stat label="We owe hotels" value={money(totalPay)} to="/treasury" />
      </div>
      <Tabs defaultValue="review">
        <TabsList className="flex-wrap">
          <TabsTrigger value="review">Bookings to review ({(review.data ?? []).length})</TabsTrigger>
          <TabsTrigger value="payments">Payments to verify ({(pending.data ?? []).length})</TabsTrigger>
          <TabsTrigger value="receivables">Receivables</TabsTrigger>
          <TabsTrigger value="payables">Hotel payables</TabsTrigger>
          <TabsTrigger value="decided">Recent decisions</TabsTrigger>
        </TabsList>
        <TabsContent value="review" className="mt-4">
          <DataTable rows={review.data ?? []} columns={bookingCols} href={(b) => `/bookings/${b.id}`} search={(b) => `${b.ref} ${b.client?.name} ${b.hotel?.name}`} empty={<p className="rounded-md border border-dashed py-10 text-center text-sm text-muted-foreground">No bookings waiting for review.</p>} />
        </TabsContent>
        <TabsContent value="payments" className="mt-4">
          <DataTable
            rows={pending.data ?? []}
            href={(p) => `/bookings/${p.booking?.id}`}
            columns={[
              { key: "b", header: "Booking", cell: (p) => p.booking?.ref ?? "—" },
              { key: "ref", header: "Receipt", cell: (p) => p.ref },
              { key: "client", header: "Client", cell: (p) => p.booking?.client?.name ?? "—" },
              { key: "amt", header: "Amount", align: "right", cell: (p) => money(p.amount, p.booking?.currency) },
              { key: "how", header: "Method · account", cell: (p) => `${humanize(p.method)} · ${p.bank?.bank_name ?? "—"}` },
              { key: "date", header: "Paid on", cell: (p) => date(p.paid_on) },
              { key: "rec", header: "Receipt", cell: (p) => (p.receipt_path ? "Attached" : <span className="text-bad">Missing</span>) },
              { key: "when", header: "Recorded", cell: (p) => dateTime(p.created_at) },
            ]}
            empty={<p className="rounded-md border border-dashed py-10 text-center text-sm text-muted-foreground">No payments waiting for verification.</p>}
          />
        </TabsContent>
        <TabsContent value="receivables" className="mt-4">
          <DataTable
            rows={balances.data ?? []}
            href={(b) => `/clients/${b.client_id}`}
            columns={[
              { key: "c", header: "Client", cell: (b) => clientName.get(b.client_id)?.name ?? "—" },
              { key: "r", header: "Owes us", align: "right", cell: (b) => money(b.receivable), sortValue: (b) => Number(b.receivable) },
              {
                key: "l",
                header: "Credit limit",
                align: "right",
                cell: (b) => (Number(clientName.get(b.client_id)?.credit_limit ?? 0) > 0 ? money(clientName.get(b.client_id)?.credit_limit) : "No credit"),
              },
              {
                key: "u",
                header: "Limit used",
                align: "right",
                cell: (b) => {
                  const lim = Number(clientName.get(b.client_id)?.credit_limit ?? 0);
                  if (!lim) return "—";
                  const pct = (Number(b.receivable) / lim) * 100;
                  return <span className={pct > 90 ? "text-bad" : pct > 75 ? "text-[oklch(0.45_0.11_65)]" : ""}>{pct.toFixed(0)}%</span>;
                },
              },
            ]}
            empty={<p className="rounded-md border border-dashed py-10 text-center text-sm text-muted-foreground">No client owes us money right now.</p>}
          />
        </TabsContent>
        <TabsContent value="payables" className="mt-4">
          <DataTable
            rows={upcoming}
            href={(h) => `/hotels/${h.id}`}
            columns={[
              { key: "h", header: "Hotel", cell: (h) => h.name },
              { key: "p", header: "We owe", align: "right", cell: (h) => money(h.payable), sortValue: (h) => h.payable },
              { key: "d", header: "Earliest due date", cell: (h) => date(h.next), sortValue: (h) => h.next ?? "" },
            ]}
            empty={<p className="rounded-md border border-dashed py-10 text-center text-sm text-muted-foreground">Nothing owed to hotels.</p>}
          />
          <p className="mt-2 text-xs text-muted-foreground">Pay hotels from Bank &amp; treasury.</p>
        </TabsContent>
        <TabsContent value="decided" className="mt-4">
          <DataTable
            rows={decided.data ?? []}
            href={(b) => `/bookings/${b.id}`}
            columns={[
              { key: "ref", header: "Booking", cell: (b) => b.ref },
              { key: "client", header: "Client", cell: (b) => b.client?.name ?? "—" },
              { key: "total", header: "Total", align: "right", cell: (b) => money(b.total_sell, b.currency) },
              { key: "when", header: "Decided", cell: (b) => dateTime(b.finance_reviewed_at) },
              { key: "st", header: "Result", cell: (b) => <StatusPill status={b.sales_status} /> },
            ]}
          />
        </TabsContent>
      </Tabs>
      <p className="mt-6 text-xs text-muted-foreground">
        Need the full picture? See <Link to="/treasury" className="text-primary hover:underline">bank balances</Link> and each client's statement.
      </p>
    </>
  );
}
