// One lead in a side drawer (owner 2026-11-21; redesign 2026-12-11 after the owner's reference): who it is and
// how to reach him on one side, the work on the other — log a call (one tap per result; «مش مهتم» with a reason
// and «فيه أمل نرجعله؟»), add a note, schedule the next call, convert a won deal into a customer — and the whole
// history under it. Every action is a crm_* RPC; the stage moves only on the server (crm_log / crm_convert).
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  BellRing,
  Building2,
  CalendarClock,
  CalendarPlus,
  Check,
  Copy,
  Handshake,
  History,
  LoaderCircle,
  Mail,
  MapPin,
  MessageCircle,
  MoreHorizontal,
  NotebookPen,
  Pencil,
  Phone,
  PhoneCall,
  PhoneMissed,
  PhoneOff,
  Send,
  Sparkles,
  Tag,
  ThumbsDown,
  ThumbsUp,
  UserRound,
  UserRoundCheck,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { ErrorBox, Loading, NativeSelect } from "@/components/app/ui";
import { assignLeads, convertLead, crmKeys, leadQuery, logCall } from "./api";
import {
  REASONS,
  NEXT_DEFAULT_HOURS,
  STAGE_LABEL,
  needsNext,
  type Activity,
  type Lead,
  type LeadDetail,
  moveIntent,
  type MoveIntent,
  type Outcome,
  type Stage,
} from "./model";
import { LeadForm } from "./LeadForm";
import {
  ExistingBadge,
  NextChip,
  Owner,
  STAGE_LOOK,
  StageBadge,
  relDay,
  stamp,
  telHref,
  useCrmText,
} from "./ui";

const ICON: Record<Outcome, typeof Phone> = {
  interested: ThumbsUp,
  quote_sent: Send,
  call_later: CalendarClock,
  no_answer: PhoneMissed,
  busy: PhoneOff,
  not_interested: ThumbsDown,
  wrong_number: XCircle,
};

const pad = (n: number) => String(n).padStart(2, "0");
const toLocal = (d: Date) =>
  `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;

/** «yyyy-mm-ddThh:mm» for a datetime-local input, n days from now at 11:00. */
export function localAt(days: number, hour = 11): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  d.setHours(hour, 0, 0, 0);
  return toLocal(d);
}
/** n hours from now (rounded up to 5 minutes); a day or more lands at 11:00 of that day. */
export function inHours(h: number, now = new Date()): string {
  if (h >= 24) {
    const d = new Date(now);
    d.setDate(d.getDate() + Math.round(h / 24));
    d.setHours(11, 0, 0, 0);
    return toLocal(d);
  }
  const d = new Date(now.getTime() + h * 3_600_000);
  d.setMinutes(Math.ceil(d.getMinutes() / 5) * 5, 0, 0);
  return toLocal(d);
}

const OUTCOME_ORDER: Outcome[] = [
  "interested",
  "quote_sent",
  "call_later",
  "no_answer",
  "busy",
  "not_interested",
  "wrong_number",
];
/** Each result's colour: filled when picked, so it's clear what was chosen. */
const TONE: Record<Outcome, { on: string; hover: string; icon: string }> = {
  interested: {
    on: "border-emerald-600 bg-emerald-600 text-white",
    hover: "hover:border-emerald-500 hover:bg-emerald-500/10",
    icon: "text-emerald-600",
  },
  quote_sent: {
    on: "border-violet-600 bg-violet-600 text-white",
    hover: "hover:border-violet-500 hover:bg-violet-500/10",
    icon: "text-violet-600",
  },
  call_later: {
    on: "border-amber-500 bg-amber-500 text-white",
    hover: "hover:border-amber-500 hover:bg-amber-500/10",
    icon: "text-amber-600",
  },
  no_answer: {
    on: "border-sky-600 bg-sky-600 text-white",
    hover: "hover:border-sky-500 hover:bg-sky-500/10",
    icon: "text-sky-600",
  },
  busy: {
    on: "border-slate-600 bg-slate-600 text-white",
    hover: "hover:border-slate-500 hover:bg-slate-500/10",
    icon: "text-slate-500",
  },
  not_interested: {
    on: "border-rose-600 bg-rose-600 text-white",
    hover: "hover:border-rose-500 hover:bg-rose-500/10",
    icon: "text-rose-600",
  },
  wrong_number: {
    on: "border-zinc-800 bg-zinc-800 text-white",
    hover: "hover:border-zinc-500 hover:bg-zinc-500/10",
    icon: "text-zinc-500",
  },
};
export const outcomeTone = (o: string) => TONE[o as Outcome]?.on ?? "bg-muted";

const toIso = (local: string) => (local ? new Date(local).toISOString() : null);

export const when = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleString("ar-EG", {
        timeZone: "Africa/Cairo",
        day: "numeric",
        month: "short",
        hour: "numeric",
        minute: "2-digit",
      })
    : "";

export const waLink = (phone: string) => {
  let d = phone.replace(/\D/g, "");
  if (d.startsWith("00")) d = d.slice(2);
  else if (d.startsWith("0")) d = `20${d.slice(1)}`;
  return `https://wa.me/${d}`;
};

type Mode = null | "call" | "schedule";

