// One lead in a side sheet (owner 2026-11-21): its data, one tap per call result, «مش مهتم» with a reason +
// «فيه أمل نرجعله؟», the whole history, and «اتقفل — حوّله لعميل» which opens the customer in the system.
import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  CalendarClock,
  Copy,
  Handshake,
  LoaderCircle,
  MessageCircle,
  Pencil,
  Phone,
  PhoneCall,
  PhoneMissed,
  PhoneOff,
  Send,
  ThumbsDown,
  ThumbsUp,
  UserRoundCheck,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { ErrorBox, Loading, NativeSelect } from "@/components/app/ui";
import { assignLeads, convertLead, crmKeys, leadQuery, logCall } from "./api";
import {
  KIND_LABEL,
  OUTCOME_LABEL,
  REASONS,
  STAGE_LABEL,
  dueState,
  stageTone,
  type Activity,
  type LeadDetail,
  type Outcome,
} from "./model";
import { LeadForm } from "./LeadForm";

const ICON: Record<Outcome, typeof Phone> = {
  interested: ThumbsUp,
  quote_sent: Send,
  call_later: CalendarClock,
  no_answer: PhoneMissed,
  busy: PhoneOff,
  not_interested: ThumbsDown,
  wrong_number: XCircle,
};

/** «yyyy-mm-ddThh:mm» for a datetime-local input, n days from now at 11:00 Cairo-ish local time. */
export function localAt(days: number, hour = 11): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  d.setHours(hour, 0, 0, 0);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}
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

