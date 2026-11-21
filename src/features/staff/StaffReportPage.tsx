// «تقرير الموظفين» (owner 2026-11-21): the general manager picks any employee and sees everything about him
// since he joined — calls and leads, bookings and money, attendance, month by month — from `staff_overview`.
// Phase 1 after the audit (2026-11-21): a period, the demo switch, bookings after grouping, average, collected,
// what customers still owe (on the bookings he follows), sales by service kind, stages, call outcomes.
import { useMemo, useState, type ReactNode } from "react";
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
  CalendarCheck,
  CalendarClock,
  CalendarDays,
  ChartColumn,
  ChartLine,
  ChartNoAxesCombined,
  ChartPie,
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
  Phone,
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
import { Input } from "@/components/ui/input";
import { ErrorBox, Loading, PageHeader } from "@/components/app/ui";
import { ChevronDown } from "lucide-react";
import { PersonAvatar } from "@/components/app/PersonAvatar";
import { fold } from "@/features/new-booking/hotel-search";
import { staffListQuery, staffOverviewQuery, type StaffOverview } from "@/features/crm/api";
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

const dayAr = (d: string | null) =>
  d
    ? new Date(`${d.slice(0, 10)}T12:00:00Z`).toLocaleDateString("ar-EG", {
        day: "numeric",
        month: "long",
        year: "numeric",
      })
    : "";

const monthAr = (m: string) =>
  new Date(`${m.slice(0, 7)}-15T12:00:00Z`).toLocaleDateString("ar-EG", {
    month: "short",
    year: "2-digit",
  });

export function StaffReportPage({
  id,
  onPick,
}: {
  id: string | undefined;
  onPick: (id: string) => void;
}) {
  const list = useQuery(staffListQuery);
  const [q, setQ] = useState("");
  const [off, setOff] = useState(false);
  const staff = useMemo(() => {
    const k = fold(q.trim());
    return (list.data ?? []).filter(
      (s) => (off || s.active) && (!k || fold(`${s.name} ${s.roles.join(" ")}`).includes(k)),
    );
  }, [list.data, q, off]);
  const current = id ?? staff[0]?.id;
  const cur = (list.data ?? []).find((s) => s.id === current);
  return (
    <div className="space-y-3">
      <div className="relative overflow-hidden rounded-2xl border border-primary/15 px-5 py-3">
        <img
          src="/customer-profile/customers-banner.webp"
          alt=""
          aria-hidden="true"
          decoding="async"
          draggable={false}
          onError={(e) => (e.currentTarget.style.display = "none")}
          className="pointer-events-none absolute inset-0 size-full select-none object-cover object-[0%_14%]"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-gradient-to-l from-background from-0% via-background/80 via-38% to-transparent to-62%"
        />
        <div className="relative lg:w-[52%]">
          <PageHeader
            title="تقرير الموظفين"
            description="اختار أي موظف وشوف كل حاجة عنه من أول ما جه: مكالماته وعملاؤه المحتملين، حجوزاته وفلوسها، حضوره، شهر بشهر."
          />
        </div>
      </div>
      {list.error ? (
        <ErrorBox error={list.error} />
      ) : !list.data ? (
        <Loading label="جارٍ التحميل" />
      ) : (
        <div className="space-y-3">
          <details className="vx-card group rounded-2xl border border-primary/15 bg-card">
            <summary className="flex cursor-pointer list-none items-center gap-3 px-4 py-2.5 text-sm">
              <span className="text-xs font-semibold text-muted-foreground">الموظف</span>
              {cur && <PersonAvatar name={cur.name} path={cur.avatar_path} size={28} />}
              <span className="font-semibold">{cur?.name ?? "اختار موظف"}</span>
              <span className="text-xs text-muted-foreground">
                {cur ? (cur.roles[0] ?? cur.job_title) : ""}
              </span>
              <ChevronDown className="ms-auto size-4 text-muted-foreground transition-transform group-open:rotate-180" />
            </summary>
            <div className="border-t border-primary/15 p-3">
              <div className="relative mb-2 max-w-sm">
                <Search className="pointer-events-none absolute start-3 top-2.5 size-4 text-muted-foreground" />
                <Input
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                  placeholder="دوّر على موظف"
                  className="ps-9"
                />
              </div>
              <ul className="grid max-h-64 gap-0.5 overflow-y-auto sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                {staff.map((s) => (
                  <li key={s.id}>
                    <button
                      type="button"
                      onClick={() => onPick(s.id)}
                      className={cn(
                        "flex w-full items-center gap-2.5 rounded-xl px-2 py-1.5 text-start transition-colors focus-visible:outline-2 focus-visible:outline-primary",
                        s.id === current
                          ? "bg-primary/12 ring-1 ring-primary/40"
                          : "hover:bg-muted",
                      )}
                    >
                      <PersonAvatar name={s.name} path={s.avatar_path} size={34} />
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
              </ul>
              <label className="mt-2 flex items-center gap-2 px-1 text-xs text-muted-foreground">
                <input type="checkbox" checked={off} onChange={(e) => setOff(e.target.checked)} />
                اعرض اللي مشيوا كمان
              </label>
            </div>
          </details>
          {current ? (
            <Overview id={current} />
          ) : (
            <p className="text-muted-foreground">مفيش موظفين.</p>
          )}
        </div>
      )}
    </div>
  );
}

