// «المركز المالي» (owner 2026-12-11): what the company owns (أصول الشركة), what it owes (الخصوم), the difference
// (الصافي), each with how it was counted, then charts: total profit, bookings, are we growing, cash forecast and the
// three lines side by side. General manager only (server + `company_position.view`). Refreshes itself every few seconds.
import { useMemo, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Area,
  AreaChart,
  Bar,
  CartesianGrid,
  ComposedChart,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { ArrowDownRight, ArrowUpRight, Landmark, RefreshCw, Scale, Wallet } from "lucide-react";
import { cn } from "@/lib/utils";
import { PageHeader } from "@/components/app/ui";
import { Button } from "@/components/ui/button";
import { formatMoney } from "@/features/operations/model";
import { forecastQuery } from "@/features/receivables/api";
import { companyPositionQuery, type CompanyPosition } from "./api";
import {
  ASSET_LINES,
  LIABILITY_LINES,
  cashForecastCurve,
  cumulativeProfit,
  lineChange,
  periodCompare,
  sum,
  withMovingAverage,
} from "./model";

const C = {
  profit: "#f97316",
  assets: "#14b8a6",
  liab: "#ef4444",
  net: "#6366f1",
  cash: "#0ea5e9",
};
const money = (v: number) => formatMoney(v, "EGP");
const short = (v: number) =>
  Math.abs(v) >= 1e6
    ? `${(v / 1e6).toFixed(1)}M`
    : Math.abs(v) >= 1e3
      ? `${Math.round(v / 1e3)}K`
      : String(Math.round(v));
const dayLabel = (d: string) => d.slice(5).replace("-", "/");

function Box({
  title,
  icon,
  tone,
  children,
  className,
}: {
  title: string;
  icon?: ReactNode;
  tone?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={cn("rounded-2xl border bg-card p-5 shadow-sm", className)}>
      <header className="mb-3 flex items-center gap-2">
        {icon && (
          <span
            className="grid size-8 place-items-center rounded-lg"
            style={{ background: `${tone}22`, color: tone }}
          >
            {icon}
          </span>
        )}
        <h2 className="text-base font-semibold">{title}</h2>
      </header>
      {children}
    </section>
  );
}

function Delta({ pct, delta }: { pct: number | null; delta?: number }) {
  if (pct === null && delta === undefined) return null;
  const up = (pct ?? delta ?? 0) >= 0;
  const Icon = up ? ArrowUpRight : ArrowDownRight;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-0.5 rounded-full px-2 py-0.5 text-xs font-medium tabular-nums",
        up ? "bg-emerald-500/10 text-emerald-600" : "bg-rose-500/10 text-rose-600",
      )}
      dir="ltr"
    >
      <Icon className="size-3" />
      {pct !== null ? `${up ? "+" : ""}${pct}%` : up ? "+" : "−"}
    </span>
  );
}

function Lines({ rows }: { rows: { label: string; value: number }[] }) {
  return (
    <ul className="divide-y text-sm">
      {rows
        .filter((r) => Math.abs(r.value) > 0.004)
        .map((r) => (
          <li key={r.label} className="flex items-center justify-between gap-3 py-1.5">
            <span className="text-muted-foreground">{r.label}</span>
            <b className="tabular-nums">{money(r.value)}</b>
          </li>
        ))}
    </ul>
  );
}

function Note({ children }: { children: ReactNode }) {
  return <p className="mt-3 text-[11px] leading-5 text-muted-foreground">{children}</p>;
}

function ChartBox({
  title,
  big,
  sub,
  badge,
  children,
  foot,
}: {
  title: string;
  big?: string;
  sub?: string;
  badge?: ReactNode;
  children: ReactNode;
  foot?: ReactNode;
}) {
  return (
    <section className="rounded-2xl border bg-card p-5 shadow-sm">
      <h3 className="mb-2 text-base font-semibold">{title}</h3>
      {big && (
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <div className="rounded-xl border bg-background px-3 py-2">
            <div className="text-[11px] text-muted-foreground">{sub}</div>
            <div className="text-lg font-bold tabular-nums">{big}</div>
          </div>
          {badge}
        </div>
      )}
      <div dir="ltr" className="h-56 w-full">
        {children}
      </div>
      {foot && <div className="mt-3 text-xs text-muted-foreground">{foot}</div>}
    </section>
  );
}

