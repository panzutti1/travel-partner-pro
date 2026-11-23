// «تقرير الموظفين» presentation parts (owner 2026-11-23 redesign): cards, KPI tiles, bars, the month table.
// Pure presentation — every number comes from `staff_overview` through StaffReportPage, nothing is computed here
// beyond layout (see report.ts for the definitions).
import { useState, type ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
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

export const monthAr = (m: string) =>
  new Date(`${m.slice(0, 7)}-15T12:00:00Z`).toLocaleDateString("ar-EG-u-nu-latn", {
    month: "short",
    year: "2-digit",
  });

export const monthLong = (m: string) =>
  new Date(`${m.slice(0, 7)}-15T12:00:00Z`).toLocaleDateString("ar-EG-u-nu-latn", {
    month: "long",
    year: "numeric",
  });

export const card = "min-w-0 rounded-2xl border border-border bg-card shadow-[var(--rep-shadow)]";

/** A report card: icon chip + title on the start side, optional note / action, then the body. */
export function Panel({
  icon: I,
  title,
  note,
  action,
  className,
  children,
}: {
  icon: LucideIcon;
  title: string;
  note?: string | undefined;
  action?: ReactNode;
  className?: string | undefined;
  children: ReactNode;
}) {
  return (
    <section className={cn(card, "flex flex-col p-3.5", className)}>
      <header className="flex min-w-0 items-center gap-2">
        <span className="grid size-7 shrink-0 place-items-center rounded-lg bg-[var(--accent)] text-primary">
          <I className="size-4" aria-hidden />
        </span>
        <h3 className="min-w-0 flex-1 truncate text-[15px] font-bold leading-6">{title}</h3>
        {action && <span className="shrink-0 text-xs">{action}</span>}
      </header>
      {note && <p className="mt-1 text-[11px] leading-5 text-muted-foreground">{note}</p>}
      <div className="mt-2.5 min-w-0 flex-1">{children}</div>
    </section>
  );
}

/** One of the seven headline figures. `value` like «5,134,930 ج.م» is split so the unit stays small. */
export function Kpi({
  icon: I,
  label,
  value,
  sub,
  subTitle,
  tone,
  bar,
}: {
  icon: LucideIcon;
  label: string;
  value: string;
  sub?: string | undefined;
  /** the full sentence for the tooltip when `sub` is the short form */
  subTitle?: string | undefined;
  tone?: "gold" | "teal" | "warn" | undefined;
  bar?: number | undefined;
}) {
  const parts = value.match(/^([\d,]+(?:\.\d+)?)\s*(ج\.م|EGP|USD|EUR|SAR|AED)?$/);
  return (
    <div
      className={cn(
        "flex min-w-0 flex-col rounded-2xl border px-3 py-2.5 shadow-[var(--rep-shadow)]",
        tone === "warn" ? "border-[#bfe9e2] bg-[#e9f8f5]" : "border-border bg-card",
      )}
    >
      <p className="flex min-w-0 items-start justify-between gap-2 text-xs font-semibold leading-tight text-muted-foreground">
        <span className="line-clamp-2 min-w-0 pt-1" title={label}>
          {label}
        </span>
        <span className="grid size-7 shrink-0 place-items-center rounded-lg bg-[var(--accent)] text-primary">
          <I className="size-4" aria-hidden />
        </span>
      </p>
      <div
        className={cn(
          "mt-1.5 min-w-0 font-extrabold leading-tight tabular-nums",
          tone === "gold" && "text-[#b86e00]",
          tone === "teal" && "text-primary",
        )}
      >
        {parts ? (
          <div className="flex min-w-0 flex-wrap items-baseline gap-x-1.5">
            <span className="whitespace-nowrap text-[clamp(1.05rem,1.55vw,1.5rem)]" dir="ltr">
              {parts[1]}
            </span>
            {parts[2] && (
              <span className="shrink-0 text-[0.7rem] font-bold text-muted-foreground">
                {parts[2]}
              </span>
            )}
          </div>
        ) : (
          <span
            className="block min-w-0 break-words text-[clamp(1.05rem,1.55vw,1.5rem)]"
            dir="auto"
          >
            {value}
          </span>
        )}
      </div>
      {bar != null && (
        <div className="mt-1.5 h-1.5 rounded-full bg-muted">
          <div
            className="h-full rounded-full bg-[var(--rep-teal)]"
            style={{ width: `${Math.max(0, Math.min(100, bar))}%` }}
          />
        </div>
      )}
      <p
        className="mt-auto min-h-4 truncate pt-1 text-[11px] leading-4 text-muted-foreground"
        title={subTitle ?? sub}
      >
        {sub}
      </p>
    </div>
  );
}

/** A small figure box (leads, calls, attendance). */
export function Mini({
  icon: I,
  label,
  value,
  warn,
  hint,
}: {
  icon: LucideIcon;
  label: string;
  value: string;
  warn?: boolean | undefined;
  hint?: string | undefined;
}) {
  return (
    <div
      className={cn(
        "min-w-0 rounded-xl border bg-card px-3 py-1.5",
        warn ? "border-[#bfe9a8] bg-[#f0fbe8]" : "border-border",
      )}
    >
      <p className="flex min-w-0 items-center justify-between gap-1.5 text-xs text-muted-foreground">
        <span className="min-w-0 truncate" title={label}>
          {label}
        </span>
        <I className="size-3.5 shrink-0" aria-hidden />
      </p>
      <p className="text-lg font-extrabold leading-tight tabular-nums">{value}</p>
      {hint && <p className="text-[10px] leading-4 text-muted-foreground">{hint}</p>}
    </div>
  );
}

/** Horizontal bars: label + count, a slim bar under it. */
export function Bars({
  rows,
}: {
  rows: { key: string; label: string; value: number; text: string; color?: string | undefined }[];
}) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <ul className="space-y-2">
      {rows.map((r) => (
        <li key={r.key} className="text-sm">
          <div className="flex items-baseline justify-between gap-2">
            <span className="min-w-0 truncate text-[13px] font-semibold" title={r.label}>
              {r.label}
            </span>
            <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{r.text}</span>
          </div>
          <div className="mt-1 h-1.5 rounded-full bg-muted">
            <div
              className="h-full rounded-full"
              style={{
                width: `${(100 * r.value) / max}%`,
                background: r.color ?? "var(--rep-teal)",
              }}
            />
          </div>
        </li>
      ))}
    </ul>
  );
}

const HEAD_CELL = "whitespace-nowrap px-2 py-1.5 text-start text-[11px] font-semibold";
const CELL = "px-2 py-1.5";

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
        <table className="w-full min-w-[560px] text-[13px] tabular-nums">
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
                <td className={cn(CELL, "whitespace-nowrap font-bold")}>{monthLong(m.month)}</td>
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
                <td className={cn(CELL, m.late > 0 && "font-bold text-bad")}>{m.late}</td>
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
      className="mt-2 inline-flex items-center gap-1 rounded-md px-1 py-0.5 text-xs font-semibold text-primary hover:underline focus-visible:outline-2 focus-visible:outline-primary"
    >
      {children}
      <span aria-hidden className="rtl:rotate-0 ltr:rotate-180">
        {open ? "↑" : "←"}
      </span>
    </button>
  );
}