const card =
  "vx-card min-w-0 rounded-2xl border border-primary/15 bg-card p-4 shadow-sm transition-colors hover:border-primary/35";

function Panel({
  icon: I,
  title,
  note,
  action,
  className,
  children,
}: {
  icon: LucideIcon;
  title: string;
  note?: string | undefined;
  action?: ReactNode;
  className?: string | undefined;
  children: ReactNode;
}) {
  return (
    <section className={cn(card, "min-w-0 overflow-hidden", className)}>
      <div className="mb-4 flex min-w-0 flex-wrap items-center gap-2.5 border-b border-border/50 pb-3">
        <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-primary/12 text-primary">
          <I className="size-[18px]" aria-hidden />
        </span>
        <h3 className="min-w-0 flex-1 text-sm font-bold leading-6 tracking-normal sm:text-base">
          {title}
        </h3>
        {action && <span className="shrink-0 text-xs">{action}</span>}
      </div>
      {note && <p className="-mt-1 mb-3 text-xs text-muted-foreground">{note}</p>}
      {children}
    </section>
  );
}

function Kpi({
  icon: I,
  label,
  value,
  sub,
  tone,
  bar,
}: {
  icon: LucideIcon;
  label: string;
  value: string;
  sub?: string | undefined;
  tone?: "gold" | "teal" | "warn" | undefined;
  bar?: number | undefined;
}) {
  return (
    <div
      className={cn(
        "vx-card flex min-h-[132px] min-w-0 flex-col rounded-2xl border p-3.5 shadow-sm transition-colors duration-150 hover:border-primary/40",
        tone === "warn" ? "border-amber-500/50 bg-amber-500/10" : "border-primary/15 bg-card",
      )}
    >
      <p className="flex min-w-0 items-center gap-1.5 text-xs font-semibold leading-5 text-muted-foreground">
        <span className="grid size-7 shrink-0 place-items-center rounded-lg bg-primary/12 text-primary">
          <I className="size-4" aria-hidden />
        </span>
        <span className="min-w-0 leading-snug">{label}</span>
      </p>
      <div
        className={cn(
          "mt-3 min-w-0 font-extrabold leading-tight tracking-tight tabular-nums",
          tone === "gold" && "text-gold",
          tone === "teal" && "text-primary",
        )}
      >
        {(() => {
          const parts = value.match(/^([\d,]+(?:\.\d+)?)\s*(ج\.م|EGP|USD|EUR|SAR|AED)?$/);
          return parts ? (
            <div className="flex min-w-0 flex-wrap items-baseline gap-x-1.5 gap-y-0.5">
              <span
                className="max-w-full whitespace-nowrap text-[clamp(0.82rem,1.08vw,1.5rem)]"
                dir="ltr"
              >
                {parts[1]}
              </span>
              {parts[2] && (
                <span className="shrink-0 text-[0.7rem] font-bold opacity-80">{parts[2]}</span>
              )}
            </div>
          ) : (
            <span className="block min-w-0 break-words text-[clamp(1rem,1.4vw,1.6rem)]" dir="auto">
              {value}
            </span>
          );
        })()}
      </div>
      {bar != null && (
        <div className="mt-2 h-1.5 rounded-full bg-muted">
          <div
            className="h-full rounded-full bg-primary"
            style={{ width: `${Math.max(0, Math.min(100, bar))}%` }}
          />
        </div>
      )}
      {sub && (
        <p className="mt-auto pt-2 text-[0.7rem] leading-5 text-muted-foreground [overflow-wrap:anywhere]">
          {sub}
        </p>
      )}
    </div>
  );
}