export function LeadPanel({
  id,
  canManage,
  staff,
  onClose,
}: {
  id: string;
  canManage: boolean;
  staff: { id: string; name: string }[];
  onClose: () => void;
}) {
  const q = useQuery(leadQuery(id));
  const [edit, setEdit] = useState(false);
  return (
    <Sheet open onOpenChange={(o) => !o && onClose()}>
      <SheetContent side="left" className="w-full overflow-y-auto p-0 sm:max-w-xl">
        {q.error ? (
          <div className="p-6">
            <ErrorBox error={q.error} />
          </div>
        ) : !q.data ? (
          <div className="p-6">
            <Loading label="جارٍ التحميل" />
          </div>
        ) : (
          <Body lead={q.data} canManage={canManage} staff={staff} onEdit={() => setEdit(true)} />
        )}
      </SheetContent>
      {edit && q.data && (
        <LeadForm
          lead={q.data}
          canManage={canManage}
          staff={staff}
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
  onEdit,
}: {
  lead: LeadDetail;
  canManage: boolean;
  staff: { id: string; name: string }[];
  onEdit: () => void;
}) {
  const qc = useQueryClient();
  const [outcome, setOutcome] = useState<Outcome | "note" | null>(null);
  const [note, setNote] = useState("");
  const [next, setNext] = useState("");
  const [reason, setReason] = useState("");
  const [hope, setHope] = useState<boolean | null>(null);
  const [error, setError] = useState("");
  const due = dueState(lead);

  const refresh = (d?: LeadDetail) => {
    if (d) qc.setQueryData(crmKeys.lead(lead.id), d);
    void qc.invalidateQueries({ queryKey: crmKeys.list });
    void qc.invalidateQueries({ queryKey: crmKeys.due });
    void qc.invalidateQueries({ queryKey: ["crm", "report"] });
  };
  const reset = () => {
    setOutcome(null);
    setNote("");
    setNext("");
    setReason("");
    setHope(null);
    setError("");
  };

  const log = useMutation({
    mutationFn: (o: Outcome | "note") => {
      if (o === "call_later" && !next) throw new Error("حدد ميعاد المكالمة الجاية");
      if (o === "not_interested") {
        if (!reason.trim()) throw new Error("اكتب أو اختار السبب");
        if (hope === null) throw new Error("فيه أمل نرجعله ولا لأ؟");
        if (hope && !next) throw new Error("حدد إمتى نرجعله");
      }
      if (o === "note" && !note.trim()) throw new Error("اكتب الملاحظة");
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
      toast.success(o === "note" ? "اتسجلت الملاحظة" : `اتسجلت المكالمة: ${OUTCOME_LABEL[o] ?? o}`);
      refresh(d);
      reset();
    },
    onError: (e) => setError(e instanceof Error ? e.message : "تعذر التسجيل"),
  });

  const convert = useMutation({
    mutationFn: () => convertLead(lead.id, note.trim()),
    onSuccess: (r) => {
      toast.success(r.existed ? "العميل كان متسجل — اتربط بيه" : "اتقفل وبقى عميل في السيستم");
      void qc.invalidateQueries({ queryKey: crmKeys.lead(lead.id) });
      void qc.invalidateQueries({ queryKey: ["hb", "customers"] });
      refresh();
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "تعذر تحويله لعميل"),
  });

  const assign = useMutation({
    mutationFn: (to: string | null) => assignLeads([lead.id], to),
    onSuccess: () => {
      toast.success("اتحول");
      void qc.invalidateQueries({ queryKey: crmKeys.lead(lead.id) });
      refresh();
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "تعذر التحويل"),
  });

  // one tap = saved, unless the result needs a date or a reason
  const tap = (o: Outcome) => {
    setError("");
    if (o === "call_later" || o === "not_interested") {
      setOutcome(o);
      if (o === "call_later" && !next) setNext(localAt(1));
      return;
    }
    log.mutate(o);
  };

  const phones = [lead.phone, lead.phone2].filter(Boolean);

  return (
    <div className="flex min-h-full flex-col">
      <header className="space-y-3 border-b bg-muted/30 p-5 pt-10">
        <div className="flex flex-wrap items-center gap-2">
          <span
            className={cn(
              "rounded-full px-2.5 py-0.5 text-xs font-semibold",
              stageTone(lead.stage),
            )}
          >
            {STAGE_LABEL[lead.stage]}
          </span>
          <span className="rounded-full bg-muted px-2.5 py-0.5 text-xs">
            {KIND_LABEL[lead.kind]}
          </span>
          {lead.source && (
            <span className="rounded-full bg-muted px-2.5 py-0.5 text-xs">
              المصدر: {lead.source}
            </span>
          )}
          {due && (
            <span
              className={cn(
                "rounded-full px-2.5 py-0.5 text-xs font-medium",
                due === "late"
                  ? "bg-bad/15 text-bad"
                  : due === "today"
                    ? "bg-warn/20 text-warn"
                    : "bg-muted",
              )}
            >
              {due === "late" ? "متأخر" : due === "today" ? "النهارده" : "المكالمة الجاية"}:{" "}
              {when(lead.next_call_at)}
            </span>
          )}
        </div>
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <SheetTitle className="text-xl leading-snug">{lead.company}</SheetTitle>
            <SheetDescription>
              {[lead.contact_name, lead.contact_job].filter(Boolean).join(" — ") ||
                "مفيش اسم مسؤول"}
              {lead.city ? ` · ${lead.city}` : ""}
            </SheetDescription>
          </div>
          <Button size="sm" variant="outline" onClick={onEdit}>
            <Pencil className="size-3.5" />
            تعديل
          </Button>
        </div>
        <div className="flex flex-wrap gap-2">
          {phones.map((p) => (
            <div key={p} className="flex items-center gap-1 rounded-lg border bg-background p-1">
              <a
                href={`tel:${p.replace(/[^\d+]/g, "")}`}
                className="flex items-center gap-1.5 rounded-md px-2 py-1 text-sm font-semibold tabular-nums hover:bg-muted"
                dir="ltr"
              >
                <PhoneCall className="size-3.5 text-primary" />
                {p}
              </a>
              <button
                type="button"
                title="نسخ الرقم"
                className="rounded-md p-1.5 hover:bg-muted"
                onClick={() => {
                  void navigator.clipboard?.writeText(p).then(
                    () => toast.success("اتنسخ الرقم"),
                    () => undefined,
                  );
                }}
              >
                <Copy className="size-3.5" />
              </button>
              <a
                href={waLink(p)}
                target="_blank"
                rel="noreferrer"
                title="واتساب"
                className="rounded-md p-1.5 text-emerald-600 hover:bg-muted"
              >
                <MessageCircle className="size-3.5" />
              </a>
            </div>
          ))}
        </div>
        <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-sm sm:grid-cols-3">
          <Info k="المسؤول عنه" v={lead.owner_name ?? "مش متوزع"} />
          <Info k="المكالمات" v={String(lead.calls)} />
          <Info k="آخر مكالمة" v={lead.last_call_at ? when(lead.last_call_at) : "—"} />
          {lead.email && <Info k="الإيميل" v={lead.email} ltr />}
          {lead.interest && <Info k="مهتم بإيه" v={lead.interest} />}
          {lead.lost_reason && <Info k="السبب" v={lead.lost_reason} />}
        </dl>
        {lead.notes && <p className="rounded-lg bg-background p-2.5 text-sm">{lead.notes}</p>}
        {canManage && (
          <label className="flex items-center gap-2 text-sm">
            <span className="shrink-0 text-muted-foreground">حوّله لـ</span>
            <NativeSelect
              className="h-8 max-w-56"
              value={lead.owner_id ?? ""}
              disabled={assign.isPending}
              onChange={(e) => assign.mutate(e.target.value || null)}
            >
              <option value="">— مش متوزع —</option>
              {staff.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </NativeSelect>
          </label>
        )}
      </header>

      <section className="space-y-3 border-b p-5">
        {lead.stage === "won" ? (
          <div className="space-y-3 rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-4">
            <p className="flex items-center gap-2 font-semibold text-emerald-700 dark:text-emerald-300">
              <UserRoundCheck className="size-5" />
              اتقفل وبقى عميل في السيستم {lead.party_code ? `(${lead.party_code})` : ""}
            </p>
            {lead.party_id && (
              <div className="flex flex-wrap gap-2">
                <Button asChild size="sm">
                  <Link to="/new-booking" search={{ customer: lead.party_id }}>
                    حجز جديد ليه
                  </Link>
                </Button>
                <Button asChild size="sm" variant="outline">
                  <Link to="/customer" search={{ id: lead.party_id }}>
                    افتح ملف العميل
                  </Link>
                </Button>
              </div>
            )}
          </div>
        ) : (
          <>
            <p className="text-sm font-semibold">
              {lead.stage === "lost"
                ? "مقفول — لو رجع كلّمك سجّل المكالمة ويتفتح تاني"
                : "المكالمة دي نتيجتها إيه؟"}
            </p>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {(
                [
                  "interested",
                  "quote_sent",
                  "call_later",
                  "no_answer",
                  "busy",
                  "not_interested",
                  "wrong_number",
                ] as Outcome[]
              ).map((o) => {
                const I = ICON[o];
                const on = outcome === o;
                return (
                  <button
                    key={o}
                    type="button"
                    disabled={log.isPending}
                    onClick={() => tap(o)}
                    className={cn(
                      "flex flex-col items-center gap-1 rounded-xl border p-2.5 text-center text-xs font-medium transition-colors disabled:opacity-60",
                      on && "border-primary bg-primary/10 ring-1 ring-primary",
                      !on &&
                        o === "interested" &&
                        "hover:border-emerald-500 hover:bg-emerald-500/10",
                      !on && o === "not_interested" && "hover:border-rose-500 hover:bg-rose-500/10",
                      !on && "hover:bg-muted",
                    )}
                  >
                    {log.isPending && log.variables === o ? (
                      <LoaderCircle className="size-5 animate-spin" />
                    ) : (
                      <I
                        className={cn(
                          "size-5",
                          o === "interested" || o === "quote_sent"
                            ? "text-emerald-600"
                            : o === "not_interested" || o === "wrong_number"
                              ? "text-rose-600"
                              : o === "call_later"
                                ? "text-amber-600"
                                : "text-muted-foreground",
                        )}
                      />
                    )}
                    {OUTCOME_LABEL[o]}
                  </button>
                );
              })}
              <button
                type="button"
                onClick={() => setOutcome(outcome === "note" ? null : "note")}
                className={cn(
                  "flex flex-col items-center gap-1 rounded-xl border border-dashed p-2.5 text-xs font-medium hover:bg-muted",
                  outcome === "note" && "border-primary bg-primary/10",
                )}
              >
                <Pencil className="size-5 text-muted-foreground" />
                ملاحظة بس
              </button>
            </div>

            {outcome === "not_interested" && (
              <div className="space-y-3 rounded-xl border border-rose-500/30 bg-rose-500/5 p-3">
                <p className="text-sm font-semibold">ليه مش مهتم؟</p>
                <div className="flex flex-wrap gap-1.5">
                  {REASONS.map((r) => (
                    <button
                      key={r}
                      type="button"
                      onClick={() => setReason(r)}
                      className={cn(
                        "rounded-full border px-3 py-1 text-xs",
                        reason === r
                          ? "border-rose-500 bg-rose-500 text-white"
                          : "bg-background hover:bg-muted",
                      )}
                    >
                      {r}
                    </button>
                  ))}
                </div>
                <Input
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="أو اكتب السبب"
                  maxLength={300}
                />
                <p className="text-sm font-semibold">فيه أمل نرجعله؟</p>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setHope(true);
                      if (!next) setNext(localAt(30));
                    }}
                    className={cn(
                      "rounded-xl border p-2.5 text-sm",
                      hope === true
                        ? "border-amber-500 bg-amber-500/15 font-semibold"
                        : "bg-background hover:bg-muted",
                    )}
                  >
                    أيوه — نكلمه تاني بعدين
                  </button>
                  <button
                    type="button"
                    onClick={() => setHope(false)}
                    className={cn(
                      "rounded-xl border p-2.5 text-sm",
                      hope === false
                        ? "border-rose-500 bg-rose-500/15 font-semibold"
                        : "bg-background hover:bg-muted",
                    )}
                  >
                    لأ — يتقفل
                  </button>
                </div>
                {hope && <NextPicker value={next} onChange={setNext} />}
              </div>
            )}
            {outcome === "call_later" && <NextPicker value={next} onChange={setNext} />}

            {(outcome === "call_later" || outcome === "not_interested" || outcome === "note") && (
              <div className="space-y-2">
                <Textarea
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder={
                    outcome === "note" ? "اكتب الملاحظة" : "ملاحظة (اختياري): اتكلمنا في إيه"
                  }
                  rows={2}
                  maxLength={2000}
                />
                {error && <p className="text-sm text-bad">{error}</p>}
                <div className="flex gap-2">
                  <Button disabled={log.isPending} onClick={() => log.mutate(outcome)}>
                    {log.isPending && <LoaderCircle className="size-4 animate-spin" />}
                    سجّل
                  </Button>
                  <Button variant="ghost" onClick={reset}>
                    إلغاء
                  </Button>
                </div>
              </div>
            )}
            {!outcome && error && <p className="text-sm text-bad">{error}</p>}

            {(lead.stage === "interested" || lead.stage === "quote") && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-500/40 bg-emerald-500/5 p-3">
                <p className="text-sm">وافق؟ حوّله لعميل في السيستم وابدأ حجزه.</p>
                <Button
                  size="sm"
                  className="bg-emerald-600 text-white hover:bg-emerald-700"
                  disabled={convert.isPending}
                  onClick={() => convert.mutate()}
                >
                  {convert.isPending ? (
                    <LoaderCircle className="size-4 animate-spin" />
                  ) : (
                    <Handshake className="size-4" />
                  )}
                  اتقفل — حوّله لعميل
                </Button>
              </div>
            )}
          </>
        )}
      </section>

      <section className="flex-1 p-5">
        <h3 className="mb-3 text-sm font-semibold">كل اللي حصل معاه</h3>
        {lead.activities.length === 0 ? (
          <p className="text-sm text-muted-foreground">لسه مفيش مكالمات.</p>
        ) : (
          <ol className="relative space-y-3 border-s ps-4">
            {lead.activities.map((a) => (
              <TimelineItem key={a.id} a={a} />
            ))}
          </ol>
        )}
      </section>
    </div>
  );
}

