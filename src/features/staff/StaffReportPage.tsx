// «تقرير الموظفين» (owner 2026-11-21): the general manager picks any employee and sees everything about him
// since he joined — calls and leads, bookings and money, attendance, month by month — from `staff_overview`.
// Phase 1 after the audit (2026-11-21): a period, the demo switch, bookings after grouping, average, collected,
// what customers still owe (on the bookings he follows), sales by service kind, stages, call outcomes.
// Redesign 2026-11-23 (owner's reference + approved preview): an executive first screen — ONE filter row, a slim
// profile strip with what needs attention, seven figures, three charts, then ONE operations card with four columns
// (bookings now · leads · calls · attendance) and the call details as its footer; the month table and the latest
// activity sit below. The same data, definitions, period / demo behaviour and permissions as before; only the
// presentation changed. Light and dark follow the app theme (`.vx-report` in styles.css).
import { useMemo, useState, type CSSProperties, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { CalendarDays, ChevronDown, Clock, Search } from "lucide-react";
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
  moneyText as money,
  periodRange,
  tenure,
  type PeriodKey,
} from "./report";
import {
  Bars,
  Donut,
  ExpandButton,
  GroupedBars,
  Kpi,
  Legend,
  MonthsTable,
  Panel,
  RowBars,
  Stat,
  card,
  dayAr,
  monthName,
  swatch,
} from "./ReportParts";

// colours are theme variables (styles.css `.vx-report`), so the same markup is right in light and dark
const SERVICE_COLORS = [
  "var(--rep-teal)",
  "var(--rep-amber)",
  "var(--rep-indigo)",
  "var(--rep-violet)",
  "var(--rep-green)",
  "var(--rep-coral)",
];

const STAGE_COLOR: Record<string, string> = {
  awaiting: "var(--rep-slate)",
  hotel_confirmation: "var(--rep-indigo)",
  confirmed: "var(--rep-teal)",
  checked_in: "var(--rep-green)",
  cancelled: "var(--rep-coral)",
  none: "var(--rep-slate)",
};

