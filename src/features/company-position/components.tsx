// Reusable cards of «المركز المالي» (owner 2026-12-11 redesign): KPI card with illustration, chart card with a floating
// KPI box, mini trend card, change badge and the (i) button that opens "how it was counted" in a dialog.
// Presentation only: every number comes in as a prop from the same data as before.
import { useState, type ReactNode } from "react";
import { Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { ArrowDownRight, ArrowUpRight, Info, Minus } from "lucide-react";
import { cn } from "@/lib/utils";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { WaveDecoration } from "@/components/finance/illustrations";
import { PALETTE, egp } from "./tokens";

const TONES = {
  green: { color: PALETTE.green, tint: "#E3F7EE", icon: "#D3F3E3" },
  red: { color: PALETTE.red, tint: "#FDE7EA", icon: "#FBD5DA" },
  blue: { color: PALETTE.blue, tint: "#E3EEFF", icon: "#D3E4FF" },
  orange: { color: PALETTE.orange, tint: PALETTE.orangeSoft, icon: "#FFE3CC" },
} as const;
export type Tone = keyof typeof TONES;

/** up / down arrow badge; the colour follows the sign of the change, never "good or bad" */
export function PercentageChangeBadge({
  pct,
  delta,
  className,
}: {
  pct: number | null;
  delta?: number | undefined;
  className?: string;
}) {
  const v = pct ?? delta ?? null;
  if (v === null) return null;
  const flat = v === 0;
  const up = v > 0;
  const Icon = flat ? Minus : up ? ArrowUpRight : ArrowDownRight;
  return (
    <span
      dir="ltr"
      className={cn(
        "inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold tabular-nums",
        flat
          ? "bg-slate-100 text-slate-500"
          : up
            ? "bg-emerald-50 text-emerald-600"
            : "bg-red-50 text-red-600",
        className,
      )}
    >
      <Icon className="size-3.5" strokeWidth={2.6} />
      {pct !== null ? `${up ? "+" : ""}${pct}%` : up ? "↑" : flat ? "0" : "↓"}
    </span>
  );
}

/** small (i): opens a dialog in the middle of the screen, closes with ✕ / outside click / Esc */
export function InfoHint({
  title,
  children,
  label = "إزاي اتحسب؟",
  className,
}: {
  title: string;
  children: ReactNode;
  label?: string;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        aria-label={`${label} — ${title}`}
        title={label}
        onClick={() => setOpen(true)}
        className={cn(
          "inline-grid size-5 shrink-0 cursor-pointer place-items-center rounded-full text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-400",
          className,
        )}
      >
        <Info className="size-4" />
      </button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[85vh] max-w-xl overflow-y-auto" dir="rtl">
          <DialogHeader className="text-start">
            <DialogTitle>{title}</DialogTitle>
            <DialogDescription className="sr-only">{label}</DialogDescription>
          </DialogHeader>
          <div className="space-y-3 text-sm leading-7">{children}</div>
        </DialogContent>
      </Dialog>
    </>
  );
}

export function FinancialIcon({
  tone,
  children,
  className,
}: {
  tone: Tone;
  children: ReactNode;
  className?: string;
}) {
  const t = TONES[tone];
  return (
    <span
      className={cn("grid size-10 shrink-0 place-items-center rounded-xl", className)}
      style={{ background: t.icon, color: t.color }}
    >
      {children}
    </span>
  );
}

/** the big pastel card: icon on one side, title + amount + change, 3D illustration on the other */
export function FinancialKpiCard({
  tone,
  title,
  amount,
  icon,
  illustration,
  pct,
  delta,
  subtitle,
  info,
  negative,
}: {
  tone: Tone;
  title: string;
  amount: number;
  icon: ReactNode;
  illustration: ReactNode;
  pct: number | null;
  delta?: number | undefined;
  subtitle?: ReactNode;
  info?: ReactNode;
  negative?: boolean;
}) {
  const t = TONES[tone];
  return (
    <section
      dir="ltr"
      className="relative flex min-h-[158px] items-stretch gap-3 overflow-hidden rounded-2xl border p-4 shadow-[0_6px_24px_-12px_rgba(23,32,51,.18)] sm:p-5"
      style={{
        borderColor: PALETTE.border,
        background: `linear-gradient(to right, ${t.tint} 0%, #ffffff 100%)`,
      }}
    >
      <WaveDecoration
        color={t.color}
        className="pointer-events-none absolute inset-x-0 bottom-0 h-14 w-full"
      />
      <FinancialIcon tone={tone} className="relative self-start">
        {icon}
      </FinancialIcon>
      <div
        dir="rtl"
        className="relative flex min-w-0 flex-1 flex-col items-end justify-between gap-2"
      >
        <div className="flex items-center gap-1.5">
          {info}
          <h2 className="text-base font-bold" style={{ color: PALETTE.text }}>
            {title}
          </h2>
        </div>
        <div
          dir="ltr"
          className={cn(
            "whitespace-nowrap text-right text-[1.2rem] font-extrabold leading-tight tabular-nums sm:text-[1.35rem]",
          )}
          style={{ color: negative ? PALETTE.red : PALETTE.text }}
        >
          {egp(amount)}
        </div>
        <div className="flex flex-col items-end gap-1">
          <PercentageChangeBadge pct={pct} delta={delta} />
          {subtitle && (
            <p
              className="max-w-[32ch] text-end text-[11px] leading-4"
              style={{ color: PALETTE.muted }}
            >
              {subtitle}
            </p>
          )}
        </div>
      </div>
      <div className="relative w-[56px] shrink-0 self-end sm:w-[84px]">{illustration}</div>
    </section>
  );
}

/** white chart card: icon + title, a floating KPI box, optional controls, the chart and a small foot note */
export function FinancialChartCard({
  title,
  icon,
  tone = "orange",
  kpi,
  controls,
  info,
  foot,
  children,
}: {
  title: string;
  icon: ReactNode;
  tone?: Tone;
  kpi?: { label: string; value: string; icon: ReactNode };
  controls?: ReactNode;
  info?: ReactNode;
  foot?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section
      className="rounded-2xl border bg-white p-4 shadow-[0_6px_24px_-14px_rgba(23,32,51,.2)] sm:p-5"
      style={{ borderColor: PALETTE.border, color: PALETTE.text }}
    >
      <header className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <div className="flex items-center gap-2">
          <FinancialIcon tone={tone} className="size-9">
            {icon}
          </FinancialIcon>
          <h3 className="whitespace-nowrap text-base font-bold">{title}</h3>
          {info}
        </div>
        {controls && <div className="flex flex-wrap items-center gap-1.5">{controls}</div>}
      </header>
      {kpi && (
        <div
          className="mt-3 inline-flex items-center gap-2.5 rounded-xl border bg-white px-3 py-2 shadow-sm"
          style={{ borderColor: PALETTE.border }}
        >
          <span className="grid size-7 place-items-center">{kpi.icon}</span>
          <div>
            <div className="text-[11px] leading-4" style={{ color: PALETTE.muted }}>
              {kpi.label}
            </div>
            <div dir="ltr" className="text-start text-sm font-bold tabular-nums">
              {kpi.value}
            </div>
          </div>
        </div>
      )}
      <div dir="ltr" className="mt-3 h-56 w-full sm:h-60">
        {children}
      </div>
      {foot && (
        <p className="mt-3 text-[11px] leading-5" style={{ color: PALETTE.muted }}>
          {foot}
        </p>
      )}
    </section>
  );
}

/** compact white card: label, value, change and one small trend line in the line's own colour */
export function MiniTrendCard({
  label,
  icon,
  tone,
  value,
  pct,
  delta,
  data,
  dataKey,
  negative,
}: {
  label: string;
  icon: ReactNode;
  tone: Tone;
  value: number;
  pct: number | null;
  delta: number;
  data: readonly object[];
  dataKey: string;
  negative?: boolean;
}) {
  const color = TONES[tone].color;
  return (
    <div
      className="rounded-2xl border bg-white p-3.5 shadow-sm"
      style={{ borderColor: PALETTE.border, color: PALETTE.text }}
    >
      <div className="flex items-start justify-between gap-2">
        <PercentageChangeBadge pct={pct} delta={delta} />
        <div className="flex items-center gap-2">
          <div className="text-end">
            <div className="text-sm font-bold">{label}</div>
            <div
              dir="ltr"
              className="whitespace-nowrap text-end text-[15px] font-extrabold tabular-nums"
              style={{ color: negative ? PALETTE.red : PALETTE.text }}
            >
              {egp(value)}
            </div>
          </div>
          <FinancialIcon tone={tone} className="size-9">
            {icon}
          </FinancialIcon>
        </div>
      </div>
      <div className="mt-1 text-end text-[11px]" style={{ color: PALETTE.muted }}>
        <span dir="ltr" className="tabular-nums">
          {delta >= 0 ? "+" : "−"}
          {egp(Math.abs(delta))}
        </span>{" "}
        عن أول البيانات
      </div>
      <div dir="ltr" className="mt-2 h-16">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={data as object[]} margin={{ top: 4, right: 4, bottom: 4, left: 4 }}>
            <XAxis dataKey="day" hide />
            <YAxis hide domain={["auto", "auto"]} />
            <Tooltip
              contentStyle={{ direction: "rtl", borderRadius: 12, fontSize: 12 }}
              formatter={(v: unknown) => egp(Number(v))}
            />
            <Line
              type="monotone"
              dataKey={dataKey}
              name={label}
              stroke={color}
              strokeWidth={2.4}
              dot={false}
            />
          </LineChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
