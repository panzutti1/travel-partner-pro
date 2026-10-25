import { useMemo, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useAuth, TEAM } from "@/lib/auth";
import { useRows, useRpcQuery } from "@/lib/data";
import type { Booking, ClientBalance, PriceRequest, Rate } from "@/lib/types";
import { addDays, date, money, todayISO } from "@/lib/format";
import { NativeSelect, PageHeader, Panel, Stat, StatusPill } from "@/components/app/ui";

export const Route = createFileRoute("/_app/dashboard")({
  head: () => ({ meta: [
    { title: "Dashboard — Valley X" },
    { name: "description", content: "Valley X dashboard workspace for travel operations." },
    { property: "og:title", content: "Dashboard — Valley X" },
    { property: "og:description", content: "Valley X dashboard workspace for travel operations." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary" },
  ] }),
  component: Dashboard,
});

type Txn = { direction: "in" | "out"; amount: number; txn_type: string; txn_date: string };
type Acct = { book_balance: number; is_active: boolean };

const PERIODS = {
  month: { label: "This month", from: () => `${todayISO().slice(0, 7)}-01` },
  d30: { label: "Last 30 days", from: () => addDays(todayISO(), -30) },
  quarter: {
    label: "This quarter",
    from: () => {
      const t = todayISO();
      const m = Math.floor((Number(t.slice(5, 7)) - 1) / 3) * 3 + 1;
      return `${t.slice(0, 4)}-${String(m).padStart(2, "0")}-01`;
    },
  },
  year: { label: "This year", from: () => `${todayISO().slice(0, 4)}-01-01` },
} satisfies Record<string, { label: string; from: () => string }>;

function Dashboard() {
  const { can, profile, session } = useAuth();
  const [period, setPeriod] = useState<keyof typeof PERIODS>("month");
  const from = PERIODS[period].from();
  const today = todayISO();
  const isMgmt = can("finance_manager", "sales_manager", "auditor");
  const seeTreasury = can(...TEAM.treasury);

  const bookings = useRows<Booking>(
    "bookings",
    "bookings",
    "select=id,ref,client_id,sales_employee_id,hotel_id,check_in,nights,total_sell,total_cost,gross_profit,currency,prepaid_amount,credit_amount,sales_status,reservation_status,payment_status,finance_reviewed_at,created_at,below_min_requested,price_exception_approved_by,client:clients(name),hotel:hotels(name,destination),sales:profiles!bookings_sales_employee_id_fkey(full_name)&order=check_in.asc",
    can(...TEAM.sales, ...TEAM.seeAllBookings),
  );
  const requests = useRows<PriceRequest>(
    "requests",
    "price_requests",
    "select=id,ref,status,check_in,requested_by,destination,hotel:hotels(name)&order=created_at.desc",
    can(...TEAM.sales, ...TEAM.pricing),
  );
  const rates = useRows<Rate>("rates", "hotel_rates", "select=id,status,valid_to,room_type,hotel:hotels(name)&status=in.(active,pending_approval)", can(...TEAM.pricing));
  const pendingPay = useRows<{ id: string }>("bookings", "payments", "select=id&status=eq.pending_verification", can(...TEAM.finance));
  const balances = useRows<ClientBalance>("client-balances", "client_balances", "select=*", isMgmt || can("finance_employee"));
  const payables = useRows<{ payable: number }>("hotel-ledger", "hotel_balances", "select=payable", can("finance_manager", "finance_employee", "auditor"));
  const accounts = useRows<Acct>("bank", "bank_account_balances", "select=book_balance,is_active", seeTreasury);
  const txns = useRows<Txn>("bank", "bank_transactions", `select=direction,amount,txn_type,txn_date&txn_date=gte.${from}`, seeTreasury);
  const seeLedger = can(...TEAM.accounting);
  const pl = useRpcQuery<{ account_type: string; amount: number }[]>("journal", "profit_and_loss", { _from: from, _to: today }, seeLedger);
  const plRevenue = (pl.data ?? []).filter((r) => r.account_type === "revenue").reduce((s, r) => s + Number(r.amount), 0);
  const plNet = plRevenue - (pl.data ?? []).filter((r) => r.account_type === "expense").reduce((s, r) => s + Number(r.amount), 0);

  const all = bookings.data ?? [];
  const me = session?.user.id;
  const approvedInPeriod = all.filter((b) => b.sales_status === "approved" && b.finance_reviewed_at && b.finance_reviewed_at.slice(0, 10) >= from);
  const sum = (rows: Booking[], k: "total_sell" | "total_cost" | "gross_profit") => rows.reduce((s, b) => s + Number(b[k]), 0);

  const bySales = useMemo(() => groupSum(approvedInPeriod, (b) => b.sales?.full_name || "—"), [approvedInPeriod]);
  const byHotel = useMemo(() => groupSum(approvedInPeriod, (b) => b.hotel?.name || "—"), [approvedInPeriod]);

  const followUps = all.filter(
    (b) =>
      b.sales_status === "approved" &&
      ["unpaid", "partially_paid", "overdue", "pending_verification"].includes(b.payment_status) &&
      b.check_in >= today &&
      b.check_in <= addDays(today, 3) &&
      (b.sales_employee_id === me || can("sales_manager", ...TEAM.finance)),
  );

  const queues: { label: string; count: number; to: string; search?: Record<string, string>; tone?: "warn" | "bad" }[] = [];
  if (can(...TEAM.sales)) {
    const mine = all.filter((b) => b.sales_employee_id === me || can("sales_manager"));
    queues.push({ label: "Drafts & returned to you", count: mine.filter((b) => ["draft", "returned"].includes(b.sales_status)).length, to: "/bookings", search: { view: "drafts" }, tone: "warn" });
    queues.push({ label: "With finance", count: mine.filter((b) => b.sales_status === "finance_review").length, to: "/bookings", search: { view: "finance" } });
    queues.push({ label: "Price requests open", count: (requests.data ?? []).filter((r) => r.requested_by === me && ["submitted", "under_review", "more_info_required"].includes(r.status)).length, to: "/price-requests" });
    queues.push({ label: "Special prices ready", count: (requests.data ?? []).filter((r) => r.requested_by === me && r.status === "approved").length, to: "/price-requests" });
  }
  if (can("sales_manager")) {
    queues.push({ label: "Price exceptions to approve", count: all.filter((b) => b.below_min_requested && !b.price_exception_approved_by && b.sales_status === "finance_review").length, to: "/bookings", search: { view: "finance" }, tone: "warn" });
  }
  if (can(...TEAM.pricing)) {
    queues.push({ label: "Price requests to answer", count: (requests.data ?? []).filter((r) => ["submitted", "under_review"].includes(r.status)).length, to: "/price-requests", tone: "warn" });
    queues.push({ label: "Rates awaiting approval", count: (rates.data ?? []).filter((r) => r.status === "pending_approval").length, to: "/pricing" });
    queues.push({ label: "Rates ending in 14 days", count: (rates.data ?? []).filter((r) => r.status === "active" && r.valid_to <= addDays(today, 14)).length, to: "/pricing" });
  }
  if (can(...TEAM.finance)) {
    queues.push({ label: "Bookings to review", count: all.filter((b) => b.sales_status === "finance_review").length, to: "/finance", tone: "warn" });
    queues.push({ label: "Payments to verify", count: (pendingPay.data ?? []).length, to: "/finance", tone: "warn" });
  }
  if (can(...TEAM.reservations)) {
    queues.push({
      label: "Reservations to confirm",
      count: all.filter((b) => b.sales_status === "approved" && ["awaiting_reservation", "contacting_hotel", "awaiting_hotel_response"].includes(b.reservation_status)).length,
      to: "/reservations",
      tone: "warn",
    });
    queues.push({ label: "Hotel problems", count: all.filter((b) => ["unavailable", "alternative_required"].includes(b.reservation_status)).length, to: "/reservations", tone: "bad" });
  }

  const recv = (balances.data ?? []).reduce((s, b) => s + Number(b.receivable), 0);
  const prepaidHeld = (balances.data ?? []).reduce((s, b) => s + Number(b.prepaid_available), 0);
  const payable = (payables.data ?? []).reduce((s, b) => s + Number(b.payable), 0);
  const cash = (accounts.data ?? []).filter((a) => a.is_active).reduce((s, a) => s + Number(a.book_balance), 0);
  const cashIn = (txns.data ?? []).filter((t) => t.direction === "in" && t.txn_type !== "internal_transfer").reduce((s, t) => s + Number(t.amount), 0);
  const cashOut = (txns.data ?? []).filter((t) => t.direction === "out" && t.txn_type !== "internal_transfer").reduce((s, t) => s + Number(t.amount), 0);

  const firstName = profile?.full_name?.split(" ")[0];
  return (
    <>
      <PageHeader
        title={firstName ? `Good to see you, ${firstName}` : "Dashboard"}
        description="What needs your attention, then how the business is doing."
        actions={
          isMgmt && (
            <NativeSelect value={period} onChange={(e) => {
              const next = e.target.value;
              if (next === "month" || next === "d30" || next === "quarter" || next === "year") setPeriod(next);
            }} className="w-auto" aria-label="Period">
              {Object.entries(PERIODS).map(([k, v]) => (
                <option key={k} value={k}>
                  {v.label}
                </option>
              ))}
            </NativeSelect>
          )
        }
      />

      {queues.length > 0 && (
        <section className="mb-8">
          <h2 className="mb-3 text-base font-semibold">Your queue</h2>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-4">
            {queues.map((q) => (
              <Stat key={q.label} label={q.label} value={q.count} to={q.to} search={q.search} tone={q.count > 0 ? q.tone : undefined} />
            ))}
          </div>
        </section>
      )}

      {followUps.length > 0 && (
        <Panel title="Collect before check-in" className="mb-8" bodyClassName="p-0">
          <ul className="divide-y">
            {followUps.map((b) => (
              <li key={b.id}>
                <Link to="/bookings/$id" params={{ id: b.id }} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm hover:bg-muted/40">
                  <span>
                    <span className="font-medium text-primary">{b.ref}</span> · {b.client?.name} · {b.hotel?.name}
                  </span>
                  <span className="flex items-center gap-3">
                    <span className={b.check_in <= addDays(today, 1) ? "font-medium text-bad" : ""}>Check-in {date(b.check_in)}</span>
                    <StatusPill status={b.payment_status} />
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </Panel>
      )}

      {isMgmt && (
        <section>
          <h2 className="mb-1 text-base font-semibold">Business · {PERIODS[period].label.toLowerCase()}</h2>
          <p className="mb-3 text-xs text-muted-foreground">
            Booking figures count bookings approved by finance in the period. Revenue and net profit come from the posted ledger.
          </p>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
            <Stat label="Bookings approved" value={approvedInPeriod.length} to="/bookings" />
            <Stat label="Selling value" value={money(sum(approvedInPeriod, "total_sell"))} />
            <Stat label="Hotel cost" value={money(sum(approvedInPeriod, "total_cost"))} />
            <Stat label="Gross profit" value={money(sum(approvedInPeriod, "gross_profit"))} />
            {seeLedger && <Stat label="Recognised revenue" value={money(plRevenue)} to="/reports" />}
            {seeLedger && <Stat label="Net profit" value={money(plNet)} to="/reports" tone={plNet < 0 ? "bad" : undefined} />}
            <Stat label="Clients owe us" value={money(recv)} to="/finance" />
            <Stat label="Prepaid money we hold" value={money(prepaidHeld)} to="/clients" />
            {can("finance_manager", "finance_employee", "auditor") && <Stat label="We owe hotels" value={money(payable)} to="/finance" />}
            {seeTreasury && <Stat label="Cash in all accounts" value={money(cash)} to="/treasury" />}
            {seeTreasury && <Stat label="Cash received" value={money(cashIn)} to="/treasury" />}
            {seeTreasury && <Stat label="Cash paid out" value={money(cashOut)} to="/treasury" />}
          </div>
          <div className="mt-6 grid gap-6 lg:grid-cols-2">
            <Ranking title="Sales by salesperson" rows={bySales} />
            <Ranking title="Sales by hotel" rows={byHotel} />
          </div>
        </section>
      )}
    </>
  );
}

function groupSum(rows: Booking[], key: (b: Booking) => string) {
  const m = new Map<string, { sell: number; profit: number; n: number }>();
  rows.forEach((b) => {
    const k = key(b);
    const v = m.get(k) ?? { sell: 0, profit: 0, n: 0 };
    v.sell += Number(b.total_sell);
    v.profit += Number(b.gross_profit);
    v.n += 1;
    m.set(k, v);
  });
  return [...m.entries()].map(([name, v]) => ({ name, ...v })).sort((a, b) => b.sell - a.sell);
}

function Ranking({ title, rows }: { title: string; rows: { name: string; sell: number; profit: number; n: number }[] }) {
  return (
    <Panel title={title} bodyClassName="p-0">
      {rows.length === 0 ? (
        <p className="px-4 py-8 text-center text-sm text-muted-foreground">No approved bookings in this period.</p>
      ) : (
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b text-left text-[0.78rem] text-muted-foreground">
              <th className="px-4 py-2 font-medium">Name</th>
              <th className="px-4 py-2 text-right font-medium">Bookings</th>
              <th className="px-4 py-2 text-right font-medium">Selling value</th>
              <th className="px-4 py-2 text-right font-medium">Gross profit</th>
            </tr>
          </thead>
          <tbody className="tabular">
            {rows.map((r) => (
              <tr key={r.name} className="border-b last:border-0">
                <td className="px-4 py-2">{r.name}</td>
                <td className="px-4 py-2 text-right">{r.n}</td>
                <td className="px-4 py-2 text-right">{money(r.sell)}</td>
                <td className="px-4 py-2 text-right">{money(r.profit)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Panel>
  );
}
