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
                onClick={() =>
                  document
                    .getElementById(st.id)
                    ?.scrollIntoView({ behavior: "smooth", block: "start" })
                }
                aria-current={on ? "step" : undefined}
                className="flex min-w-0 items-center gap-2 text-start"
              >
                <span
                  className={cn(
                    "grid size-8 shrink-0 place-items-center rounded-full text-sm font-semibold tabular-nums transition-colors",
                    st.done
                      ? "bg-good text-white"
                      : on
                        ? "bg-primary text-primary-foreground"
                        : "bg-muted text-muted-foreground",
                  )}
                >
                  {st.done ? <CheckCircle2 className="size-4" /> : i + 1}
                </span>
                <span
                  className={cn(
                    "truncate text-sm font-medium max-sm:hidden",
                    on ? "text-foreground" : "text-muted-foreground",
                  )}
                >
                  {st.label}
                </span>
              </button>
              {i < steps.length - 1 && (
                <span className="h-px min-w-3 flex-1 bg-border" aria-hidden />
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
