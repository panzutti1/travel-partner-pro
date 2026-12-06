// Small building blocks of the «حجز جديد» page.
import type { ReactNode } from "react";
import { FLIGHT_LOOK, FL_BTN, FL_FOCUS } from "./flight-look";
import {
  BedDouble,
  Bus,
  Check,
  BadgeCheck,
  Info,
  Landmark,
  MoonStar,
  Plane,
  Sailboat,
  Stamp,
  Ticket,
  Trash2,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import type { NbKind, Pax, SupplierConfirm } from "./model";
import { Input } from "@/components/ui/input";

export const NB_ICON: Record<NbKind, LucideIcon> = {
  hotel: BedDouble,
  transport: Bus,
  flight: Plane,
  visa: Stamp,
  hajj: Landmark,
  umrah: MoonStar,
  daytrip: Sailboat,
};

export const NB_TONE: Record<NbKind, string> = {
  hotel: "bg-emerald-500/12 text-emerald-700 dark:text-emerald-300",
  transport: "bg-amber-500/14 text-amber-700 dark:text-amber-300",
  flight: "bg-sky-500/12 text-sky-700 dark:text-sky-300",
  visa: "bg-violet-500/12 text-violet-700 dark:text-violet-300",
  hajj: "bg-stone-500/14 text-stone-700 dark:text-stone-300",
  umrah: "bg-teal-500/12 text-teal-700 dark:text-teal-300",
  daytrip: "bg-cyan-500/12 text-cyan-700 dark:text-cyan-300",
};

/** Frame of one service in the booking. */
export function LineCard({
  kind,
  title,
  aside,
  middle,
  onRemove,
  children,
  look,
}: {
  kind: NbKind;
  title: string;
  /** the flight card's own look (owner 2026-11-28) */
  look?: "flight" | undefined;
  aside?: ReactNode;
  /** between the title and the switch (outside transport: its stepper) */
  middle?: ReactNode;
  /** left out: no remove button (editing a booked service) */
  onRemove?: (() => void) | undefined;
  children: ReactNode;
}) {
  const Icon = NB_ICON[kind];
  const fl = look === "flight";
  return (
    <section
      className={cn(
        "vx-card overflow-hidden rounded-2xl border bg-card shadow-sm",
        fl &&
          "vx-fl rounded-[24px] border-[var(--fl-line)] bg-[linear-gradient(135deg,var(--fl-page),var(--fl-main))] text-[var(--fl-text)]",
      )}
      style={fl ? FLIGHT_LOOK : undefined}
      aria-label={title}
    >
      <header
        className={cn(
          "flex flex-wrap items-center gap-3 border-b bg-muted/30 px-5 py-3",
          fl && "border-[var(--fl-line)] bg-transparent px-6 py-4",
        )}
      >
        <span
          className={cn(
            "grid size-10 place-items-center rounded-xl",
            fl
              ? "size-12 rounded-[14px] bg-[var(--fl-sky-bg)] text-[var(--fl-sky)]"
              : NB_TONE[kind],
          )}
        >
          <Icon className={fl ? "size-6" : "size-5"} strokeWidth={fl ? 2 : undefined} />
        </span>
        <h3
          className={cn(
            "font-display text-base font-semibold",
            fl && "font-sans text-[26px] font-bold text-[var(--fl-text)]",
          )}
        >
          {title}
        </h3>
        {middle && <div className="mx-auto">{middle}</div>}
        <div className={cn("flex items-center gap-2", !middle && "ms-auto")}>
          {aside}
          {onRemove && (
            <Button
              type="button"
              size="icon"
              variant="ghost"
              className={cn(
                "size-8 text-muted-foreground hover:text-bad",
                fl &&
                  "size-11 rounded-[14px] border border-[var(--fl-line)] text-[var(--fl-text2)] hover:bg-[var(--fl-card)]",
              )}
              aria-label={`شيل ${title}`}
              onClick={onRemove}
            >
              <Trash2 className="size-4" />
            </Button>
          )}
        </div>
      </header>
      <div className={cn("space-y-4 p-5", fl && "space-y-5 p-4 sm:p-6")}>{children}</div>
    </section>
  );
}

/** Two-option switch («من العروض» / «خارجي»). */
export function Toggle<T extends string>({
  value,
  options,
  onChange,
  label,
  look,
}: {
  value: T;
  options: readonly (readonly [T, string])[];
  onChange: (v: T) => void;
  label: string;
  look?: "flight" | undefined;
}) {
  const fl = look === "flight";
  return (
    <div
      className={cn(
        "inline-flex rounded-lg border bg-muted/40 p-0.5 text-xs",
        fl && "rounded-full border-[var(--fl-line)] bg-[var(--fl-input)] p-1 text-sm",
      )}
      role="radiogroup"
      aria-label={label}
    >
      {options.map(([k, v]) => (
        <button
          key={k}
          type="button"
          role="radio"
          aria-checked={value === k}
          onClick={() => onChange(k)}
          className={cn(
            "rounded-md px-3 py-1.5 font-medium transition-colors",
            fl
              ? cn(
                  "h-9 rounded-full px-5 font-semibold",
                  FL_FOCUS,
                  value === k ? FL_BTN : "text-[var(--fl-text2)] hover:bg-[var(--fl-card)]",
                )
              : value === k
                ? "bg-primary-solid text-primary-foreground"
                : "text-muted-foreground hover:bg-muted",
          )}
        >
          {v}
        </button>
      ))}
    </div>
  );
}

/** Which passengers take a service: everybody by default, tap to leave someone out. */
export function PaxChips({
  pax,
  value,
  onChange,
}: {
  pax: readonly Pax[];
  value: number[] | null;
  onChange: (v: number[] | null) => void;
}) {
  const on = new Set(value ?? pax.map((p) => p.key));
  if (pax.length === 0)
    return <p className="text-xs text-muted-foreground">أضف المسافرين الأول.</p>;
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <span className="text-xs text-muted-foreground">المسافرين:</span>
      {pax.map((p, i) => {
        const active = on.has(p.key);
        return (
          <button
            key={p.key}
            type="button"
            aria-pressed={active}
            onClick={() => {
              const next = new Set(on);
              if (active) next.delete(p.key);
              else next.add(p.key);
              const keys = pax.map((x) => x.key).filter((k) => next.has(k));
              onChange(keys.length === pax.length ? null : keys);
            }}
            className={cn(
              "inline-flex items-center gap-1 rounded-full border px-3 py-1 text-xs transition-colors",
              active
                ? "border-primary/40 bg-primary/10 text-primary"
                : "text-muted-foreground line-through",
            )}
          >
            {active && <Check className="size-3" />}
            {p.name.trim() || `مسافر ${i + 1}`}
            {p.type === "child" && <span className="text-[10px]">(طفل)</span>}
          </button>
        );
      })}
    </div>
  );
}

