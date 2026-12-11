// «المتابعات» (CRM redesign 2026-12-11): the day's call work in five lists — overdue, today, upcoming, open
// leads with no call date, and leads nobody called for a week. One click opens the lead drawer.
import { useMemo, useState } from "react";
import {
  AlarmClock,
  BellRing,
  CalendarClock,
  CalendarDays,
  CalendarX2,
  Hourglass,
  Phone,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";
import {
  EMPTY_FILTER,
  UNTOUCHED_DAYS,
  filterLeads,
  followUps,
  idleDays,
  type FollowBucket,
  type Lead,
  type LeadsData,
} from "./model";
import { Empty, NextChip, Owner, StageBadge, relDay, telHref, useCrmText } from "./ui";

export function FollowUps({ data: d, onOpen }: { data: LeadsData; onOpen: (id: string) => void }) {
  const { tr, num } = useCrmText();
  const [mine, setMine] = useState(!d.can_manage);
  const leads = useMemo(
    () =>
      mine ? filterLeads(d.leads, { ...EMPTY_FILTER, stage: "", owner: "me" }, d.me) : d.leads,
    [d.leads, d.me, mine],
  );
  const b = useMemo(() => followUps(leads), [leads]);
  const [pick, setPick] = useState<FollowBucket>(() => (b.late.length ? "late" : "today"));
  const tabs: [FollowBucket, string, LucideIcon, string][] = [
    ["late", tr("متأخرة", "Overdue"), AlarmClock, "text-rose-600"],
    ["today", tr("اليوم", "Today"), CalendarClock, "text-orange-600"],
    ["upcoming", tr("القادمة", "Upcoming"), CalendarDays, "text-blue-600"],
    ["unscheduled", tr("بدون موعد", "No call date"), CalendarX2, "text-violet-600"],
    [
      "untouched",
      tr(`محدش كلمهم من ${UNTOUCHED_DAYS} أيام`, `Untouched ${UNTOUCHED_DAYS}+ days`),
      Hourglass,
      "text-slate-600",
    ],
  ];
  const list = b[pick];

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div role="tablist" className="flex min-w-0 flex-wrap gap-2">
          {tabs.map(([k, label, I, tone]) => (
            <button
              key={k}
              type="button"
              role="tab"
              aria-selected={pick === k}
              onClick={() => setPick(k)}
              className={cn(
                "inline-flex h-10 items-center gap-2 rounded-xl border px-3.5 text-sm font-semibold transition",
                pick === k
                  ? "border-primary bg-primary text-primary-foreground shadow-sm"
                  : "bg-card hover:border-primary/40",
              )}
            >
              <I className={cn("size-4", pick !== k && tone)} aria-hidden />
              {label}
              <span className="tabular-nums">({num(b[k].length)})</span>
            </button>
          ))}
        </div>
        {d.can_manage && (
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={mine}
              onChange={(e) => setMine(e.target.checked)}
              className="accent-[var(--primary)]"
            />
            {tr("متابعاتي بس", "Only mine")}
          </label>
        )}
      </div>

      {pick === "unscheduled" && list.length > 0 && (
        <p className="text-xs text-muted-foreground">
          {tr(
            "عملاء مفتوحين مالهمش ميعاد مكالمة — السيستم مش هيفكّر حد بيهم لحد ما يتحدد ميعاد.",
            "Open leads with no call date — nobody is reminded until a date is set.",
          )}
        </p>
      )}

      {list.length === 0 ? (
        <Empty>{tr("مفيش حاجة هنا.", "Nothing here.")}</Empty>
      ) : (
        <ul className="divide-y overflow-hidden rounded-2xl border bg-card shadow-sm">
          {list.map((l) => (
            <Item key={l.id} l={l} showIdle={pick === "untouched"} onOpen={() => onOpen(l.id)} />
          ))}
        </ul>
      )}
      <BrowserAlerts />
    </div>
  );
}

function Item({ l, showIdle, onOpen }: { l: Lead; showIdle: boolean; onOpen: () => void }) {
  const { tr, lang, outcome } = useCrmText();
  return (
    <li className="flex flex-wrap items-center gap-3 px-4 py-3 hover:bg-muted/40">
      <a
        href={telHref(l.phone)}
        aria-label={tr(`اتصل بـ ${l.company}`, `Call ${l.company}`)}
        className="grid size-9 shrink-0 place-items-center rounded-full bg-orange-50 text-primary hover:bg-orange-100 dark:bg-primary/15"
      >
        <Phone className="size-4" aria-hidden />
      </a>
      <button type="button" onClick={onOpen} className="min-w-[180px] flex-1 text-start">
        <span className="block truncate font-bold">{l.company}</span>
        <span className="block truncate text-xs text-muted-foreground">
          {l.last_call_at
            ? `${tr("آخر مكالمة:", "Last call:")} ${outcome(l.last_outcome)} · ${relDay(l.last_call_at, lang)}`
            : tr("لسه محدش كلمه", "Never called")}
          {showIdle && ` · ${tr(`${idleDays(l)} يوم`, `${idleDays(l)} days`)}`}
        </span>
      </button>
      <StageBadge stage={l.stage} />
      <span className="w-36 shrink-0">
        <Owner name={l.owner_name} />
      </span>
      <NextChip lead={l} />
      <button
        type="button"
        onClick={onOpen}
        className="h-8 rounded-lg border px-3 text-xs font-semibold text-primary hover:bg-primary/5"
      >
        {tr("افتح", "Open")}
      </button>
    </li>
  );
}

/** Offer the browser's own notifications once, so call reminders show even in another tab. */
function BrowserAlerts() {
  const { tr } = useCrmText();
  const [perm, setPerm] = useState(() =>
    typeof Notification === "undefined" ? "unsupported" : Notification.permission,
  );
  if (perm !== "default") return null;
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-dashed p-3 text-sm">
      <span>
        {tr(
          "عايز السيستم يفكّرك بالمكالمة حتى لو فاتح صفحة تانية؟",
          "Want call reminders even when another tab is open?",
        )}
      </span>
      <button
        type="button"
        onClick={() => {
          void Notification.requestPermission().then(setPerm, () => setPerm("denied"));
        }}
        className="inline-flex h-9 items-center gap-1.5 rounded-lg border bg-card px-3 font-semibold"
      >
        <BellRing className="size-4 text-primary" aria-hidden />
        {tr("شغّل تنبيهات المتصفح", "Turn on browser alerts")}
      </button>
    </div>
  );
}
