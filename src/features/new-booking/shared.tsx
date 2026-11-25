// Small building blocks of the «حجز جديد» page.
import type { ReactNode } from "react";
import {
  BedDouble,
  Bus,
  Check,
  BadgeCheck,
  Landmark,
  MoonStar,
  Plane,
  Sailboat,
  Stamp,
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
}: {
  kind: NbKind;
  title: string;
  aside?: ReactNode;
  /** between the title and the switch (outside transport: its stepper) */
  middle?: ReactNode;
  /** left out: no remove button (editing a booked service) */
  onRemove?: (() => void) | undefined;
  children: ReactNode;
}) {
  const Icon = NB_ICON[kind];
  return (
    <section
      className="vx-card overflow-hidden rounded-2xl border bg-card shadow-sm"
      aria-label={title}
    >
      <header className="flex flex-wrap items-center gap-3 border-b bg-muted/30 px-5 py-3">
        <span className={cn("grid size-10 place-items-center rounded-xl", NB_TONE[kind])}>
          <Icon className="size-5" />
        </span>
        <h3 className="font-display text-base font-semibold">{title}</h3>
        {middle && <div className="mx-auto">{middle}</div>}
        <div className={cn("flex items-center gap-2", !middle && "ms-auto")}>
          {aside}
          {onRemove && (
            <Button
              type="button"
              size="icon"
              variant="ghost"
              className="size-8 text-muted-foreground hover:text-bad"
              aria-label={`شيل ${title}`}
              onClick={onRemove}
            >
              <Trash2 className="size-4" />
            </Button>
          )}
        </div>
      </header>
      <div className="space-y-4 p-5">{children}</div>
    </section>
  );
}

/** Two-option switch («من العروض» / «خارجي»). */
export function Toggle<T extends string>({
  value,
  options,
  onChange,
  label,
}: {
  value: T;
  options: readonly (readonly [T, string])[];
  onChange: (v: T) => void;
  label: string;
}) {
  return (
    <div
      className="inline-flex rounded-lg border bg-muted/40 p-0.5 text-xs"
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
            value === k
              ? "bg-primary text-primary-foreground"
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
}: {
  value: SupplierConfirm;
  onChange: (v: SupplierConfirm) => void;
  who?: string;
}) {
  const on = Boolean(value.supplierConfirmed || value.confirmationNo?.trim());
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
