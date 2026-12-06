// «مستحقات الدفع»: what we owe each hotel / service supplier, booking by booking, and by when.
import {
  CustomerBriefLine,
  customerBriefQuery,
  mergeBriefs,
} from "@/features/finance-desk/CustomerBrief";
import { CustomerLink } from "@/features/customers/CustomerLink";
import { SupplierLink } from "@/features/suppliers/SupplierLink";
import { SupplierOpeningDues } from "@/features/finance-desk/OpeningDues";
import { PoolApplyDialog } from "@/features/suppliers/SupplierMoney";
import { supplierPoolsQuery } from "@/features/suppliers/pools";
import { useMemo, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  CalendarClock,
  HandCoins,
  Phone,
  Search,
  Send,
  Undo2,
  Wallet,
} from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { useAuth } from "@/lib/auth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { ErrorBox, Loading, PageHeader, TextField } from "@/components/app/ui";
import { FormError, NoAccess, useDebounced } from "@/features/master-data/components";
import { dateAr, formatMoney } from "@/features/operations/model";
import { todayCairo } from "@/features/finance/model";
import { BookingDialog } from "@/features/hotel-bookings/Pipeline";
import { openRequestsQuery, requestsQuery } from "@/features/transfer-requests/api";
import { SupplierBatchDialog } from "@/features/transfer-requests/SupplierBatch";
import { openText, type BatchRow } from "@/features/transfer-requests/batch";
import { fdKeys, payablesQuery, setSupplierDue, type Payable } from "@/features/finance-desk/api";
import { MoneyLines, PaymentTermsField } from "@/features/finance-desk/components";
import { schedulesQuery, type SupSchedule } from "@/features/payments/api";
import { ruleText } from "@/features/payments/model";
import {
  BUCKET_LABEL,
  byCurrency,
  dueBucket,
  dueText,
  groupPayables,
  withLateRule,
  type DueBucket,
} from "@/features/finance-desk/model";

type Filter = "all" | DueBucket;
type SearchParams = { due?: Filter };
const FILTERS: Filter[] = ["all", "overdue", "today", "week", "later"];

export const Route = createFileRoute("/_authenticated/payables")({
  validateSearch: (s: Record<string, unknown>): SearchParams =>
    typeof s["due"] === "string" && (FILTERS as string[]).includes(s["due"])
      ? { due: s["due"] as Filter }
      : {},
  head: () => ({
    meta: [
      { title: "مستحقات الدفع — Valley X" },
      { name: "description", content: "المستحق للفنادق والموردين على كل حجز وآخر ميعاد للدفع." },
    ],
  }),
  component: PayablesPage,
});

const BUCKET_TONE: Record<DueBucket, string> = {
  overdue: "bg-bad/12 text-bad",
  today: "bg-warn/20 text-[oklch(0.45_0.12_65)]",
  week: "bg-lime/40 text-primary",
  later: "bg-muted text-muted-foreground",
};

