// «نظرة عامة» (CRM redesign 2026-12-11): the sales picture from the leads as they are now — eight cards,
// stage distribution, weeks of new vs won leads, sources, each employee, and today's follow-ups. Every number
// is counted from crm_leads_list; no change percentages (nothing to compare them with honestly).
import { useMemo } from "react";
import {
  Bar,
  BarChart,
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
import {
  STAGES,
  bySource,
  byOwner,
  followUps,
  overview,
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
  const o = useMemo(() => overview(d.leads), [d.leads]);
  const trend = useMemo(() => weeklyTrend(d.leads), [d.leads]);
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
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4 min-[1600px]:grid-cols-8">
        <Kpi
          title={tr("إجمالي العملاء", "All leads")}
          value={o.total}
          icon={UsersRound}
          tone="orange"
          sub={tr(`${num(o.open)} مفتوح`, `${num(o.open)} open`)}
          onClick={() => onShow({})}
        />
        <Kpi
          title={tr("جديد", "New")}
          value={o.stages.new}
          icon={Sparkles}
          tone="sky"
          sub={share(o.stages.new)}
          onClick={() => onShow({ stage: "new" })}
        />
        <Kpi
          title={tr("تم التواصل", "Contacted")}
          value={o.contacted}
          icon={PhoneCall}
          tone="blue"
          sub={share(o.contacted)}
        />
        <Kpi
          title={tr("مهتم", "Interested")}
          value={o.stages.interested}
          icon={Star}
          tone="violet"
          sub={share(o.stages.interested)}
          onClick={() => onShow({ stage: "interested" })}
        />
        <Kpi
          title={tr("عرض سعر", "Quote")}
          value={o.stages.quote}
          icon={FileText}
          tone="amber"
          sub={share(o.stages.quote)}
          onClick={() => onShow({ stage: "quote" })}
        />
        <Kpi
          title={tr("تم التحويل", "Won")}
          value={o.stages.won}
          icon={Trophy}
          tone="green"
          sub={share(o.stages.won)}
          onClick={() => onShow({ stage: "won" })}
        />
        <Kpi
          title={tr("متابعات متأخرة", "Overdue follow-ups")}
          value={o.late}
          icon={AlarmClock}
          tone="rose"
          sub={tr(`${num(o.today)} مستحقة اليوم`, `${num(o.today)} due today`)}
          onClick={() => onShow({ due: "late" })}
        />
        <Kpi
          title={tr("معدل التحويل", "Conversion rate")}
          value={o.conversion === null ? "—" : `${o.conversion}%`}
          icon={Percent}
          tone="slate"
          sub={tr(
            `${num(o.stages.won)} من ${num(o.contacted)} اتواصلنا معاهم`,
            `${num(o.stages.won)} of ${num(o.contacted)} contacted`,
          )}
        />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title={tr("توزيع العملاء حسب المرحلة", "Leads by stage")} icon={ChartPie}>
          <div className="grid items-center gap-4 sm:grid-cols-[200px_minmax(0,1fr)]">
            <div className="relative mx-auto size-[200px]">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={pie}
                    dataKey="value"
                    nameKey="name"
                    innerRadius={62}
                    outerRadius={92}
                    paddingAngle={2}
                    stroke="none"
                    isAnimationActive={false}
                  >
                    {pie.map((p) => (
                      <Cell key={p.key} fill={STAGE_LOOK[p.key].hex} />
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
            <ul className="space-y-2">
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
          </div>
        </Panel>

        <Panel
          title={tr("أداء التحويل — بالأسبوع", "Conversion trend — by week")}
          icon={TrendingUp}
        >
          {trend.every((w) => w.added === 0 && w.won === 0) ? (
            <p className="py-10 text-center text-sm text-muted-foreground">
              {tr("مفيش حركة في الأسابيع الأخيرة.", "No activity in recent weeks.")}
            </p>
          ) : (
            <>
              <div className="h-[220px]" dir="ltr">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={trend.map((w) => ({ ...w, label: w.week.slice(5).replace("-", "/") }))}
                    margin={{ top: 8, right: 8, left: -18, bottom: 0 }}
                  >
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
                    <Bar
                      dataKey="added"
                      name={tr("اتضافوا", "Added")}
                      fill="#fdba74"
                      radius={[4, 4, 0, 0]}
                      isAnimationActive={false}
                    />
                    <Bar
                      dataKey="won"
                      name={tr("اتحولوا لعملاء", "Won")}
                      fill="#10b981"
                      radius={[4, 4, 0, 0]}
                      isAnimationActive={false}
                    />
                  </BarChart>
                </ResponsiveContainer>
              </div>
              <p className="mt-2 text-xs text-muted-foreground">
                {tr(
                  "كل عمود = أسبوع بيبدأ السبت. «اتحولوا» بيوم التحويل لعميل.",
                  "Each bar is a week starting Saturday. «Won» is counted on the day the lead became a customer.",
                )}
              </p>
            </>
          )}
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
              <thead className="bg-muted/50 text-xs text-muted-foreground">
                <tr>
                  <th className="px-3 py-2 text-start font-semibold">{tr("الموظف", "Employee")}</th>
                  <th className="px-2 py-2 text-start font-semibold">{tr("العملاء", "Leads")}</th>
                  <th className="px-2 py-2 text-start font-semibold">
                    {tr("اتواصل", "Contacted")}
                  </th>
                  <th className="px-2 py-2 text-start font-semibold">
                    {tr("مهتم / عرض", "Interested")}
                  </th>
                  <th className="px-2 py-2 text-start font-semibold">{tr("اتحولوا", "Won")}</th>
                  <th className="px-2 py-2 text-start font-semibold">{tr("متأخر", "Overdue")}</th>
                </tr>
              </thead>
              <tbody className="tabular-nums">
                {people.map((p) => (
                  <tr key={p.id || "none"} className="border-t">
                    <td className="px-3 py-2">
                      <span className="flex min-w-0 items-center gap-2">
                        <Avatar name={p.id ? p.name : null} />
                        <span className="truncate">
                          {p.id ? p.name : tr("مش متوزعين", "Unassigned")}
                        </span>
                      </span>
                    </td>
                    <td className="px-2 py-2 font-semibold">{num(p.leads)}</td>
                    <td className="px-2 py-2">{num(p.contacted)}</td>
                    <td className="px-2 py-2">{num(p.interested)}</td>
                    <td className="px-2 py-2 font-semibold text-emerald-700 dark:text-emerald-300">
                      {num(p.won)}
                    </td>
                    <td
                      className={p.late > 0 ? "px-2 py-2 font-semibold text-rose-600" : "px-2 py-2"}
                    >
                      {num(p.late)}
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
