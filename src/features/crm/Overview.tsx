// «لوحة العملاء المحتملين» (CRM redesign 2026-12-11, owner's references): eight cards in a row, the weekly
// added / won chart, stage distribution, sources, employees and today's follow-ups. Every number is counted
// from crm_leads_list. Change badges only for what has a real period before (added, won).
import { useMemo, useState } from "react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  AlarmClock,
  CalendarClock,
  ChartPie,
  CircleCheckBig,
  FileText,
  Percent,
  PhoneCall,
  Sparkles,
  Star,
  Tag,
  TrendingUp,
  Trophy,
  UsersRound,
} from "lucide-react";
import { NativeSelect } from "@/components/app/ui";
import {
  STAGES,
  bySource,
  byOwner,
  followUps,
  overview,
  periodStats,
  weeklyTrend,
  type LeadFilter,
  type LeadsData,
} from "./model";
import type { CrmTab } from "./CrmPage";
import { Avatar, Empty, Kpi, NextChip, Panel, STAGE_LOOK, StageBadge, useCrmText } from "./ui";

export function Overview({
  data: d,
  onOpen,
  onShow,
  onTab,
}: {
  data: LeadsData;
  onOpen: (id: string) => void;
  onShow: (f: Partial<LeadFilter>) => void;
  onTab: (t: CrmTab) => void;
}) {
  const { tr, num, stage } = useCrmText();
  const [days, setDays] = useState(30);
  const o = useMemo(() => overview(d.leads), [d.leads]);
  const p = useMemo(() => periodStats(d.leads, days), [d.leads, days]);
  const trend = useMemo(
    () => weeklyTrend(d.leads, Math.max(4, Math.ceil(days / 7))),
    [d.leads, days],
  );
  const srcs = useMemo(() => bySource(d.leads), [d.leads]);
  const people = useMemo(() => byOwner(d.leads), [d.leads]);
  const fu = useMemo(() => followUps(d.leads), [d.leads]);
  const share = (n: number) =>
    o.total > 0
      ? tr(
          `${Math.round((n / o.total) * 100)}% من الإجمالي`,
          `${Math.round((n / o.total) * 100)}% of all`,
        )
      : undefined;
  const pie = STAGES.map((s) => ({
    key: s.key,
    name: stage(s.key),
    value: o.stages[s.key],
  })).filter((x) => x.value > 0);
  const todayList = [...fu.late, ...fu.today].slice(0, 6);

  if (o.total === 0)
    return (
      <Empty>
        {tr(
          "لسه مفيش عملاء محتملين. ارفع شيت أو ضيف واحد عشان تظهر الأرقام هنا.",
          "No leads yet. Import a sheet or add one to see figures here.",
        )}
      </Empty>
    );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-muted-foreground">
          {tr(
            "الفترة بتغيّر «اتضافوا» و«تم التحويل» والرسم. باقي الكروت = العملاء زي ما هما دلوقتي.",
            "The period changes «added», «converted» and the chart. Other cards show the leads as they are now.",
          )}
        </p>
        <NativeSelect
          className="h-9 w-40 rounded-xl bg-card"
          value={days}
          onChange={(e) => setDays(Number(e.target.value))}
          aria-label={tr("الفترة", "Period")}
        >
          <option value={7}>{tr("آخر 7 أيام", "Last 7 days")}</option>
          <option value={30}>{tr("آخر 30 يوم", "Last 30 days")}</option>
          <option value={90}>{tr("آخر 90 يوم", "Last 90 days")}</option>
        </NativeSelect>
      </div>

      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 xl:grid-cols-8">
        <Kpi
          compact
          title={tr("إجمالي العملاء", "All leads")}
          value={o.total}
          icon={UsersRound}
          tone="orange"
          change={p.addedChange}
          sub={tr(`${num(p.added)} اتضافوا`, `${num(p.added)} added`)}
          onClick={() => onShow({})}
        />
        <Kpi
          compact
          title={stage("new")}
          value={o.stages.new}
          icon={Sparkles}
          tone="orange"
          sub={share(o.stages.new)}
          onClick={() => onShow({ stage: "new" })}
        />
        <Kpi
          compact
          title={tr("تم التواصل", "Contacted")}
          value={o.contacted}
          icon={PhoneCall}
          tone="blue"
          sub={share(o.contacted)}
        />
        <Kpi
          compact
          title={stage("interested")}
          value={o.stages.interested}
          icon={Star}
          tone="violet"
          sub={share(o.stages.interested)}
          onClick={() => onShow({ stage: "interested" })}
        />
        <Kpi
          compact
          title={stage("quote")}
          value={o.stages.quote}
          icon={FileText}
          tone="rose"
          sub={share(o.stages.quote)}
          onClick={() => onShow({ stage: "quote" })}
        />
        <Kpi
          compact
          title={stage("won")}
          value={o.stages.won}
          icon={Trophy}
          tone="green"
          change={p.wonChange}
          sub={tr(`${num(p.won)} في الفترة`, `${num(p.won)} in period`)}
          onClick={() => onShow({ stage: "won" })}
        />
        <Kpi
          compact
          title={tr("معدل التحويل", "Conversion rate")}
          value={o.conversion === null ? "—" : `${o.conversion}%`}
          icon={Percent}
          tone="slate"
          sub={tr(
            `${num(o.stages.won)} من ${num(o.contacted)}`,
            `${num(o.stages.won)} of ${num(o.contacted)}`,
          )}
        />
        <Kpi
          compact
          title={tr("متابعات متأخرة", "Overdue")}
          value={o.late}
          icon={AlarmClock}
          tone="rose"
          sub={tr(`${num(o.today)} اليوم`, `${num(o.today)} today`)}
          onClick={() => onShow({ due: "late" })}
        />
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
        <Panel title={tr("أداء التحويل", "Conversion performance")} icon={TrendingUp}>
          {trend.every((w) => w.added === 0 && w.won === 0) ? (
            <p className="py-10 text-center text-sm text-muted-foreground">
              {tr("مفيش حركة في الفترة دي.", "No activity in this period.")}
            </p>
          ) : (
            <>
              <span className="mb-2 inline-block rounded-xl border bg-card px-3 py-1.5 text-xs text-muted-foreground">
                {tr("معدل التحويل الحالي", "Current conversion")}{" "}
                <b dir="ltr" className="ms-1 inline-block text-base tabular-nums text-foreground">
                  {o.conversion === null ? "—" : `${o.conversion}%`}
                </b>
              </span>
              <div className="h-[240px]" dir="ltr">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart
                    data={trend.map((w) => ({ ...w, label: w.week.slice(5).replace("-", "/") }))}
                    margin={{ top: 8, right: 8, left: -18, bottom: 0 }}
                  >
                    <defs>
                      <linearGradient id="crmAdded" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#f97316" stopOpacity={0.28} />
                        <stop offset="100%" stopColor="#f97316" stopOpacity={0} />
                      </linearGradient>
                      <linearGradient id="crmWon" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#10b981" stopOpacity={0.25} />
                        <stop offset="100%" stopColor="#10b981" stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid vertical={false} strokeDasharray="3 3" stroke="var(--border)" />
                    <XAxis
                      dataKey="label"
                      tick={{ fontSize: 11 }}
                      tickLine={false}
                      axisLine={false}
                    />
                    <YAxis
                      allowDecimals={false}
                      tick={{ fontSize: 11 }}
                      tickLine={false}
                      axisLine={false}
                    />
                    <Tooltip />
                    <Legend wrapperStyle={{ fontSize: 12 }} />
                    <Area
                      type="monotone"
                      dataKey="added"
                      name={tr("اتضافوا", "Added")}
                      stroke="#f97316"
                      strokeWidth={2.5}
                      fill="url(#crmAdded)"
                      dot={{ r: 3, fill: "#f97316" }}
                      isAnimationActive={false}
                    />
                    <Area
                      type="monotone"
                      dataKey="won"
                      name={tr("تم التحويل", "Converted")}
                      stroke="#10b981"
                      strokeWidth={2.5}
                      fill="url(#crmWon)"
                      dot={{ r: 3, fill: "#10b981" }}
                      isAnimationActive={false}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
              <p className="mt-2 text-xs text-muted-foreground">
                {tr(
                  "كل نقطة = أسبوع بيبدأ السبت. «تم التحويل» بيوم التحويل لعميل.",
                  "Each point is a week starting Saturday. «Converted» is counted on the day the lead became a customer.",
                )}
              </p>
            </>
          )}
        </Panel>

        <Panel title={tr("توزيع العملاء حسب المرحلة", "Leads by stage")} icon={ChartPie}>
          <div className="grid items-center gap-4 sm:grid-cols-[minmax(0,1fr)_190px]">
            <ul className="order-2 space-y-1.5 sm:order-1">
              {STAGES.map((s) => (
                <li key={s.key}>
                  <button
                    type="button"
                    onClick={() => onShow({ stage: s.key })}
                    className="flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1 text-sm hover:bg-muted"
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <span
                        className="size-2.5 shrink-0 rounded-full"
                        style={{ backgroundColor: STAGE_LOOK[s.key].hex }}
                      />
                      <span className="truncate">{stage(s.key)}</span>
                    </span>
                    <span className="shrink-0 tabular-nums">
                      <b>{num(o.stages[s.key])}</b>{" "}
                      <span className="text-xs text-muted-foreground">
                        ({Math.round((o.stages[s.key] / o.total) * 100)}%)
                      </span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
            <div className="relative order-1 mx-auto size-[190px] sm:order-2">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={pie}
                    dataKey="value"
                    nameKey="name"
                    innerRadius={60}
                    outerRadius={88}
                    paddingAngle={2}
                    stroke="none"
                    isAnimationActive={false}
                  >
                    {pie.map((x) => (
                      <Cell key={x.key} fill={STAGE_LOOK[x.key].hex} />
                    ))}
                  </Pie>
                  <Tooltip />
                </PieChart>
              </ResponsiveContainer>
              <div className="pointer-events-none absolute inset-0 grid place-items-center text-center">
                <div>
                  <div className="text-2xl font-extrabold tabular-nums">{num(o.total)}</div>
                  <div className="text-xs text-muted-foreground">{tr("عميل محتمل", "leads")}</div>
                </div>
              </div>
            </div>
          </div>
        </Panel>
      </div>

      <div className="grid gap-4 lg:grid-cols-2 2xl:grid-cols-3">
        <Panel title={tr("مصادر العملاء", "Lead sources")} icon={Tag}>
          <ul className="space-y-3">
            {srcs.slice(0, 8).map((s) => (
              <li key={s.source || "-"}>
                <button
                  type="button"
                  onClick={() => onShow({ source: s.source })}
                  disabled={!s.source}
                  className="w-full text-start"
                >
                  <div className="flex items-center justify-between gap-2 text-sm">
                    <span className="truncate">{s.source || tr("من غير مصدر", "No source")}</span>
                    <span className="shrink-0 tabular-nums text-muted-foreground">
                      <b className="text-foreground">{num(s.leads)}</b> ·{" "}
                      {tr(`${num(s.won)} اتحولوا`, `${num(s.won)} won`)}
                    </span>
                  </div>
                  <div className="mt-1 h-2 overflow-hidden rounded-full bg-muted">
                    <div
                      className="h-full rounded-full bg-primary/70"
                      style={{ width: `${(100 * s.leads) / o.total}%` }}
                    />
                  </div>
                </button>
              </li>
            ))}
          </ul>
          {srcs.length === 1 && !srcs[0]?.source && (
            <p className="mt-3 text-xs text-muted-foreground">
              {tr("مفيش مصدر متسجل على أي عميل لسه.", "No lead has a source recorded yet.")}
            </p>
          )}
        </Panel>

        <Panel
          title={
            d.can_manage ? tr("أداء الموظفين", "Employee performance") : tr("أرقامي", "My numbers")
          }
          icon={UsersRound}
          bodyClass="p-0"
        >
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-orange-50/70 text-xs font-bold text-foreground/80 dark:bg-primary/10">
                <tr>
                  <th className="px-3 py-2.5 text-start">{tr("الموظف", "Employee")}</th>
                  <th className="px-2 py-2.5 text-start">{tr("العملاء", "Leads")}</th>
                  <th className="px-2 py-2.5 text-start">{tr("تواصل", "Contacted")}</th>
                  <th className="px-2 py-2.5 text-start">{tr("مهتم / عرض", "Interested")}</th>
                  <th className="px-2 py-2.5 text-start">{tr("تحويل", "Won")}</th>
                  <th className="px-2 py-2.5 text-start">{tr("متأخر", "Overdue")}</th>
                </tr>
              </thead>
              <tbody className="tabular-nums">
                {people.map((x) => (
                  <tr key={x.id || "none"} className="border-t">
                    <td className="px-3 py-2">
                      <span className="flex min-w-0 items-center gap-2">
                        <Avatar name={x.id ? x.name : null} />
                        <span className="truncate">
                          {x.id ? x.name : tr("مش متوزعين", "Unassigned")}
                        </span>
                      </span>
                    </td>
                    <td className="px-2 py-2 font-semibold">{num(x.leads)}</td>
                    <td className="px-2 py-2">{num(x.contacted)}</td>
                    <td className="px-2 py-2">{num(x.interested)}</td>
                    <td className="px-2 py-2 font-semibold text-emerald-700 dark:text-emerald-300">
                      {num(x.won)}
                    </td>
                    <td
                      className={x.late > 0 ? "px-2 py-2 font-semibold text-rose-600" : "px-2 py-2"}
                    >
                      {num(x.late)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="border-t px-3 py-2 text-xs text-muted-foreground">
            {tr(
              "العملاء زي ما هما دلوقتي. أرقام المكالمات بالفترة في «التقارير».",
              "Leads as they are now. Calls by period are in «Reports».",
            )}
          </p>
        </Panel>

        <Panel
          title={tr("متابعات اليوم", "Today's follow-ups")}
          icon={CalendarClock}
          className="lg:col-span-2 2xl:col-span-1"
          action={
            <button
              type="button"
              onClick={() => onTab("followups")}
              className="text-xs font-semibold text-primary hover:underline"
            >
              {tr("كل المتابعات", "All follow-ups")}
            </button>
          }
          bodyClass="p-0"
        >
          {todayList.length === 0 ? (
            <p className="flex items-center justify-center gap-2 px-4 py-10 text-sm text-muted-foreground">
              <CircleCheckBig className="size-4 text-emerald-600" aria-hidden />
              {tr("مفيش متابعات متأخرة أو النهارده.", "Nothing overdue or due today.")}
            </p>
          ) : (
            <ul className="divide-y">
              {todayList.map((l) => (
                <li key={l.id}>
                  <button
                    type="button"
                    onClick={() => onOpen(l.id)}
                    className="flex w-full items-center gap-3 px-4 py-2.5 text-start hover:bg-muted/60"
                  >
                    <span className="grid size-8 shrink-0 place-items-center rounded-full bg-orange-50 text-primary dark:bg-primary/15">
                      <PhoneCall className="size-4" aria-hidden />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-semibold">{l.company}</span>
                      <span className="block truncate text-xs text-muted-foreground">
                        {l.owner_name ?? tr("مش متوزع", "Unassigned")}
                      </span>
                    </span>
                    <span className="flex shrink-0 flex-col items-end gap-1">
                      <NextChip lead={l} />
                      <StageBadge stage={l.stage} className="hidden sm:inline-flex" />
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>
    </div>
  );
}
