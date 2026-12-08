// «أداء الموظفين» — Strategy Command Center (owner 2026-11-29, on screen): per employee sales, bookings, profit and
// margin, confirmed collections and what his customers still owe on his bookings, new customers and services, and his
// targets in the approved plan; the general managers apart («الإدارة», outside the comparison — KPI-18); credited to
// who sold, else who made the booking; a side panel per employee; GM only. Figures follow «القيادة التنفيذية»
// (public.strategy_staff): Σ employees' booking profit + the additions on the accounts = the executive realized profit.
// Look (owner 2026-11-30): the owner's reference screenshot — filters (period, from, to, department, employee), the
// «محدثة حتى» notice, six cards, the sales table and the management table, scoped CSS `STAFF_CSS` (`.vxs`).
import { useMemo, useRef, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import {
  ArrowDown,
  ArrowUp,
  CalendarDays,
  ChevronDown,
  ChevronLeft,
  Coins,
  Crown,
  ExternalLink,
  Info,
  ShoppingCart,
  Target,
  TrendingUp,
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
import { Fact, dayText, money } from "./CustomersPage";
import { change, margin } from "./customers";
import { METRIC, fmtTarget, pctTone, type PlanMetric } from "./plan";
import {
  DEPT_LABEL,
  cardTotals,
  filterStaff,
  sortStaff,
  splitStaff,
  targetScore,
  type StaffData,
  type StaffDept,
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

/* the owner's palette (dark, reference 2026-11-30); a light mapping by default */
export const STAFF_CSS = `
.vxs{--s-bg:var(--vx-bg);--s-bg2:var(--vx-bg-2);--s-card:var(--vx-surface);--s-el:var(--vx-surface-2);--s-acc:var(--vx-teal);--s-acc2:var(--vx-teal-hover);--s-line:var(--vx-line);
--s-tx:var(--vx-text);--s-tx2:var(--vx-text-2);--s-pos:var(--vx-success);--s-neg:var(--vx-danger)}
.dark .vxs{--s-bg:#0F0F0F;--s-bg2:#0F0F0F;--s-card:#171717;--s-el:#1F1F1F;--s-acc:#FF6A3D;--s-acc2:#FF6A3D;--s-line:#2B2B2B;
--s-tx:#F5F5F5;--s-tx2:#9B9B9B;--s-pos:#16C784;--s-neg:#FF5252}
.vxe.vxs{--e-bg:var(--s-bg);--e-card:var(--s-card);--e-sub:var(--s-el);--e-in:var(--s-bg2);--e-line:var(--s-line);--e-accent:var(--s-acc);
--e-tx:var(--s-tx);--e-tx2:var(--s-tx2);--e-muted:var(--s-tx2);--e-good:var(--s-pos);--e-bad:var(--s-neg);
background:linear-gradient(180deg,var(--s-bg2),var(--s-bg) 320px);gap:18px}
.vxs-num{font-family:"Inter",var(--font-sans);direction:ltr;unicode-bidi:isolate;font-variant-numeric:tabular-nums}
.vxs-h1{font-size:30px;font-weight:800;display:flex;align-items:center;gap:12px;line-height:1.3}
.vxs-h1 svg,.vxs-h2 svg{color:var(--s-acc)}
.vxs-sub{font-size:14px;color:var(--s-tx2)}
.vxs-panel{background:color-mix(in oklab,var(--s-card) 70%,var(--s-bg));border:1px solid var(--s-line);border-radius:16px}
.vxs-card{background:linear-gradient(180deg,var(--s-card),color-mix(in oklab,var(--s-card) 82%,var(--s-bg)));border:1px solid var(--s-line);
border-radius:16px;box-shadow:0 0 0 1px color-mix(in oklab,var(--s-acc) 4%,transparent),0 14px 34px -26px color-mix(in oklab,var(--s-acc) 60%,transparent)}
.vxs-lbl{font-size:13px;font-weight:700;color:var(--s-tx2)}
.vxs-field{position:relative;display:flex;align-items:center;height:40px;border-radius:9px;border:1px solid var(--s-line);
background:var(--s-bg2);color:var(--s-tx);font-weight:700;font-size:14px;padding:0 12px;gap:8px;width:100%}
.vxs-field:focus-within{border-color:var(--s-acc)}
.vxs-field select,.vxs-field input{all:unset;flex:1;min-width:0;cursor:pointer}
.vxs-field input[type=date]::-webkit-calendar-picker-indicator{filter:invert(.6);cursor:pointer}
.vxs-note{display:flex;align-items:center;gap:10px;padding:12px 18px;border-radius:14px;font-size:14px;font-weight:600;
background:linear-gradient(90deg,color-mix(in oklab,var(--s-acc) 16%,var(--s-card)),color-mix(in oklab,var(--s-acc) 6%,var(--s-card)));
border:1px solid color-mix(in oklab,var(--s-acc) 35%,transparent)}
.vxs-note svg{color:var(--s-acc)}
.vxs-kpi{padding:16px 18px;display:grid;grid-template-columns:1fr auto;gap:4px 10px;min-width:0}
.vxs-kpi .l{font-size:14px;font-weight:700;color:var(--s-tx)}
.vxs-kpi .ic{grid-row:span 2;color:var(--s-acc);align-self:start}
.vxs-kpi .v{font-size:24px;font-weight:800;grid-column:1/-1}
.vxs-kpi .s{grid-column:1/-1;font-size:12px;color:var(--s-tx2)}
.vxs-up{color:var(--s-pos)}.vxs-down{color:var(--s-neg)}
.vxs-tbl{width:100%;font-size:14px;border-collapse:collapse}
.vxs-tbl th{font-size:13px;font-weight:700;color:var(--s-tx2);text-align:center;padding:12px 8px;border-bottom:1px solid var(--s-line);white-space:nowrap}
.vxs-tbl th:nth-child(-n+2){text-align:start}
.vxs-tbl td{text-align:center;padding:12px 8px;border-bottom:1px solid var(--s-line);font-weight:700;white-space:nowrap}
.vxs-tbl td:nth-child(-n+2){text-align:start}
.vxs-tbl tbody tr{cursor:pointer;transition:background .12s}
.vxs-tbl tbody tr:hover{background:color-mix(in oklab,var(--s-acc) 6%,transparent)}
.vxs-tbl tbody tr:last-child td{border-bottom:0}
.vxs-tbl th button.on{color:var(--s-acc)}
.vxs-neg{color:var(--s-neg)}
.vxs button:focus-visible,.vxs select:focus-visible,.vxs input:focus-visible,.vxs tr:focus-visible{outline:2px solid var(--s-acc);outline-offset:2px}
@media (max-width:767px){.vxs-h1{font-size:24px}.vxs-kpi .v{font-size:21px}
.vxs-tbl td,.vxs-tbl th{text-align:start;white-space:normal}}
`;

export function StaffPage() {
  const today = cairoToday();
  const [kind, setKind] = useState<PeriodKind>("month");
  const [custom, setCustom] = useState({ from: today.slice(0, 8) + "01", to: today });
  const [dept, setDept] = useState<StaffDept>("all");
  const [employee, setEmployee] = useState("all");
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
  const people = useMemo(
    () =>
      (q.data?.staff ?? [])
        .filter((r) => r.id && (dept === "all" || (dept === "management") === r.management))
        .sort((a, b) => a.name.localeCompare(b.name, "ar")),
    [q.data, dept],
  );
  // typing a date turns the period into a custom one (the boxes always show the period measured)
  const setDate = (k: "from" | "to", v: string) => {
    setCustom({ from: period.from, to: period.to, [k]: v });
    setKind("custom");
  };

  return (
    <div className="vxe vxs" dir="rtl">
      <style>{EXEC_CSS}</style>
      <style>{STAFF_CSS}</style>
      <header className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="vxs-h1">
            <Users className="size-8" aria-hidden /> أداء الموظفين
          </h1>
          {/* «تقرير الموظفين» left the menu (owner 2026-11-30): it opens from here and from each employee's panel */}
          <Link
            to="/staff-report"
            className="inline-flex h-10 items-center gap-2 rounded-[10px] border border-[var(--s-line)] px-4 text-sm font-bold hover:border-[var(--s-acc)]"
          >
            <UserRound className="size-4 text-[var(--s-acc)]" aria-hidden /> تقرير الموظفين بالتفصيل
          </Link>
        </div>
        <p className="vxs-sub">
          تابع أداء موظفيك في المبيعات والإدارة، وقارن النتائج مع الأهداف المحددة لتحسين الإنتاجية
          ورفع الكفاءة.
        </p>
      </header>

      <section className="vxs-panel grid grid-cols-1 gap-4 p-4 sm:grid-cols-2 lg:grid-cols-5 lg:px-8">
        <label className="grid gap-1.5">
          <span className="vxs-lbl">الفترة</span>
          <span className="vxs-field">
            <select value={kind} onChange={(e) => setKind(e.target.value as PeriodKind)}>
              <option value="month">الشهر الحالي</option>
              <option value="quarter">الربع الحالي</option>
              <option value="year">السنة الحالية</option>
              <option value="custom">فترة مخصصة / موسم</option>
            </select>
            <ChevronDown className="pointer-events-none size-4 opacity-70" aria-hidden />
          </span>
        </label>
        <label className="grid gap-1.5">
          <span className="vxs-lbl">من تاريخ</span>
          <span className="vxs-field vxs-num">
            <CalendarDays className="size-4 opacity-70" aria-hidden />
            <input
              type="date"
              value={period.from}
              onChange={(e) => setDate("from", e.target.value)}
            />
          </span>
        </label>
        <label className="grid gap-1.5">
          <span className="vxs-lbl">إلى تاريخ</span>
          <span className="vxs-field vxs-num">
            <CalendarDays className="size-4 opacity-70" aria-hidden />
            <input type="date" value={period.to} onChange={(e) => setDate("to", e.target.value)} />
          </span>
        </label>
        <label className="grid gap-1.5">
          <span className="vxs-lbl">القسم</span>
          <span className="vxs-field">
            <select
              value={dept}
              onChange={(e) => {
                setDept(e.target.value as StaffDept);
                setEmployee("all");
              }}
            >
              {(Object.keys(DEPT_LABEL) as StaffDept[]).map((k) => (
                <option key={k} value={k}>
                  {DEPT_LABEL[k]}
                </option>
              ))}
            </select>
            <ChevronDown className="pointer-events-none size-4 opacity-70" aria-hidden />
          </span>
        </label>
        <label className="grid gap-1.5">
          <span className="vxs-lbl">الموظف</span>
          <span className="vxs-field">
            <select value={employee} onChange={(e) => setEmployee(e.target.value)}>
              <option value="all">جميع الموظفين</option>
              {people.map((r) => (
                <option key={r.id} value={r.id ?? ""}>
                  {r.name}
                </option>
              ))}
            </select>
            <ChevronDown className="pointer-events-none size-4 opacity-70" aria-hidden />
          </span>
        </label>
      </section>

      <div className="vxs-note" role="status">
        <Info className="size-5 shrink-0" aria-hidden />
        <span>
          البيانات في التقرير محدثة حتى <bdi className="vxs-num">{asOf}</bdi>. وتمثل الأداء الفعلي
          مقارنة بالأهداف المحددة
          {q.data
            ? q.data.plan
              ? ` («${q.data.plan.name}» — نسخة ${q.data.plan.version})`
              : " (مفيش خطة معتمدة لسه، فمفيش أهداف تتقارن)"
            : ""}
          .
        </span>
      </div>

      {!validDates ? (
        <div className="vxs-card p-5 vxs-sub">اختار تاريخ البداية والنهاية.</div>
      ) : q.error ? (
        <div className="vxs-card p-5 vxs-neg">{(q.error as Error).message}</div>
      ) : !q.data ? (
        <div className="vxs-card p-5 vxs-sub">بيحمّل الموظفين…</div>
      ) : (
        <Body d={q.data} dept={dept} employee={employee} onOpen={setOpen} />
      )}

      <StaffPanel id={open} row={openRow} period={period} onClose={() => setOpen(null)} />
    </div>
  );
}

function Trend({
  now,
  prev,
  points,
  word,
}: {
  now: number;
  prev: number;
  points?: number | null;
  word: string;
}) {
  const c = points !== undefined ? points : change(now, prev);
  if (c == null)
    return <span>{points !== undefined || prev ? "—" : "مفيش أرقام في الفترة السابقة"}</span>;
  const up = c >= 0;
  return (
    <span className="flex flex-col items-start gap-0.5">
      <span className={cn("inline-flex items-center gap-1 font-bold", up ? "vxs-up" : "vxs-down")}>
        {up ? (
          <ArrowUp className="size-3.5" aria-hidden />
        ) : (
          <ArrowDown className="size-3.5" aria-hidden />
        )}
        <bdi className="vxs-num">{`${up ? "+" : ""}${c}${points !== undefined ? "" : "%"}`}</bdi>
        {points !== undefined ? "نقطة" : null}
      </span>
      <span>{word}</span>
    </span>
  );
}

function Card({
  icon,
  label,
  value,
  sub,
}: {
  icon: ReactNode;
  label: string;
  value: string;
  sub: ReactNode;
}) {
  return (
    <div className="vxs-card vxs-kpi">
      <span className="l">{label}</span>
      <span className="ic">{icon}</span>
      <span className="v vxs-num">{value}</span>
      <span className="s">{sub}</span>
    </div>
  );
}

function Body({
  d,
  dept,
  employee,
  onOpen,
}: {
  d: StaffData;
  dept: StaffDept;
  employee: string;
  onOpen: (id: string) => void;
}) {
  const rows = useMemo(() => filterStaff(d.staff, dept, employee), [d, dept, employee]);
  const whole = dept === "all" && employee === "all";
  const t = useMemo(
    () => cardTotals(rows, whole ? { now: d.additions, prev: d.additions_prev } : null),
    [rows, whole, d],
  );
  const parts = useMemo(() => splitStaff(rows), [rows]);
  const thin = d.data_since != null && d.data_since > d.previous.from;
  const prevWord = "مقارنة بالفترة السابقة";
  return (
    <>
      {thin ? (
        <p className="vxs-sub text-xs">
          البيانات في النظام بادئة من <bdi className="vxs-num">{dayText(d.data_since)}</bdi>،
          فالمقارنة بالفترة السابقة (
          <bdi className="vxs-num">
            {dayText(d.previous.from)} – {dayText(d.previous.to)}
          </bdi>
          ) لسه مش كاملة.
        </p>
      ) : null}
      {d.fx_missing?.length ? (
        <p className="text-xs text-[var(--s-neg)]">
          مبالغ بعملة مالهاش سعر صرف تلقائي في يومها (
          {d.fx_missing.map((f) => `${f.currency} ${dayText(f.day)}`).join("، ")}) — مش محسوبة لحد
          ما السعر يتسجل.
        </p>
      ) : null}

      <section className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-6">
        <Card
          icon={<Users className="size-8" aria-hidden />}
          label="عدد موظفي المبيعات"
          value={String(t.sellers)}
          sub={
            dept === "management" ? "القسم المختار: الإدارة" : "اللي ليهم مبيعات أو أهداف في الفترة"
          }
        />
        <Card
          icon={<ShoppingCart className="size-8" aria-hidden />}
          label="المبيعات"
          value={money(t.sales)}
          sub={
            <span className="flex flex-col gap-0.5">
              <Trend now={t.sales} prev={t.sales_prev} word="" />
              <span>إجمالي المبيعات في الفترة</span>
            </span>
          }
        />
        <Card
          icon={<Target className="size-8" aria-hidden />}
          label="معدل تحقيق الهدف"
          value={t.target == null ? "—" : `${t.target}%`}
          sub={
            t.target == null
              ? d.plan
                ? "مفيش أهداف متقاسة للموظفين دول"
                : "مفيش خطة معتمدة لسه"
              : `متوسط الإنجاز لكل موظف (${t.targeted})`
          }
        />
        <Card
          icon={<TrendingUp className="size-8" aria-hidden />}
          label="هامش الربح"
          value={t.margin == null ? "—" : `${t.margin}%`}
          sub={<Trend now={0} prev={0} points={t.margin_points} word={prevWord} />}
        />
        <Card
          icon={<Coins className="size-8" aria-hidden />}
          label="التحصيلات"
          value={money(t.collections)}
          sub={<Trend now={t.collections} prev={t.collections_prev} word={prevWord} />}
        />
        <Card
          icon={<UserRound className="size-8" aria-hidden />}
          label="عملاء جدد"
          value={String(t.new_customers)}
          sub={<Trend now={t.new_customers} prev={t.new_customers_prev} word={prevWord} />}
        />
      </section>
      {whole && d.additions ? (
        <p className="vxs-sub text-xs">
          الهامش فيه إضافات على حسابات العملاء والموردين {money(d.additions)} — مش محسوبة لأي موظف.
        </p>
      ) : null}

      {dept !== "management" ? (
        <StaffTable
          title="موظفو المبيعات"
          note="أداء فريق المبيعات، بما في ذلك المبيعات، التحصيلات، وتحقيق الأهداف."
          icon={<Users className="size-6" aria-hidden />}
          rows={parts.staff}
          onOpen={onOpen}
          empty="مفيش موظف مبيعات باع في الفترة دي."
        />
      ) : null}
      {dept !== "sales" && (parts.management.length || dept === "management") ? (
        <StaffTable
          title="الإدارة"
          note="أداء موظفي الإدارة (المديرين العامين) — برّه مقارنة موظفي المبيعات."
          icon={<Crown className="size-6" aria-hidden />}
          rows={parts.management}
          onOpen={onOpen}
          empty="مفيش مبيعات للإدارة في الفترة دي."
        />
      ) : null}
    </>
  );
}

// the reference's eleven columns, each with the figure the server really has
const COLS: [StaffSortKey, string][] = [
  ["sales", "المبيعات"],
  ["target", "تحقيق الهدف"],
  ["bookings", "الحجوزات"],
  ["profit", "الربح"],
  ["margin", "الهامش"],
  ["collections", "التحصيل"],
  ["owed", "على عملائه"],
  ["new_customers", "عملاء جدد"],
  ["change", "عن الفترة السابقة"],
];

function StaffTable({
  title,
  note,
  icon,
  rows,
  onOpen,
  empty,
}: {
  title: string;
  note: string;
  icon: ReactNode;
  rows: StaffRow[];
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
    <section className="vxs-card space-y-3 p-5">
      <div className="space-y-1">
        <h2 className="vxs-h2 flex items-center gap-2 text-xl font-extrabold">
          {icon} {title}
        </h2>
        <p className="vxs-sub">{note}</p>
      </div>
      {sorted.length ? (
        <div className="vx-stack overflow-x-auto" ref={ref}>
          <table className="vxs-tbl">
            <thead>
              <tr>
                <th>#</th>
                <th>الموظف</th>
                {COLS.map(([k, l]) => (
                  <th
                    key={k}
                    aria-sort={key === k ? (dir === "desc" ? "descending" : "ascending") : "none"}
                  >
                    <button
                      type="button"
                      className={cn("inline-flex items-center gap-1", key === k && "on")}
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
                return (
                  <tr
                    key={r.id ?? `x${i}`}
                    tabIndex={r.id ? 0 : -1}
                    onClick={() => r.id && onOpen(r.id)}
                    onKeyDown={(e) => e.key === "Enter" && r.id && onOpen(r.id)}
                  >
                    <td className="vxs-num">{i + 1}</td>
                    <td>
                      <div className="flex items-center gap-2">
                        <ChevronLeft className="size-4 shrink-0 opacity-50" aria-hidden />
                        <div className="min-w-0">
                          <div className="text-base font-extrabold">
                            {r.name}
                            {!r.active ? (
                              <span className="vxe-chip ms-2 text-xs">مش شغال</span>
                            ) : null}
                          </div>
                          <div className="vxs-sub text-xs font-semibold">
                            {r.job_title || (r.management ? "مدير عام" : "مبيعات")}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="vxs-num">{money(r.sales)}</td>
                    <td>
                      {sc == null ? (
                        <span className="vxs-sub">—</span>
                      ) : (
                        <span className={cn("vxe-chip vxs-num", TONE[pctTone(sc)])}>{sc}%</span>
                      )}
                    </td>
                    <td className="vxs-num">{r.bookings}</td>
                    <td className="vxs-num">
                      {money(r.profit)}
                      {r.missing_cost ? (
                        <div className="text-xs text-[var(--e-warn)]">
                          {r.missing_cost} من غير تكلفة
                        </div>
                      ) : null}
                    </td>
                    <td className="vxs-num">{m == null ? "—" : `${m}%`}</td>
                    <td className="vxs-num">{money(r.collections)}</td>
                    <td className={cn(r.late_bookings > 0 && "vxs-neg")}>
                      <span className="vxs-num">{money(r.owed)}</span>
                      {r.late_bookings ? (
                        <div className="text-xs">مستحقات متأخرة {r.late_bookings}</div>
                      ) : null}
                    </td>
                    <td className="vxs-num">{r.new_customers || "—"}</td>
                    <td className={cn("vxs-num", c != null && (c >= 0 ? "vxs-up" : "vxs-down"))}>
                      {c == null ? "—" : `${c > 0 ? "+" : ""}${c}%`}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="vxs-sub text-sm">{empty}</p>
      )}
    </section>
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