export function LeadPanel({
  id,
  canManage,
  staff,
  sources,
  intent = null,
  onClose,
}: {
  id: string;
  canManage: boolean;
  staff: { id: string; name: string }[];
  sources?: readonly Pick<Lead, "source">[];
  /** opened from a pipeline move: that action is ready (nothing saved until confirmed) */
  intent?: MoveIntent | null;
  onClose: () => void;
}) {
  const { tr, dir } = useCrmText();
  const q = useQuery(leadQuery(id));
  const [edit, setEdit] = useState(false);
  return (
    <Sheet open onOpenChange={(o) => !o && onClose()}>
      <SheetContent
        side="right"
        dir={dir}
        className="w-full overflow-y-auto bg-background p-0 sm:max-w-[1180px]"
      >
        {q.error ? (
          <div className="p-6">
            <ErrorBox error={q.error} />
          </div>
        ) : !q.data ? (
          <div className="p-6">
            <Loading label={tr("جارٍ التحميل", "Loading")} />
          </div>
        ) : (
          <Body
            key={q.data.id}
            lead={q.data}
            canManage={canManage}
            staff={staff}
            intent={intent}
            onEdit={() => setEdit(true)}
          />
        )}
      </SheetContent>
      {edit && q.data && (
        <LeadForm
          lead={q.data}
          canManage={canManage}
          staff={staff}
          sources={sources}
          onClose={() => setEdit(false)}
        />
      )}
    </Sheet>
  );
}

