// «المركز المالي» — everything under the three cards (owner 2026-12-15, «Valley X Financial Center — Exact UI/UX
// Redesign»): insight banner, the two doughnuts, the waterfall to the net, the history with its ranges, the accounts
// table and the informational note. Figures come only from `breakdown.ts` (= the cards' own lines); a click anywhere
// opens the drill-down drawer (`DrillDrawer.tsx`).
import { useEffect, useMemo, useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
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
import { toast } from "sonner";
import {
  ChevronLeft,
  ChevronRight,
  Download,
  Eye,
  Info,
  Lightbulb,
  PieChart as PieIcon,
  Search,
  TrendingUp,
  Waves,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { download } from "@/features/crm/excel";
import type { PositionNow, PositionPoint } from "./api";
import {
  assetNote,
  groups,
  inRange,
  insights,
  items,
  liabilityNote,
  pctOf,
  short,
  tableRows,
  totalOf,
  waterfall,
  COLORS,
  type Group,
  type Item,
  type Range,
  type Side,
  type WaterStep,
} from "./breakdown";
import type { DrillTarget } from "./DrillDrawer";
import { PALETTE, egp } from "./tokens";

const fmt = (v: number) =>
  new Intl.NumberFormat("en-EG", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(v);
const axis = { fontSize: 11, fill: PALETTE.muted } as const;
const tipStyle = {
  direction: "rtl" as const,
  borderRadius: 12,
  fontSize: 12,
  border: `1px solid ${PALETTE.border}`,
};

function Panel({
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
        <h2 className="flex items-center gap-2 text-base font-bold sm:text-lg">
          {icon}
          {title}
        </h2>
        {actions}
      </header>
      {children}
    </section>
  );
}

// ------------------------------------------------------------------ 2) insight banner
export function InsightBanner({ now }: { now: PositionNow }) {
  const list = useMemo(() => insights(now), [now]);
  const [i, setI] = useState(0);
  useEffect(() => {
    if (list.length < 2) return;
    const t = setInterval(() => setI((x) => (x + 1) % list.length), 9000);
    return () => clearInterval(t);
  }, [list.length]);
  if (list.length === 0) return null;
  const at = i % list.length;
  return (
    <div
      className="flex items-center gap-3 rounded-2xl border bg-gradient-to-l from-orange-50 to-white px-4 py-3 shadow-sm"
      style={{ borderColor: "#FED7AA" }}
      role="status"
      aria-live="polite"
    >
      <span className="grid size-9 shrink-0 place-items-center rounded-full bg-orange-100 text-orange-600">
        <Lightbulb className="size-5" />
      </span>
      <p className="min-w-0 flex-1 text-sm font-semibold leading-6 text-slate-700">{list[at]}</p>
      {list.length > 1 && (
        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            aria-label="السابق"
            onClick={() => setI((x) => (x - 1 + list.length) % list.length)}
            className="cursor-pointer rounded-full p-1 text-slate-500 hover:bg-orange-100"
          >
            <ChevronRight className="size-4" />
          </button>
          <span className="text-[11px] tabular-nums text-slate-400">
            {at + 1}/{list.length}
          </span>
          <button
            type="button"
            aria-label="التالي"
            onClick={() => setI((x) => (x + 1) % list.length)}
            className="cursor-pointer rounded-full p-1 text-slate-500 hover:bg-orange-100"
          >
            <ChevronLeft className="size-4" />
          </button>
        </div>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ 3/4) doughnuts
function Doughnut({
  side,
  now,
  onPick,
}: {
  side: Side;
  now: PositionNow;
  onPick: (t: DrillTarget) => void;
}) {
  const gs = groups(now, side);
  const total = totalOf(gs);
  const data = gs.filter((g) => g.total > 0.004);
  const pick = (g: Group) => onPick({ kind: "group", side, group: g.key });
  return (
    <Panel
      title={side === "asset" ? "توزيع أصول الشركة" : "توزيع التزامات الشركة"}
      icon={
        <PieIcon
          className="size-5"
          style={{ color: side === "asset" ? PALETTE.green : PALETTE.red }}
        />
      }
    >
      <div className="grid items-center gap-4 sm:grid-cols-[minmax(0,200px)_minmax(0,1fr)]">
        <div className="relative mx-auto aspect-square w-full max-w-[200px]">
          <ResponsiveContainer width="100%" height="100%">
            <PieChart>
              <Pie
                data={data}
                dataKey="total"
                nameKey="label"
                innerRadius="64%"
                outerRadius="98%"
                paddingAngle={data.length > 1 ? 2 : 0}
                stroke="none"
                startAngle={90}
                endAngle={-270}
                onClick={(_, idx) => data[idx] && pick(data[idx])}
                className="cursor-pointer"
                isAnimationActive={false}
              >
                {data.map((g) => (
                  <Cell key={g.key} fill={g.color} />
                ))}
              </Pie>
              <Tooltip
                contentStyle={tipStyle}
                formatter={(v: unknown, name: unknown) => [
                  `${egp(Number(v))} · ${pctOf(Number(v), total)}%`,
                  String(name),
                ]}
              />
            </PieChart>
          </ResponsiveContainer>
          <div className="pointer-events-none absolute inset-0 grid place-items-center text-center">
            <div>
              <p className="text-xl font-extrabold tabular-nums" dir="ltr">
                {short(total)}
              </p>
              <p className="text-[11px] font-semibold text-slate-400">EGP</p>
              <p className="text-[11px] text-slate-500">
                {side === "asset" ? "إجمالي الأصول" : "إجمالي الخصوم"}
              </p>
            </div>
          </div>
        </div>
        <ul className="min-w-0 space-y-1">
          {gs.map((g) => (
            <li key={g.key}>
              <button
                type="button"
                onClick={() => pick(g)}
                className="flex w-full cursor-pointer items-center gap-2 rounded-xl px-2 py-2 text-right hover:bg-slate-50"
              >
                <span className="size-3 shrink-0 rounded-full" style={{ background: g.color }} />
                <span className="min-w-0 flex-1 truncate text-sm font-semibold">{g.label}</span>
                <span className="shrink-0 text-left">
                  <b dir="ltr" className="block text-sm tabular-nums">
                    {egp(g.total)}
                  </b>
                  <span className="block text-[11px] text-slate-500 tabular-nums">
                    {pctOf(g.total, total)}%
                  </span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      </div>
      <p
        className={cn(
          "mt-3 flex items-start gap-2 rounded-xl px-3 py-2 text-xs leading-6",
          side === "asset" ? "bg-emerald-50 text-emerald-800" : "bg-red-50 text-red-800",
        )}
      >
        <Info className="mt-1 size-4 shrink-0" />
        {side === "asset" ? assetNote(now) : liabilityNote(now)}
      </p>
      <div className="mt-3 flex justify-end">
        <button
          type="button"
          onClick={() => data[0] && pick([...data].sort((a, b) => b.total - a.total)[0]!)}
          className="inline-flex cursor-pointer items-center gap-1 rounded-full border px-3 py-1.5 text-xs font-bold text-slate-600 hover:bg-slate-50"
        >
          <Eye className="size-4" /> عرض التفاصيل
        </button>
      </div>
    </Panel>
  );
}

export function Doughnuts({ now, onPick }: { now: PositionNow; onPick: (t: DrillTarget) => void }) {
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Doughnut side="asset" now={now} onPick={onPick} />
      <Doughnut side="liability" now={now} onPick={onPick} />
    </div>
  );
}

// ------------------------------------------------------------------ 5) waterfall
type WRow = WaterStep & { top: number; next: number | null };

/** the visible bar + a dashed connector to the next step's start level (RTL: the next step is on the left) */
function WaterShape(props: {
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  payload?: WRow;
  yOf?: (v: number) => number;
}) {
  const { x = 0, y = 0, width = 0, height = 0, payload, yOf } = props;
  if (!payload) return null;
  const h = Math.max(height, 2);
  const yy = height < 2 ? y - (2 - height) : y;
  return (
    <g className="cursor-pointer">
      <rect x={x} y={yy} width={width} height={h} rx={6} fill={payload.color} />
      {payload.next !== null && yOf && (
        <line
          x1={x}
          x2={x - width * 0.5 - 2}
          y1={yOf(payload.next)}
          y2={yOf(payload.next)}
          stroke="#94A3B8"
          strokeDasharray="4 3"
        />
      )}
    </g>
  );
}

export function Waterfall({ now, onPick }: { now: PositionNow; onPick: (t: DrillTarget) => void }) {
  const rows: WRow[] = useMemo(() => {
    const s = waterfall(now);
    return s.map((x, i) => ({
      ...x,
      top: x.base + x.value,
      next: i < s.length - 1 ? x.after : null,
    }));
  }, [now]);
  const max = Math.max(...rows.map((r) => r.top), 0);
  const min = Math.min(...rows.map((r) => r.base), 0);
  const H = 300;
  const M = { top: 28, bottom: 8 };
  const plot = H - M.top - M.bottom - 30; // 30 = x axis
  const yOf = (v: number) => M.top + ((max - v) / (max - min || 1)) * plot;
  const pick = (r: WRow) =>
    onPick(r.side && r.group ? { kind: "group", side: r.side, group: r.group } : { kind: "net" });
  return (
    <Panel
      title="كيف تكوّن صافي المركز المالي؟"
      icon={<Waves className="size-5" style={{ color: PALETTE.orange }} />}
      actions={
        <span className="flex flex-wrap gap-3 text-[11px] text-slate-500">
          <span className="flex items-center gap-1">
            <i className="size-2.5 rounded-sm bg-emerald-500" /> يزوّد الصافي (أصول)
          </span>
          <span className="flex items-center gap-1">
            <i className="size-2.5 rounded-sm bg-red-500" /> ينقّص الصافي (خصوم)
          </span>
          <span className="flex items-center gap-1">
            <i className="size-2.5 rounded-sm" style={{ background: COLORS.net }} /> الصافي النهائي
          </span>
        </span>
      }
    >
      <div className="overflow-x-auto">
        <div className="min-w-[640px]" style={{ height: H }}>
          <ResponsiveContainer width="100%" height="100%">
            <BarChart
              data={rows}
              margin={{ top: M.top, right: 8, left: 8, bottom: M.bottom }}
              barCategoryGap="28%"
            >
              <CartesianGrid vertical={false} stroke="#EEF0F5" />
              <XAxis
                dataKey="label"
                reversed
                tick={{ ...axis, fontSize: 11 }}
                interval={0}
                tickLine={false}
                axisLine={false}
                height={30}
              />
              <YAxis hide domain={[min, max]} reversed={false} />
              <Tooltip
                cursor={{ fill: "rgba(148,163,184,0.08)" }}
                contentStyle={tipStyle}
                content={({ active, payload }) => {
                  const r = active ? (payload?.[0]?.payload as WRow | undefined) : undefined;
                  if (!r) return null;
                  return (
                    <div className="rounded-xl border bg-white p-3 text-xs shadow" dir="rtl">
                      <p className="mb-1 font-bold">{r.label}</p>
                      <p>
                        {r.kind === "total" ? "الصافي" : r.kind === "up" ? "يضاف" : "يطرح"}:{" "}
                        <b dir="ltr">{egp(Math.abs(r.amount))}</b>
                      </p>
                      {r.kind !== "total" && (
                        <p className="text-slate-500">
                          بعدها: <bdi dir="ltr">{egp(r.after)}</bdi>
                        </p>
                      )}
                      <p className="mt-1 text-[10px] text-slate-400">اضغط للتفاصيل</p>
                    </div>
                  );
                }}
              />
              <Bar dataKey="base" stackId="w" fill="transparent" isAnimationActive={false} />
              <Bar
                dataKey="value"
                stackId="w"
                isAnimationActive={false}
                onClick={(d) => pick(d as unknown as WRow)}
                shape={(p: unknown) => <WaterShape {...(p as object)} yOf={yOf} />}
                label={(p: { x?: number; y?: number; width?: number; index?: number }) => {
                  const r = rows[p.index ?? 0];
                  if (!r) return <g />;
                  const txt = r.kind === "down" ? `(${short(r.value)})` : short(r.value);
                  return (
                    <text
                      x={(p.x ?? 0) + (p.width ?? 0) / 2}
                      y={(p.y ?? 0) - 8}
                      textAnchor="middle"
                      fontSize={11}
                      fontWeight={700}
                      fill={
                        r.kind === "down" ? "#B91C1C" : r.kind === "total" ? COLORS.net : "#334155"
                      }
                      direction="ltr"
                    >
                      {txt}
                    </text>
                  );
                }}
              />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>
      <p className="mt-2 text-[11px] text-slate-500">
        الأعمدة تبدأ من صفر وتطلع بالأصول، وبعدين تنزل بالالتزامات لحد الصافي{" "}
        <bdi dir="ltr" className="font-bold">
          {egp(rows.at(-1)?.amount ?? 0)}
        </bdi>{" "}
        = كارت الصافي. القيم بين قوسين بتتطرح.
      </p>
    </Panel>
  );
}

// ------------------------------------------------------------------ 6) history
const RANGES: { kind: "30" | "90" | "180"; label: string }[] = [
  { kind: "30", label: "30 يوم" },
  { kind: "90", label: "90 يوم" },
  { kind: "180", label: "180 يوم" },
];

export function History({
  series,
  today,
  beforeNetting = false,
}: {
  series: readonly PositionPoint[];
  today: string;
  /** the history is gross (the netting migration is not applied yet): say so */
  beforeNetting?: boolean;
}) {
  const first = useMemo(() => [...series].map((p) => p.day).sort()[0] ?? today, [series, today]);
  const [r, setR] = useState<Range>({ kind: "30" });
  const [from, setFrom] = useState(first);
  const [to, setTo] = useState(today);
  const pts = useMemo(() => inRange(series, today, r), [series, today, r]);
  const last = pts.at(-1);
  const wantFrom = (() => {
    if (r.kind === "custom") return r.from;
    const d = new Date(`${today}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() - (Number(r.kind) - 1));
    return d.toISOString().slice(0, 10);
  })();
  const clipped = wantFrom < first;
  const day = (d: string) => d.slice(5).split("-").reverse().join("/");
  const lines = [
    { key: "assets", label: "الأصول", color: PALETTE.green },
    { key: "liabilities", label: "الخصوم", color: PALETTE.red },
    { key: "net", label: "الصافي", color: COLORS.net },
  ] as const;
  return (
    <Panel
      title={
        beforeNetting
          ? "تطور المركز المالي عبر الزمن (قبل المقاصة)"
          : "تطور المركز المالي عبر الزمن"
      }
      icon={<TrendingUp className="size-5" style={{ color: PALETTE.blue }} />}
      actions={
        <div className="flex flex-wrap items-center gap-1.5">
          {RANGES.map((x) => (
            <button
              key={x.kind}
              type="button"
              onClick={() => setR({ kind: x.kind })}
              className={cn(
                "cursor-pointer rounded-full border px-3 py-1 text-xs font-bold",
                r.kind === x.kind
                  ? "border-orange-500 bg-orange-500 text-white"
                  : "border-slate-200 bg-white text-slate-600 hover:bg-orange-50",
              )}
            >
              {x.label}
            </button>
          ))}
          <button
            type="button"
            onClick={() => setR({ kind: "custom", from, to })}
            className={cn(
              "cursor-pointer rounded-full border px-3 py-1 text-xs font-bold",
              r.kind === "custom"
                ? "border-orange-500 bg-orange-500 text-white"
                : "border-slate-200 bg-white text-slate-600 hover:bg-orange-50",
            )}
          >
            فترة مخصصة
          </button>
        </div>
      }
    >
      {r.kind === "custom" && (
        <div className="mb-3 flex flex-wrap items-center gap-2 text-xs">
          <label className="flex items-center gap-1">
            من
            <input
              type="date"
              value={from}
              min={first}
              max={to}
              onChange={(e) => {
                setFrom(e.target.value);
                if (e.target.value) setR({ kind: "custom", from: e.target.value, to });
              }}
              className="rounded-lg border px-2 py-1"
            />
          </label>
          <label className="flex items-center gap-1">
            إلى
            <input
              type="date"
              value={to}
              min={from}
              max={today}
              onChange={(e) => {
                setTo(e.target.value);
                if (e.target.value) setR({ kind: "custom", from, to: e.target.value });
              }}
              className="rounded-lg border px-2 py-1"
            />
          </label>
        </div>
      )}
      {beforeNetting && (
        <p className="mb-2 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">
          الرسم ده لسه بالأرقام قبل المقاصة — خط الصافي هو هو في الحالتين.
        </p>
      )}
      {last && (
        <div className="mb-2 flex flex-wrap gap-2">
          {lines.map((l) => (
            <span
              key={l.key}
              className="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs"
              style={{ borderColor: `${l.color}55`, background: `${l.color}10` }}
            >
              <i className="size-2 rounded-full" style={{ background: l.color }} />
              {l.label}
              <b dir="ltr" className="tabular-nums">
                {short(last[l.key])}
              </b>
            </span>
          ))}
        </div>
      )}
      {pts.length === 0 ? (
        <p className="py-10 text-center text-sm text-muted-foreground">
          مفيش بيانات مسجلة في الفترة دي.
        </p>
      ) : (
        <div className="h-[280px]">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={pts} margin={{ top: 8, right: 8, left: 8, bottom: 0 }}>
              <CartesianGrid vertical={false} stroke="#EEF0F5" />
              <XAxis
                dataKey="day"
                tickFormatter={day}
                tick={axis}
                tickLine={false}
                axisLine={false}
                minTickGap={24}
              />
              <YAxis
                tickFormatter={(v: number) => short(v)}
                tick={axis}
                tickLine={false}
                axisLine={false}
                width={56}
                orientation="right"
              />
              <Tooltip
                contentStyle={tipStyle}
                labelFormatter={(d: unknown) => String(d).split("-").reverse().join("/")}
                formatter={(v: unknown, name: unknown) => [egp(Number(v)), String(name)]}
              />
              <Legend iconType="circle" wrapperStyle={{ fontSize: 12 }} />
              {lines.map((l) => (
                <Line
                  key={l.key}
                  type="monotone"
                  dataKey={l.key}
                  name={l.label}
                  stroke={l.color}
                  strokeWidth={2.5}
                  dot={pts.length <= 31 ? { r: 2 } : false}
                  activeDot={{ r: 5 }}
                  isAnimationActive={false}
                />
              ))}
            </LineChart>
          </ResponsiveContainer>
        </div>
      )}
      <p className="mt-2 text-[11px] text-slate-500">
        كل نقطة يوم مسجل فعلاً (آخر اليوم)، محسوب بنفس قواعد الكروت. البيانات بتبدأ من{" "}
        {first.split("-").reverse().join("/")}
        {clipped
          ? " — الفترة المختارة أطول من البيانات المتاحة، فبتظهر من أول يوم بس (مفيش أرقام متخترعة)."
          : "."}
      </p>
    </Panel>
  );
}

// ------------------------------------------------------------------ 7) accounts table
const PAGE = 10;

async function exportExcel(rows: Item[], assets: number, liab: number, day: string) {
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("تفصيل الحسابات", {
    views: [{ rightToLeft: true, state: "frozen", ySplit: 1 }],
  });
  const head = [
    "الحساب / البند",
    "كود الحساب",
    "النوع",
    "المجموعة",
    "الرصيد (EGP)",
    "% من الإجمالي",
    "طريقة الحساب",
  ];
  ws.addRow(head);
  ws.getRow(1).font = { bold: true };
  ws.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFDEEE5" } };
  for (const r of rows) {
    const tot = r.side === "asset" ? assets : liab;
    ws.addRow([
      r.label,
      r.code ?? "—",
      r.side === "asset" ? "أصول" : "خصوم",
      groupLabel(r),
      r.value,
      pctOf(r.value, tot) / 100,
      r.how,
    ]);
  }
  ws.addRow([]);
  ws.addRow(["إجمالي الأصول", "", "", "", assets]);
  ws.addRow(["إجمالي الخصوم", "", "", "", liab]);
  ws.addRow(["الصافي", "", "", "", Math.round((assets - liab) * 100) / 100]);
  ws.getColumn(5).numFmt = "#,##0.00";
  ws.getColumn(6).numFmt = "0.0%";
  [36, 18, 8, 22, 18, 12, 70].forEach((w, i) => (ws.getColumn(i + 1).width = w));
  const buf = await wb.xlsx.writeBuffer();
  download(
    new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }),
    `المركز المالي - تفصيل الحسابات ${day}.xlsx`,
  );
}

const GROUP_LABELS: Record<string, string> = {
  "asset:suppliers": "أرصدة لدى الموردين",
  "asset:customers": "أرصدة لدى العملاء",
  "asset:cash": "البنوك والخزائن",
  "liability:customers": "أرصدة عملاء لدى الشركة",
  "liability:suppliers": "مستحقات للموردين",
  "liability:staff": "المرتبات والضرائب",
  "liability:partner": "قرض من الشريك",
};
const groupLabel = (r: Item) => GROUP_LABELS[`${r.side}:${r.group}`] ?? "";

export function AccountsTable({
  now,
  onPick,
}: {
  now: PositionNow;
  onPick: (t: DrillTarget) => void;
}) {
  const all = useMemo(() => items(now), [now]);
  const assets = totalOf(groups(now, "asset"));
  const liab = totalOf(groups(now, "liability"));
  const [q, setQ] = useState("");
  const [type, setType] = useState<Side | "all">("all");
  const [page, setPage] = useState(0);
  const [busy, setBusy] = useState(false);
  const rows = useMemo(() => tableRows(all, q, type), [all, q, type]);
  const pages = Math.max(1, Math.ceil(rows.length / PAGE));
  const at = Math.min(page, pages - 1);
  const shown = rows.slice(at * PAGE, at * PAGE + PAGE);
  return (
    <Panel
      title="تفصيل الحسابات"
      actions={
        <button
          type="button"
          disabled={busy}
          onClick={() => {
            setBusy(true);
            exportExcel(rows, assets, liab, now.day)
              .catch(() => toast.error("تعذر التصدير"))
              .finally(() => setBusy(false));
          }}
          className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-bold text-emerald-700 hover:bg-emerald-100 disabled:opacity-60"
        >
          <Download className="size-4" /> تصدير Excel
        </button>
      }
    >
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <label className="flex min-w-[200px] flex-1 items-center gap-2 rounded-xl border px-3 py-1.5">
          <Search className="size-4 text-slate-400" />
          <input
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setPage(0);
            }}
            placeholder="بحث بالبند أو الكود…"
            className="w-full bg-transparent text-sm outline-none"
          />
        </label>
        <div className="inline-flex gap-1 rounded-full bg-slate-100 p-1">
          {(
            [
              ["all", "الكل"],
              ["asset", "أصول"],
              ["liability", "خصوم"],
            ] as const
          ).map(([k, l]) => (
            <button
              key={k}
              type="button"
              onClick={() => {
                setType(k);
                setPage(0);
              }}
              className={cn(
                "cursor-pointer rounded-full px-3 py-1 text-xs font-bold",
                type === k ? "bg-white text-orange-600 shadow-sm" : "text-slate-500",
              )}
            >
              {l}
            </button>
          ))}
        </div>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[720px] text-sm">
          <thead>
            <tr className="border-b bg-slate-50 text-xs text-slate-500">
              <th className="px-3 py-2 text-right font-semibold">الحساب / البند</th>
              <th className="px-3 py-2 text-right font-semibold">كود الحساب</th>
              <th className="px-3 py-2 text-right font-semibold">النوع</th>
              <th className="px-3 py-2 text-left font-semibold">الرصيد (EGP)</th>
              <th className="px-3 py-2 text-left font-semibold">% من الإجمالي</th>
              <th className="px-3 py-2 text-center font-semibold">إجراءات</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((r) => {
              const tot = r.side === "asset" ? assets : liab;
              return (
                <tr
                  key={r.key}
                  onClick={() => onPick({ kind: "item", key: r.key })}
                  className="cursor-pointer border-b last:border-0 hover:bg-orange-50/40"
                >
                  <td className="px-3 py-2.5">
                    <p className="font-semibold">{r.label}</p>
                    <p className="text-[11px] text-slate-400">{groupLabel(r)}</p>
                  </td>
                  <td className="px-3 py-2.5 text-xs text-slate-500" dir="ltr">
                    {r.code ?? "—"}
                  </td>
                  <td className="px-3 py-2.5">
                    <span
                      className={cn(
                        "rounded-full px-2 py-0.5 text-[11px] font-bold",
                        r.side === "asset"
                          ? "bg-emerald-50 text-emerald-700"
                          : "bg-red-50 text-red-700",
                      )}
                    >
                      {r.side === "asset" ? "أصول" : "خصوم"}
                    </span>
                  </td>
                  <td className="px-3 py-2.5 text-left font-bold tabular-nums" dir="ltr">
                    {fmt(r.value)}
                  </td>
                  <td className="px-3 py-2.5 text-left tabular-nums">
                    <div className="flex items-center justify-end gap-2">
                      <span className="h-1.5 w-14 overflow-hidden rounded-full bg-slate-100">
                        <span
                          className="block h-full rounded-full"
                          style={{
                            width: `${Math.min(100, pctOf(r.value, tot))}%`,
                            background: r.side === "asset" ? PALETTE.green : PALETTE.red,
                          }}
                        />
                      </span>
                      {pctOf(r.value, tot)}%
                    </div>
                  </td>
                  <td className="px-3 py-2.5 text-center">
                    <span className="inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-bold text-slate-600">
                      <Eye className="size-3.5" /> عرض التفاصيل
                    </span>
                  </td>
                </tr>
              );
            })}
            {shown.length === 0 && (
              <tr>
                <td colSpan={6} className="py-8 text-center text-sm text-muted-foreground">
                  مفيش بنود مطابقة.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <footer className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
        <span>
          {rows.length} بند · الأصول <bdi dir="ltr">{egp(assets)}</bdi> · الخصوم{" "}
          <bdi dir="ltr">{egp(liab)}</bdi>
        </span>
        {pages > 1 && (
          <div className="flex items-center gap-1">
            <button
              type="button"
              disabled={at === 0}
              onClick={() => setPage(at - 1)}
              className="cursor-pointer rounded-full border px-2 py-1 disabled:opacity-40"
            >
              السابق
            </button>
            <span className="tabular-nums">
              {at + 1} / {pages}
            </span>
            <button
              type="button"
              disabled={at >= pages - 1}
              onClick={() => setPage(at + 1)}
              className="cursor-pointer rounded-full border px-2 py-1 disabled:opacity-40"
            >
              التالي
            </button>
          </div>
        )}
      </footer>
    </Panel>
  );
}

// ------------------------------------------------------------------ 8) note
export function FutureCostNote({ amount, missing }: { amount: number; missing: number }) {
  if (amount <= 0 && missing <= 0) return null;
  return (
    <div className="flex items-start gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
      <Info className="mt-0.5 size-5 shrink-0" />
      <div className="space-y-1">
        <p className="font-bold">
          ملحوظة: تكاليف الموردين لحجوزات لم يبدأ تنفيذها <bdi dir="ltr">{egp(amount)}</bdi>
        </p>
        <p className="text-xs leading-6">
          الرقم ده للعلم بس، ومش مضاف تاني في الخصوم ولا في الصافي — هيدخل الخصوم أول ما الحجز يبدأ
          تنفيذ.
          {missing > 0 && ` (${missing} حجز تكلفته لسه ما اتسجلتش فمش محسوب.)`}
        </p>
      </div>
    </div>
  );
}
