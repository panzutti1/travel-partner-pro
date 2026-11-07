// The general manager's view of the whole company for one month.
import { useState, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowLeftRight,
  ArrowUpRight,
  BadgeCheck,
  BedDouble,
  Briefcase,
  CalendarCheck,
  ChevronLeft,
  CircleDollarSign,
  HandCoins,
  Landmark,
  ShieldAlert,
  Wallet,
} from "lucide-react";
import { Area, AreaChart, Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from "recharts";
import { cn } from "@/lib/utils";
import { useI18n } from "@/lib/i18n";
import { ErrorBox, Loading } from "@/components/app/ui";
import { PersonAvatar } from "@/components/app/PersonAvatar";
import { companyQuery, teamQuery, type TrendPoint } from "./api";
import {
  Card,
  Delta,
  DemoSwitch,
  Leaderboard,
  MonthPicker,
  PersonPicker,
  PersonSheet,
  SalesCollectedChart,
  ScoreRing,
} from "./components";
import {
  DEPT_ORDER,
  band,
  BAND_TONE,
  change,
  compact,
  deptLabel,
  fmt,
  monthLabel,
  monthStart,
  stageText,
  type Dept,
} from "./model";

export function CompanyDashboard({ name, inHome = false }: { name: string; inHome?: boolean }) {
  const { tr } = useI18n();
  const max = monthStart();
  const [month, setMonth] = useState(max);
  const [demo, setDemo] = useState(true);
  const [open, setOpen] = useState<string | null>(null);
  const q = useQuery(companyQuery(month, demo));
  const team = useQuery(teamQuery(null, month, demo));
  const first = name.split(/\s+/)[0] ?? name;
  const crumb = "size-4 ltr:rotate-180";

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          {inHome ? (
            <h2 className="font-display text-xl font-semibold leading-tight">
              {tr("أرقام الشركة", "Company figures")}
            </h2>
          ) : (
            <h1 className="text-[1.75rem] font-semibold leading-tight">
              {tr(`أهلاً ${first}`, `Welcome back, ${first}`)}
            </h1>
          )}
          <p className="text-sm text-muted-foreground">
            {tr(
              `أرقام الشركة كلها لشهر ${monthLabel(month)}، بالجنيه المصري.`,
              `Every company figure for ${monthLabel(month)}, in EGP.`,
            )}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <DemoSwitch on={demo} onChange={setDemo} />
          <MonthPicker month={month} onChange={setMonth} max={max} />
        </div>
      </div>

      {q.error ? (
        <ErrorBox error={q.error} />
      ) : !q.data ? (
        <Loading label={tr("جارٍ تحميل أرقام الشركة", "Loading company figures")} />
      ) : (
        <>
          {/* row 1: lime hero + three money tiles */}
          <div className="grid gap-5 xl:grid-cols-12">
            <Hero
              sales={q.data.kpis.sales}
              prev={q.data.kpis.sales_prev}
              profit={q.data.kpis.profit}
              bookings={q.data.kpis.bookings}
              className="xl:col-span-4"
            />
            <section className="vx-card p-5 xl:col-span-8">
              <header className="mb-4 flex items-center justify-between gap-2">
                <h2 className="text-[0.95rem] font-semibold">
                  {tr("ملخص الشهر", "This month at a glance")}
                </h2>
                <span className="text-xs text-muted-foreground">{monthLabel(month)}</span>
              </header>
              <div className="grid gap-3 sm:grid-cols-3">
                <MiniStat
                  icon={<CircleDollarSign />}
                  label={tr("الربح", "Profit")}
                  value={fmt(q.data.kpis.profit, "money")}
                  trend={q.data.trend}
                  field="profit"
                >
                  <Delta cur={q.data.kpis.profit} prev={q.data.kpis.profit_prev} />
                </MiniStat>
                <MiniStat
                  icon={<Wallet />}
                  label={tr("المحصَّل من العملاء", "Collected from customers")}
                  value={fmt(q.data.kpis.collected, "money")}
                  trend={q.data.trend}
                  field="collected"
                >
                  <Delta cur={q.data.kpis.collected} prev={q.data.kpis.collected_prev} />
                </MiniStat>
                <MiniStat
                  icon={<BedDouble />}
                  label={tr("عدد الحجوزات", "Bookings")}
                  value={fmt(q.data.kpis.bookings, "count")}
                  trend={q.data.trend}
                  field="bookings"
                >
                  <Delta cur={q.data.kpis.bookings} prev={q.data.kpis.bookings_prev} />
                </MiniStat>
              </div>
              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                <Balance
                  icon={<Landmark />}
                  label={tr("لنا عند العملاء", "Owed to us by customers")}
                  value={q.data.kpis.receivable}
                  tone="good"
                />
                <Balance
                  icon={<HandCoins />}
                  label={tr("علينا للموردين", "We owe suppliers")}
                  value={q.data.kpis.payable}
                  tone="bad"
                />
              </div>
            </section>
          </div>

          {/* row 2: cash flow + decisions */}
          <div className="grid gap-5 xl:grid-cols-12">
            <Card
              title={
                <span className="flex flex-col gap-0.5">
                  {tr("المبيعات والتحصيل", "Sales & collections")}
                  <span className="text-2xl font-semibold tabular">
                    {fmt(
                      q.data.trend.slice(-6).reduce((a, x) => a + x.sales, 0),
                      "money",
                    )}
                  </span>
                  <span className="text-xs font-normal text-muted-foreground">
                    {tr("إجمالي مبيعات آخر 6 شهور", "Total sales, last 6 months")}
                  </span>
                </span>
              }
              className="xl:col-span-8"
              action={
                <span className="flex items-center gap-3 self-start text-xs text-muted-foreground">
                  <Legend color="var(--primary)" label={tr("المبيعات", "Sales")} />
                  <Legend color="var(--lime)" label={tr("المحصَّل", "Collected")} />
                </span>
              }
            >
              <SalesCollectedChart data={q.data.trend.slice(-6)} />
            </Card>
            <Card title={tr("قرارات وأشياء تنتظر", "Waiting on you")} className="xl:col-span-4">
              <ul className="space-y-1">
                <Pending
                  icon={<ArrowLeftRight className="size-4" />}
                  label={tr("طلبات تحويل تنتظر موافقتك", "Transfer requests to approve")}
                  value={q.data.pending.requests_approval}
                  hint={
                    q.data.pending.requests_approval
                      ? fmt(q.data.pending.requests_approval_amount, "money")
                      : undefined
                  }
                  to="/transfer-requests"
                  urgent
                />
                <Pending
                  icon={<HandCoins className="size-4" />}
                  label={tr("موافق عليها وتنتظر الحسابات", "Approved, waiting for finance")}
                  value={q.data.pending.requests_payment}
                  to="/transfer-requests"
                />
                <Pending
                  icon={<BadgeCheck className="size-4" />}
                  label={tr("تحويلات عملاء تنتظر التأكيد", "Customer transfers to verify")}
                  value={q.data.pending.transfers}
                  to="/transfer-checks"
                />
                <Pending
                  icon={<ShieldAlert className="size-4" />}
                  label={tr("حجوزات تجاوزت الحد الائتماني", "Bookings over credit limit")}
                  value={q.data.pending.credit_holds}
                  to="/customer-accounts"
                  urgent
                />
                <Pending
                  icon={<CalendarCheck className="size-4" />}
                  label={tr("وصول/تنفيذ اليوم", "Arrivals / services today")}
                  value={q.data.pending.arrivals_today}
                  to="/hotel-bookings"
                />
              </ul>
            </Card>
          </div>

          {/* row 3: people */}
          <div className="grid gap-5 xl:grid-cols-12">
            <Card
              title={tr("أداء الإدارات", "Departments")}
              className="xl:col-span-8"
              action={
                <Link
                  to="/kpis"
                  className="inline-flex items-center gap-1 text-sm font-medium text-primary hover:underline"
                >
                  {tr("كل الموظفين", "All employees")} <ChevronLeft className={crumb} />
                </Link>
              }
            >
              <div className="grid gap-3 sm:grid-cols-2">
                {q.data.departments
                  .slice()
                  .sort(
                    (a, b) =>
                      DEPT_ORDER.indexOf(a.dept as Dept) - DEPT_ORDER.indexOf(b.dept as Dept),
                  )
                  .map((d) => {
                    const people = (team.data ?? []).filter((r) => r.dept === d.dept);
                    return (
                      <Link
                        key={d.dept}
                        to="/kpis"
                        search={{ dept: d.dept as Dept }}
                        className="flex items-center gap-3 rounded-2xl border bg-background/40 p-3 transition-colors hover:border-primary/40 hover:bg-card"
                      >
                        <ScoreRing score={d.score} size={54} />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate font-semibold">{deptLabel(d.dept)}</span>
                          <span className={cn("block text-xs", BAND_TONE[band(d.score)])}>
                            {tr(
                              `${d.people} ${d.people > 2 ? "موظفين" : "موظف"}`,
                              `${d.people} ${d.people === 1 ? "employee" : "employees"}`,
                            )}
                          </span>
                        </span>
                        <span className="flex -space-x-2 rtl:space-x-reverse">
                          {people.slice(0, 4).map((p) => (
                            <PersonAvatar
                              key={p.user_id}
                              name={p.full_name}
                              path={p.avatar_path}
                              size={30}
                              className="ring-2 ring-card"
                            />
                          ))}
                        </span>
                      </Link>
                    );
                  })}
              </div>
            </Card>
            <Card
              title={tr("الأعلى أداءً هذا الشهر", "Top performers this month")}
              className="xl:col-span-4"
            >
              {team.data ? (
                <div className="space-y-3">
                  <PersonPicker rows={team.data} onPick={setOpen} />
                  <Leaderboard rows={team.data} onOpen={setOpen} />
                </div>
              ) : (
                <Loading label={tr("جارٍ التحميل", "Loading")} />
              )}
            </Card>
          </div>

          {/* row 4: mix */}
          <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-4">
            <Card title={tr("الحجوزات حسب المرحلة", "Bookings by stage")}>
              <Stages stages={q.data.stages ?? {}} kinds={q.data.kinds ?? {}} />
            </Card>
            <Card title={tr("أكبر العملاء", "Top customers")}>
              <RankList
                rows={q.data.top_customers.map((c) => ({
                  name: c.name,
                  value: c.sales,
                  sub: tr(`${c.bookings} حجز`, `${c.bookings} bookings`),
                }))}
              />
            </Card>
            <Card title={tr("أكثر الفنادق والخدمات مبيعًا", "Best-selling hotels & services")}>
              <RankList
                rows={q.data.top_products.map((c) => ({
                  name: c.name,
                  value: c.sales,
                  sub: tr(
                    `${c.kind === "service" ? "خدمة" : "فندق"} · ${c.bookings} حجز`,
                    `${c.kind === "service" ? "Service" : "Hotel"} · ${c.bookings} bookings`,
                  ),
                  icon:
                    c.kind === "service" ? (
                      <Briefcase className="size-3.5" />
                    ) : (
                      <BedDouble className="size-3.5" />
                    ),
                }))}
              />
            </Card>
            <Card title={tr("الخزائن والحسابات", "Cash & bank")}>
              <ul className="divide-y text-sm">
                {q.data.cash.map((a) => (
                  <li key={a.id} className="flex items-center justify-between gap-2 py-2.5">
                    <span className="flex min-w-0 items-center gap-2">
                      <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-xl bg-muted text-primary">
                        {a.kind === "cashbox" ? (
                          <Wallet className="size-4" />
                        ) : (
                          <Landmark className="size-4" />
                        )}
                      </span>
                      <span className="min-w-0 truncate">
                        {a.name}
                        {a.is_demo && (
                          <span className="ms-1 text-xs text-muted-foreground">
                            ({tr("تجريبي", "demo")})
                          </span>
                        )}
                      </span>
                    </span>
                    <span className="tabular font-semibold">
                      {compact(a.balance)}{" "}
                      <span className="text-xs text-muted-foreground">{a.currency}</span>
                    </span>
                  </li>
                ))}
                {q.data.cash.length === 0 && (
                  <li className="py-2 text-muted-foreground">
                    {tr("لا توجد حسابات", "No accounts")}
                  </li>
                )}
              </ul>
            </Card>
          </div>
        </>
      )}
      {open && <PersonSheet userId={open} month={month} onClose={() => setOpen(null)} />}
    </div>
  );
}