function Body({
  lead,
  canManage,
  staff,
  intent,
  onEdit,
}: {
  lead: LeadDetail;
  canManage: boolean;
  staff: { id: string; name: string }[];
  intent: MoveIntent | null;
  onEdit: () => void;
}) {
  const { tr, kind, outcome: outcomeWord, stage: stageWord } = useCrmText();
  const qc = useQueryClient();
  const [mode, setMode] = useState<Mode>(null);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [note, setNote] = useState("");
  const [next, setNext] = useState("");
  const [reason, setReason] = useState("");
  const [hope, setHope] = useState<boolean | null>(null);
  const [error, setError] = useState("");
  const [quick, setQuick] = useState("");
  const quickRef = useRef<HTMLTextAreaElement>(null);
  const won = lead.stage === "won";
  // a lead whose phone is already a customer's can't be converted yet: crm_convert matches companies by name only,
  // so it would make a second customer with the same phone (owner's decision pending)
  const canConvert = (lead.stage === "interested" || lead.stage === "quote") && !lead.customer;

  const refresh = (d?: LeadDetail) => {
    if (d) qc.setQueryData(crmKeys.lead(lead.id), d);
    void qc.invalidateQueries({ queryKey: crmKeys.list });
    void qc.invalidateQueries({ queryKey: crmKeys.due });
    void qc.invalidateQueries({ queryKey: ["crm", "report"] });
  };
  const reset = () => {
    setMode(null);
    setOutcome(null);
    setNote("");
    setNext("");
    setReason("");
    setHope(null);
    setError("");
  };

  const log = useMutation({
    mutationFn: (o: Outcome | "note") => {
      if (mode === "schedule") {
        if (!next) throw new Error(tr("حدد ميعاد المتابعة", "Pick the follow-up time"));
        return logCall({
          lead: lead.id,
          outcome: "note",
          note: note.trim() || "اتحدد ميعاد المتابعة",
          next: toIso(next),
          reason: "",
          hope: false,
        });
      }
      if (o !== "not_interested" && o !== "note" && needsNext(o, hope) && !next)
        throw new Error(tr("حدد إمتى نكلمه تاني", "Pick when to call again"));
      if (o === "not_interested") {
        if (!reason.trim()) throw new Error(tr("اكتب أو اختار السبب", "Type or pick the reason"));
        if (hope === null)
          throw new Error(tr("فيه أمل نرجعله ولا لأ؟", "Is there hope to call back?"));
        if (hope && !next) throw new Error(tr("حدد إمتى نرجعله", "Pick when to call back"));
      }
      return logCall({
        lead: lead.id,
        outcome: o,
        note: note.trim(),
        next: toIso(next),
        reason: reason.trim(),
        hope: hope === true,
      });
    },
    onSuccess: (d, o) => {
      toast.success(
        mode === "schedule"
          ? tr("اتحدد ميعاد المتابعة", "Follow-up scheduled")
          : tr(`اتسجلت المكالمة: ${outcomeWord(o)}`, `Call logged: ${outcomeWord(o)}`),
      );
      refresh(d);
      reset();
    },
    onError: (e) => setError(e instanceof Error ? e.message : tr("تعذر التسجيل", "Could not save")),
  });

  const addNote = useMutation({
    mutationFn: () => {
      if (!quick.trim()) throw new Error(tr("اكتب الملاحظة", "Type the note"));
      return logCall({
        lead: lead.id,
        outcome: "note",
        note: quick.trim(),
        next: null,
        reason: "",
        hope: false,
      });
    },
    onSuccess: (d) => {
      toast.success(tr("اتسجلت الملاحظة", "Note added"));
      setQuick("");
      refresh(d);
    },
    onError: (e) =>
      toast.error(e instanceof Error ? e.message : tr("تعذر التسجيل", "Could not save")),
  });

  const convert = useMutation({
    mutationFn: () => convertLead(lead.id, note.trim()),
    onSuccess: (r) => {
      toast.success(
        r.existed
          ? tr("العميل كان متسجل — اتربط بيه", "Customer already existed — linked")
          : tr("اتقفل وبقى عميل في السيستم", "Won — now a customer in the system"),
      );
      void qc.invalidateQueries({ queryKey: crmKeys.lead(lead.id) });
      void qc.invalidateQueries({ queryKey: ["hb", "customers"] });
      refresh();
    },
    onError: (e) =>
      toast.error(e instanceof Error ? e.message : tr("تعذر تحويله لعميل", "Could not convert")),
  });

  const assign = useMutation({
    mutationFn: (to: string | null) => assignLeads([lead.id], to),
    onSuccess: () => {
      toast.success(tr("اتحول", "Reassigned"));
      void qc.invalidateQueries({ queryKey: crmKeys.lead(lead.id) });
      refresh();
    },
    onError: (e) =>
      toast.error(e instanceof Error ? e.message : tr("تعذر التحويل", "Could not reassign")),
  });

  const pickOutcome = (o: Outcome) => {
    setError("");
    setOutcome(o);
    setHope(null);
    if (o !== "not_interested") setReason("");
    const h = NEXT_DEFAULT_HOURS[o];
    setNext(h ? inHours(h) : "");
  };
  const startCall = (o: Outcome | null = null) => {
    reset();
    setMode("call");
    if (o) pickOutcome(o);
  };
  const startSchedule = () => {
    reset();
    setMode("schedule");
    setNext(inHours(24));
  };
  const [confirming, setConfirming] = useState(false);
  const [view, setView] = useState<"activity" | "data">("activity");
  /** a pipeline move (or the stage menu) = the matching action, ready to confirm */
  const apply = (i: MoveIntent | null) => {
    if (!i) return;
    setView("activity");
    if (i.kind === "convert" && lead.customer) return;
    if (i.kind === "convert") {
      reset();
      setConfirming(true);
    } else {
      setConfirming(false);
      startCall(i.outcome);
    }
  };
  useEffect(() => {
    apply(intent);
    // only when a new move arrives
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [intent]);
  const stageTo = (to: Stage) => {
    const i = moveIntent(lead.stage, to);
    if (i) apply(i);
  };

  const phones = [lead.phone, lead.phone2].filter(Boolean);
  const place = [lead.city, lead.address].filter(Boolean).join(" — ");

  return (
    <div className="flex min-h-full min-w-0 flex-col">
      <header className="space-y-3 border-b bg-card px-4 pb-4 pt-5 pe-12 sm:px-6 sm:pe-14">
        <div className="flex min-w-0 items-start gap-3">
          <span className="grid size-12 shrink-0 place-items-center rounded-2xl bg-orange-50 text-primary dark:bg-primary/15">
            {lead.kind === "individual" ? (
              <UserRound className="size-6" aria-hidden />
            ) : (
              <Building2 className="size-6" aria-hidden />
            )}
          </span>
          <div className="min-w-0 flex-1">
            <SheetTitle className="text-xl font-extrabold leading-snug sm:text-2xl">
              {lead.company}
            </SheetTitle>
            <SheetDescription className="mt-0.5">
              {[
                won ? tr("عميل", "Customer") : tr("عميل محتمل", "Lead"),
                kind(lead.kind),
                [lead.contact_name, lead.contact_job].filter(Boolean).join(" — "),
              ]
                .filter(Boolean)
                .join(" • ")}
            </SheetDescription>
            <div className="mt-2 flex flex-wrap items-center gap-1.5">
              <StageBadge stage={lead.stage} />
              <ExistingBadge lead={lead} />
              <NextChip lead={lead} />
            </div>
            {lead.customer && !won && (
              <p className="mt-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-200">
                {tr(
                  `الرقم ده متسجل لعميل في السيستم: ${lead.customer.name}. «تحويل إلى عميل» مقفول عليه لحد ما يتظبط ربطه بالعميل ده (عشان مايتعملش عميل مكرر).`,
                  `This phone belongs to a customer in the system: ${lead.customer.name}. «Convert to customer» is off for it until it can link to that customer (no duplicate).`,
                )}{" "}
                <Link
                  to="/customer"
                  search={{ id: lead.customer.id }}
                  className="font-bold underline"
                >
                  {tr("افتح ملف العميل", "Open customer")}
                </Link>
              </p>
            )}
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {!won && (
            <>
              <ActionBtn
                primary
                icon={PhoneCall}
                on={mode === "call"}
                onClick={() => (mode === "call" ? reset() : startCall())}
              >
                {tr("سجّل مكالمة", "Log a call")}
              </ActionBtn>
              <ActionBtn icon={NotebookPen} onClick={() => quickRef.current?.focus()}>
                {tr("أضف ملاحظة", "Add note")}
              </ActionBtn>
              <ActionBtn
                icon={CalendarPlus}
                on={mode === "schedule"}
                onClick={() => (mode === "schedule" ? reset() : startSchedule())}
              >
                {tr("جدولة متابعة", "Schedule follow-up")}
              </ActionBtn>
            </>
          )}
          {canConvert && (
            <button
              type="button"
              disabled={convert.isPending}
              onClick={() => {
                reset();
                setView("activity");
                setConfirming(true);
              }}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-emerald-600 px-3 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
            >
              {convert.isPending ? (
                <LoaderCircle className="size-4 animate-spin" aria-hidden />
              ) : (
                <Handshake className="size-4" aria-hidden />
              )}
              {tr("تحويل إلى عميل", "Convert to customer")}
            </button>
          )}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                aria-label={tr("إجراءات أكتر", "More actions")}
                className="grid size-9 place-items-center rounded-xl border bg-card text-muted-foreground hover:text-foreground"
              >
                <MoreHorizontal className="size-4" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="min-w-48">
              <DropdownMenuItem onSelect={onEdit}>
                <Pencil className="size-4" /> {tr("تعديل البيانات", "Edit details")}
              </DropdownMenuItem>
              {!won && (
                <>
                  <DropdownMenuItem onSelect={() => startCall("interested")}>
                    <ThumbsUp className="size-4 text-emerald-600" />{" "}
                    {tr("علّمه مؤهل (مهتم)", "Mark as qualified")}
                  </DropdownMenuItem>
                  <DropdownMenuSub>
                    <DropdownMenuSubTrigger>
                      <Sparkles className="size-4 text-primary" />{" "}
                      {tr("غيّر المرحلة", "Change stage")}
                    </DropdownMenuSubTrigger>
                    <DropdownMenuSubContent>
                      {(
                        ["contacted", "interested", "quote", "later", "won", "lost"] as Stage[]
                      ).map((s) => (
                        <DropdownMenuItem
                          key={s}
                          disabled={!moveIntent(lead.stage, s) || (s === "won" && !!lead.customer)}
                          onSelect={() => stageTo(s)}
                        >
                          <span
                            className="size-2 rounded-full"
                            style={{ backgroundColor: STAGE_LOOK[s].hex }}
                          />
                          {stageWord(s)}
                        </DropdownMenuItem>
                      ))}
                    </DropdownMenuSubContent>
                  </DropdownMenuSub>
                  <DropdownMenuItem onSelect={() => startCall("not_interested")}>
                    <ThumbsDown className="size-4 text-rose-600" />{" "}
                    {tr("مش مهتم", "Not interested")}
                  </DropdownMenuItem>
                </>
              )}
              <DropdownMenuItem asChild>
                <a href={waLink(lead.phone)} target="_blank" rel="noreferrer">
                  <MessageCircle className="size-4 text-emerald-600" /> {tr("واتساب", "WhatsApp")}
                </a>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </header>

      <div className="grid min-w-0 flex-1 gap-4 p-4 sm:p-6 xl:grid-cols-[260px_minmax(0,1fr)_310px]">
        <aside className="order-2 min-w-0 space-y-4 xl:order-1">
          <section className="rounded-2xl border bg-card p-4 shadow-sm">
            <h3 className="mb-3 text-sm font-bold">{tr("ملخص الفرصة", "Opportunity")}</h3>
            <dl className="space-y-2.5 text-sm">
              <Row k={tr("المصدر", "Source")} icon={Tag}>
                {lead.source || (
                  <span className="text-muted-foreground">{tr("غير محدد", "Not set")}</span>
                )}
              </Row>
              <Row k={tr("الموظف المسؤول", "Owner")} icon={UserRound}>
                {canManage && !won ? (
                  <NativeSelect
                    className="h-8 w-full"
                    value={lead.owner_id ?? ""}
                    disabled={assign.isPending}
                    onChange={(e) => assign.mutate(e.target.value || null)}
                  >
                    <option value="">{tr("— مش متوزع —", "— Unassigned —")}</option>
                    {staff.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </NativeSelect>
                ) : (
                  <Owner name={lead.owner_name} />
                )}
              </Row>
              <Row k={tr("مهتم بإيه", "Interested in")} icon={Sparkles}>
                {lead.interest || <span className="text-muted-foreground">—</span>}
              </Row>
              <Row k={tr("المكالمات", "Calls")} icon={PhoneCall}>
                <span className="tabular-nums">{lead.calls}</span>
              </Row>
              <Row k={tr("آخر تواصل", "Last contact")} icon={History}>
                {lead.last_call_at ? (
                  <LastWhen iso={lead.last_call_at} outcome={lead.last_outcome} />
                ) : (
                  <span className="text-muted-foreground">{tr("لسه", "Not yet")}</span>
                )}
              </Row>
              <Row k={tr("المتابعة الجاية", "Next follow-up")} icon={CalendarClock}>
                <NextChip lead={lead} />
              </Row>
              {lead.lost_reason && (
                <Row k={tr("السبب", "Reason")} icon={ThumbsDown}>
                  {lead.lost_reason}
                </Row>
              )}
              <Row k={tr("اتضاف", "Added")} icon={CalendarPlus}>
                <CreatedAt iso={lead.created_at} />
              </Row>
            </dl>
            {lead.notes && (
              <p className="mt-3 whitespace-pre-line rounded-xl bg-muted/50 p-3 text-sm">
                {lead.notes}
              </p>
            )}
          </section>
        </aside>

        <main className="order-3 min-w-0 space-y-4 xl:order-2">
          {confirming && !won && (
            <div className="space-y-3 rounded-2xl border border-emerald-500/50 bg-emerald-50 p-4 dark:bg-emerald-500/10">
              <p className="flex items-center gap-2 font-bold text-emerald-800 dark:text-emerald-300">
                <Handshake className="size-5" aria-hidden />
                {tr(
                  `تحويل «${lead.company}» إلى عميل؟`,
                  `Convert «${lead.company}» to a customer?`,
                )}
              </p>
              <p className="text-sm text-emerald-900/80 dark:text-emerald-200/80">
                {tr(
                  "هيتعمل عميل في السيستم ببيانات العميل المحتمل (نفس «عميل جديد»)، ولو فيه عميل بنفس الاسم أو الرقم هيترَبط بيه من غير تكرار. سجل المكالمات بيفضل زي ما هو.",
                  "A customer is created in the system from this lead (same as «New customer»); an existing customer with the same name or phone is linked instead, never duplicated. The call history stays.",
                )}
              </p>
              <Textarea
                value={note}
                onChange={(e) => setNote(e.target.value)}
                rows={2}
                maxLength={2000}
                placeholder={tr("ملاحظة (اختياري)", "Note (optional)")}
                className="bg-card"
              />
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={convert.isPending}
                  onClick={() => convert.mutate()}
                  className="inline-flex h-10 items-center gap-2 rounded-xl bg-emerald-600 px-4 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
                >
                  {convert.isPending ? (
                    <LoaderCircle className="size-4 animate-spin" aria-hidden />
                  ) : (
                    <Check className="size-4" aria-hidden />
                  )}
                  {tr("أكّد التحويل", "Confirm conversion")}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirming(false)}
                  className="h-10 rounded-xl px-3 text-sm text-muted-foreground hover:text-foreground"
                >
                  {tr("إلغاء", "Cancel")}
                </button>
              </div>
            </div>
          )}
          {won ? (
            <div className="space-y-3 rounded-2xl border border-emerald-500/40 bg-emerald-50 p-4 dark:bg-emerald-500/10">
              <p className="flex items-center gap-2 font-bold text-emerald-700 dark:text-emerald-300">
                <UserRoundCheck className="size-5" aria-hidden />
                {tr("اتقفل وبقى عميل في السيستم", "Won — now a customer in the system")}{" "}
                {lead.party_code ? `(${lead.party_code})` : ""}
              </p>
              {lead.party_id && (
                <div className="flex flex-wrap gap-2">
                  <Link
                    to="/new-booking"
                    search={{ customer: lead.party_id }}
                    className="inline-flex h-9 items-center rounded-xl bg-primary px-3 text-sm font-semibold text-primary-foreground"
                  >
                    {tr("حجز جديد ليه", "New booking")}
                  </Link>
                  <Link
                    to="/customer"
                    search={{ id: lead.party_id }}
                    className="inline-flex h-9 items-center rounded-xl border bg-card px-3 text-sm font-semibold"
                  >
                    {tr("افتح ملف العميل", "Open customer")}
                  </Link>
                </div>
              )}
            </div>
          ) : mode ? (
            <Composer
              mode={mode}
              lost={lead.stage === "lost"}
              outcome={outcome}
              onOutcome={pickOutcome}
              note={note}
              setNote={setNote}
              next={next}
              setNext={setNext}
              reason={reason}
              setReason={setReason}
              hope={hope}
              setHope={setHope}
              error={error}
              busy={log.isPending}
              onSave={() => {
                setError("");
                if (mode === "call" && !outcome) {
                  setError(tr("اختار نتيجة المكالمة", "Pick the call result"));
                  return;
                }
                log.mutate(outcome ?? "note");
              }}
              onCancel={reset}
            />
          ) : (
            lead.stage === "lost" && (
              <p className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-300">
                {tr(
                  "مقفول — لو رجع كلّمك سجّل المكالمة ويتفتح تاني.",
                  "Closed — if he calls back, log the call and it reopens.",
                )}
              </p>
            )
          )}

          <section className="rounded-2xl border bg-card shadow-sm">
            <div role="tablist" className="flex gap-1 border-b px-3">
              {(
                [
                  ["activity", tr("النشاط والتواصل", "Activity")],
                  ["data", tr("البيانات", "Details")],
                ] as const
              ).map(([k, l]) => (
                <button
                  key={k}
                  type="button"
                  role="tab"
                  aria-selected={view === k}
                  onClick={() => setView(k)}
                  className={cn(
                    "-mb-px border-b-2 px-3 py-3 text-sm font-semibold",
                    view === k
                      ? "border-primary text-primary"
                      : "border-transparent text-muted-foreground hover:text-foreground",
                  )}
                >
                  {l}
                </button>
              ))}
            </div>
            {view === "data" ? (
              <DataList lead={lead} />
            ) : (
              <div className="space-y-3 p-3">
                <Timeline items={lead.activities} />
                {!won && (
                  <form
                    className="flex items-end gap-2 rounded-2xl border bg-muted/30 p-2"
                    onSubmit={(e) => {
                      e.preventDefault();
                      addNote.mutate();
                    }}
                  >
                    <Textarea
                      ref={quickRef}
                      value={quick}
                      onChange={(e) => setQuick(e.target.value)}
                      rows={1}
                      maxLength={2000}
                      placeholder={tr("أضف ملاحظة…", "Add a note…")}
                      className="min-h-10 resize-none border-0 shadow-none focus-visible:ring-0"
                    />
                    <button
                      type="submit"
                      disabled={addNote.isPending || !quick.trim()}
                      aria-label={tr("سجّل الملاحظة", "Save note")}
                      className="grid size-10 shrink-0 place-items-center rounded-xl bg-primary text-primary-foreground disabled:opacity-40"
                    >
                      {addNote.isPending ? (
                        <LoaderCircle className="size-4 animate-spin" />
                      ) : (
                        <Send className="size-4 rtl:-scale-x-100" />
                      )}
                    </button>
                  </form>
                )}
              </div>
            )}
          </section>
        </main>

        <aside className="order-1 min-w-0 space-y-4 xl:order-3">
          <section className="space-y-3 rounded-2xl border bg-card p-4 shadow-sm">
            <h3 className="text-sm font-bold">{tr("معلومات العميل", "Contact info")}</h3>
            {phones.map((p) => (
              <div key={p} className="flex items-center justify-between gap-2">
                <a
                  href={telHref(p)}
                  className="flex min-w-0 items-center gap-2 text-sm font-semibold tabular-nums hover:text-primary"
                  dir="ltr"
                >
                  <Phone className="size-4 shrink-0 text-primary" aria-hidden />
                  <span className="truncate">{p}</span>
                </a>
                <span className="flex shrink-0 items-center gap-1">
                  <a
                    href={waLink(p)}
                    target="_blank"
                    rel="noreferrer"
                    title={tr("واتساب", "WhatsApp")}
                    className="grid size-8 place-items-center rounded-lg bg-emerald-50 text-emerald-600 hover:bg-emerald-100 dark:bg-emerald-500/15"
                  >
                    <MessageCircle className="size-4" />
                  </a>
                  <a
                    href={telHref(p)}
                    title={tr("اتصال", "Call")}
                    className="grid size-8 place-items-center rounded-lg bg-orange-50 text-primary hover:bg-orange-100 dark:bg-primary/15"
                  >
                    <Phone className="size-4" />
                  </a>
                  <button
                    type="button"
                    title={tr("نسخ الرقم", "Copy number")}
                    className="grid size-8 place-items-center rounded-lg hover:bg-muted"
                    onClick={() => {
                      void navigator.clipboard?.writeText(p).then(
                        () => toast.success(tr("اتنسخ الرقم", "Number copied")),
                        () => undefined,
                      );
                    }}
                  >
                    <Copy className="size-4" />
                  </button>
                </span>
              </div>
            ))}
            {lead.email && <Fact icon={Mail} ltr value={lead.email} />}
            {place && <Fact icon={MapPin} value={place} />}
          </section>
        </aside>
      </div>
    </div>
  );
}

function ActionBtn({
  icon: I,
  primary,
  on,
  onClick,
  children,
}: {
  icon: typeof Phone;
  primary?: boolean;
  on?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={cn(
        "inline-flex h-9 items-center gap-1.5 rounded-xl px-3 text-sm font-semibold transition",
        primary
          ? "bg-primary text-primary-foreground hover:bg-primary/90"
          : "border bg-card hover:border-primary/40",
        on && !primary && "border-primary bg-primary/[0.06] text-primary",
        on && primary && "ring-2 ring-primary/30",
      )}
    >
      <I className="size-4" aria-hidden />
      {children}
    </button>
  );
}

function Fact({ icon: I, value, ltr }: { icon: typeof Phone; value: string; ltr?: boolean }) {
  return (
    <div className="flex min-w-0 items-center gap-2 text-sm">
      <I className="size-4 shrink-0 text-muted-foreground" aria-hidden />
      <span className="truncate" dir={ltr ? "ltr" : undefined}>
        {value}
      </span>
    </div>
  );
}

function Row({ k, icon: I, children }: { k: string; icon: typeof Phone; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="flex items-center gap-1.5 text-xs text-muted-foreground">
        <I className="size-3.5 shrink-0" aria-hidden />
        {k}
      </dt>
      <dd className="mt-0.5 min-w-0 font-medium">{children}</dd>
    </div>
  );
}

function LastWhen({ iso, outcome }: { iso: string; outcome: string }) {
  const { lang, outcome: word } = useCrmText();
  return (
    <span className="block text-xs">
      <span className="tabular-nums">{relDay(iso, lang)}</span>
      <span className="block text-muted-foreground">{word(outcome)}</span>
    </span>
  );
}

function CreatedAt({ iso }: { iso: string }) {
  const { lang } = useCrmText();
  return <span className="text-xs tabular-nums">{stamp(iso, lang)}</span>;
}

function Composer(p: {
  mode: Exclude<Mode, null>;
  lost: boolean;
  outcome: Outcome | null;
  onOutcome: (o: Outcome) => void;
  note: string;
  setNote: (v: string) => void;
  next: string;
  setNext: (v: string) => void;
  reason: string;
  setReason: (v: string) => void;
  hope: boolean | null;
  setHope: (v: boolean | null) => void;
  error: string;
  busy: boolean;
  onSave: () => void;
  onCancel: () => void;
}) {
  const { tr, outcome: word } = useCrmText();
  const o = p.outcome;
  return (
    <section className="space-y-4 rounded-2xl border border-primary/30 bg-orange-50/40 p-4 shadow-sm dark:bg-primary/[0.05]">
      {p.mode === "call" ? (
        <>
          <div>
            <p className="text-base font-bold">
              {tr("المكالمة دي نتيجتها إيه؟", "What was the result of this call?")}
            </p>
            <p className="text-xs text-muted-foreground">
              {tr(
                "النتيجة هي اللي بتنقل المرحلة: مهتم ← «مهتم»، بعتله عرض ← «عرض سعر»، مش مهتم ← «مقفول» أو «فيه أمل».",
                "The result moves the stage: interested → «Interested», quote sent → «Quote», not interested → «Closed» or «Follow up later».",
              )}
            </p>
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {OUTCOME_ORDER.map((k) => {
              const I = ICON[k];
              const on = o === k;
              const t = TONE[k];
              return (
                <button
                  key={k}
                  type="button"
                  aria-pressed={on}
                  disabled={p.busy}
                  onClick={() => p.onOutcome(k)}
                  className={cn(
                    "relative flex min-h-[76px] flex-col items-center justify-center gap-1.5 rounded-xl border-2 bg-card p-2.5 text-center text-xs font-semibold transition disabled:opacity-60",
                    on ? cn(t.on, "shadow-md") : cn("border-border", t.hover),
                    o && !on && "opacity-55",
                  )}
                >
                  {on && <Check className="absolute end-1.5 top-1.5 size-3.5" aria-hidden />}
                  <I className={cn("size-5", on ? "" : t.icon)} aria-hidden />
                  {word(k)}
                </button>
              );
            })}
          </div>
        </>
      ) : (
        <p className="flex items-center gap-2 text-base font-bold">
          <CalendarPlus className="size-5 text-primary" aria-hidden />
          {tr("جدولة المتابعة الجاية", "Schedule the next follow-up")}
        </p>
      )}

      {o === "not_interested" && (
        <div className="space-y-3">
          <p className="text-sm font-semibold">{tr("ليه مش مهتم؟", "Why not interested?")}</p>
          <div className="flex flex-wrap gap-1.5">
            {REASONS.map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => p.setReason(r)}
                className={cn(
                  "rounded-full border px-3 py-1 text-xs",
                  p.reason === r
                    ? "border-rose-500 bg-rose-500 text-white"
                    : "bg-card hover:bg-muted",
                )}
              >
                {r}
              </button>
            ))}
          </div>
          <Input
            value={p.reason}
            onChange={(e) => p.setReason(e.target.value)}
            placeholder={tr("أو اكتب السبب", "Or type the reason")}
            maxLength={300}
            className="bg-card"
          />
          <p className="text-sm font-semibold">
            {tr("فيه أمل نرجعله؟", "Hope to call back later?")}
          </p>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => {
                p.setHope(true);
                if (!p.next) p.setNext(inHours(24 * 30));
              }}
              className={cn(
                "rounded-xl border-2 p-2.5 text-sm",
                p.hope === true
                  ? "border-amber-500 bg-amber-500 font-semibold text-white"
                  : "bg-card hover:bg-muted",
              )}
            >
              {tr("أيوه — نكلمه تاني بعدين", "Yes — call again later")}
            </button>
            <button
              type="button"
              onClick={() => {
                p.setHope(false);
                p.setNext("");
              }}
              className={cn(
                "rounded-xl border-2 p-2.5 text-sm",
                p.hope === false
                  ? "border-rose-600 bg-rose-600 font-semibold text-white"
                  : "bg-card hover:bg-muted",
              )}
            >
              {tr("لأ — يتقفل", "No — close it")}
            </button>
          </div>
        </div>
      )}

      {(p.mode === "schedule" || (o && needsNext(o, p.hope))) && (
        <NextPicker value={p.next} onChange={p.setNext} />
      )}
      {o === "wrong_number" && (
        <p className="text-xs text-muted-foreground">
          {tr(
            "الرقم الغلط بيتقفل ومش هيتفكرك بيه.",
            "A wrong number closes the lead; no reminder.",
          )}
        </p>
      )}
      {o === "not_interested" && p.hope === false && (
        <p className="text-xs text-muted-foreground">
          {tr("هيتقفل ومش هيتفكرك بيه تاني.", "It will be closed with no reminder.")}
        </p>
      )}
      {p.lost && p.mode === "call" && (
        <p className="text-xs text-muted-foreground">
          {tr(
            "العميل مقفول — تسجيل مكالمة بيفتحه تاني.",
            "This lead is closed — logging a call reopens it.",
          )}
        </p>
      )}

      {(p.mode === "schedule" || o) && (
        <Textarea
          value={p.note}
          onChange={(e) => p.setNote(e.target.value)}
          placeholder={
            p.mode === "schedule"
              ? tr("ملاحظة (اختياري)", "Note (optional)")
              : tr("ملاحظة: اتكلمنا في إيه", "Note: what was discussed")
          }
          rows={2}
          maxLength={2000}
          className="bg-card"
        />
      )}
      {p.error && <p className="text-sm text-bad">{p.error}</p>}
      <div className="flex gap-2">
        <button
          type="button"
          disabled={p.busy}
          onClick={p.onSave}
          className="inline-flex h-10 items-center gap-2 rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground disabled:opacity-60"
        >
          {p.busy && <LoaderCircle className="size-4 animate-spin" aria-hidden />}
          {tr("سجّل", "Save")}
        </button>
        <button
          type="button"
          onClick={p.onCancel}
          className="h-10 rounded-xl px-3 text-sm text-muted-foreground hover:text-foreground"
        >
          {tr("إلغاء", "Cancel")}
        </button>
      </div>
    </section>
  );
}