function PayablesPage() {
  const { allows } = useAuth();
  const params = Route.useSearch();
  const navigate = Route.useNavigate();
  const canSee =
    allows("finance.view") ||
    allows("transfer_requests.execute") ||
    allows("transfer_requests.approve");
  const canExecute = allows("transfer_requests.execute");
  const raw = useQuery({ ...payablesQuery, enabled: canSee });
  // the open request on each booking: who asked, its state and last day (owner 2026-12-05)
  const openQ = useQuery({
    ...openRequestsQuery((raw.data ?? []).map((r) => r.reservation_id)),
    enabled: canSee && Boolean(raw.data?.length),
  });
  // late = from the service day; with an open request, from its «آخر ميعاد للتحويل» (owner 2026-12-05)
  const list = {
    error: raw.error,
    data: useMemo(
      () => (raw.data ? withLateRule(raw.data, openQ.data) : undefined),
      [raw.data, openQ.data],
    ),
  };
  // each booking's instalments (جدول الدفع للمورد)
  const schedules = useQuery({
    ...schedulesQuery((list.data ?? []).map((r) => r.reservation_id)),
    enabled: canSee && Boolean(list.data?.length),
  });
  const refunds = useQuery({ ...requestsQuery("refunds", ""), enabled: canExecute });
  // where each booking's customer stands, before asking for a transfer (owner 2026-11-28)
  const briefs = useQuery({
    ...customerBriefQuery(
      (list.data ?? []).flatMap((r) => r.reservation_ids ?? [r.reservation_id]),
    ),
    enabled: canSee && Boolean(list.data?.length),
  });
  const [search, setSearch] = useState("");
  const q = useDebounced(search, 200).trim().toLowerCase();
  const [open, setOpen] = useState<string | null>(null);
  const [fix, setFix] = useState<Payable | null>(null);
  // «طلب تحويل» stays on this page (owner 2026-12-05): one request for all / some of a supplier's bookings
  const [batch, setBatch] = useState<{
    supplier: { id: string; name: string };
    currency: string;
    rows: BatchRow[];
    only?: string;
    amount?: number | null;
  } | null>(null);
  // «رصيدنا عند المورد» (owner 2026-11-17): finance / GM deduct it from what we owe — all, part or none
  const canPool = allows("supplier_payments.create");
  const pools = useQuery({
    ...supplierPoolsQuery([...new Set((list.data ?? []).map((r) => r.supplier_id))]),
    enabled: canSee && !!list.data,
  });
  const [usePool, setUsePool] = useState<{
    supplier: string;
    name: string;
    currency: string;
    rows: Payable[];
    preset?: Record<string, string>;
  } | null>(null);
  const today = todayCairo();
  const filter = params.due ?? "all";

  const rows = useMemo(
    () =>
      (list.data ?? []).filter(
        (r) =>
          (filter === "all" || dueBucket(r.due_date, today) === filter) &&
          (!q ||
            [r.supplier_name, r.ref, r.title, r.customer_name, ...(r.refs ?? [])].some((x) =>
              x?.toLowerCase().includes(q),
            )),
      ),
    [list.data, filter, q, today],
  );
  const groups = useMemo(() => groupPayables(rows, today), [rows, today]);
  if (!canSee) return <NoAccess what="مستحقات الدفع" />;

  const all = list.data ?? [];
  const counts = Object.fromEntries(
    FILTERS.map((f) => [
      f,
      f === "all" ? all.length : all.filter((r) => dueBucket(r.due_date, today) === f).length,
    ]),
  ) as Record<Filter, number>;
  const overdue = all.filter((r) => dueBucket(r.due_date, today) === "overdue");
  const week = all.filter((r) => ["today", "week"].includes(dueBucket(r.due_date, today)));
  const openOf = (id: string) => openQ.data?.get(id) ?? null;
  const batchRows = (rs: typeof all): BatchRow[] =>
    rs.map((r) => {
      const o = openOf(r.reservation_id);
      return {
        reservation_id: r.reservation_id,
        ref: r.ref,
        title: r.title ?? "",
        customer: r.customer_name ?? "",
        late_on: r.due_date,
        room: r.status === "ok" ? Number(r.request_room ?? 0) : 0,
        open: o
          ? { ref: o.ref, status: o.status, by: o.by }
          : r.requested > 0
            ? { ref: "طلب مفتوح", status: "pending", by: "" }
            : null,
      };
    });

  return (
    <>
      <PageHeader
        title="مستحقات الدفع"
        description="المستحق للفنادق والموردين على كل حجز اتبعت لهم ولسه ما اتدفعش بالكامل — الحجز بكل فتراته سطر واحد. المستحق = التكلفة ناقص اللي اتدفع واللي اتحصّل في الفندق، وناقص اللي هيتحصّل في الفندق لسه (متوقع). الحجز مش متأخر لحد يوم الخدمة؛ ولو حد عمل طلب تحويل، بيتأخر من «آخر ميعاد للتحويل» اللي في الطلب. ميعاد المورد (الوصول ناقص مدته) معروض للعلم."
      />
      <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Summary label="إجمالي المستحق" tone="dark">
          <MoneyLines
            totals={byCurrency(
              all,
              (r) => r.currency,
              (r) => r.remaining,
            )}
          />
        </Summary>
        <Summary label={`متأخر (${overdue.length})`} tone={overdue.length ? "bad" : "plain"}>
          <MoneyLines
            totals={byCurrency(
              overdue,
              (r) => r.currency,
              (r) => r.remaining,
            )}
            empty="مفيش"
          />
        </Summary>
        <Summary label={`خلال أسبوع (${week.length})`} tone="lime">
          <MoneyLines
            totals={byCurrency(
              week,
              (r) => r.currency,
              (r) => r.remaining,
            )}
            empty="مفيش"
          />
        </Summary>
        <Summary label="في طلبات تحويل مفتوحة">
          <MoneyLines
            totals={byCurrency(
              all,
              (r) => r.currency,
              (r) => r.requested,
            )}
            empty="مفيش"
          />
        </Summary>
      </div>
      {canExecute && (refunds.data?.length ?? 0) > 0 && (
        <Link
          to="/transfers"
          search={{ tab: "refunds" }}
          className="mb-4 flex items-center gap-2 rounded-xl border border-warn/40 bg-warn/10 px-4 py-2.5 text-sm hover:bg-warn/15"
        >
          <Undo2 className="size-4" />
          <span>
            <b>{refunds.data?.length}</b> جدية اتدفعت على حجوزات اتلغت — مستحق رجوعها من الموردين
          </span>
        </Link>
      )}
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <nav
          className="flex flex-wrap gap-1 rounded-xl border bg-card p-1"
          aria-label="ميعاد الدفع"
        >
          {FILTERS.map((f) => (
            <button
              key={f}
              type="button"
              onClick={() => void navigate({ search: f === "all" ? {} : { due: f } })}
              className={cn(
                "inline-flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium transition-colors",
                f === filter
                  ? "bg-primary-solid text-primary-foreground shadow-sm"
                  : "text-muted-foreground hover:bg-muted hover:text-foreground",
              )}
            >
              {f === "all" ? "الكل" : BUCKET_LABEL[f]}
              <span
                className={cn(
                  "min-w-5 rounded-full px-1.5 text-xs tabular-nums",
                  f === filter
                    ? "bg-primary-foreground/20"
                    : f === "overdue" && counts[f]
                      ? "bg-bad/15 text-bad"
                      : "bg-muted",
                )}
              >
                {counts[f]}
              </span>
            </button>
          ))}
        </nav>
        <label className="relative min-w-64 flex-1">
          <span className="sr-only">بحث</span>
          <Search className="pointer-events-none absolute end-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="المورد، الفندق، رقم الحجز أو العميل"
            className="h-10 pe-9"
          />
        </label>
      </div>

      <SupplierOpeningDues q={q} />

      {list.error ? (
        <ErrorBox error={list.error} />
      ) : !list.data ? (
        <Loading label="جارٍ تحميل المستحقات" />
      ) : groups.length === 0 ? (
        <p className="rounded-xl border border-dashed py-14 text-center text-muted-foreground">
          مفيش مستحقات هنا.
        </p>
      ) : (
        <ul className="space-y-4">
          {groups.map((g) => (
            <li key={g.key} className="vx-card overflow-hidden">
              <header className="flex flex-wrap items-start justify-between gap-3 border-b bg-muted/30 px-4 py-3">
                <div className="min-w-0">
                  <p className="flex flex-wrap items-center gap-2 text-lg font-semibold">
                    <SupplierLink id={g.supplierId} name={g.name} />
                    <span
                      className={cn(
                        "rounded-full px-2 py-0.5 text-xs font-medium",
                        BUCKET_TONE[g.worst],
                      )}
                    >
                      {g.worst === "overdue"
                        ? "فيه متأخر"
                        : `أقرب ميعاد ${dueText(g.nextDue, today)}`}
                    </span>
                  </p>
                  <p className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground">
                    {g.phone && (
                      <a
                        href={`tel:${g.phone}`}
                        dir="ltr"
                        className="inline-flex items-center gap-1 hover:underline"
                      >
                        <Phone className="size-3.5" />
                        {g.phone}
                      </a>
                    )}
                    <PaymentTermsField party={g.supplierId} days={g.terms} canEdit={canExecute} />
                    <span>{g.rows.length} حجز</span>
                  </p>
                  {(() => {
                    const bal = Number(pools.data?.[g.supplierId]?.[g.currency]?.balance ?? 0);
                    if (bal <= 0) return null;
                    return (
                      <p className="mt-1.5 flex flex-wrap items-center gap-2 text-sm">
                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/12 px-2 py-0.5 text-emerald-800 dark:text-emerald-200">
                          <Wallet className="size-3.5" /> رصيدنا عنده {formatMoney(bal, g.currency)}
                        </span>
                        {canPool && (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() =>
                              setUsePool({
                                supplier: g.supplierId,
                                name: g.name,
                                currency: g.currency,
                                rows: g.rows,
                              })
                            }
                          >
                            <HandCoins className="size-3.5" /> اخصم من الرصيد
                          </Button>
                        )}
                      </p>
                    );
                  })()}
                </div>
                <div className="text-end">
                  <p className="text-xs text-muted-foreground">المستحق</p>
                  <p className="text-xl font-bold tabular-nums">
                    {formatMoney(g.remaining, g.currency)}
                  </p>
                  {g.overdue > 0 && (
                    <p className="text-xs font-medium text-bad tabular-nums">
                      منه متأخر {formatMoney(g.overdue, g.currency)}
                    </p>
                  )}
                  {g.requested > 0 && (
                    <p className="text-xs text-muted-foreground tabular-nums">
                      في طلبات تحويل {formatMoney(g.requested, g.currency)}
                    </p>
                  )}
                  {(() => {
                    const br = batchRows(g.rows);
                    const free = br.filter((x) => !x.open && x.room > 0.005);
                    if (free.length === 0) return null;
                    return (
                      <Button
                        size="sm"
                        className="mt-2"
                        variant={g.overdue > 0 ? "default" : "outline"}
                        onClick={() =>
                          setBatch({
                            supplier: { id: g.supplierId, name: g.name },
                            currency: g.currency,
                            rows: br,
                          })
                        }
                      >
                        <Send className="size-3.5" />
                        طلب تحويل للمورد
                        {free.length > 1 ? ` (${free.length} حجوزات)` : ""}
                      </Button>
                    );
                  })()}
                </div>
              </header>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[760px] text-sm">
                  <thead className="text-xs text-muted-foreground">
                    <tr className="border-b">
                      <th className="px-4 py-2 text-start font-medium">الحجز</th>
                      <th className="px-3 py-2 text-start font-medium">الوصول</th>
                      <th className="px-3 py-2 text-start font-medium">يتأخر من</th>
                      <th className="px-3 py-2 text-end font-medium">التكلفة</th>
                      <th className="px-3 py-2 text-end font-medium">المدفوع</th>
                      <th className="px-3 py-2 text-end font-medium">المستحق</th>
                      <th className="px-4 py-2" />
                    </tr>
                  </thead>
                  <tbody>
                    {g.rows.map((r) => {
                      const b = dueBucket(r.due_date, today);
                      // the server's room for one more request on this booking (whole group)
                      const open_ = r.status === "ok" ? Number(r.request_room ?? 0) : 0;
                      // what the customer pays the hotel directly, as agreed (not ours to pay)
                      const toHotel = Number(
                        r.customer_pays_hotel ?? r.direct_collection_planned ?? 0,
                      );
                      return (
                        <tr key={r.reservation_id} className="border-b last:border-0">
                          <td className="px-4 py-2">
                            <button
                              type="button"
                              className="font-semibold text-primary hover:underline"
                              onClick={() => setOpen(r.reservation_id)}
                            >
                              {r.ref}
                            </button>
                            {r.periods > 1 && (
                              <span
                                className="ms-1.5 rounded-full bg-primary/10 px-2 py-0.5 text-[11px] font-medium text-primary"
                                title={r.refs.join(" · ")}
                              >
                                حجز مجمّع · {r.periods} فترات
                              </span>
                            )}
                            {r.periods > 1 && (
                              <p className="text-[11px] text-muted-foreground" dir="ltr">
                                {r.refs.join(" · ")}
                              </p>
                            )}
                            <p className="text-xs text-muted-foreground">
                              {r.title} ·{" "}
                              <CustomerLink reservation={r.reservation_id} name={r.customer_name} />
                              {r.is_demo && (
                                <span className="ms-1 rounded bg-muted px-1">تجريبي</span>
                              )}
                            </p>
                            <CustomerBriefLine
                              b={mergeBriefs(briefs.data, r.reservation_ids ?? [r.reservation_id])}
                            />
                          </td>
                          <td className="whitespace-nowrap px-3 py-2">{dateAr(r.start_date)}</td>
                          <td className="whitespace-nowrap px-3 py-2">
                            <span
                              className={cn(
                                "rounded-full px-2 py-0.5 text-xs font-medium",
                                BUCKET_TONE[b],
                              )}
                            >
                              {dueText(r.due_date, today)}
                            </span>
                            <p className="mt-0.5 text-xs text-muted-foreground">
                              {dateAr(r.due_date)} ·{" "}
                              {openOf(r.reservation_id)?.pay_by
                                ? "آخر ميعاد في طلب التحويل"
                                : "يوم الخدمة"}
                            </p>
                            <p className="flex items-center gap-1 text-[11px] text-muted-foreground">
                              ميعاد المورد {dateAr(r.sup_due)}
                              {r.due_fixed && <span title="ميعاد حددته الحسابات">· مخصوص</span>}
                              {canExecute && (
                                <button
                                  type="button"
                                  className="rounded p-0.5 hover:bg-muted"
                                  onClick={() => setFix({ ...r, due_date: r.sup_due })}
                                  aria-label={`تغيير ميعاد المورد لحجز ${r.ref}`}
                                >
                                  <CalendarClock className="size-3.5" />
                                </button>
                              )}
                            </p>
                          </td>
                          <td className="px-3 py-2 text-end tabular-nums">
                            {r.cost === null ? (
                              <span className="text-xs font-medium text-bad">
                                تكلفة {r.missing_cost_lines} خدمة ناقصة
                              </span>
                            ) : (
                              formatMoney(r.cost, r.currency)
                            )}
                            {schedules.data?.[r.reservation_id] && (
                              <Instalments s={schedules.data[r.reservation_id]!} today={today} />
                            )}
                          </td>
                          <td className="px-3 py-2 text-end tabular-nums text-muted-foreground">
                            {formatMoney(r.paid, r.currency)}
                            {r.direct_collected_confirmed > 0 && (
                              <p className="text-[11px]">
                                منه اتحصّل في الفندق{" "}
                                {formatMoney(r.direct_collected_confirmed, r.currency)}
                              </p>
                            )}
                          </td>
                          <td className="px-3 py-2 text-end font-semibold tabular-nums">
                            {r.status === "ok" ? formatMoney(r.remaining, r.currency) : "—"}
                            {toHotel > 0 && (
                              <p className="text-xs font-normal text-muted-foreground">
                                العميل يدفع لـ {r.hotel_name || r.title || "الفندق"} مباشرة{" "}
                                {formatMoney(toHotel, r.currency)} (مش علينا)
                              </p>
                            )}
                            {r.requested > 0 && (
                              <p className="text-xs font-normal text-muted-foreground">
                                مطلوب تحويل {formatMoney(r.requested, r.currency)}
                              </p>
                            )}
                            {r.status === "mixed_customers" && (
                              <p className="text-xs font-normal text-bad">
                                الحجز المجمّع فيه أكتر من عميل — راجع الحسابات
                              </p>
                            )}
                          </td>
                          <td className="px-4 py-2 text-end">
                            {canPool &&
                              open_ > 0.005 &&
                              Number(pools.data?.[r.supplier_id]?.[r.currency]?.balance ?? 0) >
                                0 && (
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  className="me-1"
                                  onClick={() => {
                                    const bal = Number(
                                      pools.data?.[r.supplier_id]?.[r.currency]?.balance ?? 0,
                                    );
                                    setUsePool({
                                      supplier: r.supplier_id,
                                      name: g.name,
                                      currency: r.currency,
                                      rows: g.rows,
                                      preset: {
                                        [r.reservation_id]: String(
                                          Math.round(Math.min(bal, open_) * 100) / 100,
                                        ),
                                      },
                                    });
                                  }}
                                >
                                  <HandCoins className="size-3.5" /> من الرصيد
                                </Button>
                              )}
                            {/* one open request per booking × supplier × currency (server rule) */}
                            {r.requested <= 0 && !openOf(r.reservation_id) && open_ > 0.005 ? (
                              <Button
                                size="sm"
                                variant={b === "overdue" || b === "today" ? "default" : "outline"}
                                onClick={() =>
                                  setBatch({
                                    supplier: { id: g.supplierId, name: g.name },
                                    currency: g.currency,
                                    rows: batchRows(g.rows),
                                    only: r.reservation_id,
                                    amount: nextAmount(schedules.data?.[r.reservation_id], open_),
                                  })
                                }
                              >
                                <Send className="size-3.5" />
                                اطلب تحويل
                              </Button>
                            ) : openOf(r.reservation_id) ? (
                              <span className="inline-block max-w-56 text-xs text-amber-800 dark:text-amber-200">
                                {(() => {
                                  const o = openOf(r.reservation_id)!;
                                  return openText(o, o.pay_by ? dateAr(o.pay_by) : "");
                                })()}
                              </span>
                            ) : (
                              <span className="text-xs text-muted-foreground">
                                {r.status !== "ok"
                                  ? "مش جاهز للطلب"
                                  : r.requested > 0
                                    ? "فيه طلب تحويل مفتوح"
                                    : "مفيش مستحق لطلب جديد"}
                              </span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </li>
          ))}
        </ul>
      )}
      {usePool && (
        <PoolApplyDialog
          party={{ id: usePool.supplier, name: usePool.name }}
          currency={usePool.currency}
          pool="balance"
          available={Number(pools.data?.[usePool.supplier]?.[usePool.currency]?.balance ?? 0)}
          rows={usePool.rows.map((x) => ({
            reservation_id: x.reservation_id,
            ref: x.ref,
            title: x.title ?? "",
            customer: x.customer_name ?? "",
            due_date: x.due_date,
            remaining: Math.max(Number(x.remaining) - Number(x.requested), 0),
            currency: x.currency,
          }))}
          {...(usePool.preset ? { preset: usePool.preset } : {})}
          onClose={() => setUsePool(null)}
        />
      )}
      {open && <BookingDialog id={open} onClose={() => setOpen(null)} />}
      {fix && <DueDialog p={fix} onClose={() => setFix(null)} />}
      {batch && (
        <SupplierBatchDialog
          supplier={batch.supplier}
          currency={batch.currency}
          rows={batch.rows}
          {...(batch.only ? { only: batch.only } : {})}
          amount={batch.amount ?? null}
          onClose={() => setBatch(null)}
        />
      )}
    </>
  );
}

function Summary({
  label,
  tone = "plain",
  children,
}: {
  label: string;
  tone?: "plain" | "dark" | "bad" | "lime";
  children: React.ReactNode;
}) {
  return (
    <div
      className={cn(
        "rounded-2xl border p-4",
        tone === "dark" && "border-primary bg-primary-solid text-primary-foreground",
        tone === "bad" && "border-bad/30 bg-bad/5",
        tone === "lime" && "border-lime/70 bg-lime/25",
        tone === "plain" && "bg-card",
      )}
    >
      <p
        className={cn(
          "flex items-center gap-1 text-sm",
          tone === "dark" ? "text-primary-foreground/80" : "text-muted-foreground",
        )}
      >
        {tone === "bad" && <AlertTriangle className="size-3.5 text-bad" />}
        {label}
      </p>
      <div className="mt-1 text-xl font-bold">{children}</div>
    </div>
  );
}

function DueDialog({ p, onClose }: { p: Payable; onClose: () => void }) {
  const qc = useQueryClient();
  const [date, setDate] = useState(p.due_date);
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const save = useMutation({
    mutationFn: (clear: boolean) =>
      setSupplierDue(p.reservation_id, clear ? null : date, reason.trim()),
    onSuccess: () => {
      toast.success("اتحفظ ميعاد الدفع");
      void qc.invalidateQueries({ queryKey: fdKeys.all });
      onClose();
    },
    onError: (e) => setError(e instanceof Error ? e.message : "تعذر الحفظ"),
  });
  return (
    <Dialog open onOpenChange={(o) => !o && !save.isPending && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogTitle>ميعاد الدفع — {p.ref}</DialogTitle>
        <DialogDescription>
          {p.supplier_name}: الميعاد العادي قبل الوصول بـ {p.terms_days} يوم. حدد ميعاد مخصوص للحجز
          ده لو الفندق طلب غير كده.
        </DialogDescription>
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            setError("");
            save.mutate(false);
          }}
        >
          <TextField
            label="آخر ميعاد للدفع"
            type="date"
            dir="ltr"
            value={date}
            onChange={(e) => setDate(e.target.value)}
            required
          />
          <TextField
            label="السبب (اختياري)"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            maxLength={300}
          />
          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={save.isPending || !date}>
              حفظ الميعاد
            </Button>
            {p.due_fixed && (
              <Button
                type="button"
                variant="outline"
                disabled={save.isPending}
                onClick={() => save.mutate(true)}
              >
                رجّع الميعاد العادي
              </Button>
            )}
            <Button type="button" variant="ghost" onClick={onClose}>
              إلغاء
            </Button>
          </div>
          <FormError message={error} />
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** What to ask for now: the next instalment (never more than what is still open). */
function nextAmount(s: SupSchedule | undefined, open: number): number | null {
  const n = s?.next?.remaining;
  if (!n || n <= 0) return null;
  return Math.round(Math.min(n, open) * 100) / 100;
}

/** The booking's instalments under its cost: «30% عند الإرسال 420 ✓ · الباقي قبل الوصول بـ7 أيام 980». */
function Instalments({ s, today }: { s: SupSchedule; today: string }) {
  if (s.default || s.items.length < 1) return null;
  return (
    <ul className="mt-1 min-w-64 space-y-0.5 text-start text-[11px] font-normal">
      {s.items.map((it, i) => {
        const done = it.remaining <= 0.005;
        const late = !done && it.due_date !== null && it.due_date < today;
        return (
          <li
            key={i}
            className={cn(
              "flex flex-wrap justify-between gap-x-2",
              done ? "text-good" : late ? "text-bad" : "text-muted-foreground",
            )}
          >
            <span>
              {done ? "✓ " : ""}
              {ruleText(it, s.currency)}
              {it.due_date ? ` (${dateAr(it.due_date)})` : " (لسه)"}
            </span>
            <span className="tabular-nums">{formatMoney(it.amount, s.currency)}</span>
          </li>
        );
      })}
      {s.at_hotel > 0 && (
        <li className="text-muted-foreground">
          + {formatMoney(s.at_hotel, s.currency)} بيدفعها العميل في الفندق
        </li>
      )}
    </ul>
  );
}