/** The bright card: this month's sales on lime, like a wallet balance. */
function Hero({
  sales,
  prev,
  profit,
  bookings,
  className,
}: {
  sales: number;
  prev: number;
  profit: number;
  bookings: number;
  className?: string;
}) {
  const { tr } = useI18n();
  const margin = sales ? Math.round((profit / sales) * 100) : 0;
  const d = change(sales, prev);
  return (
    <section
      className={cn(
        "relative flex flex-col overflow-hidden rounded-[1.6rem] bg-gradient-to-br from-[oklch(0.88_0.11_82)] via-[oklch(0.82_0.13_72)] to-[oklch(0.7_0.14_58)] p-6 text-lime-foreground shadow-[0_20px_40px_-24px_oklch(0.6_0.14_65)]",
        className,
      )}
    >
      <span
        className="pointer-events-none absolute -end-16 -top-20 size-64 rounded-full bg-white/25"
        aria-hidden
      />
      <span
        className="pointer-events-none absolute -bottom-24 end-10 size-56 rounded-full bg-white/15"
        aria-hidden
      />
      <div className="relative flex items-center justify-between">
        <p className="text-sm font-medium opacity-80">{tr("مبيعات الشهر", "Sales this month")}</p>
        <span className="rounded-full bg-white/60 px-2.5 py-1 text-xs font-semibold">EGP</span>
      </div>
      <p
        className="tabular relative mt-3 text-[2.6rem] font-bold leading-none tracking-tight"
        dir="ltr"
      >
        {new Intl.NumberFormat("en-EG", { maximumFractionDigits: 0 }).format(sales)}
      </p>
      <div className="relative mt-3 flex flex-wrap items-center gap-2 text-sm">
        <span
          className="rounded-full bg-primary px-2.5 py-1 text-xs font-semibold text-primary-foreground"
          dir="ltr"
        >
          {d === null
            ? tr("أول شهر بمبيعات", "First month with sales")
            : `${d >= 0 ? "+" : ""}${d}%`}
        </span>
        <span className="opacity-80">
          {tr(
            `هامش الربح ${margin}% · ${bookings} حجز`,
            `${margin}% margin · ${bookings} bookings`,
          )}
        </span>
      </div>
      <div className="relative mt-auto flex gap-2 pt-6">
        <Link
          to="/hotel-bookings"
          className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-full bg-white/85 px-4 py-2.5 text-sm font-semibold transition-colors hover:bg-white"
        >
          <BedDouble className="size-4" /> {tr("الحجوزات", "Bookings")}
        </Link>
        <Link
          to="/transfer-requests"
          className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-full bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary/90"
        >
          {tr("التحويلات", "Transfers")} <ArrowUpRight className="size-4 rtl:-scale-x-100" />
        </Link>
      </div>
    </section>
  );
}