export const moneyInput =
  "text-end tabular-nums [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none";

/**
 * «اتأكد من المورد» while booking: ticked (or a confirmation number typed) = the line is saved
 * confirmed by the supplier right away; the number is optional (owner 2026-11-16).
 */
export function SupplierConfirmBox({
  value,
  onChange,
  who = "المورد",
  look,
}: {
  value: SupplierConfirm;
  onChange: (v: SupplierConfirm) => void;
  who?: string;
  look?: "flight" | undefined;
}) {
  const on = Boolean(value.supplierConfirmed || value.confirmationNo?.trim());
  if (look === "flight")
    return (
      <div
        className={cn(
          "flex flex-wrap items-center gap-x-5 gap-y-3 rounded-[20px] border border-dashed px-4 py-4 sm:px-6",
          on ? "border-[var(--fl-mint)] bg-[var(--fl-card-on)]" : "border-[var(--fl-line)]",
        )}
      >
        <label className="flex cursor-pointer items-center gap-3 text-[18px] font-bold text-[var(--fl-text)]">
          <input
            type="checkbox"
            className={cn("size-5 rounded accent-[var(--fl-mint)]", FL_FOCUS)}
            checked={on}
            onChange={(e) =>
              onChange(
                e.target.checked
                  ? { supplierConfirmed: true, confirmationNo: value.confirmationNo ?? "" }
                  : { supplierConfirmed: false, confirmationNo: "" },
              )
            }
          />
          <Info className="size-5 text-[var(--fl-text2)]" strokeWidth={2} />
          تأكيد من {who}
        </label>
        <label className="relative block w-full max-w-md flex-1">
          <span className="sr-only">رقم تأكيد الحجز من المورد</span>
          <Ticket
            className="pointer-events-none absolute start-4 top-1/2 size-6 -translate-y-1/2 text-[var(--fl-text2)]"
            strokeWidth={2}
          />
          <input
            aria-label="رقم تأكيد الحجز من المورد"
            placeholder="رقم التأكيد (اختياري)"
            dir="auto"
            maxLength={80}
            className={cn(
              "h-[52px] w-full rounded-[14px] border border-[var(--fl-line)] bg-[var(--fl-input)] ps-14 pe-4 text-base text-[var(--fl-text)] tabular-nums placeholder:text-[var(--fl-muted)]",
              FL_FOCUS,
            )}
            value={value.confirmationNo ?? ""}
            onChange={(e) =>
              onChange({
                supplierConfirmed: value.supplierConfirmed || e.target.value.trim() !== "",
                confirmationNo: e.target.value,
              })
            }
          />
        </label>
        <span className="text-[13px] text-[var(--fl-text2)]">
          {on ? "هيتسجل مؤكد من المورد على طول." : "لو مش متأكد سيبه — يفضل «مستني المورد»."}
        </span>
      </div>
    );
  return (
    <div
      className={cn(
        "flex flex-wrap items-center gap-3 rounded-xl border px-3 py-2.5",
        on ? "border-emerald-500/40 bg-emerald-500/8" : "border-dashed",
      )}
    >
      <label className="flex cursor-pointer items-center gap-2 text-sm font-medium">
        <input
          type="checkbox"
          className="size-4 accent-emerald-600"
          checked={on}
          onChange={(e) =>
            onChange(
              e.target.checked
                ? { supplierConfirmed: true, confirmationNo: value.confirmationNo ?? "" }
                : { supplierConfirmed: false, confirmationNo: "" },
            )
          }
        />
        <BadgeCheck className={cn("size-4", on ? "text-emerald-600" : "text-muted-foreground")} />
        اتأكد من {who}
      </label>
      <Input
        aria-label="رقم تأكيد الحجز من المورد"
        placeholder="رقم التأكيد (اختياري)"
        dir="ltr"
        maxLength={80}
        className="h-9 w-48 tabular-nums"
        value={value.confirmationNo ?? ""}
        onChange={(e) =>
          onChange({
            supplierConfirmed: value.supplierConfirmed || e.target.value.trim() !== "",
            confirmationNo: e.target.value,
          })
        }
      />
      <span className="text-xs text-muted-foreground">
        {on ? "هيتسجل مؤكد من المورد على طول" : "لو مش متأكد سيبه — يفضل «مستني المورد»"}
      </span>
    </div>
  );
}
