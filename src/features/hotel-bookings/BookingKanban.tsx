// Kanban view of the booking board: one column per stage, one card per booking.
// Same data as the sheet (`SheetRow`), so filters and search apply to both views.
import { cn } from "@/lib/utils";
import { dateAr, formatMoney } from "@/features/operations/model";
import { PROCESS, SECTION_ORDER, tabOf, type SectionKey } from "./model";
import { groupAlerts, typeLabel, typeOf, type SheetRow } from "./sheet";

const URGENT: SectionKey[] = ["checkin", "refund"];

export function BookingKanban({
  rows,
  onOpen,
  onStage,
}: {
  rows: readonly SheetRow[];
  onOpen: (id: string) => void;
  /** clicking a column header switches to that stage's sheet */
  onStage: (t: SectionKey) => void;
}) {
  const by = Object.fromEntries(SECTION_ORDER.map((k) => [k, [] as SheetRow[]])) as Record<
    SectionKey,
    SheetRow[]
  >;
  for (const g of rows) {
    const t = tabOf(g.section);
    if (t !== "cancelled") by[t].push(g);
  }
  return (
    <div className="vx-scroll flex gap-3 overflow-x-auto pb-3" aria-label="لوحة الحجوزات">
      {SECTION_ORDER.map((t) => (
        <section
          key={t}
          className="flex w-72 shrink-0 flex-col rounded-2xl border bg-muted/30"
          aria-label={PROCESS[t].label}
        >
          <button
            type="button"
            onClick={() => onStage(t)}
            className="flex items-center justify-between gap-2 rounded-t-2xl px-3 py-2.5 text-start text-sm font-semibold hover:bg-muted"
          >
            <span>{PROCESS[t].label}</span>
            <span
              className={cn(
                "min-w-6 rounded-full px-1.5 text-center text-xs tabular-nums",
                by[t].length > 0 && URGENT.includes(t) ? "bg-bad/15 text-bad" : "bg-muted",
              )}
            >
              {by[t].length}
            </span>
          </button>
          <ul className="max-h-[70vh] space-y-2 overflow-y-auto px-2 pb-2">
            {by[t].length === 0 && (
              <li className="px-2 py-6 text-center text-xs text-muted-foreground">فاضي</li>
            )}
            {by[t].map((g) => {
              const r = g.lead;
              const alerts = groupAlerts(g);
              return (
                <li key={g.key}>
                  <button
                    type="button"
                    onClick={() => onOpen(r.reservation_id)}
                    className="w-full rounded-xl border bg-card p-3 text-start shadow-sm transition-colors hover:border-primary/40"
                  >
                    <span className="flex items-center justify-between gap-2">
                      <bdi className="truncate text-sm font-semibold">{r.customer_name}</bdi>
                      <span dir="ltr" className="shrink-0 text-xs text-primary">
                        {r.ref}
                      </span>
                    </span>
                    <span className="mt-1 block truncate text-xs text-muted-foreground">
                      {typeLabel(typeOf(r))}: <bdi>{r.title}</bdi>
                      {g.members.length > 1 ? ` +${g.members.length - 1}` : ""}
                    </span>
                    <span className="mt-1 block text-xs tabular-nums text-muted-foreground">
                      {dateAr(g.start)}
                      {g.end && g.end !== g.start ? ` ← ${dateAr(g.end)}` : ""}
                    </span>
                    <span className="mt-2 flex flex-wrap items-center gap-1.5 text-xs">
                      {g.money.map((m) => (
                        <span
                          key={m.currency}
                          className={cn(
                            "rounded-md px-1.5 py-0.5 tabular-nums",
                            m.outstanding > 0 ? "bg-bad/10 text-bad" : "bg-good/10 text-good",
                          )}
                        >
                          {m.outstanding > 0
                            ? `متبقي ${formatMoney(m.outstanding, m.currency)}`
                            : `مدفوع ${formatMoney(m.paid, m.currency)}`}
                        </span>
                      ))}
                      {alerts.length > 0 && (
                        <span className="rounded-md bg-warn/15 px-1.5 py-0.5 text-warn">
                          تنبيه {alerts.length}
                        </span>
                      )}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}
