// «لوحة الحسابات»: the finance team's start page — what to collect, verify, pay and approve today.
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import {
  BadgeCheck,
  CalendarClock,
  HandCoins,
  Landmark,
  ShieldAlert,
  Siren,
  TrendingUp,
  Undo2,
  Wallet,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { useAuth } from "@/lib/auth";
import { ErrorBox, Loading, PageHeader } from "@/components/app/ui";
import { NoAccess } from "@/features/master-data/components";
import { dateAr, formatMoney } from "@/features/operations/model";
import { todayCairo } from "@/features/finance/model";
import { accountSummaryQuery } from "@/features/finance/api";
import { transferChecksQuery } from "@/features/hotel-bookings/api";
import { openRequestsQuery, requestsQuery } from "@/features/transfer-requests/api";
import { accountsQuery, monthlyQuery } from "@/features/ledger/api";
import { incomeStatement, monthStart } from "@/features/ledger/model";
import { allBookingsQuery, payablesQuery } from "@/features/finance-desk/api";
import { MoneyLines, Tile } from "@/features/finance-desk/components";
import {
  byCurrency,
  dueBucket,
  dueText,
  late,
  owes,
  refundDue,
  withLateRule,
} from "@/features/finance-desk/model";

export const Route = createFileRoute("/_authenticated/finance-desk")({
  head: () => ({
    meta: [
      { title: "لوحة الحسابات — Valley X" },
      { name: "description", content: "المطلوب تحصيله وتأكيده ودفعه النهارده." },
    ],
  }),
  component: FinanceDesk,
});

function FinanceDesk() {
  const { allows } = useAuth();
  const can = allows("finance.view");
  const canVerify = allows("transfers.verify");
  const canExecute = allows("transfer_requests.execute");
  const canApprove = allows("transfer_requests.approve");
  const today = todayCairo();
  const board = useQuery({ ...allBookingsQuery(""), enabled: can });
  const checks = useQuery({ ...transferChecksQuery("pending", ""), enabled: canVerify });
  const urgent = useQuery({ ...requestsQuery("urgent", ""), enabled: canExecute });
  const approvals = useQuery({ ...requestsQuery("approval", ""), enabled: canApprove });
  const refunds = useQuery({ ...requestsQuery("refunds", ""), enabled: canExecute });
  const payables = useQuery({ ...payablesQuery, enabled: can });
  // late = from the service day, or from the open request's last day (owner 2026-12-05)
  const payOpen = useQuery({
    ...openRequestsQuery((payables.data ?? []).map((p) => p.reservation_id)),
    enabled: can && Boolean(payables.data?.length),
  });
  const cash = useQuery({ ...accountSummaryQuery, enabled: can });
  const ledgerAccounts = useQuery({ ...accountsQuery("", "ALL"), enabled: can });
  const month = useQuery({ ...monthlyQuery(monthStart(today), today, "ALL"), enabled: can });
  if (!can) return <NoAccess what="لوحة الحسابات" />;

  const rows = board.data ?? [];
  const toCollect = rows.filter(owes);
  const lateRows = rows.filter((r) => late(r, today));
  const refundRows = rows.filter(refundDue);
  const overLimit = rows.filter((r) => r.stage === "awaiting" && r.credit_hold);
  const pay = withLateRule(payables.data ?? [], payOpen.data).sort((a, b) =>
    a.due_date.localeCompare(b.due_date),
  );
  const payLate = pay.filter((p) => dueBucket(p.due_date, today) === "overdue");
  const payWeek = pay.filter((p) => ["today", "week"].includes(dueBucket(p.due_date, today)));
  const accounts = (cash.data ?? []).filter((a) => a.is_active);
  const pl =
    ledgerAccounts.data && month.data
      ? incomeStatement(ledgerAccounts.data, month.data, monthStart(today), today)
      : null;

  return (
    <>
      <PageHeader
        title="لوحة الحسابات"
        description="كل اللي مستني الحسابات النهارده في مكان واحد: تحصيل، تحويلات تتأكد، مدفوعات للموردين، وأرصدة الخزائن. اضغط على أي كارت يفتح الشاشة بتاعته."
      />
      {board.error && <ErrorBox error={board.error} />}
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <LinkTile to="/collections">
          <Tile
            title="مطلوب تحصيل"
            icon={<HandCoins className="size-4" />}
            tone="dark"
            footer={
              board.data
                ? `${toCollect.length} حجز${lateRows.length ? ` · منهم ${lateRows.length} متأخر` : ""}`
                : "…"
            }
          >
            <MoneyLines
              totals={byCurrency(
                toCollect,
                (r) => r.currency,
                (r) => r.outstanding,
              )}
              empty="مفيش"
            />
          </Tile>
        </LinkTile>
        {canVerify && (
          <LinkTile to="/transfer-checks">
            <Tile
              title="تحويلات مستنية تأكيد"
              icon={<BadgeCheck className="size-4" />}
              tone={(checks.data?.length ?? 0) > 0 ? "lime" : "plain"}
              footer={`${checks.data?.length ?? "…"} تحويل — التسكين مستنيهم`}
            >
              <MoneyLines
                totals={byCurrency(
                  checks.data ?? [],
                  (r) => r.currency,
                  (r) => r.amount,
                )}
                empty="مفيش"
              />
            </Tile>
          </LinkTile>
        )}
        <LinkTile to="/payables">
          <Tile
            title="مستحقات للموردين"
            icon={<CalendarClock className="size-4" />}
            tone={payLate.length ? "bad" : "plain"}
            footer={
              payables.data
                ? payLate.length
                  ? `${payLate.length} حجز متأخر الدفع · ${payWeek.length} خلال أسبوع`
                  : `${payWeek.length} حجز ميعاده خلال أسبوع`
                : "…"
            }
          >
            <MoneyLines
              totals={byCurrency(
                payLate.length ? payLate : payWeek,
                (r) => r.currency,
                (r) => r.remaining,
              )}
              empty="مفيش"
            />
            <p className="text-xs font-normal text-muted-foreground">
              {payLate.length ? "متأخر" : "مستحق خلال أسبوع"}
            </p>
          </Tile>
        </LinkTile>
        {canExecute ? (
          <LinkTile to="/transfers" search={{ tab: "todo" }}>
            <Tile
              title="طلبات تحويل للتنفيذ"
              icon={<Siren className="size-4" />}
              tone={(urgent.data?.length ?? 0) > 0 ? "lime" : "plain"}
              footer="وافق عليها المدير العام"
            >
              {urgent.data?.length ?? "…"}
              <span className="ms-2 text-sm font-normal">
                <MoneyLines
                  totals={byCurrency(
                    urgent.data ?? [],
                    (r) => r.currency,
                    (r) => r.amount,
                  )}
                  empty=""
                />
              </span>
            </Tile>
          </LinkTile>
        ) : null}
      </div>

      <div className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {canApprove && (
          <LinkTile to="/transfer-requests" search={{ tab: "approval" }}>
            <Tile
              title="طلبات مستنية موافقتك"
              icon={<ShieldAlert className="size-4" />}
              footer="المدير العام بس"
            >
              {approvals.data?.length ?? "…"}
            </Tile>
          </LinkTile>
        )}
        <LinkTile to="/collections" search={{ tab: "refund" }}>
          <Tile
            title="مطلوب رد للعملاء"
            icon={<Undo2 className="size-4" />}
            footer={`${refundRows.length} حجز`}
          >
            <MoneyLines
              totals={byCurrency(
                refundRows,
                (r) => r.currency,
                (r) => -r.outstanding,
              )}
              empty="مفيش"
            />
          </Tile>
        </LinkTile>
        {canExecute && (
          <LinkTile to="/transfers" search={{ tab: "refunds" }}>
            <Tile
              title="مستحق رجوعه من الموردين"
              icon={<Undo2 className="size-4" />}
              footer="جدية على حجوزات اتلغت"
            >
              {refunds.data?.length ?? "…"}
            </Tile>
          </LinkTile>
        )}
        <LinkTile to="/income-statement">
          <Tile
            title="صافي ربح الشهر"
            icon={<TrendingUp className="size-4" />}
            tone={pl && pl.net < 0 ? "bad" : "plain"}
            footer={
              pl
                ? `إيراد ${formatMoney(pl.revenue, "EGP")} · مجمل ${formatMoney(pl.gross, "EGP")}`
                : "…"
            }
          >
            {pl ? formatMoney(pl.net, "EGP") : "…"}
          </Tile>
        </LinkTile>
        <LinkTile to="/customer-accounts">
          <Tile
            title="عملاء عدّوا الحد الائتماني"
            icon={<ShieldAlert className="size-4" />}
            tone={overLimit.length ? "bad" : "plain"}
            footer="حجوزات مستنية موافقة الحسابات"
          >
            {board.data ? overLimit.length : "…"}
          </Tile>
        </LinkTile>
      </div>

      <div className="mt-6 grid gap-4 lg:grid-cols-3">
        <section className="vx-card p-4 lg:col-span-1">
          <header className="mb-3 flex items-center justify-between">
            <h2 className="flex items-center gap-2 font-semibold">
              <Landmark className="size-4" /> الخزائن والبنوك
            </h2>
            <Link to="/cash-balances" className="text-xs text-primary hover:underline">
              كل الأرصدة
            </Link>
          </header>
          {cash.error ? (
            <ErrorBox error={cash.error} />
          ) : !cash.data ? (
            <Loading label="جارٍ التحميل" />
          ) : (
            <ul className="space-y-2">
              {accounts.map((a) => (
                <li
                  key={a.id}
                  className="flex items-center justify-between gap-2 rounded-lg bg-muted/40 px-3 py-2 text-sm"
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <Wallet className="size-3.5 shrink-0 text-muted-foreground" />
                    <span className="truncate">{a.name}</span>
                  </span>
                  <b className={cn("tabular-nums", a.balance < 0 && "text-bad")}>
                    {formatMoney(a.balance, a.currency)}
                  </b>
                </li>
              ))}
            </ul>
          )}
        </section>
        <section className="vx-card p-4">
          <header className="mb-3 flex items-center justify-between">
            <h2 className="font-semibold">أقرب مدفوعات للموردين</h2>
            <Link to="/payables" className="text-xs text-primary hover:underline">
              الكل
            </Link>
          </header>
          <ShortList
            empty="مفيش مستحقات."
            items={pay.slice(0, 6).map((p) => ({
              key: p.reservation_id,
              title: p.supplier_name,
              sub: `${p.ref} · ${dueText(p.due_date, today)}`,
              bad: dueBucket(p.due_date, today) === "overdue",
              amount: formatMoney(p.remaining, p.currency),
            }))}
          />
        </section>
        <section className="vx-card p-4">
          <header className="mb-3 flex items-center justify-between">
            <h2 className="font-semibold">تحصيل متأخر</h2>
            <Link
              to="/collections"
              search={{ tab: "late" }}
              className="text-xs text-primary hover:underline"
            >
              الكل
            </Link>
          </header>
          <ShortList
            empty="مفيش تحصيل متأخر."
            items={lateRows.slice(0, 6).map((r) => ({
              key: r.reservation_id,
              title: r.customer_name,
              sub: `${r.ref} · وصل ${dateAr(r.start_date)}`,
              bad: true,
              amount: formatMoney(r.outstanding, r.currency),
            }))}
          />
        </section>
      </div>
    </>
  );
}

function LinkTile({
  to,
  search,
  children,
}: {
  to:
    | "/collections"
    | "/transfer-checks"
    | "/payables"
    | "/transfer-requests"
    | "/transfers"
    | "/income-statement"
    | "/customer-accounts";
  search?: Record<string, string>;
  children: React.ReactNode;
}) {
  return (
    <Link
      to={to}
      search={search as never}
      className="group block focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-2xl"
    >
      {children}
    </Link>
  );
}

function ShortList({
  items,
  empty,
}: {
  items: { key: string; title: string; sub: string; bad: boolean; amount: string }[];
  empty: string;
}) {
  if (items.length === 0)
    return <p className="py-6 text-center text-sm text-muted-foreground">{empty}</p>;
  return (
    <ul className="divide-y">
      {items.map((i) => (
        <li key={i.key} className="flex items-center justify-between gap-3 py-2 text-sm">
          <span className="min-w-0">
            <span className="block truncate font-medium">{i.title}</span>
            <span className={cn("text-xs", i.bad ? "text-bad" : "text-muted-foreground")}>
              {i.sub}
            </span>
          </span>
          <span className="flex items-center gap-1 font-semibold tabular-nums">{i.amount}</span>
        </li>
      ))}
    </ul>
  );
}
