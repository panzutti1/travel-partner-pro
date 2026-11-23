// «تقرير الموظفين» presentation parts (owner 2026-11-23, approved preview): cards, KPI tiles, the two bar charts, the
// service donut, stage bars and the month table. Pure presentation — every number comes from `staff_overview`
// through StaffReportPage; nothing is computed here beyond layout (see report.ts for the definitions).
// Light AND dark: colours come from the CSS variables of `.vx-report` (styles.css), never from fixed hex values.
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { cn } from "@/lib/utils";
import type { StaffOverview } from "@/features/crm/api";

/** the day as «22 نوفمبر 2026» (Arabic month name, Latin digits keep numbers legible in tables) */
export const dayAr = (d: string | null) =>
  d
    ? new Date(`${d.slice(0, 10)}T12:00:00Z`).toLocaleDateString("ar-EG-u-nu-latn", {
        day: "numeric",
        month: "long",
        year: "numeric",
      })
    : "";

/** the month name alone («نوفمبر»), the year goes on a second line of the chart axis */
export const monthName = (m: string) =>
  new Date(`${m.slice(0, 7)}-15T12:00:00Z`).toLocaleDateString("ar-EG-u-nu-latn", {
    month: "long",
  });

export const monthLong = (m: string) =>
  new Date(`${m.slice(0, 7)}-15T12:00:00Z`).toLocaleDateString("ar-EG-u-nu-latn", {
    month: "long",
    year: "numeric",
  });

/** a colour handed to CSS as a custom property (a plain `background: var(..)` inline would be dropped by jsdom's
 *  style parser, which made the photographed markup lose every swatch) */
export const swatch = (color: string | undefined) => ({ "--c": color ?? "var(--rep-teal)" }) as CSSProperties;

export const card = "min-w-0 rounded-2xl border border-border bg-card shadow-[var(--rep-shadow)]";

/** A report card: title (+ small unit line) on the start side, optional legend / action on the end, then the body. */
export function Panel({
  title,
  sub,
  legend,
  className,
  children,
}: {
  title: string;
  sub?: string | undefined;
  legend?: ReactNode;
  className?: string | undefined;
  children: ReactNode;
}) {
  return (
    <section className={cn(card, "flex flex-col px-4 pb-3 pt-3", className)}>
      <header className="min-w-0">
        <h3 className="text-[15.5px] font-bold leading-6">{title}</h3>
        {(sub || legend) && (
          <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-3 gap-y-0.5">
            <p className="text-[12.5px] leading-5 text-muted-foreground">{sub}</p>
            {legend}
          </div>
        )}
      </header>
      <div className="mt-1.5 flex min-h-0 min-w-0 flex-1 flex-col">{children}</div>
    </section>
  );
}

/** The key of a chart: coloured square + name, one row in the card header (never inside the plot). */
export function Legend({ items }: { items: { name: string; color: string }[] }) {
  return (
    <ul className="flex flex-wrap justify-end gap-x-3 gap-y-0.5 text-[12.5px] text-muted-foreground">
      {items.map((i) => (
        <li key={i.name} className="flex items-center gap-1.5 whitespace-nowrap">
          <span className="size-2.5 rounded-[3px] bg-[var(--c)]" style={swatch(i.color)} aria-hidden />
          {i.name}
        </li>
      ))}
    </ul>
  );
}

/** One headline figure. `value` like «5,134,930 ج.م» is split so the unit sits quietly beside the label. */
export function Kpi({
  label,
  value,
  sub,
  subTitle,
  tone,
  bar,
}: {
  label: string;
  value: string;
  sub?: string | undefined;
  /** the full sentence for the tooltip when `sub` is the short form */
  subTitle?: string | undefined;
  tone?: "gold" | "focus" | undefined;
  bar?: number | undefined;
}) {
  const parts = value.match(/^([\d,]+(?:\.\d+)?)\s*(ج\.م|EGP|USD|EUR|SAR|AED)?$/);
  const num = parts ? parts[1] : value;
  const unit = parts ? parts[2] : undefined;
  return (
    <div
      className={cn(
        "@container flex min-w-0 flex-col rounded-2xl border px-3.5 pb-2 pt-2.5 shadow-[var(--rep-shadow)]",
        tone === "focus" ? "border-primary/35 [background:var(--rep-focus)]" : "border-border bg-card",
      )}
    >
      <p className="flex min-w-0 items-center justify-between gap-2 text-[13px] font-medium leading-5 text-muted-foreground">
        <span className="min-w-0" title={label}>
          {label}
        </span>
        {unit && <span className="shrink-0 text-[12px] text-muted-foreground/90">{unit}</span>}
      </p>
      <p
        className={cn(
          "mt-0.5 whitespace-nowrap font-bold leading-tight tabular-nums tracking-tight [font-size:clamp(20px,15cqw,28px)]",
          tone === "gold" && "text-[var(--rep-gold)]",
          tone === "focus" && "text-primary",
        )}
        dir={parts ? "ltr" : "auto"}
        style={{ textAlign: "start" }}
      >
        {num}
      </p>
      {bar != null && (
        <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-muted">
          <div
            className="h-full rounded-full bg-primary"
            style={{ width: `${Math.max(0, Math.min(100, bar))}%` }}
          />
        </div>
      )}
      <p
        className="mt-auto line-clamp-2 min-h-5 pt-0.5 text-[12.5px] leading-[1.15rem] text-muted-foreground"
        title={subTitle ?? sub}
      >
        {sub}
      </p>
    </div>
  );
}

