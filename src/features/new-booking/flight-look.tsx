// The owner's look for the outside flight card in «إنشاء حجز» (2026-11-28, reference «Flight Booking Module — UX
// Redesign»): dark petrol-green surfaces, mint selection, sky-blue aviation icons, compact. Only the flight card
// uses it (header, «من العروض / خارجي», the route, the companies and «تأكيد من المورد»); every other card keeps
// the app's own look.
import type { CSSProperties, InputHTMLAttributes, ReactNode } from "react";
import { cn } from "@/lib/utils";
import "@fontsource/cairo/400.css";
import "@fontsource/cairo/600.css";
import "@fontsource/cairo/700.css";
import "@fontsource/inter/400.css";
import "@fontsource/inter/600.css";

/** Exact tokens of the reference. */
export const FLIGHT_LOOK = {
  "--fl-page": "#0F0F0F",
  "--fl-main": "#141414",
  "--fl-section": "#1F1F1F",
  "--fl-card": "#171717",
  "--fl-card-on": "#1F1F1F",
  "--fl-input": "#141414",
  "--fl-line": "#3A3A3A",
  "--fl-mint": "#FF6A3D",
  "--fl-btn": "#FF6A3D",
  "--fl-sky": "#FF7A51",
  "--fl-sky-bg": "#2B2B2B",
  "--fl-text": "#F8F8F8",
  "--fl-text2": "#C0C0C0",
  "--fl-muted": "#999999",
  "--fl-req": "#FF5252",
  // the details / pricing part (owner 2026-11-28, «Flight Details & Ticket Pricing»)
  "--fl-sec2": "#171717",
  "--fl-in2": "#141414",
  "--fl-sug": "#1F1F1F",
  "--fl-act": "#FF6A3D",
  "--fl-gold": "#FFC928",
  fontFamily: "Cairo, Inter, system-ui, sans-serif",
} as CSSProperties;

// by day (html:not(.dark) .vx-fl in styles.css) these become the brand teal with white text
export const FL_BTN =
  "bg-[linear-gradient(135deg,var(--fl-btn-a,#FF6A3D),var(--fl-btn-b,#FF6A3D))] text-[var(--fl-on-btn,#111111)]";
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
            done ? FL_BTN : "bg-[var(--fl-step,#1A4A4F)] text-[var(--fl-text)]",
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

/** A labelled 46 px field with its icon (flight details / prices). `ltr` for numbers, times, codes. */
export function FlField({
  label,
  icon,
  hint,
  ltr,
  required,
  className,
  ...input
}: {
  label: string;
  icon?: ReactNode;
  hint?: string;
  ltr?: boolean;
  required?: boolean;
  className?: string;
} & Omit<InputHTMLAttributes<HTMLInputElement>, "className">) {
  return (
    <label className={cn("block min-w-0", className)}>
      <span className="mb-1.5 block text-[14px] font-semibold text-[var(--fl-text)]">
        {label}
        {required && <span className="ms-1 text-[var(--fl-req)]">*</span>}
      </span>
      <span className="relative block">
        {icon && (
          <span className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 rtl:right-3.5 ltr:left-3.5 ltr:right-auto">
            {icon}
          </span>
        )}
        <input
          aria-label={label}
          dir={ltr ? "ltr" : undefined}
          {...input}
          className={cn(
            "h-[46px] w-full rounded-[12px] border border-[var(--fl-line)] bg-[var(--fl-in2)] px-3.5 text-[14px] font-medium text-[var(--fl-text)] placeholder:text-[var(--fl-muted)] [color-scheme:dark]",
            // physical padding: an ltr input flips logical padding (the icon sits on the right in Arabic)
            icon && "rtl:pr-11 ltr:pl-11",
            ltr && "text-start tabular-nums",
            FL_FOCUS,
          )}
        />
      </span>
      {hint && <span className="mt-1 block text-[12px] text-[var(--fl-text2)]">{hint}</span>}
    </label>
  );
}
