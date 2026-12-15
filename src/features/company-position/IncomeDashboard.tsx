// «قائمة الدخل» inside «المركز المالي» (owner 2026-12-15, «Valley X – Income Statement Financial Storytelling
// Dashboard» + two reference images). The figures are the «قائمة الدخل» page's own (`/income-statement`, unchanged):
// `ledger_accounts_list` + `ledger_monthly(from, to, currency)` → `incomeStatement()`. The previous period is the same
// call on the comparable dates (`comparableRange`); words, alerts and suggestions come from `income.ts`. Nothing is
// written anywhere — read only.
import { useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  LabelList,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  AlertOctagon,
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  BadgeDollarSign,
  BarChart3,
  CalendarDays,
  CheckCircle2,
  ChevronDown,
  CircleDollarSign,
  ExternalLink,
  FileSpreadsheet,
  Gauge,
  Info,
  Lightbulb,
  LineChart as LineIcon,
  PieChart as PieIcon,
  Printer,
  Receipt,
  RefreshCw,
  Sparkles,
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
  alerts as alertsOf,
  change,
  comparableRange,
  indicators as indicatorsOf,
  insights as insightsOf,
  presetOf,
  presetRange,
  ratio,
  recommendations as recommendationsOf,
  short,
  slices,
  summary,
  toneOf,
  totalsOf,
  trend,
  PRESETS,
  type Alert,
  type IncomePreset,
  type Indicator,
  type Slice,
  type Totals,
} from "./income";
import { PALETTE } from "./tokens";

