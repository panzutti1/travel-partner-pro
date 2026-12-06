import { CustomerLink } from "@/features/customers/CustomerLink";
import { bookingCount } from "@/features/bookings/number";
import { useMemo, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { ArrowDownUp, Download, Search } from "lucide-react";
import { cn } from "@/lib/utils";
import { useAuth } from "@/lib/auth";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { ErrorBox, Loading, PageHeader } from "@/components/app/ui";
import { NoAccess } from "@/features/master-data/components";
import { dateAr } from "@/features/operations/model";
import { todayCairo } from "@/features/finance/model";
import { profitQuery } from "@/features/ledger/api";
import { Amount, PeriodBar } from "@/features/ledger/components";
import {
  KIND_LABEL,
  downloadText,
  groupProfit,
  marginOf,
  monthStart,
  profitOf,
  profitTotals,
  readLedgerSearch,
  toCsv,
  type ProfitGroupBy,
  type ProfitRow,
} from "@/features/ledger/model";
import { fmt } from "@/features/ledger/model";

// «ربحية الحجوزات»: sell − cost per booking (by its first service date), and grouped by customer,
// employee, service or month. Future trips show too, so it is a forecast as well as a result.
export const Route = createFileRoute("/_authenticated/booking-profit")({
  validateSearch: readLedgerSearch,
  head: () => ({
    meta: [
      { title: "ربحية الحجوزات — Valley X" },
      { name: "description", content: "ربح كل حجز وكل عميل وكل موظف." },
    ],
  }),
  component: ProfitPage,
});

type View = "bookings" | ProfitGroupBy;
const VIEWS: Record<View, string> = {
  bookings: "الحجوزات",
  customer: "حسب العميل",
  employee: "حسب الموظف",
  kind: "حسب الخدمة",
  month: "حسب الشهر",
};
type Sort = "date" | "profit" | "margin";

function ProfitPage() {
  const { allows } = useAuth();
  const can = allows("finance.view");
  const s = Route.useSearch();
  const navigate = Route.useNavigate();
  const today = todayCairo();
  const from = s.from ?? monthStart(today, 2);
  const to = s.to ?? monthEnd3(today);
  // profit per booking is in the booking's own currency; «ALL» falls back to pounds
  const cur = s.cur && s.cur !== "ALL" ? s.cur : "EGP";
  const [view, setView] = useState<View>("bookings");
  const [sort, setSort] = useState<Sort>("date");
  const [search, setSearch] = useState("");
  const [onlyIssues, setOnlyIssues] = useState(false);
  const data = useQuery({ ...profitQuery(from, to), enabled: can });

  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    let r = (data.data ?? []).filter((x) => x.currency === cur);
    if (q)
      r = r.filter((x) =>
        [x.ref, x.customer_name, x.created_by_name].some((v) =>
          (v ?? "").toLowerCase().includes(q),
        ),
      );
    if (onlyIssues) r = r.filter((x) => profitOf(x) < 0 || x.missing_cost > 0);
    const by: Record<Sort, (a: ProfitRow, b: ProfitRow) => number> = {
      date: (a, b) => (b.start_date ?? "").localeCompare(a.start_date ?? ""),
      profit: (a, b) => profitOf(b) - profitOf(a),
      margin: (a, b) => (marginOf(b) ?? -1e9) - (marginOf(a) ?? -1e9),
    };
    return [...r].sort(by[sort]);
  }, [data.data, cur, search, onlyIssues, sort]);
  const totals = profitTotals(rows);
  const groups = useMemo(() => (view === "bookings" ? [] : groupProfit(rows, view)), [rows, view]);
  if (!can) return <NoAccess what="ربحية الحجوزات" />;
  const losses = rows.filter((r) => profitOf(r) < 0).length;
  const missing = rows.filter((r) => r.missing_cost > 0).length;

  const exportCsv = () =>
    downloadText(
      view === "bookings"
        ? toCsv(
            [
              "رقم الحجز",
              "العميل",
              "الخدمات",
              "من",
              "إلى",
              "الموظف",
              "الحالة",
              "البيع",
              "التكلفة",
              "الربح",
              "الهامش %",
              "المحصّل",
              "المدفوع للموردين",
            ],
            rows.map((r) => [
              r.ref,
              r.customer_name ?? "",
              r.kinds.map((k) => KIND_LABEL[k] ?? k).join(" + "),
              r.start_date ?? "",
              r.end_date ?? "",
              r.created_by_name ?? "",
              r.status,
              r.sell,
              r.cost,
              profitOf(r),
              marginOf(r) ?? "",
              r.paid,
              r.supplier_paid,
            ]),
          )
        : toCsv(
            [VIEWS[view], "عدد الحجوزات", "البيع", "التكلفة", "الربح", "الهامش %"],
            groups.map((g) => [g.label, g.count, g.sell, g.cost, g.profit, g.margin ?? ""]),
          ),
      `ربحية الحجوزات ${from} - ${to}.csv`,
    );

  return (
    <>
      <PageHeader
        title="ربحية الحجوزات"
        description="البيع ناقص التكلفة لكل حجز حسب تاريخ أول خدمة فيه — بما فيها الرحلات الجاية. الحجز اللي اتلغى بيظهر برسوم الإلغاء بس."
        actions={
          <Button variant="outline" onClick={exportCsv} disabled={!rows.length}>
            <Download className="size-4" /> Excel
          </Button>
        }
      />
      <PeriodBar
        from={from}
        to={to}
        currency={cur}
        onChange={(p) =>
          void navigate({
            search: (o) => ({
              ...o,
              ...(p.from !== undefined ? { from: p.from } : {}),
              ...(p.to !== undefined ? { to: p.to } : {}),
              ...(p.currency ? { cur: p.currency } : {}),
            }),
          })
        }
      />
      <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <Kpi label="الحجوزات" text={String(bookingCount(rows.map((r) => r.ref)))} />
        <Kpi label="البيع" text={fmt(totals.sell, "0.00")} />
        <Kpi label="التكلفة" text={fmt(totals.cost, "0.00")} />
        <Kpi label="الربح" text={fmt(totals.profit, "0.00")} strong bad={totals.profit < 0} />
        <Kpi label="الهامش" text={totals.margin === null ? "—" : `${totals.margin}%`} />
      </div>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <nav
          className="flex gap-1 overflow-x-auto rounded-xl border bg-card p-1"
          aria-label="طريقة العرض"
        >
          {(Object.keys(VIEWS) as View[]).map((v) => (
            <button
              key={v}
              type="button"
              onClick={() => setView(v)}
              className={cn(
                "shrink-0 rounded-lg px-3 py-1.5 text-sm transition-colors",
                view === v
                  ? "bg-primary-solid text-primary-foreground"
                  : "text-muted-foreground hover:bg-muted",
              )}
            >
              {VIEWS[v]}
            </button>
          ))}
        </nav>
        <label className="relative min-w-48 flex-1">
          <span className="sr-only">بحث</span>
          <Search className="pointer-events-none absolute end-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="رقم الحجز، العميل أو الموظف"
            className="h-10 pe-9"
            aria-label="بحث"
          />
        </label>
        <label
          className={cn(
            "flex h-10 items-center gap-2 rounded-xl border px-3 text-sm",
            onlyIssues && "border-bad/40 bg-bad/5",
          )}
        >
          <input
            type="checkbox"
            checked={onlyIssues}
            onChange={(e) => setOnlyIssues(e.target.checked)}
          />
          خسارة أو تكلفة ناقصة
          {losses + missing > 0 && (
            <span className="rounded-full bg-bad/15 px-1.5 text-xs text-bad">
              {losses + missing}
            </span>
          )}
        </label>
        {view === "bookings" && (
          <Button
            variant="outline"
            size="sm"
            className="h-10"
            onClick={() =>
              setSort((x) => (x === "date" ? "profit" : x === "profit" ? "margin" : "date"))
            }
          >
            <ArrowDownUp className="size-4" />
            {sort === "date" ? "الأحدث" : sort === "profit" ? "الأعلى ربح" : "الأعلى هامش"}
          </Button>
        )}
      </div>
      {data.error ? (
        <ErrorBox error={data.error} />
      ) : !data.data ? (
        <Loading label="جارٍ حساب الربحية" />
      ) : rows.length === 0 ? (
        <p className="rounded-xl border border-dashed py-14 text-center text-muted-foreground">
          مفيش حجوزات في الفترة دي.
        </p>
      ) : view === "bookings" ? (
        <div className="vx-card overflow-x-auto">
          <table className="w-full min-w-[920px] text-sm">
            <thead className="bg-muted/50 text-xs text-muted-foreground">
              <tr>
                <th className="px-3 py-2 text-start font-medium">الحجز</th>
                <th className="px-3 py-2 text-start font-medium">العميل</th>
                <th className="px-3 py-2 text-start font-medium">الخدمات</th>
                <th className="px-3 py-2 text-start font-medium">التاريخ</th>
                <th className="px-3 py-2 text-start font-medium">الموظف</th>
                <th className="px-3 py-2 text-end font-medium">البيع</th>
                <th className="px-3 py-2 text-end font-medium">التكلفة</th>
                <th className="px-3 py-2 text-end font-medium">الربح</th>
                <th className="px-3 py-2 text-end font-medium">الهامش</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const p = profitOf(r);
                const m = marginOf(r);
                return (
                  <tr
                    key={r.reservation_id + r.currency}
                    className={cn("border-t", p < 0 && "bg-bad/5")}
                  >
                    <td className="whitespace-nowrap px-3 py-1.5">
                      <Link
                        to="/booking-stages"
                        search={{ open: r.reservation_id } as never}
                        className="font-medium hover:text-primary hover:underline"
                        dir="ltr"
                      >
                        {r.ref}
                      </Link>
                      {r.status === "cancelled" && (
                        <span className="ms-1.5 text-xs text-bad">ملغي</span>
                      )}
                    </td>
                    <td className="max-w-[12rem] truncate px-3 py-1.5">
                      {r.customer_name ? (
                        <CustomerLink id={r.customer_id} name={r.customer_name} />
                      ) : (
                        "—"
                      )}
                    </td>
                    <td className="px-3 py-1.5 text-xs">
                      {r.kinds.map((k) => KIND_LABEL[k] ?? k).join(" + ") || "—"}
                    </td>
                    <td className="whitespace-nowrap px-3 py-1.5 text-xs">
                      {dateAr(r.start_date)}
                      {r.start_date && r.start_date > today && (
                        <span className="ms-1 rounded bg-sky-500/12 px-1 text-sky-800 dark:text-sky-300">
                          جاي
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-1.5 text-xs">{r.created_by_name ?? "—"}</td>
                    <td className="px-3 py-1.5 text-end">
                      <Amount v={r.sell} />
                    </td>
                    <td className="px-3 py-1.5 text-end">
                      <Amount v={r.cost} />
                      {r.missing_cost > 0 && (
                        <span className="block text-xs text-bad">تكلفة ناقصة</span>
                      )}
                    </td>
                    <td className="px-3 py-1.5 text-end font-semibold">
                      <Amount v={p} zero="0.00" />
                    </td>
                    <td
                      className={cn(
                        "px-3 py-1.5 text-end text-xs",
                        m !== null && m < 10 && "text-bad",
                      )}
                    >
                      <span dir="ltr">{m === null || r.missing_cost > 0 ? "—" : `${m}%`}</span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              <TotalsRow
                label={`${bookingCount(rows.map((r) => r.ref))} حجز · ${cur}`}
                t={totals}
                span={5}
              />
            </tfoot>
          </table>
        </div>
      ) : (
        <div className="vx-card overflow-x-auto">
          <table className="w-full min-w-[640px] text-sm">
            <thead className="bg-muted/50 text-xs text-muted-foreground">
              <tr>
                <th className="px-3 py-2 text-start font-medium">
                  {VIEWS[view].replace("حسب ", "")}
                </th>
                <th className="px-3 py-2 text-end font-medium">الحجوزات</th>
                <th className="px-3 py-2 text-end font-medium">البيع</th>
                <th className="px-3 py-2 text-end font-medium">التكلفة</th>
                <th className="px-3 py-2 text-end font-medium">الربح</th>
                <th className="px-3 py-2 text-end font-medium">الهامش</th>
              </tr>
            </thead>
            <tbody>
              {groups.map((g) => (
                <tr key={g.key} className="border-t">
                  <td className="px-3 py-1.5">
                    <div className="flex items-center gap-2">
                      <span className="min-w-0 truncate">
                        {view === "customer" && g.key !== "-" ? (
                          <CustomerLink id={g.key} name={g.label} />
                        ) : (
                          g.label
                        )}
                      </span>
                      <span
                        className="h-1.5 rounded-full bg-primary/50"
                        style={{
                          width: `${Math.max(2, Math.min(100, (Math.abs(g.profit) / Math.max(1, ...groups.map((x) => Math.abs(x.profit)))) * 100)) * 0.8}px`,
                        }}
                        aria-hidden
                      />
                    </div>
                  </td>
                  <td className="px-3 py-1.5 text-end tabular-nums">{g.count}</td>
                  <td className="px-3 py-1.5 text-end">
                    <Amount v={g.sell} />
                  </td>
                  <td className="px-3 py-1.5 text-end">
                    <Amount v={g.cost} />
                  </td>
                  <td className="px-3 py-1.5 text-end font-semibold">
                    <Amount v={g.profit} zero="0.00" />
                  </td>
                  <td className="px-3 py-1.5 text-end text-xs">
                    <span dir="ltr">{g.margin === null ? "—" : `${g.margin}%`}</span>
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <TotalsRow
                label={`${bookingCount(rows.map((r) => r.ref))} حجز · ${cur}`}
                t={totals}
                span={2}
              />
            </tfoot>
          </table>
        </div>
      )}
    </>
  );
}

/** Default end: the end of the month after next, so near future trips show. */
function monthEnd3(today: string): string {
  const y = Number(today.slice(0, 4));
  const m = Number(today.slice(5, 7)) + 2;
  const d = new Date(Date.UTC(y, m, 0));
  return d.toISOString().slice(0, 10);
}

function TotalsRow({
  label,
  t,
  span,
}: {
  label: string;
  t: { sell: number; cost: number; profit: number; margin: number | null };
  span: number;
}) {
  return (
    <tr className="border-t bg-muted/40 font-semibold">
      <td className="px-3 py-2" colSpan={span}>
        {label}
      </td>
      <td className="px-3 py-2 text-end">
        <Amount v={t.sell} />
      </td>
      <td className="px-3 py-2 text-end">
        <Amount v={t.cost} />
      </td>
      <td className="px-3 py-2 text-end">
        <Amount v={t.profit} zero="0.00" />
      </td>
      <td className="px-3 py-2 text-end text-xs">
        <span dir="ltr">{t.margin === null ? "—" : `${t.margin}%`}</span>
      </td>
    </tr>
  );
}

function Kpi({
  label,
  text,
  strong,
  bad,
}: {
  label: string;
  text: string;
  strong?: boolean;
  bad?: boolean;
}) {
  return (
    <div className={cn("vx-card p-4", strong && "border-primary/40 bg-lime/15")}>
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className={cn("mt-1 text-xl font-semibold tabular-nums", bad && "text-bad")} dir="ltr">
        {text}
      </div>
    </div>
  );
}
