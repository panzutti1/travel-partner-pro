// «التنبيهات والقرارات» — Strategy Command Center (owner 2026-11-29, on screen): the nine alerts with every item,
// and a decision on any of them — what, who is responsible, when to look again — closed later with the outcome.
// An item with an open decision stays on the list with its mark; red once the review date passed and the alert is
// still there; when the alert goes away the GM closes the decision. Nothing here changes money or bookings.
// GM only (`strategy.alerts`); the employee in charge sees his own open decisions on «مؤشرات الأداء» (MyDecisions).
import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  BellRing,
  CheckCircle2,
  ClipboardCheck,
  Crown,
  Plus,
  RefreshCw,
  Settings2,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { alertBoardQuery, closeDecision, saveDecision } from "./api";
import { AlertGroups, SettingsDialog } from "./AlertsPanel";
import {
  ALERT_TITLE,
  ALL_KINDS,
  KIND_WORD,
  addDays,
  alertCount,
  decisionCounts,
  decisionProblem,
  decisionTone,
  itemsOf,
  openDecision,
  subjectLabel,
  type AlertBoard,
  type AlertKind,
  type Decision,
} from "./alerts";
import { EXEC_CSS } from "./ExecutivePage";
import { ExplainDrawer, type DrawerTarget } from "./ExplainDrawer";
import { cairoToday, periodRange } from "./model";
import { Kpi, dayText } from "./CustomersPage";

type Tab = "alerts" | "decisions";
type DecFilter = "open" | "late" | "done";
type Target = { kind: AlertKind | "general"; key: string; label: string; snapshot: unknown };

