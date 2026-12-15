// Valley X finance charts (Recharts, owner's design sheets 2026-12-15): a thick gradient donut with its legend
// table, a trend chart with a soft area and coloured end tags, and current-vs-previous bars with change bubbles.
// Interactive (tooltips, clicks); data comes from the caller.
import { useId, type ReactNode } from "react";
import {
  Area,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  LabelList,
  Line,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { cn } from "@/lib/utils";
import { SERIES, VX, compact } from "./palette";

const tip = {
  direction: "rtl" as const,
  borderRadius: 12,
  fontSize: 12,
  border: `1px solid ${VX.border}`,
  boxShadow: "0 8px 24px -12px rgba(16,24,40,.25)",
};
const nf = new Intl.NumberFormat("en-EG", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export type DonutSlice = { key: string; label: string; value: number; pct: number };

/** donut + legend table (dot · amount · name · %); a click on a slice or row calls `onPick` */
export function DonutChart({
  data,
  centerLabel,
  unit = "EGP",
  money,
  onPick,
  empty = "مفيش قيود في الفترة دي.",
}: {
  data: DonutSlice[];
  centerLabel: string;
  unit?: string;
  money: (v: number) => string;
  onPick?: (s: DonutSlice) => void;
  empty?: string;
}) {
  const u = useId().replace(/:/g, "");
  const total = data.reduce((s, x) => s + x.value, 0);
  if (!data.length) return <p className="py-10 text-center text-sm text-slate-400">{empty}</p>;
  const color = (i: number) => (i === 0 ? `url(#${u}g)` : SERIES[i % SERIES.length]);
  const dot = (i: number) => SERIES[i % SERIES.length];
  return (
    <div className="grid items-center gap-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,210px)]">
      <ul className="order-2 min-w-0 divide-y sm:order-1" style={{ borderColor: VX.line }}>
        {data.map((s, i) => (
          <li key={s.key}>
            <button
              type="button"
              onClick={() => onPick?.(s)}
              className="grid w-full cursor-pointer grid-cols-[auto_auto_minmax(0,1fr)_auto] items-center gap-3 px-1 py-2 text-right hover:bg-slate-50"
            >
              <span className="size-3 rounded-full" style={{ background: dot(i) }} />
              <b dir="ltr" className="text-[13px] tabular-nums text-slate-800">
                {nf.format(s.value)}
              </b>
              <span className="truncate text-[13px] text-slate-600">{s.label}</span>
              <span dir="ltr" className="text-[13px] font-bold tabular-nums text-slate-700">
                {s.pct}%
              </span>
            </button>
          </li>
        ))}
      </ul>
      <div className="relative order-1 mx-auto aspect-square w-full max-w-[210px] sm:order-2">
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <defs>
              <linearGradient id={`${u}g`} x1="0" y1="0" x2="1" y2="1">
                <stop offset="0" stopColor="#C084FC" />
                <stop offset="1" stopColor="#7C3AED" />
              </linearGradient>
            </defs>
            <Pie
              data={data}
              dataKey="value"
              nameKey="label"
              innerRadius="68%"
              outerRadius="100%"
              paddingAngle={data.length > 1 ? 1.5 : 0}
              cornerRadius={4}
              stroke="none"
              startAngle={90}
              endAngle={-270}
              onClick={(_, i) => data[i] && onPick?.(data[i])}
              className="cursor-pointer"
              isAnimationActive={false}
            >
              {data.map((s, i) => (
                <Cell key={s.key} fill={color(i)} />
              ))}
            </Pie>
            <Tooltip
              contentStyle={tip}
              formatter={(v: unknown, n: unknown) => [
                `${money(Number(v))} · ${total ? Math.round((Number(v) / total) * 1000) / 10 : 0}%`,
                String(n),
              ]}
            />
          </PieChart>
        </ResponsiveContainer>
        <div className="pointer-events-none absolute inset-0 grid place-items-center text-center">
          <div>
            <p
              dir="ltr"
              className="text-[24px] font-black leading-none tabular-nums"
              style={{ color: VX.ink }}
            >
              {compact(total)}
            </p>
            <p className="mt-1 text-xs font-bold text-slate-700">{unit}</p>
            <p className="text-xs font-bold text-slate-700">{centerLabel}</p>
          </div>
        </div>
      </div>
    </div>
  );
}

export type TrendSeries = { key: string; label: string; color: string; area?: boolean };

function EndTag(
  p: { x?: unknown; y?: unknown; index?: unknown; value?: unknown },
  last: number,
  color: string,
) {
  if (p.index !== last || typeof p.value !== "number") return null;
  const x = Number(p.x);
  const y = Number(p.y);
  return (
    <g>
      <rect x={x + 8} y={y - 11} width={56} height={22} rx={11} fill={color} />
      <text x={x + 36} y={y + 4} textAnchor="middle" fontSize={11} fontWeight={800} fill="#fff">
        {compact(p.value)}
      </text>
    </g>
  );
}

/** lines over months (time runs left → right like the design), the first `area` series with a soft fill, value tags at the end */
export function TrendChart({
  data,
  xKey,
  series,
  money,
  height = 240,
}: {
  data: Record<string, string | number>[];
  xKey: string;
  series: TrendSeries[];
  money: (v: number) => string;
  height?: number;
}) {
  const u = useId().replace(/:/g, "");
  const last = data.length - 1;
  return (
    <div>
      <div style={{ height }}>
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={data} margin={{ top: 14, right: 70, left: 0, bottom: 0 }}>
            <defs>
              {series.map((s) => (
                <linearGradient key={s.key} id={`${u}${s.key}`} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0" stopColor={s.color} stopOpacity={0.22} />
                  <stop offset="1" stopColor={s.color} stopOpacity={0} />
                </linearGradient>
              ))}
            </defs>
            <CartesianGrid vertical={false} stroke={VX.line} />
            <XAxis
              dataKey={xKey}
              tick={{ fontSize: 11, fill: "#374151" }}
              axisLine={false}
              tickLine={false}
            />
            <YAxis
              orientation="left"
              tickFormatter={(v: number) => compact(v)}
              tick={{ fontSize: 11, fill: "#374151" }}
              axisLine={false}
              tickLine={false}
              width={44}
            />
            <Tooltip
              contentStyle={tip}
              formatter={(v: unknown, n: unknown) => [money(Number(v)), String(n)]}
            />
            {series
              .filter((s) => s.area)
              .map((s) => (
                <Area
                  key={`a${s.key}`}
                  dataKey={s.key}
                  fill={`url(#${u}${s.key})`}
                  stroke="none"
                  isAnimationActive={false}
                  legendType="none"
                  tooltipType="none"
                />
              ))}
            {series.map((s) => (
              <Line
                key={s.key}
                dataKey={s.key}
                name={s.label}
                stroke={s.color}
                strokeWidth={2.5}
                dot={{ r: 3.5, strokeWidth: 2, fill: "#fff" }}
                activeDot={{ r: 5 }}
                isAnimationActive={false}
              >
                <LabelList
                  dataKey={s.key}
                  content={(p: { x?: unknown; y?: unknown; index?: unknown; value?: unknown }) =>
                    EndTag(p, last, s.color)
                  }
                />
              </Line>
            ))}
          </ComposedChart>
        </ResponsiveContainer>
      </div>
      <Legend items={series.map((s) => ({ label: s.label, color: s.color }))} ring />
    </div>
  );
}

/** chart legend: a ring (or a dot) + label */
export function Legend({
  items,
  ring,
}: {
  items: { label: string; color: string }[];
  ring?: boolean;
}) {
  return (
    <ul className="mt-2 flex flex-wrap justify-center gap-x-6 gap-y-1 text-[13px] font-semibold text-slate-700">
      {items.map((i) => (
        <li key={i.label} className="flex items-center gap-1.5">
          <span
            className="size-3.5 rounded-full"
            style={ring ? { border: `3px solid ${i.color}` } : { background: i.color }}
          />
          {i.label}
        </li>
      ))}
    </ul>
  );
}

export type CompareGroup = {
  label: string;
  prev: number;
  now: number;
  /** % change; null = no bubble */
  pct: number | null;
  /** the current bar's colour */
  color: string;
  /** the bubble is green when this is good news */
  good: boolean | null;
};

function Bubble(
  p: { x?: unknown; y?: unknown; width?: unknown; value?: unknown; index?: unknown },
  groups: CompareGroup[],
) {
  const g = groups[Number(p.index)];
  if (!g || g.pct === null) return null;
  const x = Number(p.x) + Number(p.width) / 2 - 18;
  const y = Number(p.y) - 40;
  const good = g.good === null ? g.pct >= 0 : g.good;
  return (
    <g>
      <rect
        x={x - 32}
        y={y - 13}
        width={64}
        height={26}
        rx={13}
        fill={good ? "#DCFCE7" : "#FFE4E6"}
      />
      <text
        x={x}
        y={y + 5}
        textAnchor="middle"
        fontSize={13}
        fontWeight={800}
        fill={good ? VX.green : VX.red}
        direction="ltr"
      >
        {`${g.pct > 0 ? "+" : ""}${g.pct}%`}
      </text>
    </g>
  );
}

/** grey «previous» bar next to a coloured «current» bar per group, values on top, change bubble above */
export function ComparisonBars({
  groups,
  money,
  prevLabel = "الفترة السابقة",
  nowLabel = "الفترة الحالية",
  height = 230,
}: {
  groups: CompareGroup[];
  money: (v: number) => string;
  prevLabel?: string;
  nowLabel?: string;
  height?: number;
}) {
  const u = useId().replace(/:/g, "");
  const valueLabel = (p: {
    x?: unknown;
    y?: unknown;
    width?: unknown;
    value?: unknown;
  }): ReactNode => {
    if (typeof p.value !== "number") return null;
    return (
      <text
        x={Number(p.x) + Number(p.width) / 2}
        y={Number(p.y) - 8}
        textAnchor="middle"
        fontSize={13}
        fontWeight={800}
        fill={VX.ink}
      >
        {compact(p.value)}
      </text>
    );
  };
  return (
    <div>
      <div style={{ height }}>
        <ResponsiveContainer width="100%" height="100%">
          <BarChart
            data={groups}
            margin={{ top: 56, right: 8, left: 8, bottom: 0 }}
            barGap={6}
            barCategoryGap="22%"
          >
            <defs>
              {groups.map((g, i) => (
                <linearGradient key={g.label} id={`${u}${i}`} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0" stopColor={g.color} stopOpacity={0.75} />
                  <stop offset="1" stopColor={g.color} />
                </linearGradient>
              ))}
            </defs>
            <CartesianGrid vertical={false} stroke={VX.line} />
            <XAxis
              dataKey="label"
              tick={{ fontSize: 13, fill: "#374151", fontWeight: 600 }}
              axisLine={false}
              tickLine={false}
            />
            <YAxis hide />
            <Tooltip
              contentStyle={tip}
              cursor={{ fill: "#F8FAFC" }}
              formatter={(v: unknown, n: unknown) => [money(Number(v)), String(n)]}
            />
            <Bar
              dataKey="prev"
              name={prevLabel}
              fill={VX.prev}
              radius={[8, 8, 0, 0]}
              isAnimationActive={false}
            >
              <LabelList dataKey="prev" content={valueLabel} />
            </Bar>
            <Bar dataKey="now" name={nowLabel} radius={[8, 8, 0, 0]} isAnimationActive={false}>
              {groups.map((g, i) => (
                <Cell key={g.label} fill={`url(#${u}${i})`} />
              ))}
              <LabelList dataKey="now" content={valueLabel} />
              <LabelList
                dataKey="now"
                content={(p: {
                  x?: unknown;
                  y?: unknown;
                  width?: unknown;
                  value?: unknown;
                  index?: unknown;
                }) => Bubble(p, groups)}
              />
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
      <Legend
        items={[
          { label: nowLabel, color: VX.green },
          { label: prevLabel, color: "#9CA3AF" },
        ]}
      />
    </div>
  );
}

export type RankRow = {
  key: string;
  label: string;
  value: number;
  /** small second line (e.g. «هامش 12% · 3 حجوزات») */
  note?: string;
  /** overrides the bar colour (default: green when ≥ 0, red when < 0) */
  color?: string;
};

/** horizontal ranking bars (biggest first, as given), a loss in red growing the other way from the same axis;
 *  each row is a button when `onPick` is given (first used by «تحليل الربح», 2026-12-15) */
export function RankBars({
  rows,
  money,
  onPick,
  format = compact,
  empty = "مفيش بيانات في الفترة دي.",
}: {
  rows: RankRow[];
  money: (v: number) => string;
  onPick?: (r: RankRow) => void;
  /** the short value at the end of the bar (default «12.5K») */
  format?: (v: number) => string;
  empty?: string;
}) {
  if (!rows.length) return <p className="py-10 text-center text-sm text-slate-400">{empty}</p>;
  const max = Math.max(...rows.map((r) => Math.abs(r.value)), 0.01);
  const hasNeg = rows.some((r) => r.value < 0);
  return (
    <ul className="space-y-1.5">
      {rows.map((r, i) => {
        const w = `${Math.max((Math.abs(r.value) / max) * 100, 1.5)}%`;
        const color = r.color ?? (r.value < 0 ? VX.red : i === 0 ? VX.purple : VX.green);
        return (
          <li key={r.key}>
            <button
              type="button"
              onClick={() => onPick?.(r)}
              disabled={!onPick}
              className="grid w-full grid-cols-[1.5rem_minmax(0,9.5rem)_minmax(0,1fr)_auto] items-center gap-2 rounded-lg px-1 py-1 text-right enabled:cursor-pointer enabled:hover:bg-slate-50"
            >
              <span className="text-xs font-bold tabular-nums text-slate-400">{i + 1}</span>
              <span className="min-w-0">
                <span className="block truncate text-[13px] font-semibold text-slate-800">
                  {r.label}
                </span>
                {r.note && (
                  <span className="block truncate text-[11px] text-slate-400">{r.note}</span>
                )}
              </span>
              <span className={cn("flex h-3.5", hasNeg && "grid grid-cols-2")}>
                {hasNeg ? (
                  <>
                    <span className="flex justify-end">
                      {r.value < 0 && (
                        <span
                          className="h-full rounded-s-full"
                          style={{ width: w, background: color }}
                        />
                      )}
                    </span>
                    <span className="flex border-s" style={{ borderColor: VX.prev }}>
                      {r.value >= 0 && (
                        <span
                          className="h-full rounded-e-full"
                          style={{ width: w, background: color }}
                        />
                      )}
                    </span>
                  </>
                ) : (
                  <span className="h-full rounded-full" style={{ width: w, background: color }} />
                )}
              </span>
              <b
                dir="ltr"
                className="text-[13px] tabular-nums"
                style={{ color: r.value < 0 ? VX.red : VX.ink }}
                title={money(r.value)}
              >
                {format(r.value)}
              </b>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

export type PairRow = { key: string; label: string; a: number; b: number };

/** two bars per item (e.g. revenue vs cost), values in the tooltip; a click on an item calls `onPick` */
export function PairBars({
  rows,
  money,
  aLabel,
  bLabel,
  aColor = VX.purple,
  bColor = VX.amber,
  onPick,
  height = 240,
  empty = "مفيش بيانات في الفترة دي.",
}: {
  rows: PairRow[];
  money: (v: number) => string;
  aLabel: string;
  bLabel: string;
  aColor?: string;
  bColor?: string;
  onPick?: (r: PairRow) => void;
  height?: number;
  empty?: string;
}) {
  if (!rows.length) return <p className="py-10 text-center text-sm text-slate-400">{empty}</p>;
  const pick = (d: unknown) => {
    const k = (d as { payload?: { key?: string } } | undefined)?.payload?.key;
    const r = rows.find((x) => x.key === k);
    if (r) onPick?.(r);
  };
  return (
    <div>
      <div style={{ height }}>
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={rows} margin={{ top: 8, right: 4, left: 4, bottom: 0 }} barGap={3}>
            <CartesianGrid vertical={false} stroke={VX.line} />
            <XAxis
              dataKey="label"
              interval={0}
              tick={{ fontSize: 11, fill: "#374151" }}
              tickFormatter={(v: string) => (v.length > 12 ? `${v.slice(0, 11)}…` : v)}
              axisLine={false}
              tickLine={false}
            />
            <YAxis
              orientation="left"
              tickFormatter={(v: number) => compact(v)}
              tick={{ fontSize: 11, fill: "#374151" }}
              axisLine={false}
              tickLine={false}
              width={44}
            />
            <Tooltip
              contentStyle={tip}
              cursor={{ fill: "#F8FAFC" }}
              formatter={(v: unknown, n: unknown) => [money(Number(v)), String(n)]}
            />
            <Bar
              dataKey="a"
              name={aLabel}
              fill={aColor}
              radius={[6, 6, 0, 0]}
              isAnimationActive={false}
              onClick={pick}
              className={onPick ? "cursor-pointer" : ""}
            />
            <Bar
              dataKey="b"
              name={bLabel}
              fill={bColor}
              radius={[6, 6, 0, 0]}
              isAnimationActive={false}
              onClick={pick}
              className={onPick ? "cursor-pointer" : ""}
            />
          </BarChart>
        </ResponsiveContainer>
      </div>
      <Legend
        items={[
          { label: aLabel, color: aColor },
          { label: bLabel, color: bColor },
        ]}
      />
    </div>
  );
}
