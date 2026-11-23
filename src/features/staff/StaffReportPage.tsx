// «تقرير الموظفين» (owner 2026-11-21): the general manager picks any employee and sees everything about him
// since he joined — calls and leads, bookings and money, attendance, month by month — from `staff_overview`.
// Phase 1 after the audit (2026-11-21): a period, the demo switch, bookings after grouping, average, collected,
// what customers still owe (on the bookings he follows), sales by service kind, stages, call outcomes.
// Redesign 2026-11-23 (owner's reference images): a compact light dashboard — header, ONE filter row, a slim profile
// strip, seven figures, three charts, three operations cards, then the month table and the latest activity. The same
// data, definitions, period / demo behaviour and permissions as before; only the presentation changed, and the
// light surface is scoped to this page (`.vx-report` in styles.css).
import { useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  Legend,
  Line,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  Activity,
  BriefcaseBusiness,
  Building2,
  CalendarCheck,
  CalendarClock,
  CalendarDays,
  ChartColumn,
  ChartLine,
  ChartPie,
  ChevronDown,
  CircleCheck,
  CircleX,
  ClipboardList,
  Clock,
  Clock3,
  Coins,
  FlaskConical,
  HandCoins,
  Layers3,
  Mail,
  Percent,
  PhoneCall,
  Search,
  TriangleAlert,
  UserRound,
  UserRoundCheck,
  Users,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { useI18n } from "@/lib/i18n";
import { Input } from "@/components/ui/input";
import { ErrorBox, Loading } from "@/components/app/ui";
import { PersonAvatar } from "@/components/app/PersonAvatar";
import { fold } from "@/features/new-booking/hotel-search";
import { staffListQuery, staffOverviewQuery, type StaffItem } from "@/features/crm/api";
import { OUTCOME_LABEL, STAGES, pct } from "@/features/crm/model";
import { DemoSwitch } from "@/features/kpis/components";
import {
  KIND_AR,
  PERIODS,
  STAGE_AR,
  STAGE_ORDER,
  collectionRate,
  moneyText as money,
  periodRange,
  tenure,
  type PeriodKey,
} from "./report";
import {
  Bars,
  ExpandButton,
  Kpi,
  Mini,
  MonthsTable,
  Panel,
  card,
  dayAr,
  monthAr,
} from "./ReportParts";

// chart palette of the reference (light surface): teal, amber, blue, violet, green, coral
const TEAL = "#2fc9b5";
const AMBER = "#ffbf5e";
const GREEN = "#3bae55";
const BLUE = "#3b82f6";
const SERVICE_COLORS = [TEAL, "#f5a524", BLUE, "#a78bfa", "#54bf9a", "#f48c83"];
const AXIS = { fontSize: 11, fill: "#7a839f" } as const;
const TOOLTIP_STYLE = {
  backgroundColor: "#ffffff",
  border: "1px solid #e6e8f2",
  borderRadius: 10,
  color: "#1b2340",
  fontSize: 12,
} as const;

const STAGE_COLOR: Record<string, string> = {
  awaiting: "#9aa3bd",
  hotel_confirmation: BLUE,
  confirmed: TEAL,
  checked_in: "#8fe0d3",
  cancelled: "#f0455a",
  none: "#c7cce0",
};

export function StaffReportPage({
  id,
  onPick,
}: {
  id: string | undefined;
  onPick: (id: string) => void;
}) {
  const { tr } = useI18n();
  const list = useQuery(staffListQuery);
  const [period, setPeriod] = useState<PeriodKey>("all");
  const [custom, setCustom] = useState<[string, string]>(["", ""]);
  const [demo, setDemo] = useState(true);
  const staff = list.data ?? [];
  const current = id ?? staff.find((s) => s.active)?.id ?? staff[0]?.id;
  const cur = staff.find((s) => s.id === current);
  return (
    <div className="vx-report min-w-0 space-y-3 rounded-2xl p-3 sm:p-4" data-testid="staff-report">
      <header className="flex min-w-0 items-center gap-3">
        <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-[var(--accent)] text-primary">
          <Users className="size-5" aria-hidden />
        </span>
        <div className="min-w-0">
          <h1 className="text-xl font-extrabold leading-tight">
            {tr("تقرير الموظفين", "Employee report")}
          </h1>
          <p className="truncate text-xs text-muted-foreground sm:text-[13px]">
            {tr(
              "تحليل أداء الموظف في الحجوزات والمبيعات والخدمات والتفاعل مع العملاء المحتملين.",
              "Bookings, sales, services and lead activity for one employee.",
            )}
          </p>
        </div>
      </header>
      {list.error ? (
        <ErrorBox error={list.error} />
      ) : !list.data ? (
        <Loading label="جارٍ التحميل" />
      ) : (
        <>
          <section
            aria-label="فلاتر التقرير"
            className={cn(card, "flex flex-wrap items-center gap-x-4 gap-y-2 px-3 py-2")}
          >
            <div className="flex items-center gap-2">
              <span className="text-xs font-bold text-muted-foreground">الموظف</span>
              <EmployeePicker staff={staff} current={current} cur={cur} onPick={onPick} />
            </div>
            <div
              role="group"
              aria-label="الفترة"
              className="flex flex-wrap items-center gap-1 rounded-full bg-muted p-1"
            >
              {PERIODS.map(([k, l]) => (
                <button
                  key={k}
                  type="button"
                  aria-pressed={period === k}
                  onClick={() => setPeriod(k)}
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[13px] transition-colors focus-visible:outline-2 focus-visible:outline-primary",
                    period === k
                      ? "bg-primary font-semibold text-primary-foreground shadow-sm"
                      : "text-foreground/80 hover:bg-card",
                  )}
                >
                  {k === "all" && <CalendarDays className="size-3.5" aria-hidden />}
                  {l}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-1.5 text-sm">
              <Input
                type="date"
                aria-label="من"
                className="h-9 w-[9.5rem] rounded-xl bg-card"
                value={custom[0]}
                onChange={(e) => {
                  setCustom([e.target.value, custom[1]]);
                  setPeriod("custom");
                }}
              />
              <span className="text-muted-foreground">–</span>
              <Input
                type="date"
                aria-label="إلى"
                className="h-9 w-[9.5rem] rounded-xl bg-card"
                value={custom[1]}
                onChange={(e) => {
                  setCustom([custom[0], e.target.value]);
                  setPeriod("custom");
                }}
              />
            </div>
            <span className="ms-auto">
              <DemoSwitch on={demo} onChange={setDemo} />
            </span>
          </section>
          {current ? (
            <Overview id={current} period={period} custom={custom} demo={demo} />
          ) : (
            <p className="text-muted-foreground">مفيش موظفين.</p>
          )}
        </>
      )}
    </div>
  );
}

/** The searchable employee selector (one compact button; the list opens under it). */
function EmployeePicker({
  staff,
  current,
  cur,
  onPick,
}: {
  staff: StaffItem[];
  current: string | undefined;
  cur: { name: string; avatar_path: string | null } | undefined;
  onPick: (id: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [off, setOff] = useState(false);
  const shown = useMemo(() => {
    const k = fold(q.trim());
    return staff.filter(
      (s) => (off || s.active) && (!k || fold(`${s.name} ${s.roles.join(" ")}`).includes(k)),
    );
  }, [staff, q, off]);
  return (
    <div className="relative">
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="flex h-9 min-w-48 items-center gap-2 rounded-xl border border-input bg-card px-3 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-primary"
      >
        {cur && <PersonAvatar name={cur.name} path={cur.avatar_path} size={22} />}
        <span className="min-w-0 flex-1 truncate text-start">{cur?.name ?? "اختار موظف"}</span>
        <ChevronDown
          className={cn(
            "size-4 shrink-0 text-muted-foreground transition-transform",
            open && "rotate-180",
          )}
          aria-hidden
        />
      </button>
      {open && (
        <>
          <button
            type="button"
            aria-label="إغلاق"
            tabIndex={-1}
            className="fixed inset-0 z-40 cursor-default"
            onClick={() => setOpen(false)}
          />
          <div className="absolute start-0 top-full z-50 mt-1 w-80 max-w-[85vw] rounded-2xl border border-border bg-card p-2 shadow-xl">
            <div className="relative mb-2">
              <Search className="pointer-events-none absolute start-3 top-2.5 size-4 text-muted-foreground" />
              <Input
                autoFocus
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="دوّر على موظف"
                aria-label="دوّر على موظف"
                className="h-9 ps-9"
              />
            </div>
            <ul role="listbox" className="grid max-h-64 gap-0.5 overflow-y-auto">
              {shown.map((s) => (
                <li key={s.id} role="option" aria-selected={s.id === current}>
                  <button
                    type="button"
                    onClick={() => {
                      onPick(s.id);
                      setOpen(false);
                    }}
                    className={cn(
                      "flex w-full items-center gap-2.5 rounded-xl px-2 py-1.5 text-start transition-colors focus-visible:outline-2 focus-visible:outline-primary",
                      s.id === current
                        ? "bg-[var(--accent)] ring-1 ring-primary/30"
                        : "hover:bg-muted",
                    )}
                  >
                    <PersonAvatar name={s.name} path={s.avatar_path} size={30} />
                    <span className="min-w-0">
                      <span
                        className={cn(
                          "block truncate text-sm font-medium",
                          !s.active && "text-muted-foreground line-through",
                        )}
                      >
                        {s.name}
                      </span>
                      <span className="block truncate text-xs text-muted-foreground">
                        {s.roles[0] ?? s.job_title}
                      </span>
                    </span>
                  </button>
                </li>
              ))}
              {shown.length === 0 && (
                <li className="px-2 py-3 text-sm text-muted-foreground">مفيش نتايج.</li>
              )}
            </ul>
            <label className="mt-2 flex items-center gap-2 px-1 text-xs text-muted-foreground">
              <input type="checkbox" checked={off} onChange={(e) => setOff(e.target.checked)} />
              اعرض اللي مشيوا كمان
            </label>
          </div>
        </>
      )}
    </div>
  );
}

function Overview({
  id,
  period,
  custom,
  demo,
}: {
  id: string;
  period: PeriodKey;
  custom: [string, string];
  demo: boolean;
}) {
  const [from, to] =
    period === "custom" ? [custom[0] || null, custom[1] || null] : periodRange(period);
  const q = useQuery({ ...staffOverviewQuery(id, from, to, demo), placeholderData: (x) => x });
  const [allBookings, setAllBookings] = useState(false);
  const [allActivity, setAllActivity] = useState(false);
  if (q.error) return <ErrorBox error={q.error} />;
  if (!q.data) return <Loading label="جارٍ تحميل تقرير الموظف" />;
  const o = q.data;
  const p = o.profile;
  const b = o.bookings;
  const since = p.hire_date ?? p.since;
  const egp = b.money.find((m) => m.currency === "EGP");
  const others = b.money.filter((m) => m.currency !== "EGP");
  const owed = b.owed.find((m) => m.currency === "EGP");
  const rate = egp ? collectionRate(egp) : null;
  const periodText =
    period === "all" ? "من الأول" : `${from ? dayAr(from) : "…"} — ${to ? dayAr(to) : "النهارده"}`;
  const data = [...o.months].reverse().map((m) => ({ ...m, label: monthAr(m.month) }));
  const hasProfit = o.months.some((m) => m.profit != null);
  // Do not sum different currencies into a single percentage chart.
  const serviceCurrency = b.kinds[0]?.currency;
  const showServiceDonut =
    b.kinds.length > 0 &&
    b.kinds.every((k) => k.currency === serviceCurrency && k.sold >= 0) &&
    b.kinds.some((k) => k.sold > 0);
  const serviceTotal = showServiceDonut ? b.kinds.reduce((sum, k) => sum + k.sold, 0) : 0;
  const serviceChartData = b.kinds.map((k) => ({
    key: `${k.kind}-${k.currency}`,
    name: KIND_AR[k.kind] ?? k.kind,
    value: k.sold,
  }));
  const role = [p.job_title, ...p.roles].filter(Boolean).join(" – ");
  const fewMonths =
    data.length === 0
      ? null
      : data.length === 1
        ? "شهر واحد متاح من البيانات الفعلية."
        : data.length === 2
          ? "شهران متاحان من البيانات الفعلية."
          : null;
  const barSize = data.length <= 2 ? 40 : 22;
  const lateFollow = o.crm.due;
  const outcomes = Object.entries(o.crm.outcomes).sort((x, y) => y[1] - x[1]);
  const bookingsShown = allBookings ? o.recent.bookings : o.recent.bookings.slice(0, 3);
  const activityShown = allActivity ? o.recent.activities : o.recent.activities.slice(0, 3);
  return (
    <div className={cn("min-w-0 space-y-3", q.isFetching && "opacity-70 transition-opacity")}>
      <section
        aria-label="بيانات الموظف"
        className={cn(card, "flex flex-wrap items-center gap-x-5 gap-y-2 px-4 py-2.5")}
      >
        <div className="flex min-w-0 items-center gap-3">
          <PersonAvatar name={p.name} path={p.avatar_path} size={48} />
          <div className="min-w-0">
            <h2 className="truncate text-xl font-extrabold leading-tight">{p.name}</h2>
            {!p.active && (
              <span className="mt-0.5 inline-block rounded-full bg-bad/15 px-2 py-0.5 text-xs text-bad">
                موقوف
              </span>
            )}
          </div>
        </div>
        <dl className="flex min-w-0 flex-1 flex-wrap items-stretch gap-x-0 gap-y-2 text-sm">
          {role && <Fact icon={BriefcaseBusiness} k="المنصب" v={role} />}
          {p.department && <Fact icon={Building2} k="الإدارة" v={p.department} />}
          <Fact
            icon={CalendarDays}
            k="معانا من"
            v={dayAr(since)}
            sub={tenure(since)}
            title={`${tenure(since)} — من ${dayAr(since)}`}
          />
          {p.email && <Fact icon={Mail} k="البريد الإلكتروني" v={p.email} ltr />}
          {p.employee_no && <Fact k="الرقم الوظيفي" v={p.employee_no} />}
          {p.manager && <Fact k="المدير المباشر" v={p.manager} />}
          {p.phone && <Fact k="التليفون" v={p.phone} ltr />}
        </dl>
        {(!p.hire_date || (demo && b.demo > 0)) && (
          <div className="ms-auto flex max-w-sm flex-col gap-1.5">
            {!p.hire_date && (
              <p
                role="note"
                className="flex items-start gap-1.5 rounded-xl bg-[#fff4d6] px-3 py-1.5 text-xs font-semibold leading-5 text-[#8a5a00]"
              >
                <TriangleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden />
                <span>
                  تاريخ التعيين غير مسجل
                  <span className="block text-[10px] font-normal">
                    المدة محسوبة من يوم فتح حسابه على السيستم.
                  </span>
                </span>
              </p>
            )}
            {demo && b.demo > 0 && (
              <p
                role="note"
                className="flex items-start gap-1.5 rounded-xl bg-[#fff4d6] px-3 py-1.5 text-xs leading-5 text-[#8a5a00]"
              >
                <FlaskConical className="mt-0.5 size-3.5 shrink-0" aria-hidden />
                <span>
                  {b.demo} من الحجوزات دي لعملاء تجريبيين وداخلين في الأرقام — اقفل «البيانات
                  التجريبية» عشان تشوف الحقيقي بس.
                </span>
              </p>
            )}
          </div>
        )}
      </section>

      <section
        aria-label="نظرة عامة على الأداء"
        className={cn(
          "grid min-w-0 gap-2.5 [grid-template-columns:repeat(auto-fit,minmax(min(100%,9.5rem),1fr))]",
          egp?.profit != null
            ? "min-[1180px]:grid-cols-[repeat(6,minmax(0,1fr))_minmax(0,1.35fr)]"
            : "min-[1180px]:grid-cols-[repeat(5,minmax(0,1fr))_minmax(0,1.35fr)]",
        )}
      >
        <Kpi
          icon={Layers3}
          label="المبيعات"
          value={egp ? money(egp.sold) : "—"}
          sub={
            [
              egp?.avg != null ? `متوسط الحجز ${money(egp.avg)}` : null,
              ...others.map((m) => money(m.sold, m.currency)),
            ]
              .filter(Boolean)
              .join(" · ") || "من غير الملغي"
          }
          subTitle={
            [
              egp?.avg != null
                ? `متوسط قيمة الحجز ${money(egp.avg)} (المبيعات ÷ ${egp.bookings} حجز شغال)`
                : null,
              ...others.map((m) => money(m.sold, m.currency)),
            ]
              .filter(Boolean)
              .join(" · ") || undefined
          }
        />
        {egp?.profit != null && (
          <Kpi
            icon={Coins}
            label="مكسب الحجوزات"
            value={money(egp.profit)}
            tone="gold"
            sub={`${pct(egp.profit, egp.sold)}% من المبيعات`}
          />
        )}
        <Kpi
          icon={CalendarCheck}
          label="الحجوزات"
          value={String(b.count)}
          sub={`${b.live} شغال · ${b.cancelled} اتلغى`}
        />
        <Kpi icon={BriefcaseBusiness} label="الخدمات" value={String(b.services)} sub="خدمة" />
        <Kpi icon={Wallet} label="المحصّل من حجوزاته" value={egp ? money(egp.paid) : "—"} />
        <Kpi
          icon={Percent}
          label="نسبة التحصيل"
          value={rate != null ? `${rate}%` : "—"}
          bar={rate ?? undefined}
        />
        <Kpi
          icon={HandCoins}
          label="المتبقي على العملاء (الآن)"
          value={owed ? money(owed.left) : "0"}
          tone={owed ? "warn" : undefined}
          sub={owed ? `على ${owed.bookings} حجز بيتابعها` : "مفيش فلوس متأخرة"}
        />
      </section>

      <section
        aria-label="تحليلات المبيعات والحجوزات"
        className="grid min-w-0 items-stretch gap-3 [grid-template-columns:repeat(auto-fit,minmax(min(100%,19rem),1fr))]"
      >
        <Panel icon={ChartColumn} title="الحجوزات والمكالمات شهريًا" note={fewMonths ?? undefined}>
          {o.months.length === 0 ? (
            <p className="text-sm text-muted-foreground">لسه مفيش أرقام.</p>
          ) : (
            <div className="h-40 min-w-0" dir="ltr">
              <ResponsiveContainer>
                <BarChart data={data} margin={{ top: 6, right: 4, left: -18, bottom: 0 }}>
                  <CartesianGrid vertical={false} stroke="#e8eaf4" strokeDasharray="4 4" />
                  <XAxis dataKey="label" tickLine={false} axisLine={false} tick={AXIS} />
                  <YAxis
                    tickLine={false}
                    axisLine={false}
                    tick={AXIS}
                    width={40}
                    allowDecimals={false}
                  />
                  <Tooltip cursor={{ fill: "#f1f2fa" }} contentStyle={TOOLTIP_STYLE} />
                  <Legend iconType="square" height={22} wrapperStyle={{ fontSize: 12 }} />
                  <Bar
                    dataKey="bookings"
                    name="حجوزات"
                    fill={TEAL}
                    radius={[5, 5, 0, 0]}
                    isAnimationActive={false}
                    maxBarSize={barSize}
                  />
                  <Bar
                    dataKey="calls"
                    name="مكالمات"
                    fill={AMBER}
                    radius={[5, 5, 0, 0]}
                    isAnimationActive={false}
                    maxBarSize={barSize}
                  />
                  <Bar
                    dataKey="won"
                    name="اتقفلوا"
                    fill={GREEN}
                    radius={[5, 5, 0, 0]}
                    isAnimationActive={false}
                    maxBarSize={barSize}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </Panel>

        <Panel
          icon={ChartLine}
          title={`المبيعات${hasProfit ? " والمكسب" : ""} شهريًا`}
          note="آخر 24 شهر بغض النظر عن الفترة؛ الشهر = شهر إنشاء الحجز، بالجنيه بس."
        >
          {o.months.length === 0 ? (
            <p className="text-sm text-muted-foreground">لسه مفيش أرقام.</p>
          ) : (
            <div className="h-40 min-w-0" dir="ltr">
              <ResponsiveContainer>
                <ComposedChart data={data} margin={{ top: 6, right: 4, left: -8, bottom: 0 }}>
                  <CartesianGrid vertical={false} stroke="#e8eaf4" strokeDasharray="4 4" />
                  <XAxis dataKey="label" tickLine={false} axisLine={false} tick={AXIS} />
                  <YAxis
                    tickLine={false}
                    axisLine={false}
                    tick={AXIS}
                    width={46}
                    tickFormatter={(v: number) =>
                      v >= 1e6
                        ? `${(v / 1e6).toFixed(1)}M`
                        : v >= 1e3
                          ? `${Math.round(v / 1e3)}K`
                          : String(v)
                    }
                  />
                  <Tooltip
                    cursor={{ fill: "#f1f2fa" }}
                    formatter={(v: number) => Math.round(v).toLocaleString("en-US")}
                    contentStyle={TOOLTIP_STYLE}
                  />
                  <Legend iconType="square" height={22} wrapperStyle={{ fontSize: 12 }} />
                  <Bar
                    dataKey="sold"
                    name="مبيعات"
                    fill={TEAL}
                    radius={[5, 5, 0, 0]}
                    isAnimationActive={false}
                    maxBarSize={barSize + 14}
                  />
                  {hasProfit && (
                    <Line
                      dataKey="profit"
                      name="مكسب"
                      stroke="#f5a524"
                      strokeWidth={2}
                      dot={{ r: 3, fill: "#fff", stroke: "#f5a524", strokeWidth: 2 }}
                      type="monotone"
                      isAnimationActive={false}
                    />
                  )}
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          )}
        </Panel>

        <Panel icon={ChartPie} title="المبيعات حسب نوع الخدمة">
          {b.kinds.length === 0 ? (
            <p className="text-sm text-muted-foreground">مفيش مبيعات في الفترة دي.</p>
          ) : (
            <div className="grid min-w-0 items-center gap-3 sm:grid-cols-[minmax(0,1.15fr)_minmax(8.5rem,0.85fr)]">
              <ul className="min-w-0 divide-y divide-border/70">
                {b.kinds.map((k, i) => {
                  const share = serviceTotal > 0 ? (100 * k.sold) / serviceTotal : 0;
                  return (
                    <li
                      key={`${k.kind}-${k.currency}`}
                      className="flex min-w-0 items-center gap-2 py-1.5"
                    >
                      <span
                        className="size-2.5 shrink-0 rounded-full"
                        style={{
                          background: showServiceDonut
                            ? SERVICE_COLORS[i % SERVICE_COLORS.length]
                            : TEAL,
                        }}
                        aria-hidden
                      />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[13px] font-bold">
                          {KIND_AR[k.kind] ?? k.kind}
                        </span>
                        <span className="block truncate text-[11px] text-muted-foreground">
                          {money(k.sold, k.currency)} · {k.services} خدمة
                        </span>
                      </span>
                      {showServiceDonut && (
                        <span className="shrink-0 text-xs font-bold tabular-nums" dir="ltr">
                          {share > 0 && share < 0.1
                            ? "<0.1"
                            : share < 1
                              ? share.toFixed(2)
                              : share.toFixed(1)}
                          %
                        </span>
                      )}
                    </li>
                  );
                })}
              </ul>
              {showServiceDonut && (
                <div className="relative mx-auto h-40 w-full max-w-[190px] min-w-0" dir="ltr">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={serviceChartData}
                        dataKey="value"
                        nameKey="name"
                        cx="50%"
                        cy="50%"
                        innerRadius="64%"
                        outerRadius="90%"
                        paddingAngle={serviceChartData.length > 1 ? 0.8 : 0}
                        stroke="none"
                        isAnimationActive={false}
                      >
                        {serviceChartData.map((entry, i) => (
                          <Cell key={entry.key} fill={SERVICE_COLORS[i % SERVICE_COLORS.length]} />
                        ))}
                      </Pie>
                      <Tooltip
                        formatter={(value: number) => money(value, serviceCurrency)}
                        contentStyle={TOOLTIP_STYLE}
                      />
                    </PieChart>
                  </ResponsiveContainer>
                  <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
                    <span className="text-[10px] text-muted-foreground">إجمالي المبيعات</span>
                    <strong className="max-w-[110px] break-words text-[0.95rem] font-extrabold tabular-nums">
                      {Math.round(serviceTotal).toLocaleString("en-US")}
                    </strong>
                    <span className="text-[10px] text-muted-foreground">
                      {serviceCurrency === "EGP" ? "ج.م" : serviceCurrency}
                    </span>
                  </div>
                </div>
              )}
            </div>
          )}
        </Panel>
      </section>

      <section
        aria-label="العمليات والعملاء والإنتاجية"
        className="grid min-w-0 items-stretch gap-3 [grid-template-columns:repeat(auto-fit,minmax(min(100%,19rem),1fr))]"
      >
        <Panel
          icon={ClipboardList}
          title="الحجوزات دلوقتي"
          note={`بيتابع ${b.following} حجز شغال — منهم ${b.waiting_supplier} مستنيين تأكيد المورد. مراحل الخدمات اللي عملها في الفترة:`}
        >
          {STAGE_ORDER.some((k) => b.stages[k]) ? (
            <Bars
              rows={STAGE_ORDER.filter((k) => b.stages[k]).map((k) => ({
                key: k,
                label: STAGE_AR[k] ?? k,
                value: b.stages[k] ?? 0,
                text: `${b.stages[k]} خدمة`,
                color: STAGE_COLOR[k],
              }))}
            />
          ) : (
            <p className="text-sm text-muted-foreground">مفيش خدمات في الفترة دي.</p>
          )}
        </Panel>

        <Panel icon={UserRound} title="العملاء المحتملين والمكالمات">
          <div className="grid grid-cols-2 gap-2">
            <Mini
              icon={PhoneCall}
              label="مكالمات"
              value={`${o.crm.calls} (${o.crm.answered} ردّوا)`}
            />
            <Mini
              icon={UserRoundCheck}
              label="مهتمين / عروض"
              hint="عدد المكالمات بالنتيجة دي"
              value={`${o.crm.interested} / ${o.crm.quotes}`}
            />
            <Mini icon={CircleCheck} label="اتقفلوا وبقوا عملاء" value={String(o.crm.won)} />
            <Mini icon={UserRound} label="عملاء محتملين ضافهم" value={String(o.crm.leads_added)} />
          </div>
          {lateFollow > 0 && (
            <p className="mt-2 flex items-center gap-1.5 rounded-lg bg-[#fff4d6] px-2.5 py-1.5 text-xs font-semibold text-[#8a5a00]">
              <CalendarClock className="size-3.5 shrink-0" aria-hidden />
              متابعات متأخرة (الآن): <b className="tabular-nums">{lateFollow}</b>
            </p>
          )}
        </Panel>

        <Panel icon={CalendarCheck} title="الحضور والإنتاجية">
          <div className="grid grid-cols-2 gap-2">
            <Mini icon={CalendarCheck} label="أيام حضور" value={`${o.attendance.days} يوم`} />
            <Mini
              icon={CalendarClock}
              label="أيام تأخير"
              value={String(o.attendance.late)}
              warn={o.attendance.late > 0}
            />
            <Mini icon={Clock3} label="دقائق التأخير" value={String(o.attendance.late_min)} />
            <Mini icon={CircleX} label="أيام إجازة" value={`${o.attendance.leave_days} يوم`} />
          </div>
          <p className="mt-2 flex items-start gap-1.5 text-[11px] leading-5 text-muted-foreground">
            <TriangleAlert className="mt-0.5 size-3 shrink-0 text-[#c77d0a]" aria-hidden />
            التأخير محسوب من 9:00 الصبح لكل الموظفين (مفيش ورديات لكل موظف لسه).
          </p>
        </Panel>
      </section>

      <details className={cn(card, "group px-4 py-2.5")}>
        <summary className="flex cursor-pointer list-none items-center gap-2 text-sm font-bold focus-visible:outline-2 focus-visible:outline-primary">
          <PhoneCall className="size-4 text-primary" aria-hidden />
          تفاصيل المكالمات والمتابعة
          <span className="text-xs font-normal text-muted-foreground">
            نتايج المكالمات · أسباب عدم الاهتمام · مراحل العملاء المحتملين
          </span>
          <ChevronDown
            className="ms-auto size-4 text-muted-foreground transition-transform group-open:rotate-180"
            aria-hidden
          />
        </summary>
        <div className="mt-3 space-y-3 border-t border-border pt-3">
          <div className="flex flex-wrap gap-1.5">
            {STAGES.map((s) => (
              <span
                key={s.key}
                className="rounded-full border border-border bg-muted px-2.5 py-1 text-xs"
              >
                {s.label}: <b className="tabular-nums">{o.crm.stages[s.key] ?? 0}</b>
              </span>
            ))}
            <span className="rounded-full border border-border bg-muted px-2.5 py-1 text-xs">
              متابعات متأخرة (الآن): <b className="tabular-nums">{o.crm.due}</b>
            </span>
          </div>
          {(outcomes.length > 0 || o.crm.reasons.length > 0) && (
            <div className="grid min-w-0 items-start gap-4 md:grid-cols-2">
              {outcomes.length > 0 && (
                <div>
                  <h4 className="mb-2 text-sm font-bold">نتايج المكالمات في الفترة</h4>
                  <Bars
                    rows={outcomes.map(([k, n]) => ({
                      key: k,
                      label: OUTCOME_LABEL[k] ?? k,
                      value: n,
                      text: String(n),
                    }))}
                  />
                </div>
              )}
              {o.crm.reasons.length > 0 && (
                <div>
                  <h4 className="mb-2 text-sm font-bold">ليه مش مهتمين</h4>
                  <Bars
                    rows={o.crm.reasons.map((r) => ({
                      key: r.reason,
                      label: r.reason,
                      value: r.count,
                      text: String(r.count),
                      color: "#f0455a",
                    }))}
                  />
                </div>
              )}
            </div>
          )}
        </div>
      </details>

      <section
        aria-label="السجلات والتفاصيل"
        className="grid min-w-0 items-start gap-3 lg:grid-cols-2 min-[1500px]:grid-cols-[1.5fr_1fr_1fr]"
      >
        <Panel
          icon={ChartColumn}
          title="شهر بشهر"
          className="lg:col-span-2 min-[1500px]:col-span-1"
        >
          {o.months.length === 0 ? (
            <p className="text-sm text-muted-foreground">لسه مفيش أرقام.</p>
          ) : (
            <MonthsTable months={o.months} hasProfit={hasProfit} />
          )}
        </Panel>

        <Panel icon={Activity} title="آخر نشاط عملاء محتملين">
          {o.recent.activities.length === 0 ? (
            <p className="text-sm text-muted-foreground">مفيش مكالمات لسه.</p>
          ) : (
            <>
              <ul className="min-w-0 divide-y divide-border/70 text-sm">
                {activityShown.map((a, i) => (
                  <li key={`${a.lead_id}-${a.at}-${i}`}>
                    <Link
                      to="/crm"
                      search={{ open: a.lead_id }}
                      className="flex min-w-0 items-start justify-between gap-3 rounded-lg px-1 py-2 transition-colors hover:bg-[var(--accent)] focus-visible:outline-2 focus-visible:outline-primary"
                    >
                      <span className="min-w-0">
                        <span className="font-bold">{a.lead}</span>
                        <span className="text-muted-foreground">
                          {" "}
                          – {OUTCOME_LABEL[a.outcome] ?? (a.kind === "note" ? "ملاحظة" : a.kind)}
                        </span>
                        {a.note && (
                          <span className="block truncate text-xs text-muted-foreground">
                            {a.note}
                          </span>
                        )}
                      </span>
                      <span className="flex shrink-0 items-center gap-1 text-[11px] text-muted-foreground">
                        <Clock className="size-3" aria-hidden />
                        {dayAr(a.at)}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
              {o.recent.activities.length > 3 && (
                <ExpandButton open={allActivity} onClick={() => setAllActivity((v) => !v)}>
                  {allActivity ? "عرض أقل" : `عرض جميع الأنشطة (${o.recent.activities.length})`}
                </ExpandButton>
              )}
            </>
          )}
        </Panel>

        <Panel icon={CalendarCheck} title="آخر حجوزاته">
          {o.recent.bookings.length === 0 ? (
            <p className="text-sm text-muted-foreground">مفيش حجوزات.</p>
          ) : (
            <>
              <div className="overflow-hidden rounded-xl">
                <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] gap-x-3 bg-muted px-2 py-1.5 text-[11px] font-semibold text-muted-foreground">
                  <span>رقم الحجز</span>
                  <span>الوصف</span>
                  <span>التاريخ</span>
                </div>
                <ul className="min-w-0 divide-y divide-border/70 text-sm">
                  {bookingsShown.map((x) => (
                    <li key={x.id}>
                      <Link
                        to="/booking-stages"
                        search={{ open: x.id }}
                        className="grid min-w-0 grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-3 px-2 py-2 transition-colors hover:bg-[var(--accent)] focus-visible:outline-2 focus-visible:outline-primary"
                      >
                        <span className="font-bold tabular-nums" dir="ltr">
                          {x.ref}
                        </span>
                        <span className="min-w-0 truncate text-[13px]">
                          {[x.customer, x.guest].filter(Boolean).join(" · ")}
                          {x.demo && (
                            <span className="ms-1 rounded bg-amber-100 px-1.5 text-[0.7rem] text-amber-800">
                              تجريبي
                            </span>
                          )}
                        </span>
                        <span className="text-[11px] text-muted-foreground">{dayAr(x.at)}</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
              {o.recent.bookings.length > 3 && (
                <ExpandButton open={allBookings} onClick={() => setAllBookings((v) => !v)}>
                  {allBookings ? "عرض أقل" : `عرض جميع الحجوزات (${o.recent.bookings.length})`}
                </ExpandButton>
              )}
            </>
          )}
        </Panel>
      </section>

      <p className="px-1 text-[11px] leading-5 text-muted-foreground">
        الفترة: <b className="text-foreground">{periodText}</b> — الحجوزات بتتحسب بتاريخ إنشائها،
        والبيعة لاللي عمل الحجز.
        {o.data_from && ` أقدم بيانات للموظف ده: ${dayAr(o.data_from)}.`}
      </p>
    </div>
  );
}

/** One cell of the profile strip: small icon + label over the value, separated by a thin rule. */
function Fact({
  icon: I,
  k,
  v,
  sub,
  ltr,
  title,
}: {
  icon?: LucideIcon;
  k: string;
  v: string;
  sub?: string | undefined;
  ltr?: boolean;
  title?: string | undefined;
}) {
  return (
    <div className="min-w-0 border-border px-4 first:ps-0 [&:not(:first-child)]:border-s">
      <dt className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
        {I && <I className="size-3.5" aria-hidden />}
        {k}
      </dt>
      <dd
        className="max-w-[16rem] truncate text-[13px] font-semibold"
        dir={ltr ? "ltr" : undefined}
        title={title ?? v}
      >
        {v}
        {sub && (
          <span className="ms-1.5 text-[11px] font-normal text-muted-foreground">· {sub}</span>
        )}
      </dd>
    </div>
  );
}