export function AlertsDecisionsPage() {
  const q = useQuery(alertBoardQuery());
  const [tab, setTab] = useState<Tab>("alerts");
  const [only, setOnly] = useState<AlertKind | "all">("all");
  const [dec, setDec] = useState<DecFilter>("open");
  const [edit, setEdit] = useState(false);
  const [target, setTarget] = useState<Target | null>(null);
  const [closing, setClosing] = useState<{ d: Decision; cancel: boolean } | null>(null);
  const [drawer, setDrawer] = useState<DrawerTarget | null>(null);
  const today = cairoToday();
  const month = useMemo(() => periodRange("month", today), [today]);

  const data = q.data;
  const counts = useMemo(() => decisionCounts(data?.decisions ?? []), [data]);
  const decisions = useMemo(() => {
    const ds = data?.decisions ?? [];
    if (dec === "done") return ds.filter((d) => d.status !== "open");
    if (dec === "late") return ds.filter((d) => decisionTone(d) === "late");
    return ds.filter((d) => d.status === "open");
  }, [data, dec]);

  return (
    <div className="vxe" dir="rtl">
      <style>{EXEC_CSS}</style>
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-sm font-semibold text-[var(--e-accent)]">
            <Crown className="size-4" aria-hidden /> مركز القيادة الاستراتيجية
          </div>
          <h1 className="vxe-h1">التنبيهات والقرارات</h1>
          <p className="text-sm text-[var(--e-tx2)]">
            كل تنبيه بتفاصيله، وتقدر تاخد عليه قرار: مين مسؤول وإمتى تراجعه، وتقفله بالنتيجة. الموظف
            المسؤول بيجيله إشعار في الجرس. القرارات مش بتغيّر أي فلوس ولا حجز.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {data ? (
            <>
              <button
                type="button"
                className="vxe-btn"
                onClick={() => setTarget({ kind: "general", key: "", label: "", snapshot: null })}
              >
                <Plus className="size-4" aria-hidden /> قرار عام
              </button>
              <button type="button" className="vxe-btn" onClick={() => setEdit(true)}>
                <Settings2 className="size-4" aria-hidden /> الحدود
              </button>
            </>
          ) : null}
          <button
            type="button"
            className="vxe-btn"
            onClick={() => void q.refetch()}
            disabled={q.isFetching}
          >
            <RefreshCw className={cn("size-4", q.isFetching && "animate-spin")} aria-hidden /> حدّث
          </button>
        </div>
      </header>

      {q.error ? (
        <div className="vxe-card vxe-bad">{(q.error as Error).message}</div>
      ) : !data ? (
        <div className="vxe-card text-[var(--e-muted)]">بيحمّل التنبيهات…</div>
      ) : (
        <>
          <section className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <Kpi
              label="تنبيهات دلوقتي"
              value={String(alertCount(data))}
              sub={`لحد ${dayText(data.as_of)}`}
            />
            <Kpi label="قرارات مفتوحة" value={String(counts.open)} />
            <Kpi
              label="فات موعد مراجعتها"
              value={String(counts.late)}
              sub={<span className={cn(counts.late && "vxe-bad")}>والتنبيه لسه موجود</span>}
            />
            <Kpi
              label="التنبيه بتاعها اختفى"
              value={String(counts.solved)}
              sub={<span className={cn(counts.solved && "vxe-good")}>اقفلها واكتب النتيجة</span>}
            />
          </section>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className={cn("vxe-btn", tab === "alerts" && "on")}
              onClick={() => setTab("alerts")}
            >
              <BellRing className="size-4" aria-hidden /> التنبيهات
              <span className="vxe-chip vxe-num">{alertCount(data)}</span>
            </button>
            <button
              type="button"
              className={cn("vxe-btn", tab === "decisions" && "on")}
              onClick={() => setTab("decisions")}
            >
              <ClipboardCheck className="size-4" aria-hidden /> القرارات
              <span className={cn("vxe-chip vxe-num", counts.late && "vxe-bad")}>
                {counts.open}
              </span>
            </button>
          </div>

          {tab === "alerts" ? (
            <section className="vxe-card space-y-4">
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  className={cn("vxe-btn h-8 px-3 text-xs", only === "all" && "on")}
                  onClick={() => setOnly("all")}
                >
                  الكل
                </button>
                {ALL_KINDS.map((k) => (
                  <button
                    key={k}
                    type="button"
                    className={cn("vxe-btn h-8 px-3 text-xs", only === k && "on")}
                    onClick={() => setOnly(k)}
                  >
                    {ALERT_TITLE[k]}
                    <span className="vxe-num">{itemsOf(data, k).length}</span>
                  </button>
                ))}
              </div>
              <AlertGroups
                data={data}
                kinds={only === "all" ? ALL_KINDS : [only]}
                open={setDrawer}
                slot={(kind, it) => (
                  <DecisionSlot
                    board={data}
                    kind={kind}
                    item={it}
                    onDecide={() =>
                      setTarget({
                        kind,
                        key: it.key ?? "",
                        label: subjectLabel(kind, it),
                        snapshot: it,
                      })
                    }
                    onClose={(d) => setClosing({ d, cancel: false })}
                  />
                )}
              />
              <p className="text-xs text-[var(--e-muted)]">
                «حجز خلص ومش مقفول» و«ميعاده عدّى ولسه ما اتسجلش إنه اتنفذ» و«مورد ليه عندنا فلوس
                كتير» بيتحسبوا من «اكتمال الحجوزات» لحد النهارده.
              </p>
            </section>
          ) : (
            <section className="vxe-card space-y-3">
              <div className="flex flex-wrap gap-2">
                {(
                  [
                    ["open", `مفتوحة (${counts.open})`],
                    ["late", `فات موعدها (${counts.late})`],
                    ["done", "اتقفلت"],
                  ] as const
                ).map(([k, l]) => (
                  <button
                    key={k}
                    type="button"
                    className={cn("vxe-btn h-8 px-3 text-xs", dec === k && "on")}
                    onClick={() => setDec(k)}
                  >
                    {l}
                  </button>
                ))}
              </div>
              {!decisions.length ? (
                <p className="text-sm text-[var(--e-muted)]">
                  {dec === "done"
                    ? "مفيش قرارات اتقفلت في آخر 4 شهور."
                    : "مفيش قرارات هنا. افتح «التنبيهات» واختار «قرار» على أي تنبيه."}
                </p>
              ) : (
                decisions.map((d) => (
                  <DecisionCard key={d.id} d={d} onClose={(cancel) => setClosing({ d, cancel })} />
                ))
              )}
            </section>
          )}
        </>
      )}

      {data && edit ? <SettingsDialog data={data} onClose={() => setEdit(false)} /> : null}
      {data && target ? (
        <DecisionDialog board={data} target={target} onClose={() => setTarget(null)} />
      ) : null}
      <ExplainDrawer
        target={drawer}
        period={month}
        asOf={today}
        demo={false}
        partial={[]}
        onClose={() => setDrawer(null)}
      />
      {closing ? (
        <CloseDialog d={closing.d} cancel={closing.cancel} onClose={() => setClosing(null)} />
      ) : null}
    </div>
  );
}

const TONE_TEXT = {
  late: "فات موعد المراجعة",
  solved: "التنبيه اختفى — اقفله",
  open: "مفتوح",
  done: "",
} as const;

