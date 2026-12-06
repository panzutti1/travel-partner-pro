// The owner's look for outside transport in «إنشاء حجز» (2026-11-25, from his reference «Transport Booking UX
// Handoff»): dark teal surfaces, mint accent, gold route badges, a hero with the bus illustration, filter chips,
// company cards with a departure-times box and a phone bar. Kept compact on purpose (owner: «ما تاخدش مساحة
// كبيرة من الصفحة»). Pure helpers (`sortCompanies`, `departures`, favourites) are tested in transport-look.test.
import type { CSSProperties, ReactNode } from "react";
import { Check } from "lucide-react";
import { cn } from "@/lib/utils";
import type { TransportStop } from "@/features/hotel-bookings/api";

/** The palette of the reference (hex values from it). */
export const TRANSPORT_LOOK = {
  "--t-bg": "#041A1E",
  "--t-surf": "#07262B",
  "--t-surf2": "#0A3136",
  "--t-glow": "#13D7C5",
  "--t-mint": "#2DE7D2",
  "--t-mint2": "#74FFF1",
  "--t-gold": "#8B7A1D",
  "--t-gold2": "#C0A945",
  "--t-text": "#F5FBFA",
  "--t-text2": "#B7D3D1",
  "--t-muted": "#4E7170",
  "--t-line": "#0F4D52",
} as CSSProperties;

export type TransportSort = "all" | "fav" | "stops" | "fast";

/** Departure times of the going side, earliest first («مواعيد المغادرة»). */
export function departures(stops: readonly TransportStop[]): string[] {
  return stops
    .map((s) => s.time)
    .filter((t) => /^\d{1,2}:\d{2}$/.test(t))
    .sort((a, b) => a.padStart(5, "0").localeCompare(b.padStart(5, "0")));
}

/**
 * The chips: «الكل» keeps the order, «المفضلة» only the starred ones, «الأقل توقفاً» fewest pickup points
 * first (a company without points last), «الأسرع» the earliest departure first.
 */
export function sortCompanies<T extends { party_id: string }>(
  list: readonly T[],
  sort: TransportSort,
  fav: readonly string[],
  stopsOf: (c: T) => readonly TransportStop[],
): T[] {
  if (sort === "fav") return list.filter((c) => fav.includes(c.party_id));
  const rest = [...list];
  if (sort === "stops") {
    const n = (c: T) => stopsOf(c).length || Number.POSITIVE_INFINITY;
    return rest.sort((a, b) => n(a) - n(b));
  }
  if (sort === "fast") {
    const first = (c: T) => departures(stopsOf(c))[0]?.padStart(5, "0") ?? "99:99";
    return rest.sort((a, b) => first(a).localeCompare(first(b)));
  }
  return rest;
}

const FAV_KEY = "vx.transport.fav";

export function readFav(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(FAV_KEY) ?? "[]") as unknown;
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

export function toggleFav(list: readonly string[], id: string): string[] {
  const next = list.includes(id) ? list.filter((x) => x !== id) : [...list, id];
  try {
    localStorage.setItem(FAV_KEY, JSON.stringify(next));
  } catch {
    /* private mode: kept for this page only */
  }
  return next;
}

/** «اختيار الرحلة — مراجعة الحجز — التأكيد» in the card's header. */
export function TransportStepper({ done }: { done: [boolean, boolean, boolean] }) {
  const steps = ["اختيار الرحلة", "مراجعة الحجز", "التأكيد"];
  return (
    <ol className="hidden items-center gap-2 text-xs md:flex" aria-label="مراحل حجز النقل">
      {steps.map((s, i) => (
        <li key={s} className="flex items-center gap-2">
          {i > 0 && <span className="h-px w-8 bg-border" aria-hidden />}
          <span
            className={cn(
              "grid size-5 place-items-center rounded-full border text-[10px] font-bold",
              done[i]
                ? "border-transparent bg-[var(--t-mint)] text-[var(--t-on-mint,#041A1E)]"
                : "border-muted-foreground/40 text-muted-foreground",
            )}
          >
            {done[i] ? <Check className="size-3" /> : i + 1}
          </span>
          <span className={done[i] ? "font-semibold" : "text-muted-foreground"}>{s}</span>
        </li>
      ))}
    </ol>
  );
}

export function Chip({
  on,
  onClick,
  icon,
  children,
}: {
  on: boolean;
  onClick: () => void;
  icon?: ReactNode;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={cn(
        "inline-flex h-7 items-center gap-1.5 rounded-full border px-3 text-xs font-medium transition-colors",
        on
          ? "border-transparent bg-[var(--t-mint)] text-[var(--t-bg)]"
          : "border-[var(--t-line)] bg-[var(--t-surf)] text-[var(--t-text2)] hover:border-[var(--t-mint)]/60",
      )}
    >
      {icon}
      {children}
    </button>
  );
}