/** the latest months the two monthly charts draw (the table below keeps every month) */
const CHART_MONTHS = 6;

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
    <div className="vx-report min-w-0 space-y-2" data-testid="staff-report">
      {list.error ? (
        <ErrorBox error={list.error} />
      ) : !list.data ? (
        <Loading label="جارٍ التحميل" />
      ) : (
        <>
          <section
            aria-label="فلاتر التقرير"
            className={cn(card, "flex flex-wrap items-center gap-x-3 gap-y-2 px-3.5 py-1.5")}
          >
            <h1 className="me-1 text-[19px] font-bold leading-tight">
              {tr("تقرير الموظفين", "Employee report")}
            </h1>
            <EmployeePicker staff={staff} current={current} cur={cur} onPick={onPick} />
            <div
              role="group"
              aria-label="الفترة"
              className="flex flex-wrap items-center gap-0.5 rounded-xl bg-muted p-[3px]"
            >
              {PERIODS.map(([k, l]) => (
                <button
                  key={k}
                  type="button"
                  aria-pressed={period === k}
                  onClick={() => setPeriod(k)}
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-[9px] px-2.5 py-1.5 text-[13.5px] transition-colors focus-visible:outline-2 focus-visible:outline-primary",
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
            <div className="flex items-center gap-1.5">
              <Input
                type="date"
                aria-label="من"
                className="h-9 w-[8.6rem] rounded-xl bg-card px-2 text-[13px]"
                value={custom[0]}
                onChange={(e) => {
                  setCustom([e.target.value, custom[1]]);
                  setPeriod("custom");
                }}
              />
              <Input
                type="date"
                aria-label="إلى"
                className="h-9 w-[8.6rem] rounded-xl bg-card px-2 text-[13px]"
                value={custom[1]}
                onChange={(e) => {
                  setCustom([custom[0], e.target.value]);
                  setPeriod("custom");
                }}
              />
            </div>
          </section>
          {current ? (
            <Overview
              id={current}
              period={period}
              custom={custom}
              demo={demo}
              onDemo={setDemo}
            />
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
        className="flex h-9 min-w-44 items-center gap-2 rounded-xl border border-input bg-card px-3 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-primary"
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
  onDemo,
}: {
  id: string;
  period: PeriodKey;
  custom: [string, string];
  demo: boolean;
  onDemo: (v: boolean) => void;
}) {
  const [from, to] =
    period === "custom" ? [custom[0] || null, custom[1] || null] : periodRange(period);
  const q = useQuery({ ...staffOverviewQuery(id, from, to, demo), placeholderData: (x) => x });
  const [allBookings, setAllBookings] = useState(false);
  const [allActivity, setAllActivity] = useState(false);
  const [callsOpen, setCallsOpen] = useState(false);
  if (q.error) return <ErrorBox error={q.error} />;
  if (!q.data) return <Loading label="جارٍ تحميل تقرير الموظف" />;
  const o = q.data;
  const p = o.profile;
  const b = o.bookings;
  const since = p.hire_date ?? p.since;
  // the report counts COMPLETED bookings only (sales, profit, bookings, services mix, monthly charts)
  const egp = b.money_done.find((m) => m.currency === "EGP");
  const others = b.money_done.filter((m) => m.currency !== "EGP");
  const kinds = b.kinds_done;
  const months = o.months.map((m) => ({
    ...m,
    bookings: m.bookings_done,
    sold: m.sold_done,
    profit: m.profit_done,
  }));
  const owed = b.owed.find((m) => m.currency === "EGP");
  const periodText =
    period === "all"
      ? "من الأول"
      : period === "custom"
        ? `${from ? dayAr(from) : "…"} — ${to ? dayAr(to) : "النهارده"}`
        : (PERIODS.find(([k]) => k === period)?.[1] ?? "");
  const periodLong =
    period === "all" ? "من الأول" : `${from ? dayAr(from) : "…"} — ${to ? dayAr(to) : "النهارده"}`;
  const hasProfit = months.some((m) => m.profit != null);
  const chrono = [...months].reverse().slice(-CHART_MONTHS);
  const cats = chrono.map((m) => monthName(m.month));
  const years = chrono.map((m, i) => {
    const y = m.month.slice(0, 4);
    return i === 0 || y !== chrono[i - 1]?.month.slice(0, 4) ? y : "";
  });
  const trimmed = months.length > chrono.length;
  // Do not sum different currencies into a single percentage chart.
  const serviceCurrency = kinds[0]?.currency;
  const showServiceDonut =
    kinds.length > 0 &&
    kinds.every((k) => k.currency === serviceCurrency && k.sold >= 0) &&
    kinds.some((k) => k.sold > 0);
  const serviceTotal = showServiceDonut ? kinds.reduce((sum, k) => sum + k.sold, 0) : 0;
  const role = [p.job_title, ...p.roles].filter(Boolean).join(" – ");
  const lateFollow = o.crm.due;
  const outcomes = Object.entries(o.crm.outcomes).sort((x, y) => y[1] - x[1]);
  const stageChips = STAGES.filter((s) => (o.crm.stages[s.key] ?? 0) > 0);
  const bookingsShown = allBookings ? o.recent.bookings : o.recent.bookings.slice(0, 3);
  const activityShown = allActivity ? o.recent.activities : o.recent.activities.slice(0, 3);
  const notAnswered = Math.max(0, o.crm.calls - o.crm.answered);
  const answerRate = o.crm.calls > 0 ? Math.round((100 * o.crm.answered) / o.crm.calls) : null;
  // only two states are shown: confirmed = every booking that is not cancelled, and cancelled
  const stageRows = [
    { key: "confirmed", label: "مؤكد", value: b.live, color: STAGE_COLOR["confirmed"] },
    { key: "cancelled", label: "ملغي", value: b.cancelled, color: STAGE_COLOR["cancelled"] },
  ];

  // what needs the general manager's eye — only from real figures, no thresholds of our own
  const attention: { key: string; text: string; title?: string; tone: "warn" | "info" }[] = [];
  if (lateFollow > 0)
    attention.push({ key: "follow", text: `${lateFollow} متابعة متأخرة`, tone: "warn" });
  if (o.attendance.late > 0)
    attention.push({
      key: "late",
      text: `${o.attendance.late} يوم تأخير · ${o.attendance.late_min} دقيقة`,
      tone: "warn",
    });
  if (b.waiting_supplier > 0)
    attention.push({
      key: "supplier",
      text: `${b.waiting_supplier} حجز مستني تأكيد المورد`,
      tone: "info",
    });
  if (!p.hire_date)
    attention.push({
      key: "hire",
      text: "تاريخ التعيين غير مسجل",
      title: "المدة محسوبة من يوم فتح حسابه على السيستم.",
      tone: "warn",
    });
  if (demo && b.demo > 0)
    attention.push({
      key: "demo",
      text: `${b.demo} حجز تجريبي داخل الأرقام`,
      title: `${b.demo} من الحجوزات دي لعملاء تجريبيين وداخلين في الأرقام — اقفل «البيانات التجريبية» عشان تشوف الحقيقي بس.`,
      tone: "info",
    });

  const salesSub =
    [
      egp?.avg != null ? `متوسط الحجز ${money(egp.avg)}` : null,
      ...others.map((m) => money(m.sold, m.currency)),
    ]
      .filter(Boolean)
      .join(" · ") || "الحجوزات المكتملة بس";
  const salesTitle =
    [
      egp?.avg != null
        ? `متوسط قيمة الحجز ${money(egp.avg)} (المبيعات ÷ ${egp.bookings} حجز مكتمل)`
        : null,
      ...others.map((m) => money(m.sold, m.currency)),
    ]
      .filter(Boolean)
      .join(" · ") || undefined;
  // widths of the figures: money cards are wider than counts so a 9-digit amount never gets squeezed
  const showProfit = hasProfit;
  const cols = (showProfit ? [1.3, 1.3, 1, 1.1, 1.5] : [1.3, 1, 1.1, 1.5])
    .map((w) => `minmax(0,${w}fr)`)
    .join(" ");

  return (
    <div className={cn("min-w-0 space-y-2", q.isFetching && "opacity-70 transition-opacity")}>
      <section
        aria-label="بيانات الموظف"
        className={cn(card, "flex flex-wrap items-center gap-x-0 gap-y-2 px-3.5 py-2.5")}
      >
        <div className="flex min-w-0 items-center gap-3 pe-5">
          <PersonAvatar name={p.name} path={p.avatar_path} size={44} />
          <div className="min-w-0">
            <h2 className="truncate text-[18px] font-bold leading-6">
              {p.name}
              {!p.active && (
                <span className="ms-2 rounded-full bg-bad/15 px-2 py-0.5 text-xs font-medium text-bad">
                  موقوف
                </span>
              )}
            </h2>
            {p.email && (
              <p className="truncate text-[12.5px] leading-5 text-muted-foreground" dir="ltr">
                {p.email}
              </p>
            )}
          </div>
        </div>
        <dl className="flex min-w-0 flex-1 flex-wrap items-stretch gap-y-2">
          {role && <Fact k="المنصب" v={role} />}
          {p.department && <Fact k="الإدارة" v={p.department} />}
          <Fact
            k="معانا من"
            v={dayAr(since)}
            sub={tenure(since)}
            title={`${tenure(since)} — من ${dayAr(since)}`}
          />
          <Fact k="الفترة" v={periodText} title={periodLong} />
          {p.employee_no && <Fact k="الرقم الوظيفي" v={p.employee_no} />}
          {p.manager && <Fact k="المدير المباشر" v={p.manager} />}
          {p.phone && <Fact k="التليفون" v={p.phone} ltr />}
        </dl>
        <span className="ms-auto ps-3">
          <DemoSwitch on={demo} onChange={onDemo} />
        </span>
        <ul
          aria-label="محتاج انتباه"
          className="flex w-full flex-wrap items-center gap-1.5 border-t border-border/70 pt-2"
        >
          <li className="me-1 text-[12.5px] font-semibold text-muted-foreground">محتاج انتباه:</li>
          {attention.length === 0 && (
            <li className="rounded-full bg-[var(--rep-good-bg)] px-2.5 py-0.5 text-[12.5px] font-semibold text-[var(--rep-good)]">
              مفيش حاجة محتاجة تدخّل دلوقتي
            </li>
          )}
          {attention.map((a) => (
            <li
              key={a.key}
              title={a.title}
              className={cn(
                "rounded-full px-2.5 py-0.5 text-[12.5px] font-semibold",
                a.tone === "warn"
                  ? "bg-[var(--rep-warn-bg)] text-[var(--rep-warn)]"
                  : "bg-muted text-foreground/80",
              )}
            >
              {a.text}
            </li>
          ))}
        </ul>
      </section>

      <section
        aria-label="نظرة عامة على الأداء"
        className="grid min-w-0 grid-cols-2 gap-2.5 min-[720px]:grid-cols-4 min-[1180px]:[grid-template-columns:var(--cols)]"
        style={{ "--cols": cols } as CSSProperties}
      >
        <Kpi
          label="المبيعات"
          value={money(egp?.sold ?? 0)}
          sub={salesSub}
          subTitle={salesTitle}
        />
        {showProfit && (
          <Kpi
            label="مكسب الحجوزات"
            value={money(egp?.profit ?? 0)}
            tone="gold"
            sub={egp?.sold ? `${pct(egp.profit ?? 0, egp.sold)}% من المبيعات` : "الحجوزات المكتملة بس"}
          />
        )}
        <Kpi label="الحجوزات" value={String(b.done)} sub={`مكتملة · ${b.cancelled} اتلغى`} />
        <Kpi label="حجوزات لم تكتمل لسه" value={String(b.open)} sub="لسه شغالة" />
        <Kpi
          label="المتبقي على العملاء"
          value={owed ? money(owed.left) : "0"}
          tone={owed ? "focus" : undefined}
          sub={owed ? `الآن · على ${owed.bookings} حجز بيتابعها` : "مفيش فلوس متأخرة"}
        />
      </section>

      <section
        aria-label="تحليلات المبيعات والحجوزات"
        className="grid min-w-0 items-stretch gap-2 [grid-template-columns:repeat(auto-fit,minmax(min(100%,19rem),1fr))]"
      >
        <Panel
          title="الحجوزات والمكالمات شهريًا"
          sub={trimmed ? `آخر ${chrono.length} شهور · عدد` : "عدد"}
          legend={
            <Legend
              items={[
                { name: "حجوزات", color: "var(--rep-teal)" },
                { name: "مكالمات", color: "var(--rep-amber)" },
                { name: "اتقفلوا", color: "var(--rep-indigo)" },
              ]}
            />
          }
          className={CHART_H}
        >
          {months.length === 0 ? (
            <Empty>لسه مفيش أرقام.</Empty>
          ) : (
            <GroupedBars
              label="الحجوزات والمكالمات شهريًا"
              cats={cats}
              years={years}
              integer
              series={[
                { key: "b", name: "حجوزات", color: "var(--rep-teal)", values: chrono.map((m) => m.bookings) },
                { key: "c", name: "مكالمات", color: "var(--rep-amber)", values: chrono.map((m) => m.calls) },
                { key: "w", name: "اتقفلوا", color: "var(--rep-indigo)", values: chrono.map((m) => m.won) },
              ]}
            />
          )}
        </Panel>

        <Panel
          title={`المبيعات${hasProfit ? " والمكسب" : ""} شهريًا`}
          sub={`${trimmed ? `آخر ${chrono.length} شهور · ` : ""}بالجنيه (K = ألف · M = مليون)`}
          legend={
            <Legend
              items={[
                { name: "المبيعات", color: "var(--rep-teal)" },
                ...(hasProfit ? [{ name: "المكسب", color: "var(--rep-amber)" }] : []),
              ]}
            />
          }
          className={CHART_H}
        >
          {months.length === 0 ? (
            <Empty>لسه مفيش أرقام.</Empty>
          ) : (
            <GroupedBars
              label="المبيعات والمكسب شهريًا"
              cats={cats}
              years={years}
              integer={false}
              series={[
                { key: "s", name: "المبيعات", color: "var(--rep-teal)", values: chrono.map((m) => m.sold) },
                ...(hasProfit
                  ? [
                      {
                        key: "p",
                        name: "المكسب",
                        color: "var(--rep-amber)",
                        values: chrono.map((m) => m.profit ?? 0),
                      },
                    ]
                  : []),
              ]}
            />
          )}
        </Panel>

        <Panel
          title="المبيعات حسب نوع الخدمة"
          sub={showServiceDonut ? `بالجنيه${serviceCurrency === "EGP" ? "" : ` (${serviceCurrency})`}` : undefined}
          className={CHART_H}
        >
          {kinds.length === 0 ? (
            <Empty>مفيش مبيعات في الفترة دي.</Empty>
          ) : (
            <div className="flex min-h-0 flex-1 items-center gap-3">
              {showServiceDonut && (
                <Donut
                  total={serviceTotal}
                  unit={serviceCurrency === "EGP" ? "ج.م" : (serviceCurrency ?? "")}
                  parts={kinds.map((k, i) => ({
                    key: `${k.kind}-${k.currency}`,
                    name: KIND_AR[k.kind] ?? k.kind,
                    value: k.sold,
                    color: SERVICE_COLORS[i % SERVICE_COLORS.length] ?? "var(--rep-teal)",
                  }))}
                />
              )}
              <ul className="max-h-full min-w-0 flex-1 divide-y divide-border/70 overflow-y-auto">
                {kinds.map((k, i) => {
                  const share = serviceTotal > 0 ? (100 * k.sold) / serviceTotal : 0;
                  return (
                    <li
                      key={`${k.kind}-${k.currency}`}
                      className="flex min-w-0 items-center gap-2 py-1 [@media(max-height:820px)]:py-0.5"
                    >
                      <span
                        className="size-2.5 shrink-0 rounded-[3px] bg-[var(--c)]"
                        style={swatch(
                          showServiceDonut ? SERVICE_COLORS[i % SERVICE_COLORS.length] : undefined,
                        )}
                        aria-hidden
                      />
                      <span className="min-w-0 flex-1">
                        <span className="block text-[14px] font-semibold leading-5">
                          {KIND_AR[k.kind] ?? k.kind}
                        </span>
                        <span className="block whitespace-nowrap text-[12.5px] leading-5 text-muted-foreground">
                          {money(k.sold, k.currency)} · {k.services} خدمة
                        </span>
                      </span>
                      {showServiceDonut && (
                        <span className="shrink-0 text-[14px] font-bold tabular-nums" dir="ltr">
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
            </div>
          )}
        </Panel>
      </section>

      <section aria-label="مؤشرات التشغيل" className={cn(card, "overflow-hidden")}>
        <div className="grid min-w-0 grid-cols-1 gap-y-3 py-2.5 min-[640px]:grid-cols-2 min-[1200px]:grid-cols-[1.4fr_1.1fr_1fr_1fr]">
          <OpsCol title="الحجوزات دلوقتي">
            <p className="-mt-1 mb-2 text-[12.5px] leading-5 text-muted-foreground">
              بيتابع {b.following} حجز شغال دلوقتي
            </p>
            {stageRows.length > 0 ? (
              <RowBars rows={stageRows} />
            ) : (
              <Empty>مفيش حجوزات في الفترة دي.</Empty>
            )}
          </OpsCol>
          <OpsCol title="العملاء المحتملين">
            <div className="grid grid-cols-2 gap-x-3 gap-y-2.5">
              <Stat label="مهتمين / عروض" value={`${o.crm.interested} / ${o.crm.quotes}`} />
              <Stat label="اتقفلوا وبقوا عملاء" value={String(o.crm.won)} />
              <Stat label="ضافهم محتملين" value={String(o.crm.leads_added)} />
              <Stat
                label="متابعات متأخرة"
                value={String(lateFollow)}
                tone={lateFollow > 0 ? "warn" : undefined}
              />
            </div>
          </OpsCol>
          <OpsCol title="المكالمات">
            <div className="grid grid-cols-2 gap-x-3 gap-y-2.5">
              <Stat label="مكالمات" value={String(o.crm.calls)} />
              <Stat label="ردّوا" value={String(o.crm.answered)} />
              <Stat label="ما ردّوش" value={String(notAnswered)} />
              <Stat label="نسبة الرد" value={answerRate != null ? `${answerRate}%` : "—"} />
            </div>
          </OpsCol>
          <OpsCol
            title="الحضور والإنتاجية"
            hint="التأخير محسوب من 9:00 الصبح لكل الموظفين (مفيش ورديات لكل موظف لسه)."
          >
            <div className="grid grid-cols-2 gap-x-3 gap-y-2.5">
              <Stat label="أيام حضور" value={String(o.attendance.days)} unit="يوم" />
              <Stat
                label="أيام تأخير"
                value={String(o.attendance.late)}
                tone={o.attendance.late > 0 ? "warn" : undefined}
              />
              <Stat label="دقائق التأخير" value={String(o.attendance.late_min)} />
              <Stat label="أيام إجازة" value={String(o.attendance.leave_days)} unit="يوم" />
            </div>
          </OpsCol>
        </div>

        <div className="border-t border-border bg-muted/50 px-4 py-2">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[13px]">
            <h3 className="text-[13.5px] font-bold">تفاصيل المكالمات والمتابعة</h3>
            {outcomes.length === 0 && stageChips.length === 0 ? (
              <span className="text-muted-foreground">مفيش مكالمات ولا متابعات في الفترة دي.</span>
            ) : (
              <>
                {outcomes.length > 0 && (
                  <span className="flex flex-wrap items-center gap-1.5 text-muted-foreground">
                    النتائج:
                    {outcomes.slice(0, 3).map(([k, n]) => (
                      <Pill key={k}>
                        {OUTCOME_LABEL[k] ?? k} {n}
                      </Pill>
                    ))}
                  </span>
                )}
                {stageChips.length > 0 && (
                  <span className="flex flex-wrap items-center gap-1.5 text-muted-foreground">
                    المراحل:
                    {stageChips.map((s) => (
                      <Pill key={s.key}>
                        {s.label} {o.crm.stages[s.key] ?? 0}
                      </Pill>
                    ))}
                  </span>
                )}
              </>
            )}
            <button
              type="button"
              aria-expanded={callsOpen}
              onClick={() => setCallsOpen((v) => !v)}
              className="ms-auto inline-flex items-center gap-1 rounded-md px-1 py-0.5 text-[13px] font-semibold text-primary hover:underline focus-visible:outline-2 focus-visible:outline-primary"
            >
              {callsOpen ? "إخفاء الأسباب والتفاصيل" : "عرض الأسباب والتفاصيل"}
              <ChevronDown
                className={cn("size-4 transition-transform", callsOpen && "rotate-180")}
                aria-hidden
              />
            </button>
          </div>
          {callsOpen && (
            <div className="mt-3 space-y-3 border-t border-border pt-3">
              <div className="flex flex-wrap gap-1.5">
                {STAGES.map((s) => (
                  <Pill key={s.key}>
                    {s.label}: <b className="tabular-nums">{o.crm.stages[s.key] ?? 0}</b>
                  </Pill>
                ))}
                <Pill>
                  متابعات متأخرة (الآن): <b className="tabular-nums">{o.crm.due}</b>
                </Pill>
              </div>
              {(outcomes.length > 0 || o.crm.reasons.length > 0) && (
                <div className="grid min-w-0 items-start gap-4 md:grid-cols-2">
                  {outcomes.length > 0 && (
                    <div>
                      <h4 className="mb-2 text-[13.5px] font-bold">نتايج المكالمات في الفترة</h4>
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
                      <h4 className="mb-2 text-[13.5px] font-bold">ليه مش مهتمين</h4>
                      <Bars
                        rows={o.crm.reasons.map((r) => ({
                          key: r.reason,
                          label: r.reason,
                          value: r.count,
                          text: String(r.count),
                          color: "var(--rep-coral)",
                        }))}
                      />
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </section>

      <section
        aria-label="السجلات والتفاصيل"
        className="grid min-w-0 items-start gap-2.5 lg:grid-cols-2 min-[1500px]:grid-cols-[1.5fr_1fr_1fr]"
      >
        <Panel title="شهر بشهر" className="lg:col-span-2 min-[1500px]:col-span-1">
          {months.length === 0 ? (
            <Empty>لسه مفيش أرقام.</Empty>
          ) : (
            <MonthsTable months={months} hasProfit={hasProfit} />
          )}
        </Panel>

        <Panel title="آخر نشاط عملاء محتملين">
          {o.recent.activities.length === 0 ? (
            <Empty>مفيش مكالمات لسه.</Empty>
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
                      <span className="min-w-0 text-[13.5px]">
                        <span className="font-semibold">{a.lead}</span>
                        <span className="text-muted-foreground">
                          {" "}
                          – {OUTCOME_LABEL[a.outcome] ?? (a.kind === "note" ? "ملاحظة" : a.kind)}
                        </span>
                        {a.note && (
                          <span className="block truncate text-[12.5px] text-muted-foreground">
                            {a.note}
                          </span>
                        )}
                      </span>
                      <span className="flex shrink-0 items-center gap-1 text-[12.5px] text-muted-foreground">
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

        <Panel title="آخر حجوزاته">
          {o.recent.bookings.length === 0 ? (
            <Empty>مفيش حجوزات.</Empty>
          ) : (
            <>
              <div className="overflow-hidden rounded-xl">
                <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] gap-x-3 bg-muted px-2 py-1.5 text-[12.5px] font-medium text-muted-foreground">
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
                        <span className="font-semibold tabular-nums" dir="ltr">
                          {x.ref}
                        </span>
                        <span className="min-w-0 truncate text-[13.5px]">
                          {[x.customer, x.guest].filter(Boolean).join(" · ")}
                          {x.demo && (
                            <span className="ms-1 rounded bg-[var(--rep-warn-bg)] px-1.5 text-[12px] text-[var(--rep-warn)]">
                              تجريبي
                            </span>
                          )}
                        </span>
                        <span className="text-[12.5px] text-muted-foreground">{dayAr(x.at)}</span>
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

      <p className="px-1 text-[12.5px] leading-5 text-muted-foreground">
        الفترة: <b className="text-foreground">{periodLong}</b> — المبيعات والمكسب وعدد الحجوزات للحجوزات المكتملة بس. الحجوزات بتتحسب بتاريخ إنشائها،
        والبيعة لاللي عمل الحجز. الرسمان الشهريان بيعرضوا آخر شهور بغض النظر عن الفترة (الشهر = شهر
        إنشاء الحجز، بالجنيه بس).
        {o.data_from && ` أقدم بيانات للموظف ده: ${dayAr(o.data_from)}.`}
      </p>
    </div>
  );
}

/** equal-height chart cards: taller where the screen allows, a little shorter on 768-high laptops */
const CHART_H = "h-[16.5rem] [@media(max-height:820px)]:h-[15rem]";

function Empty({ children }: { children: string }) {
  return <p className="py-2 text-[13.5px] text-muted-foreground">{children}</p>;
}

function Pill({ children }: { children: ReactNode }) {
  return (
    <span className="rounded-full border border-border bg-card px-2.5 py-0.5 text-[12.5px] font-medium text-foreground">
      {children}
    </span>
  );
}

/** One column of the operations card: a small title, a hairline between columns. */
function OpsCol({
  title,
  hint,
  children,
}: {
  title: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <div className="min-w-0 px-4 min-[1200px]:[&:not(:first-child)]:border-s min-[1200px]:border-border">
      <h3
        className="mb-2 flex items-center gap-1.5 text-[13.5px] font-bold text-foreground"
        title={hint}
      >
        <span className="size-2 rounded-[3px] bg-primary" aria-hidden />
        {title}
      </h3>
      {children}
    </div>
  );
}

/** One cell of the profile strip: a small label over the value, separated by a thin rule. */
function Fact({
  k,
  v,
  sub,
  ltr,
  title,
}: {
  k: string;
  v: string;
  sub?: string | undefined;
  ltr?: boolean;
  title?: string | undefined;
}) {
  return (
    <div className="min-w-0 border-border px-4 [&:not(:first-child)]:border-s">
      <dt className="text-[12.5px] leading-5 text-muted-foreground">{k}</dt>
      <dd
        className="max-w-[17rem] truncate text-[14px] font-semibold leading-5"
        dir={ltr ? "ltr" : undefined}
        title={title ?? v}
      >
        {v}
        {sub && (
          <span className="ms-1.5 text-[12.5px] font-normal text-muted-foreground">· {sub}</span>
        )}
      </dd>
    </div>
  );
}