function DecisionSlot({
  board,
  kind,
  item,
  onDecide,
  onClose,
}: {
  board: AlertBoard;
  kind: AlertKind;
  item: { key?: string };
  onDecide: () => void;
  onClose: (d: Decision) => void;
}) {
  const d = openDecision(board.decisions, kind, item.key);
  if (!d) {
    return (
      <button
        type="button"
        className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--e-accent)] hover:underline"
        onClick={onDecide}
      >
        <Plus className="size-3.5" aria-hidden /> قرار
      </button>
    );
  }
  const tone = decisionTone(d);
  return (
    <div
      className={cn(
        "flex flex-wrap items-center gap-x-2 gap-y-1 rounded-lg border px-2 py-1 text-xs",
        tone === "late" ? "border-[var(--e-bad)] vxe-bad" : "border-[var(--e-line)]",
      )}
    >
      <ClipboardCheck className="size-3.5 shrink-0" aria-hidden />
      <span className="font-semibold">فيه قرار:</span>
      <span className="min-w-0">{d.decision}</span>
      <span className="text-[var(--e-muted)]">
        · {d.assignee ?? "من غير مسؤول"} · مراجعة <span className="vxe-num">{d.review_on}</span>
      </span>
      {tone === "late" ? <span className="font-semibold">· {TONE_TEXT.late}</span> : null}
      <button
        type="button"
        className="ms-auto font-semibold text-[var(--e-accent)] hover:underline"
        onClick={() => onClose(d)}
      >
        اقفله
      </button>
    </div>
  );
}

function DecisionCard({ d, onClose }: { d: Decision; onClose: (cancel: boolean) => void }) {
  const tone = decisionTone(d);
  return (
    <div
      className={cn(
        "space-y-1 rounded-xl border p-3",
        tone === "late" && "border-[var(--e-bad)]",
        tone === "solved" && "border-[var(--e-good)]",
      )}
    >
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className="vxe-chip">{KIND_WORD[d.kind]}</span>
        {d.label ? <span className="font-semibold">{d.label}</span> : null}
        {tone !== "done" && tone !== "open" ? (
          <span className={cn("vxe-chip", tone === "late" ? "vxe-bad" : "vxe-good")}>
            {TONE_TEXT[tone]}
          </span>
        ) : null}
        {d.status === "closed" ? <span className="vxe-chip vxe-good">اتقفل</span> : null}
        {d.status === "cancelled" ? <span className="vxe-chip">اتلغى</span> : null}
      </div>
      <p className="font-semibold">{d.decision}</p>
      <p className="text-xs text-[var(--e-muted)]">
        المسؤول: {d.assignee ?? "—"} · المراجعة <span className="vxe-num">{d.review_on}</span> ·
        اتعمل <span className="vxe-num">{d.created_at.slice(0, 10)}</span>
        {d.by ? ` (${d.by})` : ""}
      </p>
      {d.status !== "open" ? (
        <p className="text-sm">
          <span className="font-semibold">
            {d.status === "closed" ? "النتيجة" : "سبب الإلغاء"}:
          </span>{" "}
          {d.outcome}
          <span className="text-xs text-[var(--e-muted)]">
            {" "}
            · <span className="vxe-num">{d.closed_at?.slice(0, 10)}</span>
            {d.closed_by ? ` (${d.closed_by})` : ""}
          </span>
        </p>
      ) : (
        <div className="flex flex-wrap gap-2 pt-1">
          <button
            type="button"
            className="vxe-btn h-8 px-3 text-xs on"
            onClick={() => onClose(false)}
          >
            <CheckCircle2 className="size-3.5" aria-hidden /> اقفله بالنتيجة
          </button>
          <button type="button" className="vxe-btn h-8 px-3 text-xs" onClick={() => onClose(true)}>
            <XCircle className="size-3.5" aria-hidden /> اتعمل غلط — الغيه
          </button>
        </div>
      )}
    </div>
  );
}

