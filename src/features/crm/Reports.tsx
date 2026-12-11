// «التقارير والأداء» (`/crm?tab=report`; redesign 2026-12-11 after the owner's references): tabs أداء الفريق ·
// المراحل · المصادر · عدم الاهتمام, an employee filter and a period. Call figures come from crm_report (the
// server already limits an employee to his own rows); «now» figures (overdue, scheduled, time to convert)
// from the leads list. Excel export of the report tables.
import { useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import {
  AlarmClock,
  BarChart3,
  CalendarCheck,
  Download,
  Hourglass,
  Layers,
  LoaderCircle,
  Percent,
  PhoneCall,
  PhoneIncoming,
  Tag,
  ThumbsDown,
  Trophy,
  UserRound,
  UsersRound,
} from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { ErrorBox, Loading, NativeSelect } from "@/components/app/ui";
import { reportQuery } from "./api";
import {
  STAGES,
  avgConvertDays,
  followUps,
  overview,
  pct,
  presetRange,
  reportTotals,
  type LeadsData,
} from "./model";
import { download, reportWorkbook } from "./excel";
import { Avatar, Kpi, Panel, STAGE_LOOK, useCrmText } from "./ui";

type View = "team" | "stages" | "sources" | "reasons";

export function ReportView({ data: d }: { data: LeadsData }) {
  const { tr, num, stage, outcome, kind, lang } = useCrmText();
  const canManage = d.can_manage;
  const [range, setRange] = useState<[string, string]>(() => presetRange("month"));
  const [preset, setPreset] = useState<string>("month");
  const [who, setWho] = useState("");
  const [view, setView] = useState<View>("team");
  const [busy, setBusy] = useState(false);
  const q = useQuery(reportQuery(range[0], range[1]));
  const r = q.data;
  const staff = useMemo(() => (r ? r.staff.filter((s) => !who || s.id === who) : []), [r, who]);
  const t = reportTotals(staff);
  const sum = (k: "no_answer" | "not_interested" | "open" | "due") =>
    staff.reduce((n, s) => n + s[k], 0);
  const leads = useMemo(() => d.leads.filter((l) => !who || l.owner_id === who), [d.leads, who]);
  const now = useMemo(() => overview(leads), [leads]);
  const fu = useMemo(() => followUps(leads), [leads]);
  const avg = useMemo(() => avgConvertDays(leads), [leads]);
  const scheduled =
    now.open > 0 ? Math.round(((now.open - fu.unscheduled.length) / now.open) * 100) : null;

  const presets = [
    ["today", tr("اليوم", "Today")],
    ["week", tr("الأسبوع ده", "This week")],
    ["month", tr("هذا الشهر", "This month")],
    ["last", tr("الشهر اللي فات", "Last month")],
    ["year", tr("السنة دي", "This year")],
  ] as const;
  // by source and «ليه مش مهتمين» stay managers only, as before the redesign
  const views: [View, string][] = [
    ["team", canManage ? tr("أداء الفريق", "Team performance") : tr("أرقامي", "My numbers")],
    ["stages", tr("المراحل", "Stages")],
    ...(canManage
      ? ([
          ["sources", tr("المصادر", "Sources")],
          ["reasons", tr("عدم الاهتمام", "Not interested")],
        ] as [View, string][])
      : []),
  ];

  const exportXlsx = async () => {
    if (!r) return;
    setBusy(true);
    try {
      const blob = await reportWorkbook(
        { ...r, staff },
        { stage, outcome, kind, en: lang === "en" },
        `${range[0]} → ${range[1]}`,
      );
      download(blob, `${tr("تقرير العملاء المحتملين", "CRM report")} ${range[0]} ${range[1]}.xlsx`);
    } catch {
      toast.error(tr("تعذر التصدير", "Export failed"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div role="tablist" className="flex flex-wrap gap-1.5">
          {views.map(([k, l]) => (
            <button
              key={k}
              type="button"
              role="tab"
              aria-selected={view === k}
              onClick={() => setView(k)}
              className={cn(
                "h-9 rounded-xl px-3.5 text-sm font-semibold transition",
                view === k
                  ? "bg-primary text-primary-foreground shadow-sm"
                  : "text-muted-foreground hover:bg-muted hover:text-foreground",
              )}
            >
              {l}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {canManage && (
            <label className="relative">
              <UserRound
                className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
                aria-hidden
              />
              <NativeSelect
                className="h-9 w-48 rounded-xl bg-card ps-9"
                value={who}
                onChange={(e) => setWho(e.target.value)}
              >
                <option value="">{tr("كل الموظفين", "All employees")}</option>
                {d.staff.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </NativeSelect>
            </label>
          )}
          <NativeSelect
            className="h-9 w-40 rounded-xl bg-card"
            value={preset}
            onChange={(e) => {
              const k = e.target.value as (typeof presets)[number][0] | "";
              setPreset(k);
              if (k) setRange(presetRange(k));
            }}
          >
            {presets.map(([k, l]) => (
              <option key={k} value={k}>
                {l}
              </option>
            ))}
            <option value="">{tr("فترة مخصصة", "Custom")}</option>
          </NativeSelect>
          {preset === "" && (
            <span className="flex items-center gap-1.5 text-sm">
              <input
                type="date"
                className="h-9 rounded-xl border bg-card px-2"
                value={range[0]}
                max={range[1]}
                onChange={(e) => setRange([e.target.value, range[1]])}
              />
              <span className="text-muted-foreground">{tr("إلى", "to")}</span>
              <input
                type="date"
                className="h-9 rounded-xl border bg-card px-2"
                value={range[1]}
                min={range[0]}
                onChange={(e) => setRange([range[0], e.target.value])}
              />
            </span>
          )}
          <button
            type="button"
            onClick={() => void exportXlsx()}
            disabled={!r || busy}
            className="inline-flex h-9 items-center gap-1.5 rounded-xl border bg-card px-3 text-sm font-semibold hover:border-primary/40 disabled:opacity-50"
          >
            {busy ? (
              <LoaderCircle className="size-4 animate-spin" aria-hidden />
            ) : (
              <Download className="size-4 text-emerald-600" aria-hidden />
            )}
            {tr("تصدير Excel", "Export Excel")}
          </button>
        </div>
      </div>

      {q.error ? (
        <ErrorBox error={q.error} />
      ) : !r ? (
        <Loading label={tr("جارٍ تحميل التقارير", "Loading reports")} />
      ) : view === "team" ? (
        <>
          <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              <Kpi
                title={tr("المكالمات", "Calls")}
                value={t.calls}
                icon={PhoneCall}
                tone="orange"
              />
              <Kpi
                title={tr("تم الرد", "Answered")}
                value={t.answered}
                icon={PhoneIncoming}
                tone="green"
              />
              <Kpi
                title={tr("نسبة الرد", "Answer rate")}
                value={`${pct(t.answered, t.calls)}%`}
                icon={Percent}
                tone="violet"
                sub={tr(`${num(sum("no_answer"))} مردوش`, `${num(sum("no_answer"))} no answer`)}
              />
              <Kpi
                title={tr("تم التواصل", "Contacted")}
                value={t.leads_called}
                icon={UsersRound}
                tone="blue"
              />
              <Kpi
                title={tr("تم التحويل", "Converted")}
                value={t.won}
                icon={Trophy}
                tone="green"
                sub={tr(
                  `${num(t.interested)} مهتمين · ${num(t.quotes)} عروض`,
                  `${num(t.interested)} interested · ${num(t.quotes)} quotes`,
                )}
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
              title={tr("أداء الموظفين (تحويل العملاء)", "Employees (conversion)")}
              icon={BarChart3}
            >
              {staff.length === 0 ? (
                <p className="py-10 text-center text-sm text-muted-foreground">
                  {tr("مفيش مكالمات في الفترة دي.", "No calls in this period.")}
                </p>
              ) : (
                <ul className="space-y-4 py-1">
                  {staff.map((s) => {
                    const rate = pct(s.won, s.leads_called);
                    return (
                      <li
                        key={s.id}
                        className="grid grid-cols-[110px_minmax(0,1fr)_44px] items-center gap-3 text-sm"
                      >
                        <span className="truncate">{s.name}</span>
                        <span className="h-6 overflow-hidden rounded-md bg-orange-50 dark:bg-primary/10">
                          <span
                            className="block h-full rounded-md bg-orange-400"
                            style={{ width: `${rate}%` }}
                          />
                        </span>
                        <b className="tabular-nums">{rate}%</b>
                      </li>
                    );
                  })}
                  <li className="grid grid-cols-[110px_minmax(0,1fr)_44px] gap-3 text-[11px] text-muted-foreground">
                    <span />
                    <span className="flex justify-between tabular-nums">
                      {[0, 25, 50, 75, 100].map((x) => (
                        <span key={x}>{x}%</span>
                      ))}
                    </span>
                    <span />
                  </li>
                </ul>
              )}
            </Panel>
          </div>

          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <Kpi
              title={tr("متابعات متأخرة دلوقتي", "Overdue now")}
              value={now.late}
              icon={AlarmClock}
              tone="rose"
              sub={tr(`${num(now.today)} مستحقة اليوم`, `${num(now.today)} due today`)}
            />
            <Kpi
              title={tr("المتابعات المجدولة", "Follow-ups scheduled")}
              value={scheduled === null ? "—" : `${scheduled}%`}
              icon={CalendarCheck}
              tone="blue"
              sub={tr(
                `${num(fu.unscheduled.length)} مفتوح من غير ميعاد`,
                `${num(fu.unscheduled.length)} open with no date`,
              )}
            />
            <Kpi
              title={tr("متوسط مدة التحويل", "Avg. time to convert")}
              value={avg === null ? "—" : tr(`${avg} يوم`, `${avg} days`)}
              icon={Hourglass}
              tone="amber"
              sub={tr("من الإضافة لحد التحويل", "from added to converted")}
            />
            <Kpi
              title={tr("عملاء مفتوحين", "Open leads")}
              value={now.open}
              icon={Layers}
              tone="slate"
              sub={tr("زي ما هما دلوقتي", "as they are now")}
            />
          </div>

          <Panel
            title={canManage ? tr("أداء فريق المبيعات", "Sales team") : tr("أرقامي", "My numbers")}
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
                  {staff.map((s) => (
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
                  {staff.length === 0 && (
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
        </>
      ) : view === "stages" ? (
        <Panel title={tr("العملاء في كل مرحلة (دلوقتي)", "Leads per stage (now)")} icon={Layers}>
          <ul className="space-y-3">
            {STAGES.map((s) => {
              const n = who ? now.stages[s.key] : (r.stages[s.key] ?? 0);
              const max = Math.max(
                1,
                ...STAGES.map((x) => (who ? now.stages[x.key] : (r.stages[x.key] ?? 0))),
              );
              return (
                <li key={s.key} className="flex items-center gap-3 text-sm">
                  <span className="w-32 shrink-0 truncate">{stage(s.key)}</span>
                  <span className="h-6 flex-1 overflow-hidden rounded-md bg-muted">
                    <span
                      className="block h-full rounded-md"
                      style={{
                        width: `${(100 * n) / max}%`,
                        backgroundColor: STAGE_LOOK[s.key].hex,
                      }}
                    />
                  </span>
                  <span className="w-10 text-end font-bold tabular-nums">{num(n)}</span>
                </li>
              );
            })}
          </ul>
        </Panel>
      ) : view === "sources" ? (
        <Panel title={tr("حسب المصدر", "By source")} icon={Tag} bodyClass="p-0">
          <table className="w-full text-sm tabular-nums">
            <thead className="bg-orange-50/70 text-xs font-bold text-foreground/80 dark:bg-primary/10">
              <tr>
                <th className="px-4 py-3 text-start">{tr("المصدر", "Source")}</th>
                <th className="px-3 py-3 text-start">{tr("العدد", "Leads")}</th>
                <th className="px-3 py-3 text-start">{tr("اتحولوا", "Won")}</th>
                <th className="px-3 py-3 text-start">{tr("مفتوحين", "Open")}</th>
                <th className="px-3 py-3 text-start">{tr("التحويل", "Conversion")}</th>
              </tr>
            </thead>
            <tbody>
              {r.sources.map((s) => (
                <tr key={s.source} className="border-t">
                  <td className="px-4 py-2.5">{s.source || tr("من غير مصدر", "No source")}</td>
                  <td className="px-3 py-2.5">{num(s.leads)}</td>
                  <td className="px-3 py-2.5 font-semibold">{num(s.won)}</td>
                  <td className="px-3 py-2.5">{num(s.open)}</td>
                  <td className="px-3 py-2.5">{pct(s.won, s.leads)}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Panel>
      ) : (
        <Panel title={tr("ليه مش مهتمين؟", "Why not interested?")} icon={ThumbsDown}>
          {r.reasons.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              {tr("مفيش أسباب متسجلة.", "No reasons recorded.")}
            </p>
          ) : (
            <ul className="space-y-3">
              {r.reasons.map((x) => {
                const max = Math.max(...r.reasons.map((y) => y.count));
                return (
                  <li key={x.reason} className="text-sm">
                    <div className="flex justify-between gap-2">
                      <span className="truncate">{x.reason}</span>
                      <span className="font-bold tabular-nums">{num(x.count)}</span>
                    </div>
                    <div className="mt-1 h-2 rounded-full bg-muted">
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
  );
}
