import { CheckCircle2 } from "lucide-react";
import { cn } from "@/lib/utils";

/** Numbered steps («إنشاء حجز», the booking file); each jumps to its section and turns into a check when it is filled. */
export function StepNav({
  steps,
  className,
  label = "خطوات الحجز",
}: {
  steps: { id: string; label: string; done: boolean }[];
  className?: string;
  label?: string;
}) {
  const current = steps.findIndex((x) => !x.done);
  return (
    <nav
      aria-label={label}
      className={cn("vx-card rounded-2xl border bg-card px-4 py-3", className)}
    >
      <ol className="flex items-center gap-2">
        {steps.map((st, i) => {
          const on = i === current;
          return (
            <li key={st.label} className="flex min-w-0 flex-1 items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  // a closed capsule opens first, then the page scrolls to it
                  window.dispatchEvent(new CustomEvent("vx-reveal", { detail: st.id }));
                  setTimeout(
                    () =>
                      document
                        .getElementById(st.id)
                        ?.scrollIntoView({ behavior: "smooth", block: "start" }),
                    60,
                  );
                }}
                aria-current={on ? "step" : undefined}
                className="flex min-w-0 items-center gap-2 text-start"
              >
                <span
                  className={cn(
                    "grid size-8 shrink-0 place-items-center rounded-full text-sm font-semibold tabular-nums transition-colors",
                    st.done
                      ? "bg-good text-white"
                      : on
                        ? "bg-primary-solid text-primary-foreground ring-4 ring-primary/20"
                        : "bg-muted text-muted-foreground",
                  )}
                >
                  {st.done ? <CheckCircle2 className="size-4" /> : i + 1}
                </span>
                <span
                  className={cn(
                    "truncate text-sm font-medium max-sm:hidden",
                    on
                      ? "font-semibold text-foreground"
                      : st.done
                        ? "text-foreground/80"
                        : "text-muted-foreground",
                  )}
                >
                  {st.label}
                </span>
              </button>
              {i < steps.length - 1 && (
                <span
                  className={cn(
                    "h-0.5 min-w-3 flex-1 rounded-full",
                    st.done ? "bg-good/60" : "bg-border",
                  )}
                  aria-hidden
                />
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