function DecisionDialog({
  board,
  target,
  onClose,
}: {
  board: AlertBoard;
  target: Target;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const today = board.today;
  const [text, setText] = useState("");
  const [label, setLabel] = useState(target.label);
  const [who, setWho] = useState("");
  const [when, setWhen] = useState(addDays(today, 7));
  const problem =
    decisionProblem({ decision: text, review_on: when }, today) ??
    (target.kind === "general" && !label.trim() ? "اكتب القرار عن إيه" : null);
  const [tried, setTried] = useState(false);

  const save = useMutation({
    mutationFn: () =>
      saveDecision({
        kind: target.kind,
        key: target.key,
        label: target.kind === "general" ? label.trim() : target.label,
        snapshot: target.snapshot,
        decision: text,
        assignee: who || null,
        review_on: when,
      }),
    onSuccess: () => {
      toast.success("اتسجل القرار");
      void qc.invalidateQueries({ queryKey: ["strategy", "alerts"] });
      onClose();
    },
    onError: (e) => toast.error((e as Error).message),
  });

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="vxe-drawer max-w-lg" dir="rtl">
        <DialogTitle>
          {target.kind === "general" ? "قرار عام" : `قرار على «${ALERT_TITLE[target.kind]}»`}
        </DialogTitle>
        <DialogDescription>
          {target.kind === "general" ? "قرار مش على تنبيه معيّن." : target.label || "التنبيه ده"} —
          القرار بيتسجل وبس، مش بيغيّر فلوس ولا حجز.
        </DialogDescription>
        <div className="space-y-3 text-sm">
          {target.kind === "general" ? (
            <label className="grid gap-1">
              <span className="text-[var(--e-tx2)]">عن إيه؟</span>
              <input
                className="vxe-field"
                value={label}
                maxLength={300}
                onChange={(e) => setLabel(e.target.value)}
              />
            </label>
          ) : null}
          <label className="grid gap-1">
            <span className="text-[var(--e-tx2)]">القرار *</span>
            <textarea
              className="vxe-field min-h-24"
              value={text}
              maxLength={2000}
              placeholder="مثلاً: نكلم العميل ونوقف الكريديت لحد ما يسدد"
              onChange={(e) => setText(e.target.value)}
            />
          </label>
          <label className="grid gap-1">
            <span className="text-[var(--e-tx2)]">المسؤول</span>
            <select className="vxe-field" value={who} onChange={(e) => setWho(e.target.value)}>
              <option value="">أنا (من غير موظف)</option>
              {board.staff.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                  {s.job ? ` — ${s.job}` : ""}
                </option>
              ))}
            </select>
            <span className="text-xs text-[var(--e-muted)]">
              لو اخترت موظف هيجيله إشعار في الجرس، ويشوف القرار ده بس (من غير أرقام) في «مؤشرات
              الأداء»، وإشعار تاني لو موعد المراجعة عدّى والقرار لسه مفتوح.
            </span>
          </label>
          <div className="grid gap-1">
            <span className="text-[var(--e-tx2)]">أراجعه إمتى؟ *</span>
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="date"
                className="vxe-field vxe-num w-44"
                value={when}
                min={today}
                onChange={(e) => setWhen(e.target.value)}
              />
              {[3, 7, 14, 30].map((n) => (
                <button
                  key={n}
                  type="button"
                  className={cn("vxe-btn h-8 px-2 text-xs", when === addDays(today, n) && "on")}
                  onClick={() => setWhen(addDays(today, n))}
                >
                  بعد {n} يوم
                </button>
              ))}
            </div>
          </div>
        </div>
        {tried && problem ? <p className="vxe-bad text-sm">{problem}</p> : null}
        <div className="flex justify-end gap-2">
          <button type="button" className="vxe-btn" onClick={onClose}>
            رجوع
          </button>
          <button
            type="button"
            className="vxe-btn on"
            disabled={save.isPending}
            onClick={() => {
              setTried(true);
              if (problem) return;
              save.mutate();
            }}
          >
            {save.isPending ? "بيحفظ…" : "سجّل القرار"}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function CloseDialog({
  d,
  cancel,
  onClose,
}: {
  d: Decision;
  cancel: boolean;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const [text, setText] = useState("");
  const close = useMutation({
    mutationFn: () => closeDecision(d.id, text, cancel),
    onSuccess: () => {
      toast.success(cancel ? "اتلغى القرار" : "اتقفل القرار");
      void qc.invalidateQueries({ queryKey: ["strategy", "alerts"] });
      onClose();
    },
    onError: (e) => toast.error((e as Error).message),
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="vxe-drawer max-w-lg" dir="rtl">
        <DialogTitle>{cancel ? "إلغاء القرار" : "قفل القرار"}</DialogTitle>
        <DialogDescription>
          {d.label ? `${d.label} — ` : ""}
          {d.decision}
        </DialogDescription>
        <label className="grid gap-1 text-sm">
          <span className="text-[var(--e-tx2)]">
            {cancel ? "ليه بتلغيه؟ *" : "النتيجة — حصل إيه؟ *"}
          </span>
          <textarea
            className="vxe-field min-h-24"
            value={text}
            maxLength={2000}
            onChange={(e) => setText(e.target.value)}
          />
        </label>
        <p className="text-xs text-[var(--e-muted)]">القرار بيفضل في السجل بنتيجته، ومش بيتمسح.</p>
        <div className="flex justify-end gap-2">
          <button type="button" className="vxe-btn" onClick={onClose}>
            رجوع
          </button>
          <button
            type="button"
            className="vxe-btn on"
            disabled={text.trim().length < 2 || close.isPending}
            onClick={() => close.mutate()}
          >
            {close.isPending ? "بيحفظ…" : cancel ? "الغيه" : "اقفله"}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
