// «كبسولة»: a section of a long page that opens and closes in place. The header always shows a one-line
// summary (and a red alert when something needs doing), so closing it never hides work. The body stays
// mounted while closed, so a half-typed payment or comment is not lost. What was opened is remembered.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";

const KEY = "vx-capsules";
function stored(id: string): boolean | null {
  try {
    const v = (JSON.parse(localStorage.getItem(KEY) ?? "{}") as Record<string, boolean>)[id];
    return typeof v === "boolean" ? v : null;
  } catch {
    return null;
  }
}
function remember(id: string, open: boolean) {
  try {
    const all = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Record<string, boolean>;
    localStorage.setItem(KEY, JSON.stringify({ ...all, [id]: open }));
  } catch {
    /* storage unavailable: the choice just is not remembered */
  }
}

export function Capsule({
  id,
  title,
  icon: Icon,
  summary,
  alert,
  defaultOpen = false,
  forceOpen = false,
  hideInnerTitle = false,
  children,
}: {
  id: string;
  title: string;
  icon: typeof ChevronDown;
  summary?: ReactNode;
  /** something needs doing: shown in red next to the summary */
  alert?: string | null;
  defaultOpen?: boolean;
  /** open now whatever was remembered (e.g. the user is adding services) */
  forceOpen?: boolean;
  /** the child section repeats its own title row: hide it, the capsule header says it */
  hideInnerTitle?: boolean;
  children: ReactNode;
}) {
  const [open, setOpen] = useState<boolean>(forceOpen || (stored(id) ?? defaultOpen));
  const shown = open || forceOpen;
  const body = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const reveal = (e: Event) => {
      const target = document.getElementById(String((e as CustomEvent).detail));
      if (target && (target.id === id || body.current?.contains(target))) setOpen(true);
    };
    window.addEventListener("vx-reveal", reveal);
    return () => window.removeEventListener("vx-reveal", reveal);
  }, [id]);
  return (
    <div
      id={id}
      className="vx-card scroll-mt-24 overflow-hidden rounded-2xl border bg-card shadow-sm"
    >
      <button
        type="button"
        aria-expanded={shown}
        aria-controls={`${id}-body`}
        onClick={() => {
          setOpen(!shown);
          remember(id, !shown);
        }}
        className="flex w-full items-center gap-3 px-5 py-3.5 text-start transition-colors hover:bg-muted/40"
      >
        <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary">
          <Icon className="size-4" />
        </span>
        <span className="font-semibold">{title}</span>
        <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">{summary}</span>
        {alert && (
          <span className="shrink-0 rounded-full bg-bad/10 px-2 py-0.5 text-xs font-semibold text-bad">
            {alert}
          </span>
        )}
        <ChevronDown
          className={cn(
            "size-4 shrink-0 text-muted-foreground transition-transform",
            shown && "rotate-180",
          )}
        />
      </button>
      <div
        ref={body}
        id={`${id}-body`}
        hidden={!shown}
        className={cn(
          "space-y-4 border-t p-3",
          "[&>section]:rounded-xl [&>section]:border-0 [&>section]:shadow-none [&>section]:bg-transparent [&>section]:p-2",
          hideInnerTitle && "[&>section>div:first-child]:hidden",
        )}
      >
        {children}
      </div>
    </div>
  );
}