function Info({ k, v, ltr }: { k: string; v: string; ltr?: boolean }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-muted-foreground">{k}</dt>
      <dd className="truncate font-medium" dir={ltr ? "ltr" : undefined}>
        {v}
      </dd>
    </div>
  );
}

function NextPicker({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const quick: [string, number][] = [
    ["بكرة", 1],
    ["بعد 3 أيام", 3],
    ["بعد أسبوع", 7],
    ["بعد شهر", 30],
    ["بعد 3 شهور", 90],
  ];
  return (
    <div className="space-y-2">
      <p className="text-sm font-semibold">نكلمه إمتى؟</p>
      <div className="flex flex-wrap gap-1.5">
        {quick.map(([l, d]) => (
          <button
            key={l}
            type="button"
            onClick={() => onChange(localAt(d))}
            className={cn(
              "rounded-full border px-3 py-1 text-xs",
              value === localAt(d)
                ? "border-primary bg-primary text-primary-foreground"
                : "bg-background hover:bg-muted",
            )}
          >
            {l}
          </button>
        ))}
      </div>
      <Input
        type="datetime-local"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        dir="ltr"
      />
    </div>
  );
}

const KIND_TEXT: Record<Activity["kind"], string> = {
  call: "مكالمة",
  note: "ملاحظة",
  stage: "تغيير المرحلة",
  assign: "تحويل",
  import: "اتضاف من شيت",
  convert: "اتحول لعميل",
  edit: "تعديل البيانات",
};

function TimelineItem({ a }: { a: Activity }) {
  return (
    <li className="relative">
      <span
        className={cn(
          "absolute -start-[1.32rem] top-1.5 size-2.5 rounded-full ring-4 ring-background",
          a.kind === "convert" || a.outcome === "interested"
            ? "bg-emerald-500"
            : a.outcome === "not_interested" || a.outcome === "wrong_number"
              ? "bg-rose-500"
              : a.kind === "call"
                ? "bg-primary"
                : "bg-muted-foreground/50",
        )}
      />
      <p className="text-sm">
        <span className="font-semibold">
          {a.kind === "call" ? (OUTCOME_LABEL[a.outcome] ?? "مكالمة") : KIND_TEXT[a.kind]}
        </span>
        {a.stage_to && a.stage_from !== a.stage_to && (
          <span className="text-muted-foreground">
            {" "}
            ← {STAGE_LABEL[a.stage_to as keyof typeof STAGE_LABEL] ?? a.stage_to}
          </span>
        )}
      </p>
      {a.note && <p className="mt-0.5 whitespace-pre-line text-sm text-foreground/80">{a.note}</p>}
      {a.next_call_at && (
        <p className="text-xs text-amber-700 dark:text-amber-300">
          المكالمة الجاية: {when(a.next_call_at)}
        </p>
      )}
      <p className="text-xs text-muted-foreground">
        {a.user_name ?? "—"} · {when(a.created_at)}
      </p>
    </li>
  );
}
