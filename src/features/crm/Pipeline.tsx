// «مراحل البيع (Pipeline)» (CRM redesign 2026-12-11, owner's references): a column per stage. A card can be
// dragged to another column, but the stage still changes only on the server: the drop opens the lead with the
// matching action ready (call result, or «تحويل إلى عميل») and nothing is saved until the user confirms it.
import { useMemo, useState } from "react";
import {
  Ban,
  ChevronDown,
  Clock3,
  GripVertical,
  Phone,
  Search,
  Tag,
  UserRound,
} from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { NativeSelect } from "@/components/app/ui";
import {
  EMPTY_FILTER,
  PIPELINE,
  filterLeads,
  moveIntent,
  sortLeads,
  type Lead,
  type LeadsData,
  type MoveIntent,
  type Stage,
} from "./model";
import { Avatar, ExistingBadge, NextChip, STAGE_LOOK, relDay, useCrmText } from "./ui";

export function Pipeline({
  data: d,
  onOpen,
}: {
  data: LeadsData;
  onOpen: (id: string, intent?: MoveIntent | null) => void;
}) {
  const { tr, num, stage } = useCrmText();
  const [q, setQ] = useState("");
  const [owner, setOwner] = useState("");
  const [showLost, setShowLost] = useState(false);
  const [drag, setDrag] = useState<Lead | null>(null);
  const [over, setOver] = useState<Stage | null>(null);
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

  const drop = (to: Stage) => {
    const l = drag;
    setDrag(null);
    setOver(null);
    if (!l || l.stage === to) return;
    const i = moveIntent(l.stage, to);
    if (!i) {
      toast.error(
        to === "won"
          ? tr(
              "التحويل لعميل من «مهتم» أو «عرض سعر» بس.",
              "Only «Interested» or «Quote» leads can be converted.",
            )
          : tr("مينفعش يرجع للمرحلة دي.", "A lead can't move back to this stage."),
      );
      return;
    }
    onOpen(l.id, i);
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <label className="relative min-w-[220px] flex-1">
          <Search
            className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
            aria-hidden
          />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={tr("ابحث في العملاء…", "Search leads…")}
            className="h-10 w-full rounded-xl border bg-card ps-9 pe-3 text-sm outline-none focus:border-primary/60"
          />
        </label>
        <label className="relative w-full sm:w-52">
          <UserRound
            className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
            aria-hidden
          />
          <NativeSelect
            className="h-10 w-full rounded-xl bg-card ps-9"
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
              : "bg-card hover:border-primary/40",
          )}
        >
          <Ban className="size-4" aria-hidden />
          {showLost
            ? tr("اخفي المغلقين", "Hide closed")
            : tr(`اعرض المغلقين (${num(lost)})`, `Show closed (${num(lost)})`)}
        </button>
      </div>
      <p className="text-xs text-muted-foreground">
        {tr(
          "اسحب الكارت لمرحلة تانية أو اضغط عليه: بيفتح ملف العميل والنتيجة المناسبة جاهزة، ومفيش حاجة بتتحفظ غير لما تضغط «سجّل».",
          "Drag a card to another stage or click it: the lead opens with the matching result ready, and nothing is saved until you press «Save».",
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
              onDragOver={(e) => {
                if (!drag) return;
                e.preventDefault();
                setOver(s);
              }}
              onDragLeave={() => setOver((x) => (x === s ? null : x))}
              onDrop={(e) => {
                e.preventDefault();
                drop(s);
              }}
              className={cn(
                "flex min-w-[190px] flex-1 basis-0 flex-col gap-2 rounded-2xl border bg-card p-2 shadow-sm transition",
                over === s && "ring-2 ring-primary/50",
              )}
            >
              <header className={cn("relative rounded-xl px-3 pb-3 pt-2.5", look.soft)}>
                <span className="absolute end-2.5 top-2.5 grid size-8 place-items-center rounded-lg bg-card shadow-sm">
                  <I className={cn("size-4", look.text)} aria-hidden />
                </span>
                <div className={cn("text-sm font-bold", look.text)}>{stage(s)}</div>
                <div className="mt-1 text-2xl font-extrabold tabular-nums">{num(list.length)}</div>
              </header>
              <Column list={list} onOpen={onOpen} onDrag={setDrag} />
            </section>
          );
        })}
      </div>
    </div>
  );
}

const STEP = 20;

function Column({
  list,
  onOpen,
  onDrag,
}: {
  list: Lead[];
  onOpen: (id: string) => void;
  onDrag: (l: Lead | null) => void;
}) {
  const { tr, num } = useCrmText();
  const [n, setN] = useState(STEP);
  if (list.length === 0)
    return (
      <p className="px-3 py-6 text-center text-xs text-muted-foreground">{tr("مفيش", "None")}</p>
    );
  return (
    <div className="flex max-h-[68vh] flex-col gap-2 overflow-y-auto">
      {list.slice(0, n).map((l) => (
        <Card key={l.id} l={l} onOpen={() => onOpen(l.id)} onDrag={onDrag} />
      ))}
      {list.length > n && (
        <button
          type="button"
          onClick={() => setN((x) => x + STEP)}
          className="inline-flex items-center justify-center gap-1 rounded-lg py-2 text-xs font-semibold text-primary hover:bg-muted"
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

function Card({
  l,
  onOpen,
  onDrag,
}: {
  l: Lead;
  onOpen: () => void;
  onDrag: (l: Lead | null) => void;
}) {
  const { tr, lang } = useCrmText();
  const movable = l.stage !== "won";
  return (
    <button
      type="button"
      onClick={onOpen}
      draggable={movable}
      onDragStart={(e) => {
        e.dataTransfer.effectAllowed = "move";
        e.dataTransfer.setData("text/plain", l.id);
        onDrag(l);
      }}
      onDragEnd={() => onDrag(null)}
      className="group w-full space-y-1.5 rounded-xl border bg-card p-3 text-start transition hover:border-primary/40 hover:shadow-sm"
    >
      <div className="flex items-start justify-between gap-1">
        <div className="min-w-0">
          <div className="truncate text-sm font-bold">{l.company}</div>
          {l.contact_name && (
            <div className="truncate text-xs text-muted-foreground">{l.contact_name}</div>
          )}
          <ExistingBadge lead={l} className="mt-1" />
        </div>
        {movable && (
          <GripVertical
            className="mt-0.5 size-4 shrink-0 text-muted-foreground/40 group-hover:text-muted-foreground"
            aria-hidden
          />
        )}
      </div>
      <div
        className="flex items-center gap-1.5 text-xs tabular-nums text-muted-foreground"
        dir="ltr"
      >
        <Phone className="size-3" aria-hidden />
        <span className="truncate">{l.phone}</span>
      </div>
      {l.source && (
        <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <Tag className="size-3" aria-hidden />
          <span className="truncate">{l.source}</span>
        </div>
      )}
      <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
        <Clock3 className="size-3" aria-hidden />
        <span className="truncate">
          {l.last_call_at
            ? `${tr("آخر تواصل:", "Last:")} ${relDay(l.last_call_at, lang)}`
            : tr("لسه محدش كلمه", "Never called")}
        </span>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1.5 border-t pt-2">
        <span className="flex min-w-0 items-center gap-1.5 text-xs" title={l.owner_name ?? ""}>
          <Avatar name={l.owner_name} className="size-6 text-[10px]" />
          <span className="max-w-[90px] truncate">
            {l.owner_name ?? tr("مش متوزع", "Unassigned")}
          </span>
        </span>
        <NextChip lead={l} />
      </div>
    </button>
  );
}