function NextPicker({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const { tr, lang } = useCrmText();
  const [quick, setQuick] = useState("");
  const options: [string, number][] = [
    [tr("بعد ساعة", "In 1 hour"), 1],
    [tr("بعد ساعتين", "In 2 hours"), 2],
    [tr("بكرة", "Tomorrow"), 24],
    [tr("بعد يومين", "In 2 days"), 48],
    [tr("بعد أسبوع", "In a week"), 24 * 7],
    [tr("بعد شهر", "In a month"), 24 * 30],
    [tr("بعد 3 شهور", "In 3 months"), 24 * 90],
  ];
  return (
    <div className="space-y-2 rounded-xl border border-amber-500/40 bg-amber-50/60 p-3 dark:bg-amber-500/5">
      <p className="flex items-center gap-1.5 text-sm font-semibold">
        <BellRing className="size-4 text-amber-600" aria-hidden />
        {tr("نكلمه إمتى تاني؟", "When to call again?")}
      </p>
      <div className="flex flex-wrap gap-1.5">
        {options.map(([l, h]) => (
          <button
            key={l}
            type="button"
            onClick={() => {
              setQuick(l);
              onChange(inHours(h));
            }}
            className={cn(
              "rounded-full border px-3 py-1 text-xs",
              quick === l ? "border-amber-500 bg-amber-500 text-white" : "bg-card hover:bg-muted",
            )}
          >
            {l}
          </button>
        ))}
      </div>
      <Input
        type="datetime-local"
        value={value}
        onChange={(e) => {
          setQuick("");
          onChange(e.target.value);
        }}
        dir="ltr"
        className="bg-card"
      />
      <p className="text-xs text-muted-foreground">
        {value
          ? tr(
              `السيستم هيفكّرك ${relDay(new Date(value).toISOString(), lang)}`,
              `You will be reminded ${relDay(new Date(value).toISOString(), lang)}`,
            )
          : tr("لازم تحدد ميعاد عشان السيستم يفكّرك", "Pick a time so the system reminds you")}
      </p>
    </div>
  );
}

type Show = "all" | "call" | "note" | "other";

function Timeline({ items }: { items: Activity[] }) {
  const { tr, lang, outcome, stage } = useCrmText();
  const [show, setShow] = useState<Show>("all");
  const KIND_TEXT: Record<Activity["kind"], string> = {
    call: tr("مكالمة", "Call"),
    note: tr("ملاحظة", "Note"),
    stage: tr("تغيير المرحلة", "Stage change"),
    assign: tr("تحويل", "Reassigned"),
    import: tr("اتضاف من شيت", "Imported"),
    convert: tr("اتحول لعميل", "Converted"),
    edit: tr("تعديل البيانات", "Details edited"),
  };
  const list = items.filter(
    (a) =>
      show === "all" ||
      (show === "other" ? a.kind !== "call" && a.kind !== "note" : a.kind === show),
  );
  const chips: [Show, string][] = [
    ["all", tr("الكل", "All")],
    ["call", tr("المكالمات", "Calls")],
    ["note", tr("الملاحظات", "Notes")],
    ["other", tr("التغييرات", "Changes")],
  ];
  return (
    <section>
      <header className="flex flex-wrap items-center justify-between gap-2 pb-2">
        <h3 className="flex items-center gap-2 text-sm font-bold">
          <History className="size-4 text-primary" aria-hidden />
          {tr("سجل النشاط والتواصل", "Activity history")}
        </h3>
        <div className="flex gap-1">
          {chips.map(([k, l]) => (
            <button
              key={k}
              type="button"
              aria-pressed={show === k}
              onClick={() => setShow(k)}
              className={cn(
                "rounded-full px-2.5 py-1 text-xs font-semibold",
                show === k
                  ? "bg-primary text-primary-foreground"
                  : "text-muted-foreground hover:bg-muted",
              )}
            >
              {l}
            </button>
          ))}
        </div>
      </header>
      {list.length === 0 ? (
        <p className="px-4 py-8 text-center text-sm text-muted-foreground">
          {tr("مفيش حاجة هنا لسه.", "Nothing here yet.")}
        </p>
      ) : (
        <ol className="space-y-1 p-3">
          {list.map((a) => {
            const I =
              a.kind === "call"
                ? (ICON[a.outcome as Outcome] ?? PhoneCall)
                : a.kind === "note"
                  ? NotebookPen
                  : a.kind === "convert"
                    ? Handshake
                    : a.kind === "assign"
                      ? UserRound
                      : a.kind === "edit"
                        ? Pencil
                        : Sparkles;
            const tone =
              a.kind === "convert" || a.outcome === "interested"
                ? "bg-emerald-50 text-emerald-600 dark:bg-emerald-500/15"
                : a.outcome === "not_interested" || a.outcome === "wrong_number"
                  ? "bg-rose-50 text-rose-600 dark:bg-rose-500/15"
                  : a.kind === "call"
                    ? "bg-orange-50 text-primary dark:bg-primary/15"
                    : a.kind === "note"
                      ? "bg-sky-50 text-sky-600 dark:bg-sky-500/15"
                      : "bg-muted text-muted-foreground";
            return (
              <li key={a.id} className="flex gap-3 rounded-xl p-2 hover:bg-muted/40">
                <span className={cn("grid size-9 shrink-0 place-items-center rounded-full", tone)}>
                  <I className="size-4" aria-hidden />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                    <p className="text-sm font-bold">
                      {a.kind === "call" ? outcome(a.outcome) || KIND_TEXT.call : KIND_TEXT[a.kind]}
                      {a.stage_to && a.stage_from !== a.stage_to && (
                        <span className="font-normal text-muted-foreground">
                          {" "}
                          ←{" "}
                          {a.stage_to in STAGE_LABEL
                            ? stage(a.stage_to as keyof typeof STAGE_LABEL)
                            : a.stage_to}
                        </span>
                      )}
                    </p>
                    <span className="text-xs tabular-nums text-muted-foreground">
                      {stamp(a.created_at, lang)}
                    </span>
                  </div>
                  {a.note && (
                    <p className="mt-0.5 whitespace-pre-line text-sm text-foreground/80">
                      {a.note}
                    </p>
                  )}
                  {a.next_call_at && (
                    <p className="mt-0.5 text-xs text-amber-700 dark:text-amber-300">
                      {tr("المكالمة الجاية:", "Next call:")} {relDay(a.next_call_at, lang)}
                    </p>
                  )}
                  <p className="text-xs text-muted-foreground">{a.user_name ?? "—"}</p>
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}

function DataList({ lead }: { lead: LeadDetail }) {
  const { tr, kind, lang } = useCrmText();
  const rows: [string, string][] = [
    [tr("الاسم / الجهة", "Name / company"), lead.company],
    [tr("النوع", "Type"), kind(lead.kind)],
    [tr("المسؤول", "Contact"), lead.contact_name],
    [tr("وظيفته", "Job title"), lead.contact_job],
    [tr("التليفون", "Phone"), lead.phone],
    [tr("تليفون تاني", "Second phone"), lead.phone2],
    [tr("الإيميل", "Email"), lead.email],
    [tr("المدينة", "City"), lead.city],
    [tr("العنوان", "Address"), lead.address],
    [tr("المصدر", "Source"), lead.source],
    [tr("مهتم بإيه", "Interested in"), lead.interest],
    [tr("ملاحظات", "Notes"), lead.notes],
    [tr("الموظف المسؤول", "Owner"), lead.owner_name ?? ""],
    [tr("كود العميل", "Customer code"), lead.party_code ?? ""],
    [tr("اتضاف", "Added"), stamp(lead.created_at, lang)],
    [tr("آخر تعديل", "Last change"), stamp(lead.updated_at, lang)],
  ];
  return (
    <dl className="grid gap-x-6 gap-y-3 p-4 text-sm sm:grid-cols-2">
      {rows.map(([k, v]) => (
        <div key={k} className="min-w-0">
          <dt className="text-xs text-muted-foreground">{k}</dt>
          <dd className="whitespace-pre-line break-words font-medium">
            {v || <span className="text-muted-foreground">—</span>}
          </dd>
        </div>
      ))}
    </dl>
  );
}
