// A service card of «إنشاء حجز» that folds (owner 2026-11-25: «زي كولابس… لما تدوس عليها تفتح تاني بالتفاصيل،
// تدوس من تحت تتقفل»). Folded = one header line: what it is, the name, dates / rooms, the price and «ناقص …» when
// something is missing. Open = the full card with «اقفل» under it. A hotel's periods fold with their card.
// The card stays mounted while folded (hidden), so nothing typed is lost and prices keep being worked out.
import type { ReactNode } from "react";
import {
  BedDouble,
  Bus,
  ChevronDown,
  ChevronUp,
  FileCheck2,
  Landmark,
  Plane,
  Sun,
  Ticket,
} from "lucide-react";
import { cn } from "@/lib/utils";
import type { LineFacts } from "./facts";

const ICON: Record<string, typeof BedDouble> = {
  فندق: BedDouble,
  "فندق خارجي": BedDouble,
  نقل: Bus,
  طيران: Plane,
  تأشيرة: FileCheck2,
  عمرة: Landmark,
  حج: Landmark,
  "رحلة يوم": Sun,
};

export function LineFold({
  id,
  open,
  onToggle,
  facts,
  total,
  periods,
  problem,
  children,
}: {
  id: string;
  open: boolean;
  onToggle: () => void;
  facts: LineFacts;
  total: string;
  /** a hotel card with more than one period */
  periods?: number;
  problem: string | null;
  children: ReactNode;
}) {
  const Icon = ICON[facts.kind] ?? Ticket;
  const sub = facts.rows.slice(0, 2).join(" · ");
  return (
    <div className="space-y-2">
      {!open && (
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={false}
          aria-controls={`${id}-body`}
          className="vx-card flex w-full items-center gap-3 rounded-2xl border bg-card px-4 py-3.5 text-start shadow-sm transition hover:border-primary/40 hover:bg-primary/[0.03] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary">
            <Icon className="size-5" aria-hidden="true" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="flex flex-wrap items-center gap-2">
              <span className="rounded bg-primary/10 px-1.5 py-0.5 text-[11px] font-medium text-primary">
                {facts.kind}
              </span>
              <b className="truncate font-semibold">{facts.title}</b>
              {periods && periods > 1 ? (
                <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] text-muted-foreground">
                  {periods} فترات
                </span>
              ) : null}
            </span>
            {sub && (
              <span className="mt-1 block truncate text-xs text-muted-foreground">{sub}</span>
            )}
          </span>
          {problem && (
            <span
              className="hidden max-w-[16rem] shrink truncate rounded-full bg-warn/15 px-2.5 py-1 text-xs font-medium text-warn sm:inline"
              title={problem}
            >
              ناقص: {problem}
            </span>
          )}
          <span className="shrink-0 font-semibold tabular-nums">{total}</span>
          <ChevronDown className="size-5 shrink-0 text-muted-foreground" aria-hidden="true" />
        </button>
      )}
      {!open && problem && (
        <p className="px-2 text-xs font-medium text-warn sm:hidden">ناقص: {problem}</p>
      )}
      <div id={`${id}-body`} hidden={!open} className={cn(open && "space-y-2")}>
        {children}
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={true}
          aria-controls={`${id}-body`}
          className="flex w-full items-center justify-center gap-2 rounded-xl border border-dashed py-2 text-sm text-muted-foreground transition hover:border-primary/40 hover:bg-primary/[0.03] hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <ChevronUp className="size-4" aria-hidden="true" />
          اقفل «{facts.title}»
        </button>
      </div>
    </div>
  );
}
