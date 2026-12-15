// «قائمة الدخل» inside «المركز المالي» (owner 2026-12-15, «Valley X – Income Statement Financial Storytelling
// Dashboard» + reference images; second pass the same day: the owner's design sheets → the shared Valley X finance
// kit in `@/components/finance`). The figures are the «قائمة الدخل» page's own (`/income-statement`, unchanged):
// `ledger_accounts_list` + `ledger_monthly(from, to, currency)` → `incomeStatement()`. The previous period is the
// same call on the comparable dates (`comparableRange`); words, alerts and suggestions come from `income.ts`.
// Nothing is written anywhere — read only.
import { useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import {
  BadgeDollarSign,
  BarChart3,
  CalendarDays,
  ChartColumnIncreasing,
  ChevronDown,
  CircleDollarSign,
  Coins,
  ExternalLink,
  FileSpreadsheet,
  Goal,
  Layers,
  PieChart as PieIcon,
  Printer,
  RefreshCw,
  TrendingUp,
  Wallet,
} from "lucide-react";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { cn } from "@/lib/utils";
import { todayCairo } from "@/features/finance/model";
import { accountsQuery, monthlyQuery } from "@/features/ledger/api";
import {
  incomeStatement,
  monthLabel,
  ALL_CUR,
  REPORT_CURRENCIES,
  type IncomeStatement,
  type PlLine,
} from "@/features/ledger/model";
import { download } from "@/features/crm/excel";
import {
  AlertList,
  BankIllustration,
  ChangeBadge,
  CoinStacksIllustration,
  ComparisonBars,
  DonutChart,
  IndicatorList,
  InsightsPanel,
  KpiStatCard,
  MoneyBagIllustration,
  RecommendationsPanel,
  SectionCard,
  SegmentedPills,
  SummaryCard,
  TrendArrowIllustration,
  TrendChart,
  WalletIllustration,
  CARD_SHADOW,
  VX,
  compact,
  chipClass,
  chipStyle,
  type IndicatorRow as IndicatorRowData,
  type Tone,
} from "@/components/finance";
import {
  alerts as alertsOf,
  change,
  comparableRange,
  indicators as indicatorsOf,
  insights as insightsOf,
  presetOf,
  presetRange,
  ratio,
  recommendations as recommendationsOf,
  slices,
  summary,
  toneOf,
  totalsOf,
  trend,
  PRESETS,
  type IncomePreset,
  type Indicator,
  type Insight,
  type Slice,
  type Totals,
} from "./income";

const nf = new Intl.NumberFormat("en-EG", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const SECTION = { revenue: "الإيرادات", cost: "تكلفة المبيعات", expense: "المصروفات" } as const;
type SectionKey = keyof typeof SECTION;
const dmy = (d: string) => d.split("-").reverse().join("/");

/** what opens the side drawer */
type Drill = { title: string; sections: SectionKey[]; ids?: string[] };

/** an indicator as a row of «أهم المؤشرات»: green / red by direction when there is a previous period,
 *  otherwise margins green (profit) / red (loss) and ratios neutral blue */
function indicatorRow(x: Indicator): IndicatorRowData | null {
  if (x.growth && x.now === null) return null;
  const v = x.now;
  const txt = v === null ? "—" : `${x.growth && v > 0 ? "+" : ""}${v}%`;
  let tone: Tone = "blue";
  if (x.growth && v !== null && v !== 0) tone = v > 0 === x.upIsGood ? "green" : "red";
  else if (!x.growth && v !== null && x.prev !== null && v !== x.prev)
    tone = v > x.prev === x.upIsGood ? "green" : "red";
  else if (!x.growth && x.upIsGood && v !== null) tone = v >= 0 ? "green" : "red";
  else if (v === null) tone = "grey";
  return {
    key: x.key,
    label: x.label,
    value: txt,
    tone,
    how: x.how,
    ...(!x.growth && x.prev !== null ? { note: `السابقة: ${x.prev}%` } : {}),
  };
}

const INSIGHT_ICON: Record<Insight["icon"], React.ReactNode> = {
  profit: <Goal className="size-7" />,
  expense: <Layers className="size-7" />,
  growth: <ChartColumnIncreasing className="size-7" />,
  revenue: <CircleDollarSign className="size-7" />,
};

async function workbook(
  pl: IncomeStatement,
  prevPl: IncomeStatement | null,
  now: Totals,
  prev: Totals | null,
  inds: Indicator[],
  period: string,
): Promise<Blob> {
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  const sheet = (name: string, head: string[], rows: (string | number | null)[][]) => {
    const ws = wb.addWorksheet(name, {
      views: [{ rightToLeft: true, state: "frozen", ySplit: 1 }],
    });
    ws.addRow(head);
    ws.getRow(1).font = { bold: true };
    ws.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFDEEE5" } };
    rows.forEach((r) => ws.addRow(r));
    ws.columns.forEach((c, i) => {
      c.width = i === 0 ? 34 : 18;
    });
  };
  const pv = (k: keyof Totals) => (prev ? prev[k] : null);
  const ch = (k: keyof Totals) => (prev ? change(prev[k], now[k]) : null);
  sheet(
    "الملخص",
    ["البند", "الفترة", "الفترة السابقة", "التغير %"],
    [
      ["الإيرادات", now.revenue, pv("revenue"), ch("revenue")],
      ["تكلفة المبيعات", now.cost, pv("cost"), ch("cost")],
      ["مجمل الربح", now.gross, pv("gross"), ch("gross")],
      ["المصروفات", now.expenses, pv("expenses"), ch("expenses")],
      ["صافي الربح", now.net, pv("net"), ch("net")],
      [],
      ["الفترة", period],
    ],
  );
  const prevOf = new Map<string, number>();
  for (const s of prevPl?.sections ?? []) for (const l of s.lines) prevOf.set(l.id, l.amount);
  const rows: (string | number | null)[][] = [];
  for (const s of pl.sections) {
    for (const l of s.lines)
      rows.push([
        l.name,
        l.code,
        s.title,
        l.amount,
        ratio(l.amount, s.total),
        prevOf.get(l.id) ?? null,
      ]);
    rows.push([
      `إجمالي ${s.title}`,
      "",
      s.title,
      s.total,
      100,
      prevPl?.sections.find((x) => x.key === s.key)?.total ?? null,
    ]);
  }
  sheet(
    "تفصيل الحسابات",
    ["الحساب", "الكود", "التصنيف", "المبلغ", "% من الإجمالي", "الفترة السابقة"],
    rows,
  );
  sheet(
    "المؤشرات",
    ["المؤشر", "الحالي %", "السابق %", "طريقة الحساب"],
    inds.map((x) => [x.label, x.now, x.growth ? null : x.prev, x.how]),
  );
  if (pl.months.length > 1)
    sheet(
      "شهري",
      ["الشهر", "الإيرادات", "المصروفات", "صافي الربح"],
      trend(pl, false).map((t) => [monthLabel(t.month), t.revenue, t.expenses, t.net]),
    );
  const buf = await wb.xlsx.writeBuffer();
  return new Blob([buf], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
}

const has = (pl: IncomeStatement | null) =>
  !!pl && pl.sections.some((s) => s.lines.some((l) => Math.abs(l.amount) > 0.004));

export function IncomeDashboard({ can }: { can: boolean }) {
  const today = todayCairo();
  const [preset, setPreset] = useState<IncomePreset | null>("year");
  const [range, setRange] = useState(() => presetRange("year", today));
  const [cur, setCur] = useState<string>(ALL_CUR);
  const [cumulative, setCumulative] = useState(true);
  const [drill, setDrill] = useState<Drill | null>(null);
  const [open, setOpen] = useState(false);
  const { from, to } = range;
  const prevRange = useMemo(() => comparableRange(preset, from, to), [preset, from, to]);
  const pmonths = useMemo(
    () =>
      (Number(to.slice(0, 4)) - Number(from.slice(0, 4))) * 12 +
      Number(to.slice(5, 7)) -
      Number(from.slice(5, 7)) +
      1,
    [from, to],
  );
  // the trend needs a few months: a short period shows the 12 months up to its end
  const trendRange = useMemo(
    () => (pmonths >= 3 ? { from, to } : { from: presetRange("last12", to).from, to }),
    [pmonths, from, to],
  );

  const accounts = useQuery({ ...accountsQuery("", cur), enabled: can });
  const monthly = useQuery({ ...monthlyQuery(from, to, cur), enabled: can });
  const prevMonthly = useQuery({
    ...monthlyQuery(prevRange.from, prevRange.to, cur),
    enabled: can,
  });
  const trendMonthly = useQuery({
    ...monthlyQuery(trendRange.from, trendRange.to, cur),
    enabled: can && (trendRange.from !== from || trendRange.to !== to),
  });

  const pl = useMemo(
    () =>
      accounts.data && monthly.data ? incomeStatement(accounts.data, monthly.data, from, to) : null,
    [accounts.data, monthly.data, from, to],
  );
  const prevPl = useMemo(() => {
    const p =
      accounts.data && prevMonthly.data
        ? incomeStatement(accounts.data, prevMonthly.data, prevRange.from, prevRange.to)
        : null;
    return has(p) ? p : null;
  }, [accounts.data, prevMonthly.data, prevRange]);
  const trendPl = useMemo(() => {
    if (trendRange.from === from && trendRange.to === to) return pl;
    return accounts.data && trendMonthly.data
      ? incomeStatement(accounts.data, trendMonthly.data, trendRange.from, trendRange.to)
      : null;
  }, [trendRange, from, to, pl, accounts.data, trendMonthly.data]);

  const money = (v: number) => `${cur === ALL_CUR ? "EGP" : cur} ${nf.format(v)}`;

  const story = useMemo(() => {
    if (!pl) return null;
    const now = totalsOf(pl);
    const prev = prevPl ? totalsOf(prevPl) : null;
    const lines = (k: SectionKey) => pl.sections.find((s) => s.key === k)?.lines ?? [];
    const rev = slices(lines("revenue"));
    const exp = slices(lines("expense"));
    const inds = indicatorsOf(now, prev);
    return {
      now,
      prev,
      rev,
      exp,
      inds,
      alerts: alertsOf(now, prev, rev, exp),
      insights: insightsOf(now, prev, rev, exp),
      recs: recommendationsOf(now, prev, rev, exp),
    };
  }, [pl, prevPl]);

  const trendPts = useMemo(() => {
    if (!trendPl) return [];
    const pts = trend(trendPl, cumulative);
    const raw = trend(trendPl, false);
    const first = raw.findIndex((p) => p.revenue || p.expenses || p.net);
    return (first < 0 ? pts : pts.slice(first)).map((p) => ({ ...p, label: monthLabel(p.month) }));
  }, [trendPl, cumulative]);

  if (!can)
    return (
      <p className="rounded-xl border bg-white p-4 text-sm text-muted-foreground">
        قائمة الدخل محتاجة صلاحية «المالية».
      </p>
    );

  const pickPreset = (p: IncomePreset) => {
    setPreset(p);
    setRange(presetRange(p, today));
  };
  const pickDate = (k: "from" | "to", v: string) => {
    if (!v) return;
    const r = { ...range, [k]: v };
    if (r.from > r.to) return;
    setRange(r);
    setPreset(presetOf(r.from, r.to, today));
  };
  const updated = Math.max(accounts.dataUpdatedAt, monthly.dataUpdatedAt);
  const fetching = accounts.isFetching || monthly.isFetching || prevMonthly.isFetching;
  const err = accounts.error ?? monthly.error ?? prevMonthly.error ?? trendMonthly.error;
  const period = `${dmy(from)} — ${dmy(to)}`;
  const prevTxt = `${dmy(prevRange.from)} — ${dmy(prevRange.to)}`;
  const refresh = () => {
    void accounts.refetch();
    void monthly.refetch();
    void prevMonthly.refetch();
    if (trendRange.from !== from) void trendMonthly.refetch();
  };
  const exportXlsx = async () => {
    if (!pl || !story) return;
    download(
      await workbook(pl, prevPl, story.now, story.prev, story.inds, period),
      `قائمة الدخل ${from} - ${to}.xlsx`,
    );
  };
  const pick = (k: SectionKey, s: Slice | null) =>
    setDrill({ title: s ? s.label : SECTION[k], sections: [k], ...(s ? { ids: s.ids } : {}) });
  const pct = (k: keyof Totals) => (story?.prev ? change(story.prev[k], story.now[k]) : null);
  const good = (k: keyof Totals) => {
    const t = toneOf(k, pct(k));
    return t === "good" ? true : t === "bad" ? false : null;
  };
  const prevSub = (k: keyof Totals) =>
    story?.prev ? (
      <>
        السابقة: <bdi dir="ltr">{money(story.prev[k])}</bdi>
      </>
    ) : undefined;

  return (
    <div className="relative space-y-4 print:space-y-3">
      {/* soft brand glows behind the cards (CSS only, no picture) */}
      <div
        aria-hidden
        className="pointer-events-none absolute -inset-x-4 -top-6 -z-10 h-[520px] opacity-70 print:hidden"
        style={{
          background:
            "radial-gradient(60% 50% at 85% 0%, rgba(255,106,0,.14), transparent 70%), radial-gradient(40% 40% at 10% 30%, rgba(139,92,246,.10), transparent 70%)",
        }}
      />
      {/* header */}
      <div
        className="flex flex-wrap items-start justify-between gap-3 rounded-[20px] border bg-white/90 p-4 backdrop-blur"
        style={{ borderColor: VX.border, boxShadow: CARD_SHADOW }}
      >
        <div className="min-w-0">
          <h2 className="flex items-center gap-2 text-[22px] font-black" style={{ color: VX.ink }}>
            <BarChart3 className="size-6" style={{ color: VX.orange }} />
            تحليل قائمة الدخل
          </h2>
          <p className="mt-1 text-sm text-slate-500">
            تحليل أداء الإيرادات والمصروفات وصافي الربح خلال الفترة المحددة.
          </p>
          <div className="mt-3 print:hidden">
            <SegmentedPills
              options={PRESETS}
              value={preset}
              onChange={pickPreset}
              label="الفترة"
              extra={
                preset === null && (
                  <span className="rounded-full border border-blue-300 bg-blue-50 px-4 py-1.5 text-sm font-bold text-blue-700">
                    فترة مخصصة
                  </span>
                )
              }
            />
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <label className={cn(chipClass, "cursor-default")} style={chipStyle}>
            <CalendarDays className="size-4 text-slate-500" />
            <span className="text-xs text-slate-500">من</span>
            <input
              type="date"
              value={from}
              max={to}
              onChange={(e) => pickDate("from", e.target.value)}
              className="bg-transparent text-sm outline-none"
            />
          </label>
          <label className={cn(chipClass, "cursor-default")} style={chipStyle}>
            <CalendarDays className="size-4 text-slate-500" />
            <span className="text-xs text-slate-500">إلى</span>
            <input
              type="date"
              value={to}
              min={from}
              onChange={(e) => pickDate("to", e.target.value)}
              className="bg-transparent text-sm outline-none"
            />
          </label>
          <select
            value={cur}
            onChange={(e) => setCur(e.target.value)}
            aria-label="العملة"
            className={cn(chipClass, "print:hidden")}
            style={chipStyle}
          >
            {REPORT_CURRENCIES.map((c) => (
              <option key={c.value} value={c.value}>
                {c.label}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => void exportXlsx()}
            disabled={!pl}
            className={cn(chipClass, "print:hidden")}
            style={chipStyle}
          >
            <FileSpreadsheet className="size-4" style={{ color: VX.green }} />
            Excel
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className={cn(chipClass, "print:hidden")}
            style={chipStyle}
          >
            <Printer className="size-4" />
            طباعة
          </button>
          <button
            type="button"
            onClick={refresh}
            className={cn(chipClass, "print:hidden")}
            style={chipStyle}
            title="تحديث"
          >
            <RefreshCw className={cn("size-4", fetching && "animate-spin")} />
            {updated
              ? `آخر تحديث ${new Date(updated).toLocaleTimeString("ar-EG", { hour: "2-digit", minute: "2-digit" })}`
              : "تحديث"}
          </button>
        </div>
      </div>

      {err && (
        <p className="rounded-xl border border-destructive/40 bg-white p-3 text-sm text-destructive">
          {(err as Error).message}
        </p>
      )}
      {!pl || !story ? (
        <p className="text-sm text-muted-foreground">بيتحمل…</p>
      ) : (
        <>
          <p className="text-xs text-slate-500">
            الفترة: <bdi>{period}</bdi> · الفترة السابقة للمقارنة: <bdi>{prevTxt}</bdi>
            {!story.prev && " (مفيش فيها قيود، فالمقارنة مش متاحة)"} · نفس أرقام صفحة{" "}
            <Link
              to="/income-statement"
              search={{ from, to, cur } as never}
              className="font-semibold text-orange-600 hover:underline"
            >
              قائمة الدخل
            </Link>
            .
          </p>

          {/* row 1: executive summary + 4 KPIs */}
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-[minmax(0,1.6fr)_repeat(4,minmax(0,1fr))]">
            <div className="md:col-span-2 xl:col-span-1">
              <SummaryCard
                title="الخلاصة التنفيذية"
                icon={<Goal className="size-6" />}
                text={summary(
                  story.now,
                  story.prev,
                  (v) => `${compact(v)} ${cur === ALL_CUR ? "جنيه" : cur}`,
                )}
                illustration={<TrendArrowIllustration className="w-full" />}
              />
            </div>
            <KpiStatCard
              title="الإيرادات"
              value={money(story.now.revenue)}
              tone="green"
              icon={<ChartColumnIncreasing className="size-5" />}
              illustration={<BankIllustration className="w-full" />}
              change={<ChangeBadge pct={pct("revenue")} good={good("revenue")} />}
              sub={prevSub("revenue")}
              onClick={() => setDrill({ title: "الإيرادات", sections: ["revenue"] })}
            />
            <KpiStatCard
              title="مجمل الربح"
              value={money(story.now.gross)}
              tone="blue"
              icon={<Coins className="size-5" />}
              illustration={<CoinStacksIllustration className="w-full" />}
              change={<ChangeBadge pct={pct("gross")} good={good("gross")} />}
              sub={prevSub("gross")}
              negative={story.now.gross < 0}
              onClick={() => setDrill({ title: "مجمل الربح", sections: ["revenue", "cost"] })}
            />
            <KpiStatCard
              title="المصروفات"
              value={money(story.now.expenses)}
              tone="red"
              icon={<Wallet className="size-5" />}
              illustration={<WalletIllustration className="w-full" />}
              change={<ChangeBadge pct={pct("expenses")} good={good("expenses")} />}
              sub={prevSub("expenses")}
              onClick={() => setDrill({ title: "المصروفات", sections: ["expense"] })}
            />
            <KpiStatCard
              title="صافي الربح"
              value={money(story.now.net)}
              tone={story.now.net < 0 ? "red" : "green"}
              icon={<BadgeDollarSign className="size-5" />}
              illustration={<MoneyBagIllustration className="w-full" />}
              change={<ChangeBadge pct={pct("net")} good={good("net")} />}
              sub={prevSub("net")}
              negative={story.now.net < 0}
              onClick={() =>
                setDrill({ title: "صافي الربح", sections: ["revenue", "cost", "expense"] })
              }
            />
          </div>

          {/* row 2: indicators + donuts */}
          <div className="grid gap-4 xl:grid-cols-[minmax(0,0.9fr)_minmax(0,1.15fr)_minmax(0,1.15fr)]">
            <SectionCard
              title="أهم المؤشرات"
              icon={<BarChart3 className="size-6" style={{ color: VX.amber }} />}
              hint="مرّر على أي مؤشر تشوف طريقة حسابه."
            >
              <IndicatorList
                rows={story.inds.map(indicatorRow).filter((r): r is IndicatorRowData => r !== null)}
              />
            </SectionCard>
            <SectionCard
              title="توزيع الإيرادات"
              icon={<PieIcon className="size-6" style={{ color: VX.purple }} />}
              hint="اضغط على أي جزء تشوف حساباته."
            >
              <DonutChart
                data={story.rev}
                centerLabel="الإيرادات"
                unit={cur === ALL_CUR ? "EGP" : cur}
                money={money}
                onPick={(s) => pick("revenue", story.rev.find((x) => x.key === s.key) ?? null)}
              />
            </SectionCard>
            <SectionCard
              title="توزيع المصروفات"
              icon={<PieIcon className="size-6" style={{ color: VX.purple }} />}
              hint="اضغط على أي جزء تشوف حساباته."
            >
              <DonutChart
                data={story.exp}
                centerLabel="المصروفات"
                unit={cur === ALL_CUR ? "EGP" : cur}
                money={money}
                onPick={(s) => pick("expense", story.exp.find((x) => x.key === s.key) ?? null)}
              />
            </SectionCard>
          </div>

          {/* row 3: alerts + comparison + trend */}
          <div className="grid gap-4 xl:grid-cols-[minmax(0,0.95fr)_minmax(0,1fr)_minmax(0,1.5fr)]">
            <AlertList
              empty="مفيش تنبيهات — الأرقام في الحدود الطبيعية."
              items={story.alerts.map((a) => ({
                key: a.title,
                level: a.level,
                title: a.title,
                text: a.text,
                ...(a.target
                  ? {
                      onClick: () =>
                        setDrill({ title: a.title, sections: [a.target as SectionKey] }),
                    }
                  : {}),
              }))}
            />
            <SectionCard
              title="مقارنة بالفترة السابقة"
              icon={<BarChart3 className="size-6" style={{ color: VX.purple }} />}
              hint={`الفترة السابقة: ${prevTxt}`}
            >
              {!story.prev ? (
                <p className="py-12 text-center text-sm leading-7 text-slate-400">
                  مفيش قيود في الفترة السابقة (<bdi>{prevTxt}</bdi>) — المقارنة مش متاحة.
                  <br />
                  الدفاتر بدأت 30/11/2026.
                </p>
              ) : (
                <ComparisonBars
                  money={money}
                  groups={[
                    {
                      label: "الإيرادات",
                      prev: story.prev.revenue,
                      now: story.now.revenue,
                      pct: pct("revenue"),
                      good: good("revenue"),
                      color: VX.purple,
                    },
                    {
                      label: "صافي الربح",
                      prev: story.prev.net,
                      now: story.now.net,
                      pct: pct("net"),
                      good: good("net"),
                      color: "#22C55E",
                    },
                  ]}
                />
              )}
            </SectionCard>
            <SectionCard
              title="تطور الأداء المالي"
              icon={<TrendingUp className="size-6" style={{ color: VX.orange }} />}
              actions={
                <div className="flex rounded-full bg-slate-100 p-0.5 text-xs font-bold print:hidden">
                  {[
                    { v: true, l: "تراكمي" },
                    { v: false, l: "شهري" },
                  ].map((o) => (
                    <button
                      key={o.l}
                      type="button"
                      onClick={() => setCumulative(o.v)}
                      className={cn(
                        "cursor-pointer rounded-full px-3 py-1",
                        cumulative === o.v ? "bg-white shadow-sm" : "text-slate-500",
                      )}
                    >
                      {o.l}
                    </button>
                  ))}
                </div>
              }
            >
              {trendPts.length === 0 ? (
                <p className="py-10 text-center text-sm text-slate-400">مفيش قيود للرسم.</p>
              ) : (
                <>
                  <TrendChart
                    data={trendPts}
                    xKey="label"
                    money={money}
                    series={[
                      { key: "revenue", label: "الإيرادات", color: VX.purple, area: true },
                      { key: "expenses", label: "المصروفات", color: VX.blue },
                      { key: "net", label: "صافي الربح", color: "#22C55E" },
                    ]}
                  />
                  {trendRange.from !== from && (
                    <p className="mt-1 text-[11px] text-slate-400">
                      الفترة أقل من 3 شهور، فالرسم بيعرض الشهور اللي فيها قيود لحد {dmy(to)}.
                    </p>
                  )}
                </>
              )}
            </SectionCard>
          </div>

          {/* row 4: recommendations + insights */}
          <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
            <RecommendationsPanel
              items={story.recs}
              note="اقتراحات مبنية على الأرقام اللي فوق — مش قرارات."
              empty="مفيش توصيات للفترة دي."
            />
            <InsightsPanel
              empty="مفيش أرقام كفاية لاستنتاجات."
              items={story.insights.map((x) => ({
                key: x.text,
                icon: INSIGHT_ICON[x.icon],
                text: x.text,
              }))}
            />
          </div>

          {/* accounts detail (collapsible) */}
          <section
            className="rounded-[20px] border bg-white"
            style={{ borderColor: VX.border, boxShadow: CARD_SHADOW }}
          >
            <button
              type="button"
              onClick={() => setOpen((o) => !o)}
              aria-expanded={open}
              className="flex w-full cursor-pointer items-center justify-between p-4 text-right"
            >
              <span className="text-[17px] font-extrabold">تفصيل الحسابات</span>
              <ChevronDown className={cn("size-5 transition-transform", open && "rotate-180")} />
            </button>
            {open && (
              <div
                className="overflow-x-auto border-t px-4 pb-4"
                style={{ borderColor: VX.border }}
              >
                <AccountsTable
                  pl={pl}
                  prevPl={prevPl}
                  from={from}
                  to={to}
                  cur={cur}
                  money={money}
                />
              </div>
            )}
          </section>

          <DrillSheet
            drill={drill}
            pl={pl}
            prevPl={prevPl}
            from={from}
            to={to}
            cur={cur}
            money={money}
            onClose={() => setDrill(null)}
          />
        </>
      )}
    </div>
  );
}

function prevMap(prevPl: IncomeStatement | null) {
  const m = new Map<string, number>();
  for (const s of prevPl?.sections ?? []) for (const l of s.lines) m.set(l.id, l.amount);
  return m;
}

function AccountsTable({
  pl,
  prevPl,
  from,
  to,
  cur,
  money,
}: {
  pl: IncomeStatement;
  prevPl: IncomeStatement | null;
  from: string;
  to: string;
  cur: string;
  money: (v: number) => string;
}) {
  const pm = prevMap(prevPl);
  return (
    <table className="w-full min-w-[760px] text-sm">
      <thead>
        <tr className="text-right text-xs text-slate-500">
          <th className="py-2 font-semibold">الحساب</th>
          <th className="py-2 font-semibold">الكود</th>
          <th className="py-2 font-semibold">التصنيف</th>
          <th className="py-2 font-semibold">المبلغ</th>
          <th className="py-2 font-semibold">% من الإجمالي</th>
          <th className="py-2 font-semibold">الفترة السابقة</th>
          <th className="py-2" />
        </tr>
      </thead>
      <tbody>
        {pl.sections.map((s) => (
          <SectionRows
            key={s.key}
            title={s.title}
            lines={s.lines}
            total={s.total}
            pm={pm}
            prevTotal={prevPl?.sections.find((x) => x.key === s.key)?.total ?? null}
            from={from}
            to={to}
            cur={cur}
            money={money}
          />
        ))}
        <tr className="border-t-2 font-extrabold">
          <td className="py-2" colSpan={3}>
            صافي الربح
          </td>
          <td
            dir="ltr"
            className={cn("py-2 text-right tabular-nums", pl.net < 0 && "text-rose-600")}
          >
            {money(pl.net)}
          </td>
          <td />
          <td dir="ltr" className="py-2 text-right tabular-nums text-slate-500">
            {prevPl ? money(prevPl.net) : "—"}
          </td>
          <td />
        </tr>
      </tbody>
    </table>
  );
}

function SectionRows({
  title,
  lines,
  total,
  pm,
  prevTotal,
  from,
  to,
  cur,
  money,
}: {
  title: string;
  lines: PlLine[];
  total: number;
  pm: Map<string, number>;
  prevTotal: number | null;
  from: string;
  to: string;
  cur: string;
  money: (v: number) => string;
}) {
  return (
    <>
      {lines.map((l) => (
        <tr key={l.id} className="border-t" style={{ borderColor: VX.border }}>
          <td className="py-2 font-semibold">{l.name}</td>
          <td className="py-2 text-slate-500 tabular-nums">{l.code}</td>
          <td className="py-2 text-slate-500">{title}</td>
          <td dir="ltr" className="py-2 text-right tabular-nums">
            {money(l.amount)}
          </td>
          <td className="py-2 tabular-nums">{ratio(l.amount, total) ?? "—"}%</td>
          <td dir="ltr" className="py-2 text-right tabular-nums text-slate-500">
            {pm.has(l.id) ? money(pm.get(l.id) ?? 0) : "—"}
          </td>
          <td className="py-2">
            <Link
              to="/account-ledger"
              search={{ account: l.id, from, to, cur } as never}
              className="inline-flex items-center gap-1 text-xs font-semibold text-orange-600 hover:underline"
            >
              التفاصيل
              <ExternalLink className="size-3" />
            </Link>
          </td>
        </tr>
      ))}
      <tr className="border-t bg-slate-50 font-bold" style={{ borderColor: VX.border }}>
        <td className="py-2" colSpan={3}>
          إجمالي {title}
        </td>
        <td dir="ltr" className="py-2 text-right tabular-nums">
          {money(total)}
        </td>
        <td />
        <td dir="ltr" className="py-2 text-right tabular-nums text-slate-500">
          {prevTotal === null ? "—" : money(prevTotal)}
        </td>
        <td />
      </tr>
    </>
  );
}

function DrillSheet({
  drill,
  pl,
  prevPl,
  from,
  to,
  cur,
  money,
  onClose,
}: {
  drill: Drill | null;
  pl: IncomeStatement;
  prevPl: IncomeStatement | null;
  from: string;
  to: string;
  cur: string;
  money: (v: number) => string;
  onClose: () => void;
}) {
  const pm = prevMap(prevPl);
  const secs = drill
    ? pl.sections
        .filter((s) => drill.sections.includes(s.key))
        .map((s) => ({
          ...s,
          lines: drill.ids ? s.lines.filter((l) => drill.ids?.includes(l.id)) : s.lines,
        }))
    : [];
  return (
    <Sheet open={!!drill} onOpenChange={(o) => !o && onClose()}>
      <SheetContent
        side="right"
        dir="rtl"
        className="w-full overflow-y-auto bg-slate-50 sm:max-w-xl"
      >
        <SheetHeader className="pr-8 text-right sm:text-right">
          <SheetTitle className="text-xl">{drill?.title}</SheetTitle>
          <SheetDescription>
            الحسابات اللي تحت الرقم من {dmy(from)} لـ {dmy(to)} — اضغط على حساب تشوف قيوده في دفتر
            الأستاذ.
          </SheetDescription>
        </SheetHeader>
        <div className="mt-4 space-y-3">
          {secs.map((s) => {
            const sum = s.lines.reduce((a, l) => a + l.amount, 0);
            return (
              <div
                key={s.key}
                className="rounded-xl border bg-white p-3"
                style={{ borderColor: VX.border }}
              >
                <p className="mb-2 flex items-center justify-between text-sm font-bold">
                  {s.title}
                  <bdi dir="ltr" className="tabular-nums">
                    {money(sum)}
                  </bdi>
                </p>
                {s.lines.length === 0 ? (
                  <p className="text-xs text-slate-400">مفيش قيود.</p>
                ) : (
                  <ul className="divide-y" style={{ borderColor: VX.border }}>
                    {[...s.lines]
                      .sort((a, b) => b.amount - a.amount)
                      .map((l) => (
                        <li key={l.id}>
                          <Link
                            to="/account-ledger"
                            search={{ account: l.id, from, to, cur } as never}
                            className="flex items-center gap-2 py-2 hover:bg-slate-50"
                          >
                            <span className="w-12 shrink-0 text-xs text-slate-400 tabular-nums">
                              {l.code}
                            </span>
                            <span className="min-w-0 flex-1">
                              <span className="block truncate text-sm font-semibold">{l.name}</span>
                              <span className="block text-[11px] text-slate-500">
                                {ratio(l.amount, s.total) ?? "—"}% من {s.title}
                                {pm.has(l.id) && (
                                  <>
                                    {" "}
                                    · السابقة <bdi dir="ltr">{money(pm.get(l.id) ?? 0)}</bdi>
                                  </>
                                )}
                              </span>
                            </span>
                            <b dir="ltr" className="shrink-0 text-sm tabular-nums">
                              {money(l.amount)}
                            </b>
                            <ExternalLink className="size-3.5 shrink-0 text-orange-500" />
                          </Link>
                        </li>
                      ))}
                  </ul>
                )}
              </div>
            );
          })}
          {drill && drill.sections.length > 1 && !drill.ids && (
            <p className="rounded-xl bg-orange-50 p-3 text-sm text-orange-900">
              {drill.sections.length === 2
                ? `مجمل الربح = الإيرادات − تكلفة المبيعات = ${money(pl.gross)}`
                : `صافي الربح = الإيرادات − تكلفة المبيعات − المصروفات = ${money(pl.net)}`}
            </p>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