const nf = new Intl.NumberFormat("en-EG", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const SECTION = { revenue: "الإيرادات", cost: "تكلفة المبيعات", expense: "المصروفات" } as const;
type SectionKey = keyof typeof SECTION;
const REV_COLORS = ["#7C3AED", "#3B82F6", "#A78BFA", "#60A5FA", "#CBD5E1"];
const EXP_COLORS = ["#7C3AED", "#3B82F6", "#F97316", "#10B981", "#CBD5E1"];
const tipStyle = {
  direction: "rtl" as const,
  borderRadius: 12,
  fontSize: 12,
  border: `1px solid ${PALETTE.border}`,
};
const dmy = (d: string) => d.split("-").reverse().join("/");

/** what opens the side drawer */
type Drill = { title: string; sections: SectionKey[]; ids?: string[] };

function Card({
  title,
  icon,
  actions,
  className,
  children,
}: {
  title: string;
  icon?: React.ReactNode;
  actions?: React.ReactNode;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <section
      className={cn(
        "min-w-0 rounded-2xl border bg-white p-4 shadow-[0_1px_3px_rgba(16,24,40,0.06)] sm:p-5",
        className,
      )}
      style={{ borderColor: PALETTE.border }}
    >
      <header className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-base font-bold">
          {icon}
          {title}
        </h2>
        {actions}
      </header>
      {children}
    </section>
  );
}

function Change({ pct, tone }: { pct: number | null; tone: ReturnType<typeof toneOf> }) {
  if (pct === null)
    return (
      <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-500">
        مفيش مقارنة
      </span>
    );
  const Up = pct >= 0 ? ArrowUpRight : ArrowDownRight;
  return (
    <span
      dir="ltr"
      className={cn(
        "inline-flex items-center gap-0.5 rounded-full px-2 py-0.5 text-xs font-bold tabular-nums",
        tone === "good" && "bg-emerald-50 text-emerald-600",
        tone === "bad" && "bg-rose-50 text-rose-600",
        tone === "flat" && "bg-slate-100 text-slate-600",
      )}
    >
      <Up className="size-3.5" />
      {pct > 0 ? "+" : ""}
      {pct}%
    </span>
  );
}

function Kpi({
  title,
  value,
  prev,
  k,
  money,
  icon,
  color,
  onClick,
}: {
  title: string;
  value: number;
  prev: Totals | null;
  k: keyof Totals;
  money: (v: number) => string;
  icon: React.ReactNode;
  color: string;
  onClick: () => void;
}) {
  const pct = prev ? change(prev[k], value) : null;
  return (
    <button
      type="button"
      onClick={onClick}
      className="min-w-0 cursor-pointer rounded-2xl border bg-white p-4 text-right shadow-[0_1px_3px_rgba(16,24,40,0.06)] transition hover:-translate-y-0.5 hover:shadow-md"
      style={{ borderColor: PALETTE.border }}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-sm font-bold text-slate-600">{title}</span>
        <span
          className="grid size-9 shrink-0 place-items-center rounded-xl"
          style={{ background: `${color}1A`, color }}
        >
          {icon}
        </span>
      </div>
      <p
        dir="ltr"
        className={cn(
          "mt-3 truncate text-right text-xl font-extrabold tabular-nums",
          value < 0 && "text-rose-600",
        )}
        title={money(value)}
      >
        {money(value)}
      </p>
      <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
        <Change pct={pct} tone={toneOf(k, pct)} />
        <span>مقابل الفترة السابقة</span>
      </div>
      {prev && (
        <p className="mt-1 text-[11px] text-slate-400">
          السابقة: <bdi dir="ltr">{money(prev[k])}</bdi>
        </p>
      )}
    </button>
  );
}

function Donut({
  title,
  data,
  colors,
  totalLabel,
  money,
  onPick,
}: {
  title: string;
  data: Slice[];
  colors: string[];
  totalLabel: string;
  money: (v: number) => string;
  onPick: (s: Slice | null) => void;
}) {
  const total = data.reduce((s, x) => s + x.value, 0);
  return (
    <Card
      title={title}
      icon={<PieIcon className="size-5" style={{ color: PALETTE.purple }} />}
      actions={
        <button
          type="button"
          onClick={() => onPick(null)}
          className="cursor-pointer text-xs font-semibold text-orange-600 hover:underline"
        >
          كل الحسابات
        </button>
      }
    >
      {data.length === 0 ? (
        <p className="py-10 text-center text-sm text-slate-400">مفيش قيود في الفترة دي.</p>
      ) : (
        <div className="grid items-center gap-3 sm:grid-cols-[minmax(0,170px)_minmax(0,1fr)]">
          <div className="relative mx-auto aspect-square w-full max-w-[170px]">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={data}
                  dataKey="value"
                  nameKey="label"
                  innerRadius="62%"
                  outerRadius="98%"
                  paddingAngle={data.length > 1 ? 2 : 0}
                  stroke="none"
                  startAngle={90}
                  endAngle={-270}
                  onClick={(_, i) => data[i] && onPick(data[i])}
                  className="cursor-pointer"
                  isAnimationActive={false}
                >
                  {data.map((s, i) => (
                    <Cell key={s.key} fill={colors[i % colors.length]} />
                  ))}
                </Pie>
                <Tooltip
                  contentStyle={tipStyle}
                  formatter={(v: unknown, n: unknown) => [
                    `${money(Number(v))} · ${ratio(Number(v), total) ?? 0}%`,
                    String(n),
                  ]}
                />
              </PieChart>
            </ResponsiveContainer>
            <div className="pointer-events-none absolute inset-0 grid place-items-center text-center">
              <div>
                <p className="text-lg font-extrabold tabular-nums" dir="ltr">
                  {short(total)}
                </p>
                <p className="text-[11px] text-slate-500">{totalLabel}</p>
              </div>
            </div>
          </div>
          <ul className="min-w-0 space-y-0.5">
            {data.map((s, i) => (
              <li key={s.key}>
                <button
                  type="button"
                  onClick={() => onPick(s)}
                  className="flex w-full cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-right hover:bg-slate-50"
                >
                  <span
                    className="size-2.5 shrink-0 rounded-full"
                    style={{ background: colors[i % colors.length] }}
                  />
                  <span className="min-w-0 flex-1 truncate text-xs font-semibold">{s.label}</span>
                  <span className="shrink-0 text-[11px] font-bold tabular-nums">{s.pct}%</span>
                  <span dir="ltr" className="shrink-0 text-[11px] text-slate-500 tabular-nums">
                    {short(s.value)}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Card>
  );
}

function IndicatorRow({ x }: { x: Indicator }) {
  const fmtv = (v: number | null) => (v === null ? "—" : `${x.growth && v > 0 ? "+" : ""}${v}%`);
  const diff = x.now !== null && x.prev !== null ? Math.round((x.now - x.prev) * 10) / 10 : null;
  const good = diff === null || diff === 0 ? null : diff > 0 === x.upIsGood;
  const growthGood = x.growth && x.now !== null && x.now !== 0 ? x.now > 0 === x.upIsGood : null;
  const tone = x.growth ? growthGood : good;
  return (
    <li
      className="flex items-center gap-2 rounded-xl bg-slate-50 px-3 py-2"
      title={`${x.label}\n${x.how}`}
    >
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-1 text-xs font-semibold text-slate-600">
          {x.label}
          <Info className="size-3 text-slate-400" />
        </span>
        {!x.growth && (
          <span className="block text-[11px] text-slate-400">
            السابقة: <bdi dir="ltr">{fmtv(x.prev)}</bdi>
          </span>
        )}
      </span>
      <b
        dir="ltr"
        className={cn(
          "text-base tabular-nums",
          tone === true && "text-emerald-600",
          tone === false && "text-rose-600",
          tone === null && "text-slate-800",
        )}
      >
        {fmtv(x.now)}
      </b>
      {!x.growth && diff !== null && diff !== 0 && (
        <span className={cn("text-[11px] font-bold", good ? "text-emerald-600" : "text-rose-600")}>
          {diff > 0 ? "▲" : "▼"}
        </span>
      )}
    </li>
  );
}

const ALERT_STYLE: Record<Alert["level"], { box: string; icon: React.ReactNode; tag: string }> = {
  critical: {
    box: "border-rose-200 bg-rose-50",
    icon: <AlertOctagon className="size-5 text-rose-600" />,
    tag: "حرج",
  },
  warning: {
    box: "border-amber-200 bg-amber-50",
    icon: <AlertTriangle className="size-5 text-amber-600" />,
    tag: "تحذير",
  },
  info: {
    box: "border-sky-200 bg-sky-50",
    icon: <Info className="size-5 text-sky-600" />,
    tag: "معلومة",
  },
};

function Bubble(p: { x?: unknown; y?: unknown; width?: unknown; value?: unknown }) {
  const v = p.value;
  if (typeof v !== "number") return null;
  const x = Number(p.x) + Number(p.width) / 2;
  const y = Number(p.y) - 14;
  const txt = `${v > 0 ? "+" : ""}${v}%`;
  return (
    <g>
      <rect
        x={x - 24}
        y={y - 10}
        width={48}
        height={20}
        rx={10}
        fill={v >= 0 ? "#D1FAE5" : "#FFE4E6"}
      />
      <text
        x={x}
        y={y + 4}
        textAnchor="middle"
        fontSize={11}
        fontWeight={700}
        fill={v >= 0 ? "#047857" : "#BE123C"}
      >
        {txt}
      </text>
    </g>
  );
}

function EndLabel(
  p: { x?: unknown; y?: unknown; index?: unknown; value?: unknown },
  last: number,
  color: string,
) {
  if (p.index !== last || typeof p.value !== "number") return null;
  const x = Number(p.x);
  const y = Number(p.y);
  const t = short(p.value);
  return (
    <g>
      <rect x={x - 46} y={y - 10} width={40} height={20} rx={6} fill={color} />
      <text x={x - 26} y={y + 4} textAnchor="middle" fontSize={10} fontWeight={700} fill="#fff">
        {t}
      </text>
    </g>
  );
}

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

  const btn =
    "inline-flex cursor-pointer items-center gap-2 rounded-full border bg-white px-3.5 py-2 text-sm font-semibold shadow-sm hover:bg-slate-50";

  return (
    <div className="space-y-4 print:space-y-3">
      {/* header */}
      <div
        className="flex flex-wrap items-start justify-between gap-3 rounded-2xl border bg-white p-4 shadow-[0_1px_3px_rgba(16,24,40,0.06)]"
        style={{ borderColor: PALETTE.border }}
      >
        <div className="min-w-0">
          <h2 className="flex items-center gap-2 text-xl font-extrabold">
            <BarChart3 className="size-6" style={{ color: PALETTE.orange }} />
            تحليل قائمة الدخل
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            تحليل أداء الإيرادات والمصروفات وصافي الربح خلال الفترة المحددة.
          </p>
          <div
            className="mt-3 flex flex-wrap gap-1.5 print:hidden"
            role="radiogroup"
            aria-label="الفترة"
          >
            {PRESETS.map((p) => (
              <button
                key={p.key}
                type="button"
                role="radio"
                aria-checked={preset === p.key}
                onClick={() => pickPreset(p.key)}
                className={cn(
                  "cursor-pointer rounded-full border px-3.5 py-1.5 text-xs font-bold",
                  preset === p.key
                    ? "border-orange-500 bg-orange-500 text-white"
                    : "border-slate-200 bg-white text-slate-600 hover:bg-orange-50",
                )}
              >
                {p.label}
              </button>
            ))}
            {preset === null && (
              <span className="rounded-full border border-orange-300 bg-orange-50 px-3.5 py-1.5 text-xs font-bold text-orange-700">
                فترة مخصصة
              </span>
            )}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <label className={cn(btn, "cursor-default")} style={{ borderColor: PALETTE.border }}>
            <CalendarDays className="size-4" style={{ color: PALETTE.orange }} />
            <span className="text-xs text-slate-500">من</span>
            <input
              type="date"
              value={from}
              max={to}
              onChange={(e) => pickDate("from", e.target.value)}
              className="bg-transparent text-sm outline-none"
            />
          </label>
          <label className={cn(btn, "cursor-default")} style={{ borderColor: PALETTE.border }}>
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
            className={cn(btn, "print:hidden")}
            style={{ borderColor: PALETTE.border }}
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
            className={cn(btn, "print:hidden")}
            style={{ borderColor: PALETTE.border }}
          >
            <FileSpreadsheet className="size-4 text-emerald-600" />
            Excel
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className={cn(btn, "print:hidden")}
            style={{ borderColor: PALETTE.border }}
          >
            <Printer className="size-4" />
            طباعة
          </button>
          <button
            type="button"
            onClick={refresh}
            className={cn(btn, "print:hidden")}
            style={{ borderColor: PALETTE.border }}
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
        <p className="rounded-xl border border-destructive/40 p-3 text-sm text-destructive">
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
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-[minmax(0,1.35fr)_repeat(4,minmax(0,1fr))]">
            <section className="relative overflow-hidden rounded-2xl bg-gradient-to-bl from-orange-500 to-orange-400 p-5 text-white shadow-md md:col-span-2 xl:col-span-1">
              <h2 className="flex items-center gap-2 text-base font-bold">
                <Sparkles className="size-5" />
                الخلاصة التنفيذية
              </h2>
              <p className="mt-3 text-sm leading-7">{summary(story.now, story.prev, money)}</p>
              <TrendingUp className="absolute -bottom-3 -left-3 size-24 opacity-15" />
            </section>
            <Kpi
              title="الإيرادات"
              value={story.now.revenue}
              prev={story.prev}
              k="revenue"
              money={money}
              icon={<CircleDollarSign className="size-5" />}
              color={PALETTE.green}
              onClick={() => setDrill({ title: "الإيرادات", sections: ["revenue"] })}
            />
            <Kpi
              title="مجمل الربح"
              value={story.now.gross}
              prev={story.prev}
              k="gross"
              money={money}
              icon={<BadgeDollarSign className="size-5" />}
              color={PALETTE.blue}
              onClick={() => setDrill({ title: "مجمل الربح", sections: ["revenue", "cost"] })}
            />
            <Kpi
              title="المصروفات"
              value={story.now.expenses}
              prev={story.prev}
              k="expenses"
              money={money}
              icon={<Receipt className="size-5" />}
              color={PALETTE.red}
              onClick={() => setDrill({ title: "المصروفات", sections: ["expense"] })}
            />
            <Kpi
              title="صافي الربح"
              value={story.now.net}
              prev={story.prev}
              k="net"
              money={money}
              icon={<Wallet className="size-5" />}
              color={story.now.net < 0 ? PALETTE.red : PALETTE.green}
              onClick={() =>
                setDrill({ title: "صافي الربح", sections: ["revenue", "cost", "expense"] })
              }
            />
          </div>

          {/* row 2: indicators + donuts */}
          <div className="grid gap-4 xl:grid-cols-3">
            <Card
              title="أهم المؤشرات"
              icon={<Gauge className="size-5" style={{ color: PALETTE.orange }} />}
            >
              <ul className="space-y-2">
                {story.inds.map((x) => (
                  <IndicatorRow key={x.key} x={x} />
                ))}
              </ul>
            </Card>
            <Donut
              title="توزيع الإيرادات"
              data={story.rev}
              colors={REV_COLORS}
              totalLabel="إجمالي الإيرادات"
              money={money}
              onPick={(s) => pick("revenue", s)}
            />
            <Donut
              title="توزيع المصروفات"
              data={story.exp}
              colors={EXP_COLORS}
              totalLabel="إجمالي المصروفات"
              money={money}
              onPick={(s) => pick("expense", s)}
            />
          </div>

          {/* row 3: alerts + comparison + trend */}
          <div className="grid gap-4 xl:grid-cols-3">
            <Card
              title="تنبيهات مهمة"
              icon={<AlertTriangle className="size-5 text-rose-500" />}
              className="bg-rose-50/40"
            >
              {story.alerts.length === 0 ? (
                <p className="flex items-center gap-2 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-700">
                  <CheckCircle2 className="size-5" />
                  مفيش تنبيهات — الأرقام في الحدود الطبيعية.
                </p>
              ) : (
                <ul className="space-y-2">
                  {story.alerts.map((a) => (
                    <li key={a.title}>
                      <button
                        type="button"
                        onClick={() =>
                          a.target && setDrill({ title: a.title, sections: [a.target] })
                        }
                        className={cn(
                          "flex w-full cursor-pointer items-start gap-2 rounded-xl border p-3 text-right",
                          ALERT_STYLE[a.level].box,
                        )}
                      >
                        {ALERT_STYLE[a.level].icon}
                        <span className="min-w-0 flex-1">
                          <span className="flex items-center gap-2 text-sm font-bold">
                            {a.title}
                            <span className="rounded-full bg-white/70 px-1.5 text-[10px] font-semibold">
                              {ALERT_STYLE[a.level].tag}
                            </span>
                          </span>
                          <span className="block text-xs text-slate-600">{a.text}</span>
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
            <Card
              title="مقارنة بالفترة السابقة"
              icon={<BarChart3 className="size-5" style={{ color: PALETTE.purple }} />}
            >
              {!story.prev ? (
                <p className="py-10 text-center text-sm text-slate-400">
                  مفيش قيود في الفترة السابقة (<bdi>{prevTxt}</bdi>) — المقارنة مش متاحة. الدفاتر
                  بدأت 30/11/2026.
                </p>
              ) : (
                <div className="h-[230px]">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={[
                        {
                          name: "الإيرادات",
                          prev: story.prev.revenue,
                          now: story.now.revenue,
                          pct: change(story.prev.revenue, story.now.revenue),
                        },
                        {
                          name: "صافي الربح",
                          prev: story.prev.net,
                          now: story.now.net,
                          pct: change(story.prev.net, story.now.net),
                        },
                      ]}
                      margin={{ top: 30, right: 8, left: 8, bottom: 0 }}
                      barGap={6}
                    >
                      <CartesianGrid vertical={false} stroke="#EEF0F4" />
                      <XAxis
                        dataKey="name"
                        tick={{ fontSize: 12 }}
                        axisLine={false}
                        tickLine={false}
                      />
                      <YAxis
                        orientation="right"
                        tickFormatter={(v: number) => short(v)}
                        tick={{ fontSize: 11 }}
                        axisLine={false}
                        tickLine={false}
                        width={48}
                      />
                      <Tooltip
                        contentStyle={tipStyle}
                        formatter={(v: unknown, n: unknown) => [money(Number(v)), String(n)]}
                      />
                      <Legend wrapperStyle={{ fontSize: 12 }} />
                      <Bar
                        dataKey="prev"
                        name="الفترة السابقة"
                        fill="#CBD5E1"
                        radius={[8, 8, 0, 0]}
                      />
                      <Bar dataKey="now" name="الفترة الحالية" radius={[8, 8, 0, 0]}>
                        <Cell fill={PALETTE.purple} />
                        <Cell fill={PALETTE.green} />
                        <LabelList dataKey="pct" content={Bubble} />
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </Card>
            <Card
              title="تطور الأداء المالي"
              icon={<LineIcon className="size-5" style={{ color: PALETTE.blue }} />}
              actions={
                <div className="flex rounded-full bg-slate-100 p-0.5 text-[11px] font-bold print:hidden">
                  {[
                    { v: true, l: "تراكمي" },
                    { v: false, l: "شهري" },
                  ].map((o) => (
                    <button
                      key={o.l}
                      type="button"
                      onClick={() => setCumulative(o.v)}
                      className={cn(
                        "cursor-pointer rounded-full px-2.5 py-1",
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
                  <div className="h-[230px]">
                    <ResponsiveContainer width="100%" height="100%">
                      <LineChart
                        data={trendPts}
                        margin={{ top: 12, right: 8, left: 52, bottom: 0 }}
                      >
                        <CartesianGrid vertical={false} stroke="#EEF0F4" />
                        <XAxis
                          dataKey="label"
                          reversed
                          tick={{ fontSize: 11 }}
                          axisLine={false}
                          tickLine={false}
                        />
                        <YAxis
                          orientation="right"
                          tickFormatter={(v: number) => short(v)}
                          tick={{ fontSize: 11 }}
                          axisLine={false}
                          tickLine={false}
                          width={48}
                        />
                        <Tooltip
                          contentStyle={tipStyle}
                          formatter={(v: unknown, n: unknown) => [money(Number(v)), String(n)]}
                        />
                        <Legend wrapperStyle={{ fontSize: 12 }} />
                        {(
                          [
                            ["revenue", "الإيرادات", PALETTE.purple],
                            ["expenses", "المصروفات", PALETTE.blue],
                            ["net", "صافي الربح", PALETTE.green],
                          ] as const
                        ).map(([k, n, c]) => (
                          <Line
                            key={k}
                            dataKey={k}
                            name={n}
                            stroke={c}
                            strokeWidth={2.5}
                            dot={{ r: 3 }}
                            isAnimationActive={false}
                          >
                            <LabelList
                              dataKey={k}
                              content={(p: {
                                x?: unknown;
                                y?: unknown;
                                index?: unknown;
                                value?: unknown;
                              }) => EndLabel(p, trendPts.length - 1, c)}
                            />
                          </Line>
                        ))}
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                  {trendRange.from !== from && (
                    <p className="mt-1 text-[11px] text-slate-400">
                      الفترة أقل من 3 شهور، فالرسم بيعرض الشهور اللي فيها قيود لحد {dmy(to)}.
                    </p>
                  )}
                </>
              )}
            </Card>
          </div>

          {/* row 4: recommendations + insights */}
          <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)]">
            <section className="relative overflow-hidden rounded-2xl border border-emerald-200 bg-emerald-50 p-5">
              <h2 className="flex items-center gap-2 text-base font-bold text-emerald-800">
                <Lightbulb className="size-5" />
                توصيات مقترحة
              </h2>
              <p className="mt-1 text-[11px] text-emerald-700/80">
                اقتراحات مبنية على الأرقام اللي فوق — مش قرارات.
              </p>
              {story.recs.length === 0 ? (
                <p className="mt-3 text-sm text-emerald-800">مفيش توصيات للفترة دي.</p>
              ) : (
                <ul className="mt-3 space-y-2 pb-6 sm:pb-0 sm:pl-24">
                  {story.recs.map((r) => (
                    <li key={r} className="flex items-start gap-2 text-sm text-emerald-900">
                      <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-emerald-600" />
                      {r}
                    </li>
                  ))}
                </ul>
              )}
              <svg
                aria-hidden
                viewBox="0 0 80 60"
                className="pointer-events-none absolute bottom-3 left-3 h-16 w-20 opacity-60"
              >
                {[14, 24, 36, 50].map((h, i) => (
                  <rect
                    key={h}
                    x={4 + i * 19}
                    y={58 - h}
                    width={13}
                    height={h}
                    rx={3}
                    fill="#34D399"
                  />
                ))}
              </svg>
            </section>
            <section className="rounded-2xl border border-violet-200 bg-violet-50/70 p-5">
              <h2 className="flex items-center gap-2 text-base font-bold text-violet-900">
                <Sparkles className="size-5" />
                أبرز الاستنتاجات
              </h2>
              {story.insights.length === 0 ? (
                <p className="mt-3 text-sm text-violet-900">مفيش أرقام كفاية لاستنتاجات.</p>
              ) : (
                <div className="mt-3 grid gap-3 md:grid-cols-3">
                  {story.insights.map((x) => {
                    const I =
                      x.icon === "expense"
                        ? Receipt
                        : x.icon === "growth"
                          ? TrendingUp
                          : x.icon === "revenue"
                            ? CircleDollarSign
                            : Wallet;
                    return (
                      <div key={x.text} className="rounded-xl bg-white/80 p-3">
                        <span className="grid size-9 place-items-center rounded-xl bg-violet-100 text-violet-700">
                          <I className="size-5" />
                        </span>
                        <p className="mt-2 text-sm leading-6">{x.text}</p>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          </div>

          {/* accounts detail (collapsible) */}
          <section
            className="rounded-2xl border bg-white shadow-[0_1px_3px_rgba(16,24,40,0.06)]"
            style={{ borderColor: PALETTE.border }}
          >
            <button
              type="button"
              onClick={() => setOpen((o) => !o)}
              aria-expanded={open}
              className="flex w-full cursor-pointer items-center justify-between p-4 text-right"
            >
              <span className="text-base font-bold">تفصيل الحسابات</span>
              <ChevronDown className={cn("size-5 transition-transform", open && "rotate-180")} />
            </button>
            {open && (
              <div
                className="overflow-x-auto border-t px-4 pb-4"
                style={{ borderColor: PALETTE.border }}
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
        <tr key={l.id} className="border-t" style={{ borderColor: PALETTE.border }}>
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
      <tr className="border-t bg-slate-50 font-bold" style={{ borderColor: PALETTE.border }}>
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
                style={{ borderColor: PALETTE.border }}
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
                  <ul className="divide-y" style={{ borderColor: PALETTE.border }}>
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
