// «مراحل البيع» (CRM redesign 2026-12-11): the leads as columns by stage. No drag and drop on purpose — a stage
// moves only by logging a call result (crm_log) or converting (crm_convert), so every card opens the lead drawer.
import { useMemo, useState } from "react";
import { Ban, ChevronDown, Phone, Search, UserRound } from "lucide-react";
import { cn } from "@/lib/utils";
import { NativeSelect } from "@/components/app/ui";
import {
  EMPTY_FILTER,
  PIPELINE,
  filterLeads,
  sortLeads,
  type Lead,
  type LeadsData,
  type Stage,
} from "./model";
import { Avatar, NextChip, STAGE_LOOK, relDay, useCrmText } from "./ui";

export function Pipeline({ data: d, onOpen }: { data: LeadsData; onOpen: (id: string) => void }) {
  const { tr, num, stage } = useCrmText();
  const [q, setQ] = useState("");
  const [owner, setOwner] = useState("");
  const [showLost, setShowLost] = useState(false);
  const leads = useMemo(
    () => sortLeads(filterLeads(d.leads, { ...EMPTY_FILTER, stage: "", q, owner }, d.me)),
    [d.leads, d.me, q, owner],
  );
  const by = useMemo(() => {
    const m = new Map<Stage, Lead[]>();
    for (const l of leads) m.set(l.stage, [...(m.get(l.stage) ?? []), l]);
    return m;
  }, [leads]);
  const cols: Stage[] = showLost ? [...PIPELINE, "lost"] : PIPELINE;
  const lost = by.get("lost")?.length ?? 0;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2 rounded-2xl border bg-card p-2.5 shadow-sm">
        <label className="relative min-w-[220px] flex-1">
          <Search
            className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
            aria-hidden
          />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={tr("ابحث في العملاء…", "Search leads…")}
            className="h-10 w-full rounded-xl border bg-background ps-9 pe-3 text-sm outline-none focus:border-primary/60"
          />
        </label>
        <label className="relative w-full sm:w-56">
          <UserRound
            className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
            aria-hidden
          />
          <NativeSelect
            className="h-10 w-full rounded-xl ps-9"
            value={owner}
            onChange={(e) => setOwner(e.target.value)}
          >
            <option value="">
              {d.can_manage
                ? tr("كل الموظفين", "All employees")
                : tr("بتوعي والمش متوزعين", "Mine and unassigned")}
            </option>
            <option value="me">{tr("بتوعي بس", "Mine only")}</option>
            <option value="none">{tr("مش متوزعين", "Unassigned")}</option>
            {d.can_manage &&
              d.staff.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
          </NativeSelect>
        </label>
        <button
          type="button"
          aria-pressed={showLost}
          onClick={() => setShowLost((v) => !v)}
          className={cn(
            "inline-flex h-10 items-center gap-1.5 rounded-xl border px-3 text-sm font-semibold",
            showLost
              ? "border-rose-300 bg-rose-50 text-rose-700 dark:bg-rose-500/10 dark:text-rose-300"
              : "hover:bg-muted",
          )}
        >
          <Ban className="size-4" aria-hidden />
          {showLost
            ? tr("اخفي المقفولين", "Hide closed")
            : tr(`اعرض المقفولين (${num(lost)})`, `Show closed (${num(lost)})`)}
        </button>
      </div>
      <p className="text-xs text-muted-foreground">
        {tr(
          "المرحلة بتتغير من ملف العميل: سجّل نتيجة المكالمة أو حوّله لعميل. اضغط أي كارت يفتح الملف.",
          "Stages change from the lead file: log a call result or convert it. Click a card to open it.",
        )}
      </p>
      <div className="flex gap-3 overflow-x-auto pb-2 [scrollbar-width:thin]">
        {cols.map((s) => {
          const look = STAGE_LOOK[s];
          const I = look.icon;
          const list = by.get(s) ?? [];
          return (
            <section
              key={s}
              aria-label={stage(s)}
              className="flex w-[270px] shrink-0 flex-col rounded-2xl border bg-muted/30"
            >
              <header
                className={cn(
                  "flex items-center justify-between gap-2 rounded-t-2xl px-3 py-2.5",
                  look.soft,
                )}
              >
                <span className={cn("flex items-center gap-1.5 text-sm font-bold", look.text)}>
                  <I className="size-4" aria-hidden />
                  {stage(s)}
                </span>
                <span
                  className={cn(
                    "rounded-full bg-card px-2 py-0.5 text-xs font-bold tabular-nums",
                    look.text,
                  )}
                >
                  {num(list.length)}
                </span>
              </header>
              <Column list={list} onOpen={onOpen} />
            </section>
          );
        })}
      </div>
    </div>
  );
}

const STEP = 20;

function Column({ list, onOpen }: { list: Lead[]; onOpen: (id: string) => void }) {
  const { tr, num } = useCrmText();
  const [n, setN] = useState(STEP);
  if (list.length === 0)
    return (
      <p className="px-3 py-6 text-center text-xs text-muted-foreground">{tr("مفيش", "None")}</p>
    );
  return (
    <div className="flex max-h-[70vh] flex-col gap-2 overflow-y-auto p-2">
      {list.slice(0, n).map((l) => (
        <Card key={l.id} l={l} onOpen={() => onOpen(l.id)} />
      ))}
      {list.length > n && (
        <button
          type="button"
          onClick={() => setN((x) => x + STEP)}
          className="inline-flex items-center justify-center gap-1 rounded-lg py-2 text-xs font-semibold text-primary hover:bg-card"
        >
          <ChevronDown className="size-3.5" aria-hidden />
          {tr(
            `اعرض ${num(Math.min(STEP, list.length - n))} كمان`,
            `Show ${num(Math.min(STEP, list.length - n))} more`,
          )}
        </button>
      )}
    </div>
  );
}

function Card({ l, onOpen }: { l: Lead; onOpen: () => void }) {
  const { tr, lang, kind, outcome } = useCrmText();
  return (
    <button
      type="button"
      onClick={onOpen}
      className="w-full space-y-2 rounded-xl border bg-card p-3 text-start shadow-sm transition hover:border-primary/40 hover:shadow"
    >
      <div className="min-w-0">
        <div className="truncate text-sm font-bold">{l.company}</div>
        <div className="truncate text-xs text-muted-foreground">
          {[kind(l.kind), l.contact_name].filter(Boolean).join(" · ")}
        </div>
      </div>
      <div
        className="flex items-center gap-1.5 text-xs tabular-nums text-muted-foreground"
        dir="ltr"
      >
        <Phone className="size-3" aria-hidden />
        {l.phone}
      </div>
      {l.last_call_at && (
        <div className="truncate text-xs text-muted-foreground">
          {tr("آخر مكالمة:", "Last call:")} {outcome(l.last_outcome)} ·{" "}
          {relDay(l.last_call_at, lang)}
        </div>
      )}
      <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1.5 border-t pt-2">
        <span className="flex min-w-0 items-center gap-1.5 text-xs">
          <Avatar name={l.owner_name} className="size-6 text-[10px]" />
          <span className="truncate">{l.owner_name ?? tr("مش متوزع", "Unassigned")}</span>
        </span>
        <NextChip lead={l} />
      </div>
    </button>
  );
}
