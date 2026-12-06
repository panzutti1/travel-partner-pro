import { useState } from "react";
import { Navigate, createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { cn } from "@/lib/utils";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { ErrorBox, Loading, PageHeader } from "@/components/app/ui";
import { myDeptQuery, teamQuery, type TeamRow } from "@/features/kpis/api";
import {
  Card,
  DemoSwitch,
  EmployeeTile,
  MonthPicker,
  PersonPicker,
  PersonSheet,
  ScoreRing,
} from "@/features/kpis/components";
import {
  BAND_STROKE,
  DEPTS,
  DEPT_ORDER,
  band,
  bandLabel,
  deptLabel,
  fmt,
  metricLabel,
  monthLabel,
  monthStart,
  type Dept,
} from "@/features/kpis/model";
import type { Unit } from "@/features/kpis/api";
import { MyTargets } from "@/features/strategy/MyTargets";
import { MyDecisions } from "@/features/strategy/MyDecisions";

type SearchParams = { dept?: Dept };

export const Route = createFileRoute("/_authenticated/kpis")({
  validateSearch: (s: Record<string, unknown>): SearchParams =>
    typeof s["dept"] === "string" && s["dept"] in DEPTS ? { dept: s["dept"] as Dept } : {},
  head: () => ({
    meta: [
      { title: "مؤشرات الأداء — Valley X" },
      { name: "description", content: "مؤشرات الأداء لكل إدارة وكل موظف مقابل الأهداف الشهرية." },
    ],
  }),
  component: KpisPage,
});

/** Department totals worth showing on top of the team (sum over employees). */
const TEAM_TOTALS: Record<string, string[]> = {
  sales: ["bookings", "sales", "profit", "collected"],
  operations: ["bookings", "sales", "profit", "completed"],
  finance: ["receipts", "verified", "requests_paid"],
  purchasing: ["suppliers", "hotels", "seasons"],
  general_manager: ["approvals", "credit_approvals"],
};

function KpisPage() {
  const { allows, profile } = useAuth();
  const { tr } = useI18n();
  const params = Route.useSearch();
  const navigate = Route.useNavigate();
  const all = allows("kpis.view_all");
  const mine = useQuery({ ...myDeptQuery, enabled: all });
  const max = monthStart();
  const [month, setMonth] = useState(max);
  const [demo, setDemo] = useState(true);
  const [open, setOpen] = useState<string | null>(null);
  const tabs: Dept[] = all
    ? DEPT_ORDER
    : mine.data && mine.data in DEPTS
      ? [mine.data as Dept]
      : [];
  const dept: Dept | null =
    params.dept && tabs.includes(params.dept) ? params.dept : (tabs[0] ?? null);
  const team = useQuery({ ...teamQuery(dept, month, demo), enabled: all && !!dept });
  const rows = team.data ?? [];
  const scored = rows.filter((r) => r.score !== null);
  const avg = scored.length
    ? Math.round(scored.reduce((a, r) => a + (r.score ?? 0), 0) / scored.length)
    : null;
  const onTarget = scored.filter((r) => (r.score ?? 0) >= 90).length;
  const canOpen = (id: string) => all || id === profile?.id;

  // an employee sees only himself, on «الرئيسية» (owner 2026-11-30); the server refuses kpi_team to him too
  if (!all) return <Navigate to="/workspace" replace />;

  return (
    <>
      <PageHeader
        title="مؤشرات الأداء"
        description={
          all
            ? tr(
                "كل إدارة وموظفيها مقابل الأهداف الشهرية. اضغط على أي موظف لتشوف تفاصيله وتعدّل أهدافه.",
                "Every department and its people against monthly targets. Open anyone to see details and set targets.",
              )
            : tr(
                "أداء إدارتك هذا الشهر مقابل الأهداف اللي حددها المدير العام.",
                "Your department this month against the targets set by the general manager.",
              )
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {all && <DemoSwitch on={demo} onChange={setDemo} />}
            <MonthPicker month={month} onChange={setMonth} max={max} />
          </div>
        }
      />
      <MyDecisions />
      <MyTargets />
      {tabs.length > 1 && (
        <nav
          className="mb-5 flex gap-1 overflow-x-auto rounded-full border bg-card p-1 shadow-sm"
          aria-label={tr("الإدارات", "Departments")}
        >
          {tabs.map((d) => (
            <button
              key={d}
              type="button"
              onClick={() => void navigate({ search: { dept: d } })}
              className={cn(
                "shrink-0 rounded-full px-4 py-2 text-sm font-medium transition-colors",
                d === dept
                  ? "bg-primary-solid text-primary-foreground shadow-sm"
                  : "text-muted-foreground hover:bg-muted hover:text-foreground",
              )}
            >
              {deptLabel(d)}
            </button>
          ))}
        </nav>
      )}
      {!dept ? (
        mine.isLoading ? (
          <Loading label={tr("جارٍ التحميل", "Loading")} />
        ) : (
          <p className="rounded-2xl border border-dashed p-10 text-center text-muted-foreground">
            {tr(
              "حسابك غير مرتبط بإدارة لها مؤشرات أداء.",
              "Your account is not linked to a department with KPIs.",
            )}
          </p>
        )
      ) : team.error ? (
        <ErrorBox error={team.error} />
      ) : !team.data ? (
        <Loading label={tr("جارٍ تحميل المؤشرات", "Loading KPIs")} />
      ) : (
        <div className="space-y-5">
          <div className="grid gap-5 xl:grid-cols-12">
            <section className="relative overflow-hidden rounded-[1.6rem] bg-gradient-to-br from-lime via-[oklch(0.86_0.18_128)] to-[oklch(0.74_0.17_140)] p-6 text-lime-foreground xl:col-span-4">
              <span
                className="pointer-events-none absolute -end-16 -top-16 size-56 rounded-full bg-white/25"
                aria-hidden
              />
              <div className="relative flex items-center gap-4">
                <span className="rounded-full bg-white/80 p-1.5">
                  <ScoreRing score={avg} size={92} stroke={8} />
                </span>
                <div className="min-w-0">
                  <p className="text-sm opacity-80">
                    {tr("متوسط نجاح الإدارة", "Department success")}
                  </p>
                  <p className="text-2xl font-bold">{deptLabel(dept)}</p>
                  <p className="text-sm font-medium">
                    {bandLabel(band(avg))} · {monthLabel(month)}
                  </p>
                </div>
              </div>
              <div className="relative mt-5 grid grid-cols-2 gap-2">
                <Fact label={tr("الموظفون", "People")} value={String(rows.length)} />
                <Fact
                  label={tr("على الهدف أو أعلى", "On or above target")}
                  value={tr(`${onTarget} من ${scored.length}`, `${onTarget} of ${scored.length}`)}
                />
              </div>
            </section>
            <Card
              title={tr("إجمالي الإدارة هذا الشهر", "Department totals this month")}
              className="xl:col-span-8"
            >
              <TeamTotals rows={rows} keys={TEAM_TOTALS[dept] ?? []} />
            </Card>
          </div>

          <div className="grid gap-5 xl:grid-cols-12">
            <Card
              title={tr("مؤشر النجاح لكل موظف", "Success score by employee")}
              className="xl:col-span-8"
            >
              <ScoresChart rows={rows} />
            </Card>
            <Card title={tr("ابحث عن موظف", "Find an employee")} className="xl:col-span-4">
              <PersonPicker rows={rows.filter((r) => canOpen(r.user_id))} onPick={setOpen} />
              <p className="mt-3 text-xs text-muted-foreground">
                {all
                  ? tr(
                      "افتح أي موظف لتشوف مؤشراته وآخر 6 شهور، وتغيّر صورته أو أهدافه.",
                      "Open anyone to see their KPIs and last 6 months, and change their photo or targets.",
                    )
                  : tr("تقدر تفتح مؤشراتك أنت فقط.", "You can open your own KPIs only.")}
              </p>
            </Card>
          </div>

          {rows.length === 0 ? (
            <p className="rounded-2xl border border-dashed p-10 text-center text-muted-foreground">
              {tr("لا يوجد موظفون في هذه الإدارة.", "No employees in this department.")}
            </p>
          ) : (
            <ul className="grid gap-4 md:grid-cols-2 2xl:grid-cols-3">
              {rows.map((r, i) => (
                <li key={r.user_id}>
                  <EmployeeTile
                    row={r}
                    best={i === 0 && r.score !== null}
                    onOpen={() => (canOpen(r.user_id) ? setOpen(r.user_id) : undefined)}
                  />
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      {open && <PersonSheet userId={open} month={month} onClose={() => setOpen(null)} />}
    </>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-2xl bg-white/55 px-3 py-2">
      <p className="text-xs opacity-75">{label}</p>
      <p className="tabular text-lg font-semibold">{value}</p>
    </div>
  );
}

function TeamTotals({ rows, keys }: { rows: TeamRow[]; keys: string[] }) {
  const { tr } = useI18n();
  const items = keys
    .map((k) => {
      const sample = rows.flatMap((r) => r.metrics).find((m) => m.key === k);
      if (!sample) return null;
      const actual = rows.reduce(
        (a, r) => a + (r.metrics.find((m) => m.key === k)?.actual ?? 0),
        0,
      );
      const target = rows.reduce(
        (a, r) => a + (r.metrics.find((m) => m.key === k)?.target ?? 0),
        0,
      );
      return { key: k, label: metricLabel(sample), unit: sample.unit as Unit, actual, target };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null);
  if (items.length === 0)
    return (
      <p className="text-sm text-muted-foreground">{tr("لا توجد أرقام بعد.", "No figures yet.")}</p>
    );
  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      {items.map((x) => {
        const pct = x.target ? Math.round((100 * x.actual) / x.target) : null;
        return (
          <div key={x.key} className="rounded-2xl border bg-background/50 p-4">
            <p className="truncate text-sm text-muted-foreground">{x.label}</p>
            <p className="tabular mt-2 text-xl font-semibold">{fmt(x.actual, x.unit)}</p>
            <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-muted">
              {pct !== null && (
                <div
                  className="h-full rounded-full"
                  style={{ width: `${Math.min(100, pct)}%`, background: BAND_STROKE[band(pct)] }}
                />
              )}
            </div>
            <p className="mt-1.5 text-xs text-muted-foreground">
              {x.target
                ? tr(
                    `الهدف ${fmt(x.target, x.unit)} · ${pct}%`,
                    `Target ${fmt(x.target, x.unit)} · ${pct}%`,
                  )
                : tr("بدون هدف", "No target")}
            </p>
          </div>
        );
      })}
    </div>
  );
}

function ScoresChart({ rows }: { rows: TeamRow[] }) {
  const data = rows.map((r) => ({
    name: r.full_name.split(/\s+/)[0] ?? r.full_name,
    score: r.score ?? 0,
    b: band(r.score),
  }));
  return (
    <div className="h-64" dir="ltr">
      <ResponsiveContainer>
        <BarChart data={data} margin={{ top: 8, right: 5, left: 0, bottom: 0 }}>
          <CartesianGrid vertical={false} stroke="var(--border)" strokeDasharray="4 4" />
          <XAxis dataKey="name" tickLine={false} axisLine={false} fontSize={12} />
          <YAxis
            tickLine={false}
            axisLine={false}
            fontSize={11}
            width={36}
            domain={[0, 150]}
            tickFormatter={(v: number) => `${v}%`}
          />
          <Tooltip formatter={(v: number) => `${v}%`} cursor={{ fill: "var(--muted)" }} />
          <Bar dataKey="score" radius={[10, 10, 0, 0]} maxBarSize={36}>
            {data.map((d) => (
              <Cell
                key={d.name}
                fill={
                  d.b === "low"
                    ? "var(--bad)"
                    : d.b === "watch"
                      ? "var(--warn)"
                      : d.b === "top"
                        ? "var(--lime)"
                        : "var(--primary)"
                }
              />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