/** A small label over a value — the cells of the operations columns. */
export function Stat({
  label,
  value,
  unit,
  tone,
  title,
}: {
  label: string;
  value: string;
  unit?: string | undefined;
  tone?: "warn" | undefined;
  title?: string | undefined;
}) {
  return (
    <div className="min-w-0" title={title}>
      <p className="text-[12.5px] leading-5 text-muted-foreground">{label}</p>
      <p
        className={cn(
          "text-[19px] font-bold leading-7 tabular-nums",
          tone === "warn" && "text-[var(--rep-warn)]",
        )}
      >
        {value}
        {unit && <span className="ms-1 text-[12.5px] font-medium text-muted-foreground">{unit}</span>}
      </p>
    </div>
  );
}

/** Horizontal bars with the label, bar and count on ONE row: columns are shared, so nothing clips and bars align. */
export function RowBars({
  rows,
}: {
  rows: { key: string; label: string; value: number; color?: string | undefined }[];
}) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <ul className="grid grid-cols-[max-content_minmax(3rem,1fr)_max-content] items-center gap-x-3 gap-y-2">
      {rows.map((r) => (
        <li key={r.key} className="contents">
          <span className="text-[13px] font-medium leading-5">{r.label}</span>
          <div className="relative h-2 overflow-hidden rounded-full bg-muted" aria-hidden>
            <div
              className="absolute inset-y-0 start-0 rounded-full bg-[var(--c)]"
              style={{ ...swatch(r.color), width: `${Math.max(4, (100 * r.value) / max)}%` }}
            />
          </div>
          <b className="min-w-5 text-end text-[14px] font-bold tabular-nums">{r.value}</b>
        </li>
      ))}
    </ul>
  );
}

/** Horizontal bars as a stacked list (label + count over a bar) — for longer lists in the details area. */
export function Bars({
  rows,
}: {
  rows: { key: string; label: string; value: number; text: string; color?: string | undefined }[];
}) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <ul className="space-y-2">
      {rows.map((r) => (
        <li key={r.key}>
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-[13px] font-medium">{r.label}</span>
            <span className="shrink-0 text-[13px] font-semibold tabular-nums">{r.text}</span>
          </div>
          <div className="mt-1 h-1.5 rounded-full bg-muted">
            <div
              className="h-full rounded-full bg-[var(--c)]"
              style={{ ...swatch(r.color), width: `${(100 * r.value) / max}%` }}
            />
          </div>
        </li>
      ))}
    </ul>
  );
}

/* ───────────────────────── charts (plain SVG, measured, theme variables) ───────────────────────── */

/** The size the chart really has (jsdom has no layout → a sensible default so tests still draw it). */
function useSize(fallback: { w: number; h: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState(fallback);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const read = () => {
      const r = el.getBoundingClientRect();
      if (r.width > 40 && r.height > 40) setSize({ w: Math.round(r.width), h: Math.round(r.height) });
    };
    read();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, size] as const;
}

/** 0 … a round top with 3–5 even steps (integers when `integer`). */
export function niceTicks(max: number, integer: boolean): number[] {
  const top = Math.max(max, integer ? 4 : 1);
  const raw = top / 4;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const norm = raw / mag;
  let step = (norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 2.5 ? 2.5 : norm <= 5 ? 5 : 10) * mag;
  if (integer) step = Math.max(1, Math.ceil(step));
  const out = [0];
  while (out[out.length - 1]! < top - 1e-9) out.push(Math.round((out[out.length - 1]! + step) * 100) / 100);
  return out;
}

/** 1,234 → «1.2K», 570,000 → «570K», 1,250,000 → «1.25M» (axis + bar labels only; tooltips keep the exact number). */
export function compact(v: number): string {
  const a = Math.abs(v);
  const trim = (n: number) => String(Math.round(n * 100) / 100);
  if (a >= 1e6) return `${trim(v / 1e6)}M`;
  if (a >= 1e3) return `${trim(v / 1e3)}K`;
  return trim(v);
}