function MiniStat({
  icon,
  label,
  value,
  trend,
  field,
  children,
}: {
  icon: ReactNode;
  label: string;
  value: string;
  trend: TrendPoint[];
  field: "profit" | "collected" | "bookings";
  children?: ReactNode;
}) {
  const data = trend.slice(-6);
  const id = `spark-${field}`;
  return (
    <div className="rounded-2xl border bg-background/50 p-4">
      <div className="flex items-center gap-2 text-sm text-muted-foreground">
        <span className="inline-flex size-8 items-center justify-center rounded-xl bg-lime/40 text-primary [&>svg]:size-4">
          {icon}
        </span>
        <span className="truncate">{label}</span>
      </div>
      <p className="tabular mt-3 text-xl font-semibold">{value}</p>
      <div className="mt-1">{children}</div>
      <div className="mt-2 h-10" dir="ltr" aria-hidden>
        <ResponsiveContainer>
          <AreaChart data={data} margin={{ top: 2, right: 0, left: 0, bottom: 0 }}>
            <defs>
              <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="var(--primary)" stopOpacity={0.25} />
                <stop offset="100%" stopColor="var(--primary)" stopOpacity={0} />
              </linearGradient>
            </defs>
            <Area
              type="monotone"
              dataKey={field}
              stroke="var(--primary)"
              strokeWidth={2}
              fill={`url(#${id})`}
            />
          </AreaChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}

function Balance({
  icon,
  label,
  value,
  tone,
}: {
  icon: ReactNode;
  label: string;
  value: number;
  tone: "good" | "bad";
}) {
  return (
    <div className="flex items-center gap-3 rounded-2xl border bg-background/50 p-3">
      <span
        className={cn(
          "inline-flex size-9 items-center justify-center rounded-xl [&>svg]:size-4",
          tone === "good" ? "bg-good/10 text-good" : "bg-bad/10 text-bad",
        )}
      >
        {icon}
      </span>
      <span className="min-w-0 flex-1 text-sm text-muted-foreground">{label}</span>
      <span className="tabular font-semibold">{fmt(value, "money")}</span>
    </div>
  );
}

function Pending({
  icon,
  label,
  value,
  hint,
  to,
  urgent,
}: {
  icon: ReactNode;
  label: string;
  value: number;
  hint?: string | undefined;
  to: string;
  urgent?: boolean;
}) {
  return (
    <li>
      <Link to={to} className="flex items-center gap-3 rounded-xl px-2 py-2.5 hover:bg-muted/60">
        <span
          className={cn(
            "inline-flex size-9 items-center justify-center rounded-xl",
            value && urgent ? "bg-bad/10 text-bad" : "bg-lime/40 text-primary",
          )}
        >
          {icon}
        </span>
        <span className="min-w-0 flex-1 text-sm">
          {label}
          {hint && <span className="block text-xs text-muted-foreground">{hint}</span>}
        </span>
        <span
          className={cn(
            "tabular min-w-8 rounded-full px-2 py-0.5 text-center text-sm font-semibold",
            value === 0 ? "text-muted-foreground" : urgent ? "bg-bad/10 text-bad" : "bg-muted",
          )}
        >
          {value}
        </span>
      </Link>
    </li>
  );
}

function Legend({ color, label }: { color: string; label: string }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className="size-2.5 rounded-full" style={{ background: color }} /> {label}
    </span>
  );
}

