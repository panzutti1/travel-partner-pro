// «التقارير» (`/crm?tab=report`; redesign 2026-12-11): the period's calls and results from crm_report — the
// server already limits an employee to his own rows; managers compare employees and sources.
import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  AlarmClock,
  BarChart3,
  FileText,
  FolderOpen,
  Layers,
  Percent,
  PhoneCall,
  PhoneIncoming,
  PhoneMissed,
  Tag,
  ThumbsDown,
  Trophy,
  Star,
  UsersRound,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { ErrorBox, Loading } from "@/components/app/ui";
import { reportQuery } from "./api";
import { STAGES, pct, presetRange, reportTotals, type Stage } from "./model";
import { Avatar, Kpi, Panel, STAGE_LOOK, useCrmText } from "./ui";

export function ReportView({ canManage }: { canManage: boolean }) {
  const { tr, num, stage } = useCrmText();
  const [range, setRange] = useState<[string, string]>(() => presetRange("month"));
  const [preset, setPreset] = useState<string>("month");
  const q = useQuery(reportQuery(range[0], range[1]));
  const r = q.data;
  const t = r ? reportTotals(r.staff) : null;
  const sum = (k: "no_answer" | "not_interested" | "open" | "due") =>
    r ? r.staff.reduce((n, s) => n + s[k], 0) : 0;
  const presets = [
    ["today", tr("اليوم", "Today")],
    ["week", tr("الأسبوع ده", "This week")],
    ["month", tr("هذا الشهر", "This month")],
    ["last", tr("الشهر اللي فات", "Last month")],
    ["year", tr("السنة دي", "This year")],
  ] as const;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        {presets.map(([k, l]) => (
          <button
            key={k}
            type="button"
            onClick={() => {
              setPreset(k);
              setRange(presetRange(k));
            }}
            aria-pressed={preset === k}
            className={cn(
              "h-9 rounded-xl border px-3.5 text-sm font-semibold transition",
              preset === k
                ? "border-primary bg-primary text-primary-foreground"
                : "bg-card hover:border-primary/40",
            )}
          >
            {l}
          </button>
        ))}
        <span className="flex items-center gap-1.5 text-sm">
          <input
            type="date"
            className="h-9 rounded-xl border bg-card px-2"
            value={range[0]}
            max={range[1]}
            onChange={(e) => {
              setPreset("");
              setRange([e.target.value, range[1]]);
            }}
          />
          <span className="text-muted-foreground">{tr("إلى", "to")}</span>
          <input
            type="date"
            className="h-9 rounded-xl border bg-card px-2"
            value={range[1]}
            min={range[0]}
            onChange={(e) => {
              setPreset("");
              setRange([range[0], e.target.value]);
            }}
          />
        </span>
      </div>

      {q.error ? (
        <ErrorBox error={q.error} />
      ) : !r || !t ? (
        <Loading label={tr("جارٍ تحميل التقارير", "Loading reports")} />
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4 2xl:grid-cols-6">
            <Kpi title={tr("المكالمات", "Calls")} value={t.calls} icon={PhoneCall} tone="orange" />
            <Kpi
              title={tr("ردّوا", "Answered")}
              value={t.answered}
              icon={PhoneIncoming}
              tone="green"
              sub={tr(
                `${pct(t.answered, t.calls)}% من المكالمات`,
                `${pct(t.answered, t.calls)}% of calls`,
              )}
            />
            <Kpi
              title={tr("مردوش", "Not answered")}
              value={sum("no_answer")}
              icon={PhoneMissed}
              tone="slate"
            />
            <Kpi
              title={tr("عملاء اتكلموا", "Leads contacted")}
              value={t.leads_called}
              icon={UsersRound}
              tone="blue"
            />
            <Kpi
              title={tr("مهتمين", "Interested")}
              value={t.interested}
              icon={Star}
              tone="violet"
              sub={tr(
                `${pct(t.interested, t.leads_called)}% من اللي اتكلموا`,
                `${pct(t.interested, t.leads_called)}% of contacted`,
              )}
            />
            <Kpi
              title={tr("مش مهتمين", "Not interested")}
              value={sum("not_interested")}
              icon={ThumbsDown}
              tone="rose"
            />
            <Kpi title={tr("عروض أسعار", "Quotes")} value={t.quotes} icon={FileText} tone="amber" />
            <Kpi title={tr("اتحولوا لعملاء", "Won")} value={t.won} icon={Trophy} tone="green" />
            <Kpi
              title={tr("مفتوحين دلوقتي", "Open now")}
              value={sum("open")}
              icon={FolderOpen}
              tone="sky"
            />
            <Kpi
              title={tr("متابعات متأخرة دلوقتي", "Overdue now")}
              value={sum("due")}
              icon={AlarmClock}
              tone="rose"
            />
            <Kpi
              title={tr("معدل التحويل", "Conversion rate")}
              value={`${pct(t.won, t.leads_called)}%`}
              icon={Percent}
              tone="slate"
              sub={tr("اتحولوا ÷ اتكلموا", "won ÷ contacted")}
            />
          </div>

          <Panel
            title={
              canManage
                ? tr("أداء فريق المبيعات", "Sales team performance")
                : tr("أرقامي", "My numbers")
            }
            icon={UsersRound}
            bodyClass="p-0"
          >
            <div className="overflow-x-auto">
              <table className="w-full min-w-[900px] text-sm">
                <thead className="bg-orange-50/70 text-xs font-bold text-foreground/80 dark:bg-primary/10">
                  <tr>
                    {[
                      tr("الموظف", "Employee"),
                      tr("مكالمات", "Calls"),
                      tr("ردّوا", "Answered"),
                      tr("مردوش", "No answer"),
                      tr("عملاء اتكلموا", "Contacted"),
                      tr("مهتمين", "Interested"),
                      tr("مش مهتمين", "Not interested"),
                      tr("عروض", "Quotes"),
                      tr("اتحولوا", "Won"),
                      tr("التحويل", "Conversion"),
                      tr("مفتوحين", "Open"),
                      tr("متأخر", "Overdue"),
                    ].map((h) => (
                      <th key={h} className="whitespace-nowrap px-3 py-3 text-start">
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="tabular-nums">
                  {r.staff.map((s) => (
                    <tr key={s.id} className="border-t">
                      <td className="whitespace-nowrap px-3 py-2.5 font-semibold">
                        <span className="flex items-center gap-2">
                          <Avatar name={s.name} />
                          {canManage ? (
                            <Link
                              to="/staff-report"
                              search={{ id: s.id }}
                              className="hover:text-primary hover:underline"
                            >
                              {s.name}
                            </Link>
                          ) : (
                            s.name
                          )}
                        </span>
                      </td>
                      <td className="px-3 py-2.5">{num(s.calls)}</td>
                      <td className="px-3 py-2.5">{num(s.answered)}</td>
                      <td className="px-3 py-2.5 text-muted-foreground">{num(s.no_answer)}</td>
                      <td className="px-3 py-2.5">{num(s.leads_called)}</td>
                      <td className="px-3 py-2.5 text-violet-700 dark:text-violet-300">
                        {num(s.interested)}
                      </td>
                      <td className="px-3 py-2.5 text-rose-700 dark:text-rose-300">
                        {num(s.not_interested)}
                      </td>
                      <td className="px-3 py-2.5">{num(s.quotes)}</td>
                      <td className="px-3 py-2.5 font-bold text-emerald-700 dark:text-emerald-300">
                        {num(s.won)}
                      </td>
                      <td className="px-3 py-2.5">
                        <span className="rounded-md bg-emerald-50 px-2 py-0.5 text-xs font-bold text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300">
                          {pct(s.won, s.leads_called)}%
                        </span>
                      </td>
                      <td className="px-3 py-2.5">{num(s.open)}</td>
                      <td className={cn("px-3 py-2.5", s.due > 0 && "font-bold text-rose-600")}>
                        {num(s.due)}
                      </td>
                    </tr>
                  ))}
                  {r.staff.length === 0 && (
                    <tr>
                      <td colSpan={12} className="px-3 py-8 text-center text-muted-foreground">
                        {tr("مفيش مكالمات في الفترة دي.", "No calls in this period.")}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </Panel>

          {canManage && r.staff.length > 1 && (
            <Panel title={tr("مقارنة الموظفين", "Compare employees")} icon={BarChart3}>
              <div className="h-[260px]" dir="ltr">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={r.staff} margin={{ top: 8, right: 8, left: -18, bottom: 0 }}>
                    <CartesianGrid vertical={false} strokeDasharray="3 3" stroke="var(--border)" />
                    <XAxis
                      dataKey="name"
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
                      dataKey="calls"
                      name={tr("مكالمات", "Calls")}
                      fill="#fdba74"
                      radius={[4, 4, 0, 0]}
                      isAnimationActive={false}
                    />
                    <Bar
                      dataKey="interested"
                      name={tr("مهتمين", "Interested")}
                      fill="#8b5cf6"
                      radius={[4, 4, 0, 0]}
                      isAnimationActive={false}
                    />
                    <Bar
                      dataKey="won"
                      name={tr("اتحولوا", "Won")}
                      fill="#10b981"
                      radius={[4, 4, 0, 0]}
                      isAnimationActive={false}
                    />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </Panel>
          )}

          <div className="grid gap-4 lg:grid-cols-3">
            <Panel
              title={tr("العملاء في كل مرحلة (دلوقتي)", "Leads per stage (now)")}
              icon={Layers}
            >
              <Funnel stages={r.stages} label={stage} />
            </Panel>
            {canManage && (
              <Panel title={tr("حسب المصدر", "By source")} icon={Tag} bodyClass="p-0">
                <table className="w-full text-sm tabular-nums">
                  <thead className="bg-muted/50 text-xs text-muted-foreground">
                    <tr>
                      <th className="px-4 py-2 text-start font-semibold">
                        {tr("المصدر", "Source")}
                      </th>
                      <th className="px-2 py-2 text-start font-semibold">{tr("العدد", "Leads")}</th>
                      <th className="px-2 py-2 text-start font-semibold">{tr("اتحولوا", "Won")}</th>
                      <th className="px-2 py-2 text-start font-semibold">
                        {tr("مفتوحين", "Open")}
                      </th>
                      <th className="px-2 py-2 text-start font-semibold">
                        {tr("التحويل", "Conv.")}
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {r.sources.map((s) => (
                      <tr key={s.source} className="border-t">
                        <td className="px-4 py-2">{s.source || tr("من غير مصدر", "No source")}</td>
                        <td className="px-2 py-2">{num(s.leads)}</td>
                        <td className="px-2 py-2 font-semibold">{num(s.won)}</td>
                        <td className="px-2 py-2">{num(s.open)}</td>
                        <td className="px-2 py-2">{pct(s.won, s.leads)}%</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </Panel>
            )}
            {canManage && (
              <Panel title={tr("ليه مش مهتمين؟", "Why not interested?")} icon={ThumbsDown}>
                {r.reasons.length === 0 ? (
                  <p className="text-sm text-muted-foreground">
                    {tr("مفيش أسباب متسجلة.", "No reasons recorded.")}
                  </p>
                ) : (
                  <ul className="space-y-2.5">
                    {r.reasons.map((x) => {
                      const max = Math.max(...r.reasons.map((y) => y.count));
                      return (
                        <li key={x.reason} className="text-sm">
                          <div className="flex justify-between gap-2">
                            <span className="truncate">{x.reason}</span>
                            <span className="tabular-nums text-muted-foreground">
                              {num(x.count)}
                            </span>
                          </div>
                          <div className="mt-1 h-1.5 rounded-full bg-muted">
                            <div
                              className="h-full rounded-full bg-rose-500"
                              style={{ width: `${(100 * x.count) / max}%` }}
                            />
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </Panel>
            )}
          </div>
        </>
      )}
    </div>
  );
}

function Funnel({
  stages,
  label,
}: {
  stages: Partial<Record<Stage, number>>;
  label: (s: Stage) => string;
}) {
  const { tr } = useCrmText();
  const max = Math.max(1, ...STAGES.map((s) => stages[s.key] ?? 0));
  return (
    <ul className="space-y-2.5">
      {STAGES.map((s) => {
        const n = stages[s.key] ?? 0;
        return (
          <li key={s.key} className="flex items-center gap-2 text-sm">
            <span className="w-28 shrink-0 truncate">{label(s.key)}</span>
            <span className="h-5 flex-1 overflow-hidden rounded-md bg-muted">
              <span
                className="block h-full rounded-md"
                style={{ width: `${(100 * n) / max}%`, backgroundColor: STAGE_LOOK[s.key].hex }}
              />
            </span>
            <span className="w-8 text-end tabular-nums">{n}</span>
          </li>
        );
      })}
      <li className="pt-1 text-xs text-muted-foreground">
        {tr(
          "«اتقفل» = اتحول لعميل في السيستم ويقدر يتحجز له.",
          "«Won» = became a customer in the system and can be booked.",
        )}
      </li>
    </ul>
  );
}