export type ChartSeries = { key: string; name: string; color: string; values: number[] };

/** Grouped vertical bars: real scale from 0, values above the bars when they fit, month + year under each group. */
export function GroupedBars({
  cats,
  years,
  series,
  integer,
  label,
}: {
  cats: string[];
  /** the year shown under a month (only when it changes) — same length as `cats` */
  years: string[];
  series: ChartSeries[];
  integer: boolean;
  label: string;
}) {
  const [ref, { w, h }] = useSize({ w: 380, h: 190 });
  const max = Math.max(0, ...series.flatMap((s) => s.values));
  const ticks = niceTicks(max, integer);
  const top = ticks[ticks.length - 1] ?? 1;
  const fmt = (v: number) => (integer ? String(Math.round(v)) : compact(v));
  const widest = Math.max(...ticks.map((t) => fmt(t).length), 2);
  const ml = Math.max(30, widest * 7 + 12);
  const mr = 6;
  const mt = 18;
  const mb = 38;
  const pw = Math.max(60, w - ml - mr);
  const ph = Math.max(60, h - mt - mb);
  const n = Math.max(1, cats.length);
  const k = Math.max(1, series.length);
  const slot = pw / n;
  const barW = Math.max(8, Math.min(k === 1 ? 44 : 34, (slot * 0.76) / k - 3));
  const pitch = barW + 3;
  const labelW = Math.max(
    1,
    ...series.flatMap((s) => s.values.map((v) => fmt(v).length * 6.7 + 2)),
  );
  const showValues = labelW <= pitch + 2;
  return (
    <div ref={ref} className="min-h-0 flex-1" dir="ltr">
      <svg viewBox={`0 0 ${w} ${h}`} width="100%" height={h} role="img" aria-label={label} className="block">
        {ticks.map((t) => {
          const y = mt + ph - (ph * t) / top;
          return (
            <g key={t}>
              <line
                x1={ml}
                x2={w - mr}
                y1={y}
                y2={y}
                style={{ stroke: t === 0 ? "var(--rep-axis)" : "var(--rep-grid)" }}
                strokeWidth={1}
              />
              <text
                x={ml - 8}
                y={y + 4}
                textAnchor="end"
                className="tabular-nums"
                style={{ fill: "var(--muted-foreground)", fontSize: 12 }}
              >
                {fmt(t)}
              </text>
            </g>
          );
        })}
        {cats.map((c, i) => {
          const cx = ml + slot * (i + 0.5);
          const x0 = cx - (k * barW + (k - 1) * 3) / 2;
          return (
            <g key={`${c}-${i}`}>
              {series.map((s, j) => {
                const v = s.values[i] ?? 0;
                const bh = top > 0 ? (ph * v) / top : 0;
                const x = x0 + j * pitch;
                const y = mt + ph - bh;
                const r = Math.min(4, bh / 2, barW / 2);
                return (
                  <g key={s.key}>
                    {v > 0 ? (
                      <path
                        d={`M${x},${mt + ph}V${y + r}Q${x},${y} ${x + r},${y}H${x + barW - r}Q${x + barW},${y} ${x + barW},${y + r}V${mt + ph}Z`}
                        style={{ fill: s.color }}
                      >
                        <title>{`${s.name} — ${c}: ${Math.round(v).toLocaleString("en-US")}`}</title>
                      </path>
                    ) : (
                      <rect x={x} y={mt + ph - 2} width={barW} height={2} rx={1} style={{ fill: s.color, opacity: 0.35 }}>
                        <title>{`${s.name} — ${c}: 0`}</title>
                      </rect>
                    )}
                    {showValues && v > 0 && (
                      <text
                        x={x + barW / 2}
                        y={y - 5}
                        textAnchor="middle"
                        className="tabular-nums"
                        style={{ fill: "var(--foreground)", fontSize: 11.5, fontWeight: 600 }}
                      >
                        {fmt(v)}
                      </text>
                    )}
                  </g>
                );
              })}
              <text
                x={cx}
                y={mt + ph + 17}
                textAnchor="middle"
                style={{ fill: "var(--muted-foreground)", fontSize: 12 }}
              >
                {c}
              </text>
              {years[i] && (
                <text
                  x={cx}
                  y={mt + ph + 32}
                  textAnchor="middle"
                  className="tabular-nums"
                  style={{ fill: "var(--muted-foreground)", fontSize: 11.5, opacity: 0.85 }}
                >
                  {years[i]}
                </text>
              )}
            </g>
          );
        })}
      </svg>
    </div>
  );
}

