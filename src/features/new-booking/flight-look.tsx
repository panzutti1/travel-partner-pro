// The owner's look for the outside flight card in «إنشاء حجز» (2026-11-28, reference «Flight Booking Module — UX
// Redesign»): dark petrol-green surfaces, mint selection, sky-blue aviation icons, compact. Only the flight card
// uses it (header, «من العروض / خارجي», the route, the companies and «تأكيد من المورد»); every other card keeps
// the app's own look.
import type { CSSProperties, ReactNode } from "react";
import { cn } from "@/lib/utils";
import "@fontsource/cairo/400.css";
import "@fontsource/cairo/600.css";
import "@fontsource/cairo/700.css";
import "@fontsource/inter/400.css";
import "@fontsource/inter/600.css";

/** Exact tokens of the reference. */
export const FLIGHT_LOOK = {
  "--fl-page": "#041A1E",
  "--fl-main": "#052629",
  "--fl-section": "#082D31",
  "--fl-card": "#06292D",
  "--fl-card-on": "#09383C",
  "--fl-input": "#041D21",
  "--fl-line": "#245359",
  "--fl-mint": "#00DFCC",
  "--fl-btn": "#18D6C5",
  "--fl-sky": "#78E3EE",
  "--fl-sky-bg": "#064B57",
  "--fl-text": "#F5FBFA",
  "--fl-text2": "#B1CFCD",
  "--fl-muted": "#89A9A7",
  "--fl-req": "#FF5252",
  fontFamily: "Cairo, Inter, system-ui, sans-serif",
} as CSSProperties;

export const FL_BTN = "bg-[linear-gradient(135deg,#20DFCC,#18C9B9)] text-[#04201F]";
export const FL_FOCUS =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--fl-mint)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--fl-main)]";

/** A rounded section with its number, icon and title («1 خط الطيران»). */
export function FlSection({
  n,
  icon,
  title,
  done,
  children,
  action,
}: {
  n: number;
  icon: ReactNode;
  title: string;
  done?: boolean;
  children: ReactNode;
  action?: ReactNode;
}) {
  return (
    <section
      aria-label={title}
      className="rounded-[20px] border border-[var(--fl-line)] bg-[var(--fl-section)] p-4 sm:p-6"
    >
      <header className="mb-4 flex flex-wrap items-center gap-3">
        <span
          className={cn(
            "grid size-7 shrink-0 place-items-center rounded-full text-sm font-bold",
            done ? FL_BTN : "bg-[#1A4A4F] text-[var(--fl-text)]",
          )}
        >
          {n}
        </span>
        <span className="text-[var(--fl-sky)]">{icon}</span>
        <h4 className="text-[20px] font-bold leading-tight text-[var(--fl-text)]">{title}</h4>
        {action && <div className="ms-auto">{action}</div>}
      </header>
      {children}
    </section>
  );
}
