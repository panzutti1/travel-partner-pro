// «أداء الموظفين» — Strategy Command Center (owner 2026-11-29, on screen): per employee sales, bookings, profit and
// margin, confirmed collections and what his customers still owe on his bookings, new customers and services, and his
// targets in the approved plan; the general managers apart («الإدارة», outside the comparison — KPI-18); credited to
// who sold, else who made the booking; a side panel per employee; GM only. Figures follow «القيادة التنفيذية»
// (public.strategy_staff): Σ employees' booking profit + the additions on the accounts = the executive realized profit.
import { useMemo, useRef, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import {
  ArrowDown,
  ArrowUp,
  CalendarDays,
  ChevronDown,
  Crown,
  ExternalLink,
  Target,
  UserRound,
  Users,
} from "lucide-react";
import {
  Bar,
  CartesianGrid,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { useStackLabels } from "@/lib/stack-table";
import { cn } from "@/lib/utils";
import { staffDetailQuery, staffQuery } from "./api";
import { EXEC_CSS } from "./ExecutivePage";
import { Delta, Fact, Kpi, dayText, money } from "./CustomersPage";
import { change, margin } from "./customers";
import { METRIC, fmtTarget, pctTone, type PlanMetric } from "./plan";
import {
  shareOf,
  sortStaff,
  splitStaff,
  staffTotals,
  targetScore,
  type StaffData,
  type StaffRow,
  type StaffSortKey,
  type StaffTarget,
} from "./staff";
import {
  SEGMENT_LABEL,
  asOfDate,
  cairoToday,
  fmtCompact,
  fmtMoney,
  periodRange,
  serviceLabel,
  type Period,
  type PeriodKind,
} from "./model";
import type { Segment } from "./api";

const TONE: Record<string, string> = {
  good: "vxe-good",
  warn: "vxe-warn",
  bad: "vxe-bad",
  none: "",
};

export function StaffPage() {
  const today = cairoToday();
  const [kind, setKind] = useState<PeriodKind>("month");
  const [custom, setCustom] = useState({ from: today.slice(0, 8) + "01", to: today });
  const [open, setOpen] = useState<string | null>(null);

  const period: Period =
    kind === "custom"
      ? { kind, from: custom.from, to: custom.to < custom.from ? custom.from : custom.to }
      : periodRange(kind, today);
  const asOf = asOfDate(period, today);
  const validDates =
    /^\d{4}-\d{2}-\d{2}$/.test(period.from) && /^\d{4}-\d{2}-\d{2}$/.test(period.to);
  const q = useQuery(staffQuery(period.from, period.to, validDates));
  const openRow = q.data?.staff.find((s) => s.id === open) ?? null;

  return (
    <div className="vxe" dir="rtl">
      <style>{EXEC_CSS}</style>
      <header className="space-y-1">
        <div className="flex items-center gap-2 text-sm font-semibold text-[var(--e-accent)]">
          <Crown className="size-4" aria-hidden /> مركز القيادة الاستراتيجية
        </div>
        <h1 className="vxe-h1">أداء الموظفين</h1>
        <p className="text-sm text-[var(--e-tx2)]">
          كل موظف باع قد إيه وكسّب قد إيه وحصّل قد إيه، وماشي إزاي في أهدافه. المبيعة للي باع، ولو
          مش مكتوب فللي عمل الحجز. نفس أرقام «القيادة التنفيذية».
        </p>
      </header>

      <div className="vxe-card sticky top-14 z-10 flex flex-wrap items-end gap-3 shadow-sm">
        <label className="grid gap-1 text-xs font-semibold text-[var(--e-tx2)]">
          الفترة
          <span className="relative">
            <select
              className="vxe-field appearance-none pe-8"
              value={kind}
              onChange={(e) => setKind(e.target.value as PeriodKind)}
            >
              <option value="month">الشهر الحالي</option>
              <option value="quarter">الربع الحالي</option>
              <option value="year">السنة الحالية</option>
              <option value="custom">فترة مخصصة / موسم</option>
            </select>
            <ChevronDown
              className="pointer-events-none absolute end-2 top-3.5 size-4"
              aria-hidden
            />
          </span>
        </label>
        {kind === "custom" ? (
          <>
            <label className="grid gap-1 text-xs font-semibold text-[var(--e-tx2)]">
              من
              <input
                type="date"
                className="vxe-field vxe-num"
                value={custom.from}
                onChange={(e) => setCustom({ ...custom, from: e.target.value })}
              />
            </label>
            <label className="grid gap-1 text-xs font-semibold text-[var(--e-tx2)]">
              إلى
              <input
                type="date"
                className="vxe-field vxe-num"
                value={custom.to}
                onChange={(e) => setCustom({ ...custom, to: e.target.value })}
              />
            </label>
          </>
        ) : null}
        <div className="grid gap-1 text-xs font-semibold text-[var(--e-tx2)]">
          حتى تاريخ
          <span className="vxe-field vxe-num inline-flex items-center gap-2">
            <CalendarDays className="size-4" aria-hidden />
            {asOf}
          </span>
        </div>
        {q.data ? (
          <>
            <div className="grid gap-1 text-xs font-semibold text-[var(--e-tx2)]">
              مقارنة بـ
              <span className="vxe-field inline-flex items-center">
                <bdi className="vxe-num">
                  {dayText(q.data.previous.from)} – {dayText(q.data.previous.to)}
                </bdi>
              </span>
            </div>
            <div className="grid gap-1 text-xs font-semibold text-[var(--e-tx2)]">
              الأهداف من
              <span className="vxe-field inline-flex items-center">
                {q.data.plan
                  ? `${q.data.plan.name} — نسخة ${q.data.plan.version}`
                  : "مفيش خطة معتمدة"}
              </span>
            </div>
          </>
        ) : null}
      </div>

      {!validDates ? (
        <div className="vxe-card text-[var(--e-muted)]">اختار تاريخ البداية والنهاية.</div>
      ) : q.error ? (
        <div className="vxe-card vxe-bad">{(q.error as Error).message}</div>
      ) : !q.data ? (
        <div className="vxe-card text-[var(--e-muted)]">بيحمّل الموظفين…</div>
      ) : (
        <Body d={q.data} onOpen={setOpen} />
      )}

      <StaffPanel id={open} row={openRow} period={period} onClose={() => setOpen(null)} />
    </div>
  );
}

function Body({ d, onOpen }: { d: StaffData; onOpen: (id: string) => void }) {
  const t = useMemo(() => staffTotals(d), [d]);
  const parts = useMemo(() => splitStaff(d.staff), [d]);
  const thin = d.data_since != null && d.data_since > d.previous.from;
  return (
    <>
      {thin ? (
        <div className="vxe-card vxe-sub text-sm text-[var(--e-tx2)]">
          البيانات في النظام بادئة من <bdi className="vxe-num">{dayText(d.data_since)}</bdi>،
          فالمقارنة بالفترة اللي فاتت لسه مش كاملة.
        </div>
      ) : null}
      {d.fx_missing?.length ? (
        <div className="vxe-card vxe-warn text-sm">
          فيه بيانات ناقصة: مبالغ بعملة مالهاش سعر صرف تلقائي في يومها (
          {d.fx_missing.map((f) => `${f.currency} ${dayText(f.day)}`).join("، ")}) — مش محسوبة لحد
          ما السعر يتسجل.
        </div>
      ) : null}

      <section className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <Kpi
          icon={<Users className="size-4" aria-hidden />}
          label="موظفين مبيعات باعوا"
          value={String(t.sellers)}
        />
        <Kpi
          label="المبيعات"
          value={money(t.sales)}
          sub={<Delta now={t.sales} prev={t.sales_prev} />}
        />
        <Kpi
          label="مجمل الربح المحقق"
          value={money(t.profit)}
          sub={<Delta now={t.profit} prev={t.profit_prev} />}
        />
        <Kpi label="هامش الربح" value={t.margin == null ? "—" : `${t.margin}%`} />
        <Kpi label="التحصيل المؤكد" value={money(t.collections)} />
        <Kpi label="عملاء جدد" value={String(t.new_customers)} />
      </section>
      {d.additions ? (
        <p className="text-xs text-[var(--e-muted)]">
          الربح فيه إضافات على حسابات العملاء والموردين {money(d.additions)} — مش محسوبة لأي موظف.
        </p>
      ) : null}

      <StaffTable
        title="موظفين المبيعات"
        icon={<Users className="size-5 text-[var(--e-accent)]" aria-hidden />}
        rows={parts.staff}
        all={d.staff}
        onOpen={onOpen}
        empty="مفيش موظف مبيعات باع في الفترة دي."
      />
      {parts.management.length ? (
        <StaffTable
          title="الإدارة"
          note="مبيعات المديرين العامين لوحدها — برّه مقارنة موظفين المبيعات."
          icon={<Crown className="size-5 text-[var(--e-accent)]" aria-hidden />}
          rows={parts.management}
          all={d.staff}
          onOpen={onOpen}
          empty=""
        />
      ) : null}
    </>
  );
}

const COLS: [StaffSortKey, string][] = [
  ["sales", "المبيعات"],
  ["change", "عن قبلها"],
  ["bookings", "الحجوزات"],
  ["profit", "الربح"],
  ["margin", "الهامش"],
  ["collections", "التحصيل"],
  ["owed", "على عملائه"],
  ["new_customers", "عملاء جدد"],
  ["target", "الأهداف"],
];

function StaffTable({
  title,
  note,
  icon,
  rows,
  all,
  onOpen,
  empty,
}: {
  title: string;
  note?: string;
  icon: ReactNode;
  rows: StaffRow[];
  all: StaffRow[];
  onOpen: (id: string) => void;
  empty: string;
}) {
  const [key, setKey] = useState<StaffSortKey>("sales");
  const [dir, setDir] = useState<"desc" | "asc">("desc");
  const sorted = useMemo(() => sortStaff(rows, key, dir), [rows, key, dir]);
  const ref = useRef<HTMLDivElement>(null);
  useStackLabels(ref);
  const sortBy = (k: StaffSortKey) => {
    if (k === key) setDir(dir === "desc" ? "asc" : "desc");
    else {
      setKey(k);
      setDir("desc");
    }
  };
  return (
    <div className="vxe-card space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="space-y-1">
          <h2 className="vxe-h2 flex items-center gap-2">
            {icon} {title}
          </h2>
          {note ? <p className="text-xs text-[var(--e-muted)]">{note}</p> : null}
        </div>
        <label className="grid gap-1 text-xs font-semibold text-[var(--e-tx2)] md:hidden">
          رتّب بـ
          <select
            className="vxe-field"
            value={`${key}:${dir}`}
            onChange={(e) => {
              const [k, dd] = e.target.value.split(":");
              setKey(k as StaffSortKey);
              setDir(dd === "asc" ? "asc" : "desc");
            }}
          >
            {COLS.flatMap(([k, l]) => [
              <option key={`${k}:desc`} value={`${k}:desc`}>
                {l} (الأكبر الأول)
              </option>,
              <option key={`${k}:asc`} value={`${k}:asc`}>
                {l} (الأصغر الأول)
              </option>,
            ])}
          </select>
        </label>
      </div>
      {sorted.length ? (
        <div className="vx-stack overflow-x-auto" ref={ref}>
          <table className="w-full text-sm">
            <thead className="text-xs text-[var(--e-tx2)]">
              <tr className="border-b border-[var(--e-line)]">
                <th className="p-2 text-start">#</th>
                <th className="p-2 text-start">الموظف</th>
                {COLS.map(([k, l]) => (
                  <th
                    key={k}
                    className="p-2 text-start"
                    aria-sort={key === k ? (dir === "desc" ? "descending" : "ascending") : "none"}
                  >
                    <button
                      type="button"
                      className={cn(
                        "inline-flex items-center gap-1",
                        key === k && "text-[var(--e-accent)]",
                      )}
                      onClick={() => sortBy(k)}
                    >
                      {l}
                      {key === k ? (
                        dir === "desc" ? (
                          <ArrowDown className="size-3" aria-hidden />
                        ) : (
                          <ArrowUp className="size-3" aria-hidden />
                        )
                      ) : null}
                    </button>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {sorted.map((r, i) => {
                const c = change(r.sales, r.sales_prev);
                const m = margin(r.profit, r.revenue);
                const sc = targetScore(r.targets);
                const share = shareOf(r, all);
                return (
                  <tr
                    key={r.id ?? `x${i}`}
                    className="cursor-pointer border-b border-[var(--e-line)] last:border-0 hover:bg-[var(--e-sub)]"
                    onClick={() => r.id && onOpen(r.id)}
                  >
                    <td className="vxe-num p-2 text-[var(--e-muted)]">{i + 1}</td>
                    <td className="p-2">
                      <div className="font-semibold">
                        {r.name}
                        {!r.active ? <span className="vxe-chip ms-2 text-xs">مش شغال</span> : null}
                      </div>
                      <div className="text-xs text-[var(--e-muted)]">
                        {r.job_title ? `${r.job_title} · ` : ""}
                        {share == null ? "" : `${share}% من المبيعات`}
                      </div>
                    </td>
                    <td className="vxe-num p-2">{money(r.sales)}</td>
                    <td
                      className={cn(
                        "vxe-num p-2",
                        c != null && (c >= 0 ? "text-[var(--e-good)]" : "text-[var(--e-bad)]"),
                      )}
                    >
                      {c == null ? "—" : `${c > 0 ? "+" : ""}${c}%`}
                    </td>
                    <td className="vxe-num p-2">{r.bookings}</td>
                    <td className="vxe-num p-2">
                      {money(r.profit)}
                      {r.missing_cost ? (
                        <div className="text-xs text-[var(--e-warn)]">
                          {r.missing_cost} خدمة من غير تكلفة
                        </div>
                      ) : null}
                    </td>
                    <td className="vxe-num p-2">{m == null ? "—" : `${m}%`}</td>
                    <td className="vxe-num p-2">{money(r.collections)}</td>
                    <td className={cn("vxe-num p-2", r.late_bookings > 0 && "text-[var(--e-bad)]")}>
                      {money(r.owed)}
                      {r.late_bookings ? (
                        <div className="text-xs">{r.late_bookings} حجز فات ميعاده</div>
                      ) : null}
                    </td>
                    <td className="vxe-num p-2">{r.new_customers}</td>
                    <td className="p-2">
                      {sc == null ? (
                        <span className="text-[var(--e-muted)]">—</span>
                      ) : (
                        <span className={cn("vxe-chip vxe-num", TONE[pctTone(sc)])}>{sc}%</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="text-sm text-[var(--e-muted)]">{empty}</p>
      )}
    </div>
  );
}

function TargetsList({ t }: { t: StaffTarget[] }) {
  if (!t.length)
    return (
      <p className="text-sm text-[var(--e-muted)]">
        مفيش أهداف ليه في الخطة المعتمدة — اتوزّع عليه من «الأهداف والتوزيع».
      </p>
    );
  return (
    <ul className="space-y-2">
      {t.map((x, i) => {
        const metric = x.metric as PlanMetric;
        const label = x.title || METRIC[metric]?.label || x.metric;
        const pct = x.state === "measured" ? x.pct : null;
        return (
          <li key={`${x.metric}-${i}`} className="space-y-1">
            <div className="flex items-center justify-between gap-2 text-sm">
              <span className="font-semibold">{label}</span>
              <span className="vxe-num text-[var(--e-tx2)]">
                {METRIC[metric] ? fmtTarget(x.actual, metric) : x.actual} من{" "}
                {METRIC[metric] ? fmtTarget(x.target_cum, metric) : x.target_cum}
                {pct == null ? " · قياس غير كافٍ" : ` · ${pct}%`}
              </span>
            </div>
            <div className="h-2 overflow-hidden rounded-full bg-[var(--e-sub)]">
              <div
                className={cn(
                  "h-full rounded-full",
                  pctTone(pct ?? undefined) === "good"
                    ? "bg-[var(--e-good)]"
                    : pctTone(pct ?? undefined) === "warn"
                      ? "bg-[var(--e-warn)]"
                      : "bg-[var(--e-bad)]",
                )}
                style={{ width: `${Math.min(100, Math.max(0, pct ?? 0))}%` }}
              />
            </div>
          </li>
        );
      })}
    </ul>
  );
}

function StaffPanel({
  id,
  row,
  period,
  onClose,
}: {
  id: string | null;
  row: StaffRow | null;
  period: Period;
  onClose: () => void;
}) {
  const q = useQuery(staffDetailQuery(id, period.from, period.to));
  const d = q.data;
  const m = row ? margin(row.profit, row.revenue) : null;
  return (
    <Sheet open={!!id} onOpenChange={(o) => !o && onClose()}>
      <SheetContent
        side="left"
        className="vxe-drawer w-full max-w-none overflow-y-auto p-0 sm:w-[560px] sm:max-w-[560px]"
      >
        <div className="space-y-5 p-5" dir="rtl">
          <div className="space-y-1 pe-8">
            <SheetTitle className="flex items-center gap-2 text-xl font-bold">
              <UserRound className="size-5 text-[var(--e-accent)]" aria-hidden />
              {row?.name ?? d?.name ?? "…"}
            </SheetTitle>
            <SheetDescription className="text-sm text-[var(--e-tx2)]">
              {row?.management
                ? "مدير عام — برّه مقارنة موظفين المبيعات"
                : row?.job_title || "موظف"}
            </SheetDescription>
            <Link
              to="/staff-report"
              search={(id ? { id } : {}) as never}
              className="inline-flex items-center gap-1 text-sm font-semibold text-[var(--e-accent)] hover:underline"
            >
              افتح تقرير الموظف <ExternalLink className="size-3.5" aria-hidden />
            </Link>
          </div>

          {row ? (
            <div className="grid grid-cols-2 gap-2">
              <Fact label="المبيعات في الفترة" value={money(row.sales)} />
              <Fact label="مبيعات الفترة اللي قبلها" value={money(row.sales_prev)} />
              <Fact label="مجمل ربح حجوزاته" value={money(row.profit)} />
              <Fact label="الهامش" value={m == null ? "—" : `${m}%`} />
              <Fact label="التحصيل المؤكد" value={money(row.collections)} />
              <Fact label="على عملائه دلوقتي" value={money(row.owed)} />
            </div>
          ) : null}

          {q.error ? <p className="vxe-bad text-sm">{(q.error as Error).message}</p> : null}
          {d ? (
            <>
              <section className="space-y-2">
                <h3 className="flex items-center gap-2 font-semibold">
                  <Target className="size-4" aria-hidden /> أهدافه في الخطة
                </h3>
                <TargetsList t={d.targets} />
              </section>

              <section className="space-y-2">
                <h3 className="font-semibold">آخر 12 شهر</h3>
                <div className="h-48" dir="ltr">
                  <ResponsiveContainer width="100%" height="100%">
                    <ComposedChart
                      data={d.months}
                      margin={{ left: 0, right: 8, top: 8, bottom: 0 }}
                    >
                      <CartesianGrid
                        stroke="var(--e-line)"
                        strokeDasharray="3 3"
                        vertical={false}
                      />
                      <XAxis
                        dataKey="month"
                        tickFormatter={(v: string) => v.slice(5, 7)}
                        tick={{ fill: "var(--e-muted)", fontSize: 11 }}
                      />
                      <YAxis
                        tickFormatter={(v: number) => fmtCompact(v)}
                        tick={{ fill: "var(--e-muted)", fontSize: 11 }}
                        width={44}
                      />
                      <Tooltip
                        formatter={(v, n) => [
                          fmtMoney(Number(v)),
                          n === "sales" ? "المبيعات" : n === "profit" ? "الربح" : "التحصيل",
                        ]}
                        contentStyle={{
                          background: "var(--e-card)",
                          border: "1px solid var(--e-line)",
                          borderRadius: 10,
                        }}
                      />
                      <Bar dataKey="sales" fill="var(--e-accent)" radius={[4, 4, 0, 0]} />
                      <Line dataKey="profit" stroke="var(--e-good)" strokeWidth={2} dot={false} />
                      <Line
                        dataKey="collections"
                        stroke="var(--e-info)"
                        strokeWidth={2}
                        dot={false}
                      />
                    </ComposedChart>
                  </ResponsiveContainer>
                </div>
                <p className="text-xs text-[var(--e-muted)]">
                  العواميد المبيعات، الخط الأخضر الربح، والأزرق التحصيل.
                </p>
              </section>

              <section className="space-y-2">
                <h3 className="font-semibold">عملائه في الفترة</h3>
                {d.customers.length ? (
                  <ul>
                    {d.customers.slice(0, 10).map((c) => (
                      <li key={c.id} className="vxe-row">
                        <span className="min-w-0">
                          <span className="font-semibold">{c.name}</span>
                          <span className="block text-xs text-[var(--e-muted)]">
                            {SEGMENT_LABEL[c.segment as Segment] ?? ""}
                            {c.new ? " · عميل جديد جابه" : ""}
                          </span>
                        </span>
                        <span className="vxe-num text-[var(--e-tx2)]">
                          {money(c.sales)} · {c.bookings} حجز
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-sm text-[var(--e-muted)]">مفيش مبيعات في الفترة.</p>
                )}
              </section>

              <section className="space-y-2">
                <h3 className="font-semibold">بيبيع إيه</h3>
                {d.services.length ? (
                  <ul>
                    {d.services.map((s) => {
                      const sm = margin(s.profit, s.revenue);
                      return (
                        <li key={s.service} className="vxe-row">
                          <span>{serviceLabel(s.service)}</span>
                          <span className="vxe-num text-[var(--e-tx2)]">
                            {money(s.sales)}
                            {sm == null ? "" : ` · هامش ${sm}%`}
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                ) : (
                  <p className="text-sm text-[var(--e-muted)]">—</p>
                )}
              </section>

              <section className="space-y-2">
                <h3 className="font-semibold">فلوس لسه برّه على حجوزاته</h3>
                {d.open.length ? (
                  <ul>
                    {d.open.map((o) => (
                      <li key={`${o.rid}-${o.currency}`} className="vxe-row">
                        <span className="min-w-0">
                          <Link
                            to="/booking-stages"
                            search={{ open: o.rid } as never}
                            className="vxe-num inline-flex items-center gap-1 font-semibold text-[var(--e-accent)] hover:underline"
                          >
                            {o.ref}
                            <ExternalLink className="size-3.5" aria-hidden />
                          </Link>
                          <span className="block text-xs text-[var(--e-muted)]">{o.customer}</span>
                        </span>
                        <span className="text-end">
                          <bdi className="vxe-num">{fmtMoney(o.owed, o.currency)}</bdi>
                          <span
                            className={cn(
                              "block text-xs",
                              o.days_late ? "text-[var(--e-bad)]" : "text-[var(--e-muted)]",
                            )}
                          >
                            {o.due_date
                              ? o.days_late
                                ? `فات ميعاده بـ ${o.days_late} يوم (${dayText(o.due_date)})`
                                : `ميعاده ${dayText(o.due_date)}`
                              : "من غير ميعاد"}
                          </span>
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-sm text-[var(--e-muted)]">مفيش فلوس برّه على حجوزاته.</p>
                )}
              </section>
            </>
          ) : id && !q.error ? (
            <p className="text-sm text-[var(--e-muted)]">بيحمّل…</p>
          ) : null}
        </div>
      </SheetContent>
    </Sheet>
  );
}