const STAGE_COLORS: Record<string, string> = {
  awaiting: "var(--warn)",
  hotel_confirmation: "oklch(0.7 0.1 160)",
  confirmed: "var(--primary)",
  checked_in: "var(--lime)",
  cancelled: "oklch(0.8 0.01 120)",
};
const STAGES = ["awaiting", "hotel_confirmation", "confirmed", "checked_in", "cancelled"];

function Stages({
  stages,
  kinds,
}: {
  stages: Record<string, number>;
  kinds: Record<string, number>;
}) {
  const { tr } = useI18n();
  const total = STAGES.reduce((a, k) => a + (stages[k] ?? 0), 0);
  const hotel = kinds["hotel"] ?? 0;
  const service = kinds["service"] ?? 0;
  const data = STAGES.map((k) => ({ k, v: stages[k] ?? 0 })).filter((x) => x.v > 0);
  return (
    <div className="space-y-4">
      <div className="relative mx-auto h-36 w-36" dir="ltr">
        <ResponsiveContainer>
          <PieChart>
            <Pie
              data={data}
              dataKey="v"
              nameKey="k"
              innerRadius={48}
              outerRadius={66}
              paddingAngle={2}
              stroke="none"
            >
              {data.map((x) => (
                <Cell key={x.k} fill={STAGE_COLORS[x.k]} />
              ))}
            </Pie>
            <Tooltip formatter={(v: number, k: string) => [v, stageText(k)]} />
          </PieChart>
        </ResponsiveContainer>
        <span className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
          <span className="tabular text-2xl font-semibold">{total}</span>
          <span className="text-xs text-muted-foreground">{tr("حجز", "bookings")}</span>
        </span>
      </div>
      <ul className="space-y-1.5 text-sm">
        {STAGES.map((k) => (
          <li key={k} className="flex items-center justify-between">
            <span className="inline-flex items-center gap-2">
              <span className="size-2.5 rounded-full" style={{ background: STAGE_COLORS[k] }} />
              {stageText(k)}
            </span>
            <span className="tabular font-medium">{stages[k] ?? 0}</span>
          </li>
        ))}
      </ul>
      {hotel + service > 0 && (
        <p className="border-t pt-3 text-xs text-muted-foreground">
          {tr(
            `مبيعات الشهر: فنادق ${Math.round((hotel / (hotel + service)) * 100)}% · خدمات ${Math.round((service / (hotel + service)) * 100)}%`,
            `This month: hotels ${Math.round((hotel / (hotel + service)) * 100)}% · services ${Math.round((service / (hotel + service)) * 100)}%`,
          )}
        </p>
      )}
    </div>
  );
}

function RankList({
  rows,
}: {
  rows: { name: string; value: number; sub: string; icon?: ReactNode }[];
}) {
  const { tr } = useI18n();
  const top = Math.max(1, ...rows.map((r) => r.value));
  if (rows.length === 0)
    return (
      <p className="text-sm text-muted-foreground">
        {tr("لا توجد مبيعات هذا الشهر.", "No sales this month.")}
      </p>
    );
  return (
    <ul className="space-y-3">
      {rows.map((r, i) => (
        <li key={r.name} className="space-y-1">
          <div className="flex items-baseline justify-between gap-2 text-sm">
            <span className="min-w-0 truncate font-medium">{r.name}</span>
            <span className="tabular font-semibold">{compact(r.value)}</span>
          </div>
          <div className="flex items-center gap-2">
            <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted">
              <div
                className={cn("h-full rounded-full", i === 0 ? "bg-primary" : "bg-lime")}
                style={{ width: `${(r.value / top) * 100}%` }}
              />
            </div>
            <span className="inline-flex shrink-0 items-center gap-1 text-xs text-muted-foreground">
              {r.icon}
              {r.sub}
            </span>
          </div>
        </li>
      ))}
    </ul>
  );
}
