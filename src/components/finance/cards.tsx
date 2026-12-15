// Valley X finance cards (owner's design sheets 2026-12-15): section card, KPI card with its illustration,
// the change badge («↑ +18.7%»), the value pill («%15.9») and the executive summary card. Presentation only —
// every figure comes from the caller.
import type { ReactNode } from "react";
import { ArrowDown, ArrowUp, Info } from "lucide-react";
import { cn } from "@/lib/utils";
import { CARD_SHADOW, TONE, VX, surface, type Tone } from "./palette";

/** white rounded card with an icon + title header (optional tinted surface) */
export function SectionCard({
  title,
  icon,
  hint,
  actions,
  tone,
  className,
  children,
}: {
  title: ReactNode;
  icon?: ReactNode;
  /** shown on hover of the small (i) beside the title */
  hint?: string;
  actions?: ReactNode;
  tone?: Tone;
  className?: string;
  children: ReactNode;
}) {
  return (
    <section
      className={cn("min-w-0 rounded-[20px] border p-4 sm:p-5", !tone && "bg-white", className)}
      style={tone ? surface(tone) : { borderColor: VX.border, boxShadow: CARD_SHADOW }}
    >
      <header className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2
          className="flex items-center gap-2 text-[17px] font-extrabold"
          style={{ color: tone && tone !== "grey" ? TONE[tone].ink : VX.ink }}
        >
          {icon}
          {title}
          {hint && (
            <span title={hint} className="cursor-help text-slate-400">
              <Info className="size-4" />
            </span>
          )}
        </h2>
        {actions}
      </header>
      {children}
    </section>
  );
}

/** «↑ +18.7%» in green / red (by what is good, not by the sign); «مفيش مقارنة» without a figure */
export function ChangeBadge({
  pct,
  good,
  size = "md",
}: {
  pct: number | null;
  /** is this change good news? (expenses going up is not) */
  good: boolean | null;
  size?: "sm" | "md";
}) {
  if (pct === null)
    return (
      <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-500">
        مفيش مقارنة
      </span>
    );
  const Arrow = pct >= 0 ? ArrowUp : ArrowDown;
  const color = good === null || pct === 0 ? VX.grey : good ? VX.green : VX.red;
  return (
    <span
      dir="ltr"
      className={cn(
        "inline-flex items-center gap-0.5 font-extrabold tabular-nums",
        size === "md" ? "text-[15px]" : "text-xs",
      )}
      style={{ color }}
    >
      <Arrow className={size === "md" ? "size-4" : "size-3"} strokeWidth={3} />
      {pct > 0 ? "+" : ""}
      {pct}%
    </span>
  );
}

/** a soft pill holding a value («%15.9») in a tone */
export function ValuePill({ children, tone }: { children: ReactNode; tone: Tone }) {
  return (
    <span
      dir="ltr"
      className="inline-flex min-w-[4.5rem] justify-center rounded-full px-3 py-1 text-[13px] font-extrabold tabular-nums"
      style={{ background: TONE[tone].chip, color: TONE[tone].ink }}
    >
      {children}
    </span>
  );
}

/** KPI card: tinted surface, title + icon chip, big value, change line, optional 3D illustration */
export function KpiStatCard({
  title,
  value,
  tone,
  icon,
  illustration,
  change,
  caption = "مقابل الفترة السابقة",
  sub,
  negative,
  onClick,
}: {
  title: string;
  value: string;
  tone: Tone;
  icon: ReactNode;
  illustration?: ReactNode;
  change: ReactNode;
  caption?: string;
  sub?: ReactNode;
  negative?: boolean;
  onClick?: () => void;
}) {
  const body = (
    <>
      <div className="relative z-10 flex items-center justify-between gap-2">
        <span className="text-[15px] font-extrabold" style={{ color: VX.ink }}>
          {title}
        </span>
        <span
          className="grid size-10 shrink-0 place-items-center rounded-2xl"
          style={{ background: TONE[tone].chip, color: TONE[tone].ink }}
        >
          {icon}
        </span>
      </div>
      <p
        dir="ltr"
        title={value}
        className="relative z-10 mt-2 truncate text-right text-[22px] font-black leading-tight tabular-nums"
        style={{ color: negative ? VX.red : VX.ink }}
      >
        {value}
      </p>
      <div className="relative z-10 mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
        <span>{caption}</span>
        {change}
      </div>
      {sub && <div className="relative z-10 mt-1 text-[11px] text-slate-400">{sub}</div>}
      {illustration && (
        <div className="pointer-events-none absolute bottom-1 left-2 w-[30%] max-w-[84px] opacity-90">
          {illustration}
        </div>
      )}
    </>
  );
  const cls =
    "relative min-w-0 overflow-hidden rounded-[20px] border p-4 text-right transition hover:-translate-y-0.5";
  return onClick ? (
    <button
      type="button"
      onClick={onClick}
      className={cn(cls, "cursor-pointer")}
      style={surface(tone)}
    >
      {body}
    </button>
  ) : (
    <div className={cls} style={surface(tone)}>
      {body}
    </div>
  );
}

/** the orange «الخلاصة التنفيذية» card: title, generated text, illustration */
export function SummaryCard({
  title,
  icon,
  text,
  illustration,
}: {
  title: string;
  icon: ReactNode;
  text: ReactNode;
  illustration?: ReactNode;
}) {
  return (
    <section
      className="relative overflow-hidden rounded-[20px] border p-5"
      style={surface("orange")}
    >
      <h2
        className="flex items-center gap-2 text-[19px] font-black"
        style={{ color: TONE.orange.ink }}
      >
        {icon}
        {title}
      </h2>
      <div className="relative z-10 mt-3 text-[15px] font-medium leading-8 text-slate-800 sm:pl-20">
        {text}
      </div>
      {illustration && (
        <div className="pointer-events-none absolute bottom-3 left-3 hidden w-20 sm:block">
          {illustration}
        </div>
      )}
    </section>
  );
}