/** Ring made of arcs (stroke-dasharray, so one slice = a full ring), the real total in the middle. */
export function Donut({
  parts,
  total,
  unit,
}: {
  parts: { key: string; name: string; value: number; color: string }[];
  total: number;
  unit: string;
}) {
  const R = 60;
  const C = 2 * Math.PI * R;
  let acc = 0;
  const gap = parts.length > 1 ? 1.5 : 0;
  const text = Math.round(total).toLocaleString("en-US");
  return (
    <svg viewBox="0 0 150 150" className="size-[132px] shrink-0" role="img" aria-label="المبيعات حسب نوع الخدمة">
      <g transform="rotate(-90 75 75)">
        {parts.map((p) => {
          const len = total > 0 ? (p.value / total) * C : 0;
          const dash = Math.max(0, len - gap);
          const el = (
            <circle
              key={p.key}
              cx={75}
              cy={75}
              r={R}
              fill="none"
              strokeWidth={17}
              strokeDasharray={`${dash} ${C - dash}`}
              strokeDashoffset={-acc}
              style={{ stroke: p.color }}
            >
              <title>{`${p.name}: ${Math.round(p.value).toLocaleString("en-US")}`}</title>
            </circle>
          );
          acc += len;
          return el;
        })}
      </g>
      <text x={75} y={67} textAnchor="middle" style={{ fill: "var(--muted-foreground)", fontSize: 11 }}>
        إجمالي المبيعات
      </text>
      <text
        x={75}
        y={87}
        textAnchor="middle"
        className="tabular-nums"
        style={{ fill: "var(--foreground)", fontSize: text.length > 10 ? 13.5 : 16, fontWeight: 700 }}
      >
        {text}
      </text>
      <text x={75} y={103} textAnchor="middle" style={{ fill: "var(--muted-foreground)", fontSize: 11 }}>
        {unit}
      </text>
    </svg>
  );
}

/* ───────────────────────── tables ───────────────────────── */

const HEAD_CELL = "whitespace-nowrap px-2 py-1.5 text-start text-[12.5px] font-medium";
const CELL = "px-2 py-2";

/** «شهر بشهر» — the latest months first; the older ones open in place. */
export function MonthsTable({
  months,
  hasProfit,
  preview = 3,
}: {
  months: StaffOverview["months"];
  hasProfit: boolean;
  preview?: number;
}) {
  const [all, setAll] = useState(false);
  const shown = all ? months : months.slice(0, preview);
  return (
    <div>
      <div className="max-w-full overflow-x-auto rounded-xl">
        <table className="w-full min-w-[560px] text-[13.5px] tabular-nums">
          <thead className="bg-muted text-muted-foreground">
            <tr>
              {[
                "الشهر",
                "حجوزات",
                "اتلغت",
                "مبيعات (ج.م)",
                ...(hasProfit ? ["مكسب (ج.م)"] : []),
                "مكالمات",
                "مهتمين",
                "اتقفلوا",
                "حضور",
                "تأخير",
              ].map((h) => (
                <th key={h} scope="col" className={HEAD_CELL}>
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {shown.map((m) => (
              <tr key={m.month} className="border-t border-border/70">
                <td className={cn(CELL, "whitespace-nowrap font-semibold")}>{monthLong(m.month)}</td>
                <td className={cn(CELL, "font-semibold")}>{m.bookings}</td>
                <td className={cn(CELL, "text-muted-foreground")}>{m.cancelled}</td>
                <td className={CELL}>{Math.round(m.sold).toLocaleString("en-US")}</td>
                {hasProfit && (
                  <td className={CELL}>{Math.round(m.profit ?? 0).toLocaleString("en-US")}</td>
                )}
                <td className={CELL}>{m.calls}</td>
                <td className={CELL}>{m.interested}</td>
                <td className={cn(CELL, "font-semibold")}>{m.won}</td>
                <td className={CELL}>{m.present}</td>
                <td className={cn(CELL, m.late > 0 && "font-bold text-[var(--rep-warn)]")}>{m.late}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {months.length > preview && (
        <ExpandButton open={all} onClick={() => setAll((v) => !v)}>
          {all ? "عرض أقل" : `عرض كل الشهور (${months.length})`}
        </ExpandButton>
      )}
    </div>
  );
}

/** «عرض الكل ←» — an in-page expansion (there is no page to link to). */
export function ExpandButton({
  open,
  onClick,
  children,
}: {
  open: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-expanded={open}
      className="mt-2 inline-flex items-center gap-1 rounded-md px-1 py-0.5 text-[13px] font-semibold text-primary hover:underline focus-visible:outline-2 focus-visible:outline-primary"
    >
      {children}
      <span aria-hidden className="rtl:rotate-0 ltr:rotate-180">
        {open ? "↑" : "←"}
      </span>
    </button>
  );
}