const tip = (fmt: (v: number) => string) => ({
  contentStyle: { direction: "rtl" as const, borderRadius: 12, fontSize: 12 },
  formatter: (v: unknown) => fmt(Number(v)),
});

export function CompanyPositionPage() {
  const [days, setDays] = useState(90);
  const [cmp, setCmp] = useState(7);
  const q = useQuery(companyPositionQuery(days));
  const fq = useQuery({ ...forecastQuery(84), refetchInterval: 60_000 });
  const d: CompanyPosition | undefined = q.data;

  const view = useMemo(() => {
    if (!d) return null;
    const assets = sum(d.now.assets);
    const liab = sum(d.now.liabilities);
    return {
      assets,
      liab,
      net: Math.round((assets - liab) * 100) / 100,
      cum: cumulativeProfit(d.profit),
      avg: withMovingAverage(d.profit),
      cmp: periodCompare(d.profit, cmp),
      a: lineChange(d.series, "assets"),
      l: lineChange(d.series, "liabilities"),
      n: lineChange(d.series, "net"),
    };
  }, [d, cmp]);
  const fc = useMemo(() => (fq.data ? cashForecastCurve(fq.data) : null), [fq.data]);

  const stamp = d
    ? new Date(d.generated_at).toLocaleTimeString("ar-EG", {
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
      })
    : "";

  return (
    <div className="space-y-6">
      <PageHeader
        title="المركز المالي"
        description="أصول الشركة وخصومها والصافي — بتتحسب من الدفاتر والحجوزات وبتتحدث لوحدها."
        actions={
          <>
            {[30, 90, 180].map((n) => (
              <Button
                key={n}
                size="sm"
                variant={days === n ? "default" : "outline"}
                onClick={() => setDays(n)}
              >
                {n} يوم
              </Button>
            ))}
            <Button size="sm" variant="outline" onClick={() => void q.refetch()}>
              <RefreshCw className={cn("size-4", q.isFetching && "animate-spin")} />
              {stamp ? `آخر تحديث ${stamp}` : "تحديث"}
            </Button>
          </>
        }
      />
      {q.isError && (
        <p className="rounded-xl border border-destructive/40 p-3 text-sm text-destructive">
          {(q.error as Error).message}
        </p>
      )}
      {!d || !view ? (
        <p className="text-sm text-muted-foreground">بيتحمل…</p>
      ) : (
        <>
          {d.other_currencies.length > 0 && (
            <p className="rounded-xl border p-3 text-sm">
              فيه حجوزات بعملات تانية ({d.other_currencies.join("، ")}) — الصفحة بتحسب الجنيه المصري
              بس.
            </p>
          )}
          <div className="grid gap-4 lg:grid-cols-3">
            <Box title="أصول الشركة" icon={<Landmark className="size-4" />} tone={C.assets}>
              <div className="mb-3 text-2xl font-bold tabular-nums">{money(view.assets)}</div>
              <Lines
                rows={ASSET_LINES.map((x) => ({ label: x.label, value: d.now.assets[x.key] }))}
              />
              <p className="mt-2 text-xs text-muted-foreground">
                من اللي عند الموردين: تأمين {money(d.insurance)} ورصيد{" "}
                {money(Math.max(d.now.assets.suppliers_held - d.insurance, 0))}.
              </p>
              <Note>
                إزاي اتحسب: أرصدة كل الخزن والبنوك من الدفاتر (من غير التحويلات اللي لسه الحسابات ما
                أكدتهاش) + اللي العملاء عليهم على الحجوزات (سعر البيع − المدفوع) + رصيدهم الافتتاحي
                وإضافاتهم + كل التأمين والرصيد اللي دفعناه للموردين ولسه ما اتخصمش من حجز + العهد
                والسلف عند الموظفين.
              </Note>
            </Box>
            <Box title="الخصوم" icon={<Wallet className="size-4" />} tone={C.liab}>
              <div className="mb-3 text-2xl font-bold tabular-nums">{money(view.liab)}</div>
              <Lines
                rows={LIABILITY_LINES.map((x) => ({
                  label: x.label,
                  value: d.now.liabilities[x.key],
                }))}
              />
              <p className="mt-2 rounded-lg bg-amber-500/10 p-2 text-xs text-amber-700 dark:text-amber-400">
                ملحوظة: حجوزات جاية لسه ما بدأتش تنفيذ، علينا للموردين فيها{" "}
                {money(d.now.future_supplier_cost)} — مش داخلة في الخصوم، وهتتضاف أول ما الحجز يبدأ
                تنفيذ.
              </p>
              <Note>
                إزاي اتحسب: رصيد العملاء اللي حاطينه عندنا + اللي علينا للمورد على الحجز أول ما يبدأ
                تنفيذ (تشيك إن أو «بدأ التنفيذ») بعد اللي دفعناه ومن غير الحجوزات الجاية + رصيد
                المورد الافتتاحي وإضافاته + المرتبات والضرائب المستحقة حسب الدفاتر + العهد اللي
                علينا للموظفين.
                {d.now.missing_cost_bookings > 0 &&
                  ` (${d.now.missing_cost_bookings} حجز تكلفته لسه ما اتسجلتش فمش محسوب.)`}
              </Note>
            </Box>
            <Box title="الصافي" icon={<Scale className="size-4" />} tone={C.net}>
              <div
                className={cn(
                  "mb-3 text-2xl font-bold tabular-nums",
                  view.net < 0 && "text-rose-600",
                )}
              >
                {money(view.net)}
              </div>
              <Lines
                rows={[
                  { label: "أصول الشركة", value: view.assets },
                  { label: "الخصوم", value: -view.liab },
                ]}
              />
              <Note>
                إزاي اتحسب: الصافي = أصول الشركة − الخصوم. أرقام الأيام اللي فاتت متحسوبة بأثر رجعي
                من التواريخ المسجلة (مدفوعات، تخصيصات، تشيك إن، قيود الدفاتر) بأسعار الحجوزات
                الحالية.
              </Note>
            </Box>
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <ChartBox
              title="إجمالي الأرباح"
              sub="إجمالي الأرباح"
              big={money(view.cum.at(-1)?.cumProfit ?? 0)}
              foot={`ربح الحجوزات اللي بدأ تنفيذها (يوم بداية الخدمة) + الإضافات، من ${view.cum.at(-1)?.cumBookings ?? 0} حجز.`}
            >
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={view.cum}>
                  <defs>
                    <linearGradient id="gp" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor={C.profit} stopOpacity={0.35} />
                      <stop offset="100%" stopColor={C.profit} stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} />
                  <XAxis dataKey="day" tickFormatter={dayLabel} fontSize={11} />
                  <YAxis tickFormatter={short} fontSize={11} width={44} />
                  <Tooltip {...tip(money)} labelFormatter={(l) => String(l)} />
                  <Area
                    type="monotone"
                    dataKey="cumProfit"
                    name="إجمالي الأرباح"
                    stroke={C.profit}
                    fill="url(#gp)"
                    strokeWidth={2}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </ChartBox>

            <ChartBox
              title="الحجوزات"
              sub="حجوزات بدأ تنفيذها"
              big={String(view.cum.at(-1)?.cumBookings ?? 0)}
              foot="الأعمدة = حجوزات بدأ تنفيذها كل يوم، والخط = الإجمالي."
            >
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={view.cum}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} />
                  <XAxis dataKey="day" tickFormatter={dayLabel} fontSize={11} />
                  <YAxis fontSize={11} width={30} allowDecimals={false} />
                  <Tooltip contentStyle={{ direction: "rtl", borderRadius: 12, fontSize: 12 }} />
                  <Bar
                    dataKey="bookings"
                    name="في اليوم"
                    fill={C.profit}
                    opacity={0.35}
                    radius={[4, 4, 0, 0]}
                  />
                  <Line
                    type="monotone"
                    dataKey="cumBookings"
                    name="الإجمالي"
                    stroke={C.profit}
                    strokeWidth={2}
                    dot={false}
                  />
                </ComposedChart>
              </ResponsiveContainer>
            </ChartBox>

            <ChartBox
              title="إحنا بنعلى ولا لأ؟"
              sub={`ربح آخر ${cmp} يوم`}
              big={money(view.cmp.last)}
              badge={
                <>
                  {view.cmp.hasPrev ? (
                    <Delta pct={view.cmp.pct} delta={view.cmp.last - view.cmp.prev} />
                  ) : (
                    <span className="text-xs text-muted-foreground">
                      مفيش فترة قبلها للمقارنة لسه
                    </span>
                  )}
                  {[7, 30].map((n) => (
                    <Button
                      key={n}
                      size="sm"
                      variant={cmp === n ? "default" : "outline"}
                      onClick={() => setCmp(n)}
                    >
                      {n} يوم
                    </Button>
                  ))}
                </>
              }
              foot={`الفترة اللي قبلها: ${money(view.cmp.prev)}. الأعمدة ربح كل يوم، والخط متوسط 7 أيام.`}
            >
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={view.avg}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} />
                  <XAxis dataKey="day" tickFormatter={dayLabel} fontSize={11} />
                  <YAxis tickFormatter={short} fontSize={11} width={44} />
                  <Tooltip {...tip(money)} />
                  <Bar
                    dataKey="profit"
                    name="ربح اليوم"
                    fill={C.profit}
                    opacity={0.35}
                    radius={[4, 4, 0, 0]}
                  />
                  <Line
                    type="monotone"
                    dataKey="avg"
                    name="متوسط 7 أيام"
                    stroke={C.profit}
                    strokeWidth={2}
                    dot={false}
                  />
                </ComposedChart>
              </ResponsiveContainer>
            </ChartBox>

            <ChartBox
              title="توقع الكاش"
              sub="الكاش المتوقع آخر الفترة"
              big={fc ? money(fc.end) : "—"}
              foot={
                fc
                  ? `من كاش النهارده ${money(fc.opening)} + تحصيل متوقع ${money(fc.totalIn)} − دفع للموردين ${money(fc.totalOut)}. على الحجوزات الموجودة بس — مش شامل الديون ولا المصروفات.${fc.lowest.balance < fc.opening ? ` أقل رصيد متوقع ${money(fc.lowest.balance)} يوم ${fc.lowest.day}.` : ""}`
                  : "بيتحمل…"
              }
            >
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={fc?.curve ?? []}>
                  <defs>
                    <linearGradient id="gc" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor={C.cash} stopOpacity={0.35} />
                      <stop offset="100%" stopColor={C.cash} stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} />
                  <XAxis dataKey="day" tickFormatter={dayLabel} fontSize={11} />
                  <YAxis tickFormatter={short} fontSize={11} width={44} />
                  <Tooltip {...tip(money)} />
                  <Area
                    type="stepAfter"
                    dataKey="balance"
                    name="الكاش المتوقع"
                    stroke={C.cash}
                    fill="url(#gc)"
                    strokeWidth={2}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </ChartBox>
          </div>

          <section className="rounded-2xl border bg-card p-5 shadow-sm">
            <h3 className="mb-1 text-base font-semibold">الأصول والخصوم والصافي</h3>
            <p className="mb-4 text-xs text-muted-foreground">
              كل واحد بخط لوحده خلال آخر {d.series.length} يوم، والنسبة جنبه هي التغيير من أول
              الفترة.
            </p>
            <div className="grid gap-4 md:grid-cols-3">
              {(
                [
                  ["أصول الشركة", "assets", C.assets, view.a],
                  ["الخصوم", "liabilities", C.liab, view.l],
                  ["الصافي", "net", C.net, view.n],
                ] as const
              ).map(([label, key, color, ch]) => (
                <div key={key} className="rounded-xl border p-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-medium">{label}</span>
                    <Delta pct={ch.pct} delta={ch.delta} />
                  </div>
                  <div className="text-lg font-bold tabular-nums">{money(ch.last)}</div>
                  <div className="text-[11px] text-muted-foreground tabular-nums">
                    {ch.delta >= 0 ? "+" : "−"}
                    {money(Math.abs(ch.delta))} عن أول الفترة
                  </div>
                  <div dir="ltr" className="mt-2 h-28">
                    <ResponsiveContainer width="100%" height="100%">
                      <LineChart data={d.series}>
                        <XAxis dataKey="day" hide />
                        <YAxis hide domain={["auto", "auto"]} />
                        <Tooltip {...tip(money)} />
                        <Line
                          type="monotone"
                          dataKey={key}
                          name={label}
                          stroke={color}
                          strokeWidth={2}
                          dot={false}
                        />
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              ))}
            </div>
          </section>
        </>
      )}
    </div>
  );
}