function Mini({
  icon: I,
  label,
  value,
  warn,
  hint,
}: {
  icon: LucideIcon;
  label: string;
  value: string;
  warn?: boolean | undefined;
  hint?: string | undefined;
}) {
  return (
    <div
      className={cn(
        "min-w-0 rounded-xl border bg-muted/20 p-3",
        warn && "border-amber-500/50 bg-amber-500/5",
      )}
    >
      <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
        <I className="size-3.5" aria-hidden />
        <span className="min-w-0 leading-snug">{label}</span>
      </p>
      <p className="mt-0.5 text-lg font-bold tabular-nums">{value}</p>
      {hint && <p className="text-[0.7rem] text-muted-foreground">{hint}</p>}
    </div>
  );
}

function Overview({ id }: { id: string }) {
  const [period, setPeriod] = useState<PeriodKey>("all");
  const [custom, setCustom] = useState<[string, string]>(["", ""]);
  const [demo, setDemo] = useState(true);
  const [from, to] =
    period === "custom" ? [custom[0] || null, custom[1] || null] : periodRange(period);
  const q = useQuery({ ...staffOverviewQuery(id, from, to, demo), placeholderData: (x) => x });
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
  const chartColors = ["var(--primary)", "var(--gold)", "#5DAEE6", "#A78BFA", "#54BF9A", "#F48C83"];
  return (
    <div className={cn("min-w-0 space-y-3", q.isFetching && "opacity-70 transition-opacity")}>
      <section className={cn(card, "space-y-2.5")}>
        <div className="flex flex-wrap items-center gap-2">
          <CalendarDays className="size-4 text-primary" aria-hidden />
          {PERIODS.map(([k, l]) => (
            <button
              key={k}
              type="button"
              onClick={() => setPeriod(k)}
              className={cn(
                "rounded-full border px-3 py-1.5 text-sm transition-colors focus-visible:outline-2 focus-visible:outline-primary",
                period === k
                  ? "border-primary bg-primary font-semibold text-primary-foreground"
                  : "bg-muted/20 hover:border-primary/40 hover:bg-primary/8",
              )}
            >
              {l}
            </button>
          ))}
          <span className="flex items-center gap-1 text-sm">
            <Input
              type="date"
              aria-label="من"
              className="h-9 w-auto"
              value={custom[0]}
              onChange={(e) => {
                setCustom([e.target.value, custom[1]]);
                setPeriod("custom");
              }}
            />
            <span className="text-muted-foreground">لـ</span>
            <Input
              type="date"
              aria-label="إلى"
              className="h-9 w-auto"
              value={custom[1]}
              onChange={(e) => {
                setCustom([custom[0], e.target.value]);
                setPeriod("custom");
              }}
            />
          </span>
          <span className="ms-auto">
            <DemoSwitch on={demo} onChange={setDemo} />
          </span>
        </div>
        <p className="text-xs text-muted-foreground">
          الفترة: <b className="text-foreground">{periodText}</b> — الحجوزات بتتحسب بتاريخ إنشائها،
          والبيعة لاللي عمل الحجز.
          {o.data_from && ` أقدم بيانات للموظف ده: ${dayAr(o.data_from)}.`}
        </p>
        {demo && b.demo > 0 && (
          <p className="flex items-center gap-1.5 rounded-lg border border-amber-400/40 bg-amber-400/10 px-3 py-2 text-sm text-amber-800 dark:text-amber-300">
            <FlaskConical className="size-4 shrink-0" />
            {b.demo} من الحجوزات دي لعملاء تجريبيين وداخلين في الأرقام — اقفل «البيانات التجريبية»
            عشان تشوف الحقيقي بس.
          </p>
        )}
      </section>

      <section className={cn(card, "flex flex-wrap items-center gap-x-6 gap-y-3")}>
        <div className="flex min-w-0 items-center gap-4">
          <PersonAvatar name={p.name} path={p.avatar_path} size={68} />
          <div className="min-w-0">
            <h2 className="text-xl font-bold leading-tight sm:text-2xl">{p.name}</h2>
            <p className="text-sm text-muted-foreground">
              {[p.job_title, p.department, ...p.roles].filter(Boolean).join(" · ")}
            </p>
            {!p.active && (
              <span className="mt-1 inline-block rounded-full bg-bad/15 px-2 py-0.5 text-xs text-bad">
                موقوف
              </span>
            )}
          </div>
        </div>
        <div className="min-w-48 flex-1 border-s border-border/70 ps-4 text-sm">
          <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <CalendarDays className="size-3.5" aria-hidden />
            معانا من
          </p>
          <p>
            <b>{tenure(since)}</b>
            <span className="text-muted-foreground"> — من {dayAr(since)}</span>
          </p>
          {!p.hire_date && (
            <p className="mt-0.5 flex items-start gap-1 text-xs text-amber-700 dark:text-amber-300">
              <TriangleAlert className="mt-0.5 size-3 shrink-0" aria-hidden />
              تاريخ التعيين مش متسجل في بيانات الموظف — المدة محسوبة من يوم فتح حسابه على السيستم.
            </p>
          )}
        </div>
        <dl className="grid min-w-0 flex-[1.2] grid-cols-2 gap-x-5 gap-y-2 border-s border-border/70 ps-4 text-sm">
          {p.employee_no && <Kv k="الرقم الوظيفي" v={p.employee_no} />}
          {p.manager && <Kv k="المدير المباشر" v={p.manager} />}
          {p.phone && <Kv k="التليفون" v={p.phone} ltr />}
          {p.email && (
            <div className="min-w-0">
              <dt className="flex items-center gap-1 text-xs text-muted-foreground">
                <Mail className="size-3" aria-hidden />
                الإيميل
              </dt>
              <dd className="truncate font-medium" dir="ltr">
                {p.email}
              </dd>
            </div>
          )}
        </dl>
      </section>

      <div className="space-y-3">
        <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-4 gap-y-1 border-b border-primary/20 pb-2">
          <h3 className="text-base font-bold leading-7 tracking-normal sm:text-lg">
            نظرة عامة على الأداء
          </h3>
          <p className="text-xs text-muted-foreground">
            المبيعات والحجوزات حسب الفترة · المتبقي على العملاء الآن
          </p>
        </div>
        <div className="grid min-w-0 grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 2xl:grid-cols-8">
          <Kpi
            icon={ChartColumn}
            label="المبيعات"
            value={egp ? money(egp.sold) : "—"}
            sub={
              [
                egp?.avg != null
                  ? `متوسط قيمة الحجز ${money(egp.avg)} (المبيعات ÷ ${egp.bookings} حجز شغال)`
                  : null,
                ...others.map((m) => money(m.sold, m.currency)),
              ]
                .filter(Boolean)
                .join(" · ") || "من غير الملغي"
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
            icon={BriefcaseBusiness}
            label="الحجوزات"
            value={String(b.count)}
            sub={`${b.live} شغال · ${b.cancelled} اتلغى`}
          />
          <Kpi icon={Layers3} label="الخدمات" value={String(b.services)} sub="خدمة" />
          <Kpi icon={Wallet} label="المحصّل من حجوزاته" value={egp ? money(egp.paid) : "—"} />
          <Kpi
            icon={ChartPie}
            label="نسبة التحصيل"
            value={rate != null ? `${rate}%` : "—"}
            bar={rate ?? undefined}
          />
          <Kpi
            icon={HandCoins}
            label="المتبقي على العملاء (الآن)"
            value={owed ? money(owed.left) : "0"}
            tone={owed ? "warn" : undefined}
            sub={
              owed ? `على ${owed.bookings} حجز بيتابعها` : "مفيش فلوس متأخرة على حجوزات بيتابعها"
            }
          />
        </div>
      </div>
      <div className="space-y-3">
        <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-4 gap-y-1 border-b border-primary/20 pb-2">
          <h3 className="text-base font-bold leading-7 tracking-normal sm:text-lg">
            تحليلات المبيعات والحجوزات
          </h3>
          <p className="text-xs text-muted-foreground">المبيعات حسب نوع الخدمة والتغير الشهري</p>
        </div>
        <div className="grid min-w-0 gap-3 [grid-template-columns:repeat(auto-fit,minmax(min(100%,300px),1fr))]">
          <Panel icon={ChartPie} title="المبيعات حسب نوع الخدمة">
            {b.kinds.length === 0 ? (
              <p className="text-sm text-muted-foreground">مفيش مبيعات في الفترة دي.</p>
            ) : (
              <div className="grid min-w-0 items-center gap-3 sm:grid-cols-[minmax(112px,0.85fr)_minmax(0,1.15fr)]">
                {showServiceDonut && (
                  <div className="relative mx-auto h-44 w-full max-w-[220px] min-w-0" dir="ltr">
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie
                          data={serviceChartData}
                          dataKey="value"
                          nameKey="name"
                          cx="50%"
                          cy="50%"
                          innerRadius="59%"
                          outerRadius="82%"
                          paddingAngle={serviceChartData.length > 1 ? 0.8 : 0}
                          stroke="none"
                          isAnimationActive={false}
                        >
                          {serviceChartData.map((entry, i) => (
                            <Cell key={entry.key} fill={chartColors[i % chartColors.length]} />
                          ))}
                        </Pie>
                        <Tooltip
                          formatter={(value: number) => money(value, serviceCurrency)}
                          contentStyle={{
                            backgroundColor: "var(--card)",
                            border: "1px solid var(--border)",
                            borderRadius: 10,
                            color: "var(--foreground)",
                          }}
                        />
                      </PieChart>
                    </ResponsiveContainer>
                    <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
                      <span className="text-[10px] text-muted-foreground">إجمالي المبيعات</span>
                      <strong className="max-w-[110px] break-words text-[clamp(0.75rem,1vw,0.92rem)] font-extrabold tabular-nums">
                        {Math.round(serviceTotal).toLocaleString("en-US")}
                      </strong>
                      <span className="text-[10px] text-muted-foreground">
                        {serviceCurrency === "EGP" ? "ج.م" : serviceCurrency}
                      </span>
                    </div>
                  </div>
                )}
                <div className={showServiceDonut ? "min-w-0" : "min-w-0 sm:col-span-2"}>
                  <ul className="space-y-2.5">
                    {b.kinds.map((k, i) => (
                      <li
                        key={`${k.kind}-${k.currency}`}
                        className="min-w-0 border-b border-border/40 pb-2 last:border-0"
                      >
                        <div className="flex min-w-0 items-center justify-between gap-3">
                          <span className="flex min-w-0 items-center gap-2 text-sm font-semibold">
                            <span
                              className="size-2.5 shrink-0 rounded-sm"
                              style={{
                                background: showServiceDonut
                                  ? chartColors[i % chartColors.length]
                                  : "var(--primary)",
                              }}
                              aria-hidden="true"
                            />
                            <span className="min-w-0 break-words">{KIND_AR[k.kind] ?? k.kind}</span>
                          </span>
                          {showServiceDonut && (
                            <span className="shrink-0 text-xs font-bold tabular-nums">
                              {serviceTotal > 0
                                ? (() => {
                                    const share = (100 * k.sold) / serviceTotal;
                                    return share > 0 && share < 0.1
                                      ? "<0.1"
                                      : share < 1
                                        ? share.toFixed(2)
                                        : share.toFixed(1);
                                  })()
                                : "0"}
                              %
                            </span>
                          )}
                        </div>
                        <div className="mt-1 text-xs text-muted-foreground">
                          {money(k.sold, k.currency)} · {k.services} خدمة
                        </div>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            )}
          </Panel>
          <Panel
            icon={ChartColumn}
            title={`المبيعات${hasProfit ? " والمكسب" : ""} شهريًا`}
            note="آخر 24 شهر بغض النظر عن الفترة؛ الشهر = شهر إنشاء الحجز، والمبالغ بالجنيه بس."
          >
            {o.months.length === 0 ? (
              <p className="text-sm text-muted-foreground">لسه مفيش أرقام.</p>
            ) : (
              <div>
                {data.length <= 2 && (
                  <p className="mb-2 text-[11px] text-muted-foreground">
                    {data.length === 1
                      ? "شهر واحد متاح من البيانات الفعلية."
                      : "شهران متاحان من البيانات الفعلية."}
                  </p>
                )}
                <div className="h-60 min-w-0 sm:h-64" dir="ltr">
                  <ResponsiveContainer>
                    <ComposedChart data={data} margin={{ top: 8, right: 4, left: 4, bottom: 0 }}>
                      <CartesianGrid
                        vertical={false}
                        stroke="var(--border)"
                        strokeDasharray="4 4"
                      />
                      <XAxis dataKey="label" tickLine={false} axisLine={false} fontSize={11} />
                      <YAxis
                        tickLine={false}
                        axisLine={false}
                        fontSize={11}
                        width={44}
                        tickFormatter={(v: number) =>
                          v >= 1e6
                            ? `${(v / 1e6).toFixed(1)}M`
                            : v >= 1e3
                              ? `${Math.round(v / 1e3)}K`
                              : String(v)
                        }
                      />
                      <Tooltip
                        cursor={{ fill: "var(--muted)" }}
                        formatter={(v: number) => Math.round(v).toLocaleString("en-US")}
                        contentStyle={{
                          backgroundColor: "var(--card)",
                          border: "1px solid var(--border)",
                          borderRadius: 10,
                          color: "var(--foreground)",
                        }}
                      />
                      <Legend wrapperStyle={{ fontSize: 12 }} />
                      <Bar
                        dataKey="sold"
                        name="مبيعات"
                        fill="var(--primary)"
                        radius={[6, 6, 0, 0]}
                        maxBarSize={data.length <= 2 ? 52 : 26}
                      />
                      {hasProfit && (
                        <Line
                          dataKey="profit"
                          name="مكسب"
                          stroke="var(--gold)"
                          strokeWidth={2.5}
                          dot={{ r: 3 }}
                          type="monotone"
                        />
                      )}
                    </ComposedChart>
                  </ResponsiveContainer>
                </div>
              </div>
            )}
          </Panel>
          <Panel icon={ChartLine} title="الحجوزات والمكالمات شهريًا">
            {o.months.length === 0 ? (
              <p className="text-sm text-muted-foreground">لسه مفيش أرقام.</p>
            ) : (
              <div>
                {data.length <= 2 && (
                  <p className="mb-2 text-[11px] text-muted-foreground">
                    {data.length === 1
                      ? "شهر واحد متاح من البيانات الفعلية."
                      : "شهران متاحان من البيانات الفعلية."}
                  </p>
                )}
                <div className="h-60 min-w-0 sm:h-64" dir="ltr">
                  <ResponsiveContainer>
                    <BarChart data={data} margin={{ top: 8, right: 4, left: 0, bottom: 0 }}>
                      <CartesianGrid
                        vertical={false}
                        stroke="var(--border)"
                        strokeDasharray="4 4"
                      />
                      <XAxis dataKey="label" tickLine={false} axisLine={false} fontSize={11} />
                      <YAxis
                        tickLine={false}
                        axisLine={false}
                        fontSize={11}
                        width={32}
                        allowDecimals={false}
                      />
                      <Tooltip
                        cursor={{ fill: "var(--muted)" }}
                        contentStyle={{
                          backgroundColor: "var(--card)",
                          border: "1px solid var(--border)",
                          borderRadius: 10,
                          color: "var(--foreground)",
                        }}
                      />
                      <Legend wrapperStyle={{ fontSize: 12 }} />
                      <Bar
                        dataKey="bookings"
                        name="حجوزات"
                        fill="var(--primary)"
                        radius={[6, 6, 0, 0]}
                        maxBarSize={data.length <= 2 ? 34 : 20}
                      />
                      <Bar
                        dataKey="calls"
                        name="مكالمات"
                        fill="var(--gold)"
                        radius={[6, 6, 0, 0]}
                        maxBarSize={data.length <= 2 ? 34 : 20}
                      />
                      <Bar
                        dataKey="won"
                        name="اتقفلوا"
                        fill="oklch(0.6 0.15 150)"
                        radius={[6, 6, 0, 0]}
                        maxBarSize={data.length <= 2 ? 34 : 20}
                      />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>
            )}
          </Panel>
        </div>
      </div>
      <div className="space-y-3">
        <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-4 gap-y-1 border-b border-primary/20 pb-2">
          <h3 className="text-base font-bold leading-7 tracking-normal sm:text-lg">
            العمليات والعملاء والإنتاجية
          </h3>
          <p className="text-xs text-muted-foreground">
            الحجوزات الجارية · نتائج المكالمات · الحضور
          </p>
        </div>
        <div className="grid min-w-0 items-stretch gap-3 lg:grid-cols-3 [&>section]:h-full">
          <Panel
            icon={ClipboardList}
            title="الحجوزات دلوقتي"
            note={`بيتابع ${b.following} حجز شغال — منهم ${b.waiting_supplier} مستنيين تأكيد المورد. مراحل الخدمات اللي عملها في الفترة:`}
          >
            <Bars
              rows={STAGE_ORDER.filter((k) => b.stages[k]).map((k) => ({
                key: k,
                label: STAGE_AR[k] ?? k,
                value: b.stages[k] ?? 0,
                text: `${b.stages[k]} خدمة`,
                tone:
                  k === "cancelled"
                    ? "bg-rose-500"
                    : k === "hotel_confirmation"
                      ? "bg-amber-500"
                      : undefined,
              }))}
            />
          </Panel>
          <Panel icon={Users} title="العملاء المحتملين والمكالمات">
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
              <Mini
                icon={UserRound}
                label="عملاء محتملين ضافهم"
                value={String(o.crm.leads_added)}
              />
              <Mini
                icon={CalendarClock}
                label="متابعات متأخرة (الآن)"
                value={String(o.crm.due)}
                warn={o.crm.due > 0}
              />
            </div>
            <div className="mt-3 flex flex-wrap gap-1.5">
              {STAGES.map((s) => (
                <span key={s.key} className={cn("rounded-full px-2.5 py-1 text-xs", s.tone)}>
                  {s.label}: <b className="tabular-nums">{o.crm.stages[s.key] ?? 0}</b>
                </span>
              ))}
            </div>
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
              <Mini icon={Clock3} label="دقايق التأخير" value={String(o.attendance.late_min)} />
              <Mini icon={CircleX} label="أيام إجازة" value={`${o.attendance.leave_days} يوم`} />
            </div>
            <p className="mt-3 flex items-start gap-1.5 rounded-lg border border-amber-400/40 bg-amber-400/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-300">
              <TriangleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden />
              التأخير محسوب من 9:00 الصبح لكل الموظفين (مفيش ورديات لكل موظف لسه).
            </p>
          </Panel>
        </div>
        {(Object.keys(o.crm.outcomes).length > 0 || o.crm.reasons.length > 0) && (
          <div className="grid min-w-0 items-start gap-3 md:grid-cols-2 [&>section]:max-w-[780px]">
            {Object.keys(o.crm.outcomes).length > 0 && (
              <Panel icon={PhoneCall} title="نتايج المكالمات في الفترة">
                <Bars
                  rows={Object.entries(o.crm.outcomes)
                    .sort((x, y) => y[1] - x[1])
                    .map(([k, n]) => ({
                      key: k,
                      label: OUTCOME_LABEL[k] ?? k,
                      value: n,
                      text: String(n),
                    }))}
                />
              </Panel>
            )}
            {o.crm.reasons.length > 0 && (
              <Panel icon={CircleX} title="ليه مش مهتمين">
                <Bars
                  rows={o.crm.reasons.map((r) => ({
                    key: r.reason,
                    label: r.reason,
                    value: r.count,
                    text: String(r.count),
                    tone: "bg-rose-500",
                  }))}
                />
              </Panel>
            )}
          </div>
        )}
      </div>
      <div className="space-y-3">
        <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-4 gap-y-1 border-b border-primary/20 pb-2">
          <h3 className="text-base font-bold leading-7 tracking-normal sm:text-lg">
            السجلات والتفاصيل
          </h3>
          <p className="text-xs text-muted-foreground">
            الأداء الشهري · آخر الحجوزات · نشاط العملاء المحتملين
          </p>
        </div>
        <Panel icon={ChartColumn} title="شهر بشهر">
          {o.months.length === 0 ? (
            <p className="text-sm text-muted-foreground">لسه مفيش أرقام.</p>
          ) : (
            <MonthsTable months={o.months} hasProfit={hasProfit} />
          )}
        </Panel>
        <div className="grid min-w-0 items-start gap-3 [grid-template-columns:repeat(auto-fit,minmax(min(100%,360px),1fr))]">
          <Panel icon={ClipboardList} title="آخر حجوزاته">
            {o.recent.bookings.length === 0 ? (
              <p className="text-sm text-muted-foreground">مفيش حجوزات.</p>
            ) : (
              <ul className="min-w-0 divide-y divide-border/60 text-sm">
                {o.recent.bookings.map((x) => (
                  <li key={x.id}>
                    <Link
                      to="/booking-stages"
                      search={{ open: x.id }}
                      className="flex min-w-0 flex-wrap items-center justify-between gap-x-4 gap-y-1 rounded-lg px-2 py-3 transition-colors hover:bg-primary/5 hover:text-primary focus-visible:outline-2 focus-visible:outline-primary"
                    >
                      <span className="min-w-0">
                        <span className="font-semibold tabular-nums">{x.ref}</span>{" "}
                        <span className="text-muted-foreground">{x.customer ?? ""}</span>
                        {x.demo && (
                          <span className="ms-1 rounded bg-amber-500/15 px-1.5 text-[0.7rem] text-amber-800 dark:text-amber-300">
                            تجريبي
                          </span>
                        )}
                        {x.guest && (
                          <span className="block truncate text-xs text-muted-foreground">
                            {x.guest}
                          </span>
                        )}
                      </span>
                      <span className="shrink-0 text-xs text-muted-foreground">{dayAr(x.at)}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
          <Panel
            icon={Activity}
            title="آخر نشاط عملائه المحتملين"
            action={
              <Link to="/crm" className="text-xs text-primary hover:underline">
                افتح القائمة
              </Link>
            }
          >
            <RecentCalls items={o.recent.activities} />
          </Panel>
        </div>
      </div>
    </div>
  );
}

function MonthsTable({
  months,
  hasProfit,
}: {
  months: StaffOverview["months"];
  hasProfit: boolean;
}) {
  return (
    <div className="max-w-full overflow-x-auto rounded-xl border border-border/50">
      <table className="w-full min-w-[720px] text-sm tabular-nums">
        <thead className="bg-primary/8 text-xs text-muted-foreground">
          <tr>
            {[
              "الشهر",
              "حجوزات",
              "اتلغت",
              "مبيعات (ج.م)",
              ...(hasProfit ? ["مكسب (ج.م)"] : []),
              "مكالمات",
              "مهتمين",
              "اتقفلوا",
              "حضور",
              "تأخير",
            ].map((h) => (
              <th key={h} className="whitespace-nowrap px-2.5 py-2 text-start font-semibold">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {months.map((m) => (
            <tr
              key={m.month}
              className="border-t border-border/60 transition-colors even:bg-muted/10 hover:bg-primary/5"
            >
              <td className="whitespace-nowrap px-2.5 py-1.5 font-medium">{monthAr(m.month)}</td>
              <td className="px-2.5 py-1.5">{m.bookings}</td>
              <td className="px-2.5 py-1.5 text-muted-foreground">{m.cancelled}</td>
              <td className="px-2.5 py-1.5">{Math.round(m.sold).toLocaleString("en-US")}</td>
              {hasProfit && (
                <td className="px-2.5 py-1.5">
                  {Math.round(m.profit ?? 0).toLocaleString("en-US")}
                </td>
              )}
              <td className="px-2.5 py-1.5">{m.calls}</td>
              <td className="px-2.5 py-1.5">{m.interested}</td>
              <td className="px-2.5 py-1.5 font-semibold">{m.won}</td>
              <td className="px-2.5 py-1.5">{m.present}</td>
              <td className={cn("px-2.5 py-1.5", m.late > 0 && "text-bad")}>{m.late}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Bars({
  rows,
}: {
  rows: { key: string; label: string; value: number; text: string; tone?: string | undefined }[];
}) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <ul className="space-y-3">
      {rows.map((r) => (
        <li key={r.key} className="text-sm">
          <div className="flex justify-between gap-2">
            <span className="min-w-0 break-words font-medium">{r.label}</span>
            <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{r.text}</span>
          </div>
          <div className="mt-1.5 h-2 rounded-full bg-muted">
            <div
              className={cn("h-full rounded-full", r.tone ?? "bg-primary")}
              style={{ width: `${(100 * r.value) / max}%` }}
            />
          </div>
        </li>
      ))}
    </ul>
  );
}

function RecentCalls({ items }: { items: StaffOverview["recent"]["activities"] }) {
  if (items.length === 0) return <p className="text-sm text-muted-foreground">مفيش مكالمات لسه.</p>;
  return (
    <ul className="min-w-0 divide-y divide-border/60 text-sm">
      {items.map((a, i) => (
        <li key={`${a.lead_id}-${a.at}-${i}`}>
          <Link
            to="/crm"
            search={{ open: a.lead_id }}
            className="flex min-w-0 flex-wrap items-start justify-between gap-x-4 gap-y-1 rounded-lg px-2 py-3 transition-colors hover:bg-primary/5 hover:text-primary focus-visible:outline-2 focus-visible:outline-primary"
          >
            <span className="min-w-0">
              <span className="font-medium">{a.lead}</span>{" "}
              <span className="text-muted-foreground">
                — {OUTCOME_LABEL[a.outcome] ?? (a.kind === "note" ? "ملاحظة" : a.kind)}
              </span>
              {a.note && (
                <span className="block truncate text-xs text-muted-foreground">{a.note}</span>
              )}
            </span>
            <span className="flex shrink-0 items-center gap-1 text-xs text-muted-foreground">
              <Clock className="size-3" />
              {dayAr(a.at)}
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

function Kv({ k, v, ltr }: { k: string; v: string; ltr?: boolean }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-muted-foreground">{k}</dt>
      <dd className="truncate font-medium" dir={ltr ? "ltr" : undefined}>
        {v}
      </dd>
    </div>
  );
}

function Tile({
  icon: I,
  label,
  value,
  sub,
  strong,
  warn,
}: {
  icon: typeof Phone;
  label: string;
  value: string;
  sub?: string | undefined;
  strong?: boolean;
  warn?: boolean;
}) {
  return (
    <div
      className={cn(
        "rounded-2xl border p-4",
        strong
          ? "border-emerald-600 bg-emerald-600 text-white"
          : warn
            ? "border-amber-500/50 bg-amber-500/10"
            : "bg-card",
      )}
    >
      <p
        className={cn(
          "flex items-center gap-1.5 text-sm",
          strong ? "text-white/85" : "text-muted-foreground",
        )}
      >
        <I className="size-3.5" />
        {label}
      </p>
      <p className="tabular mt-1 truncate text-xl font-bold">{value}</p>
      {sub && (
        <p
          className={cn(
            "mt-0.5 truncate text-xs",
            strong ? "text-white/80" : "text-muted-foreground",
          )}
        >
          {sub}
        </p>
      )}
    </div>
  );
}
