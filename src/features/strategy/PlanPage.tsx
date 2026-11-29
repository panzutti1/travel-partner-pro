// «الأهداف والتوزيع» (owner 2026-11-29; S1, S7, T3, J3, P2, P3, P7): the General Manager writes the plan —
// objectives with weights, a target for every month, split on employees / customer types / customers / services —
// approves it, and follows its achievement. A revision is a new version; the first approved targets stay visible.
// Same look as «القيادة التنفيذية» (EXEC_CSS). Every rule is checked again by the server.
import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { CheckCircle2, Crown, FilePlus2, History, Plus, Target, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { partySearchQuery } from "@/features/master-data/api";
import { staffQuery } from "@/features/payments/api";
import {
  planApi,
  planProgressQuery,
  plansQuery,
  planVersionQuery,
  type PlanRow,
  type PlanVersion,
} from "./api";
import { EXEC_CSS } from "./ExecutivePage";
import { cairoToday, SEGMENT_LABEL, SERVICE_LABEL, STATUS_LABEL } from "./model";
import {
  DIM_LABEL,
  METRIC,
  METRIC_ORDER,
  SEGMENT_REFS,
  SERVICE_REFS,
  emptyObjective,
  fmtTarget,
  monthName,
  pctTone,
  planMonths,
  planProblems,
  readNum,
  refLabel,
  splitGaps,
  spread,
  sumMonths,
  type Allocation,
  type Objective,
  type PlanContent,
  type PlanDim,
  type PlanMetric,
  type PlanProgress,
  STATE_WORD,
} from "./plan";

const STATUS_WORD = { draft: "مسودة", approved: "معتمدة", superseded: "نسخة قديمة" } as const;

export function PlanPage() {
  const plans = useQuery(plansQuery);
  const [planId, setPlanId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  // a plan whose only draft was cancelled (and never approved) leaves the list
  const list = (plans.data ?? []).filter((p) => (p.versions ?? []).length > 0);
  const plan = list.find((p) => p.id === planId) ?? list[0] ?? null;

  return (
    <div className="vxe" dir="rtl">
      <style>{EXEC_CSS}</style>
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-sm font-semibold text-[var(--e-accent)]">
            <Crown className="size-4" aria-hidden /> مركز القيادة الاستراتيجية
          </div>
          <h1 className="vxe-h1">الأهداف والتوزيع</h1>
          <p className="text-sm text-[var(--e-tx2)]">
            إنت بتكتب الأهداف وأوزانها وهدف كل شهر وتوزّعه، وبعدين تعتمد. الإنجاز بيتحسب من الأرقام
            الحقيقية لوحده.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link to="/executive" className="vxe-btn">
            القيادة التنفيذية
          </Link>
          <button type="button" className="vxe-btn on" onClick={() => setCreating(true)}>
            <FilePlus2 className="size-4" aria-hidden /> خطة جديدة
          </button>
        </div>
      </header>

      {creating ? (
        <NewPlan
          onDone={(id) => {
            setCreating(false);
            if (id) setPlanId(id);
          }}
        />
      ) : null}

      {plans.isError ? (
        <div className="vxe-card vxe-bad">{(plans.error as Error).message}</div>
      ) : plans.isLoading ? (
        <div className="vxe-card text-[var(--e-muted)]">بيحمّل الخطط…</div>
      ) : !plan ? (
        <div className="vxe-card text-sm text-[var(--e-tx2)]">
          مفيش خطة لسه. اضغط «خطة جديدة» واختار فترتها.
        </div>
      ) : (
        <>
          {list.length > 1 ? (
            <div className="flex flex-wrap gap-2">
              {list.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  className={cn("vxe-btn h-9 px-3 text-sm", p.id === plan.id && "on")}
                  onClick={() => setPlanId(p.id)}
                >
                  {p.name}
                  <span className="vxe-num text-xs opacity-80">
                    {p.from.slice(0, 7)} → {p.to.slice(0, 7)}
                  </span>
                </button>
              ))}
            </div>
          ) : null}
          <PlanView key={plan.id} plan={plan} />
        </>
      )}
    </div>
  );
}

function NewPlan({ onDone }: { onDone: (planId: string | null) => void }) {
  const qc = useQueryClient();
  const now = cairoToday().slice(0, 7);
  const [name, setName] = useState("");
  const [from, setFrom] = useState(now);
  const [to, setTo] = useState(`${now.slice(0, 4)}-12`);
  const n = planMonths(`${from}-01`, `${to}-01`).length;
  const problem =
    name.trim().length < 2
      ? "اكتب اسم الخطة"
      : !from || !to || to < from
        ? "آخر شهر لازم يكون بعد أول شهر"
        : n > 24
          ? "أقصى فترة سنتين"
          : null;
  const create = useMutation({
    mutationFn: () => planApi.create(name.trim(), `${from}-01`, `${to}-01`),
    onSuccess: (r) => {
      toast.success("اتعملت الخطة — اكتب أهدافها");
      void qc.invalidateQueries({ queryKey: ["strategy", "plans"] });
      onDone(r.plan_id);
    },
    onError: (e) => toast.error((e as Error).message),
  });
  return (
    <section className="vxe-card space-y-3">
      <h2 className="vxe-h2">خطة جديدة</h2>
      <div className="flex flex-wrap items-end gap-3">
        <label className="grid gap-1 text-sm">
          <span className="text-[var(--e-tx2)]">اسم الخطة</span>
          <input
            className="vxe-field w-64"
            value={name}
            placeholder="مثلاً: خطة 2027"
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        <label className="grid gap-1 text-sm">
          <span className="text-[var(--e-tx2)]">من شهر</span>
          <input
            type="month"
            className="vxe-field vxe-num"
            value={from}
            onChange={(e) => setFrom(e.target.value)}
          />
        </label>
        <label className="grid gap-1 text-sm">
          <span className="text-[var(--e-tx2)]">لحد شهر</span>
          <input
            type="month"
            className="vxe-field vxe-num"
            value={to}
            onChange={(e) => setTo(e.target.value)}
          />
        </label>
        <span className="text-sm text-[var(--e-muted)]">
          <span className="vxe-num">{n}</span> شهر — سنة، نص سنة، موسم أو أي فترة.
        </span>
      </div>
      {problem ? <p className="vxe-warn text-sm">{problem}</p> : null}
      <div className="flex gap-2">
        <button
          type="button"
          className="vxe-btn on"
          disabled={!!problem || create.isPending}
          onClick={() => create.mutate()}
        >
          اعمل الخطة
        </button>
        <button type="button" className="vxe-btn" onClick={() => onDone(null)}>
          إلغاء
        </button>
      </div>
    </section>
  );
}

function PlanView({ plan }: { plan: PlanRow }) {
  const qc = useQueryClient();
  const versions = plan.versions ?? [];
  const draft = versions.find((v) => v.status === "draft");
  const approved = versions.find((v) => v.status === "approved");
  const [tab, setTab] = useState<"progress" | "plan" | "history">(approved ? "progress" : "plan");
  const [shown, setShown] = useState<string | null>(null);
  const versionId = shown ?? draft?.id ?? approved?.id ?? versions[0]?.id ?? null;
  const v = useQuery(planVersionQuery(versionId));
  const progress = useQuery(planProgressQuery(plan.id, null, !!approved));

  const revise = useMutation({
    mutationFn: () => planApi.revise(plan.id),
    onSuccess: (r) => {
      void qc.invalidateQueries({ queryKey: ["strategy", "plans"] });
      setShown(r.version_id);
      setTab("plan");
    },
    onError: (e) => toast.error((e as Error).message),
  });

  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        {approved ? (
          <button
            type="button"
            className={cn("vxe-btn h-9 px-3 text-sm", tab === "progress" && "on")}
            onClick={() => setTab("progress")}
          >
            <Target className="size-4" aria-hidden /> الإنجاز
          </button>
        ) : null}
        <button
          type="button"
          className={cn("vxe-btn h-9 px-3 text-sm", tab === "plan" && "on")}
          onClick={() => {
            setShown(null);
            setTab("plan");
          }}
        >
          {draft ? "المسودة" : "الخطة"}
        </button>
        <button
          type="button"
          className={cn("vxe-btn h-9 px-3 text-sm", tab === "history" && "on")}
          onClick={() => setTab("history")}
        >
          <History className="size-4" aria-hidden /> النسخ
          <span className="vxe-chip vxe-num">{versions.length}</span>
        </button>
        {approved && !draft && v.data?.can_manage ? (
          <button
            type="button"
            className="vxe-btn h-9 px-3 text-sm"
            disabled={revise.isPending}
            onClick={() => revise.mutate()}
          >
            عدّل الخطة (نسخة جديدة)
          </button>
        ) : null}
        <span className="text-xs text-[var(--e-muted)]">
          {plan.name} · <span className="vxe-num">{plan.from.slice(0, 7)}</span> →{" "}
          <span className="vxe-num">{plan.to.slice(0, 7)}</span>
        </span>
      </div>

      {tab === "progress" ? (
        progress.isError ? (
          <div className="vxe-card vxe-bad">{(progress.error as Error).message}</div>
        ) : !progress.data ? (
          <div className="vxe-card text-[var(--e-muted)]">بيحسب الإنجاز…</div>
        ) : (
          <ProgressView p={progress.data} />
        )
      ) : tab === "history" ? (
        <section className="vxe-card space-y-2">
          {versions.map((x) => (
            <button
              key={x.id}
              type="button"
              className="vxe-row w-full"
              onClick={() => {
                setShown(x.id);
                setTab("plan");
              }}
            >
              <span>
                نسخة <span className="vxe-num">{x.version}</span> ·{" "}
                <span className={cn("vxe-chip", x.status === "approved" && "vxe-good")}>
                  {STATUS_WORD[x.status]}
                </span>
                {x.reason ? (
                  <span className="text-xs text-[var(--e-muted)]"> · {x.reason}</span>
                ) : null}
              </span>
              <span className="text-xs text-[var(--e-muted)]">
                {x.approved_at ? (
                  <>
                    اعتمدها {x.approved_by}{" "}
                    <span className="vxe-num">{x.approved_at.slice(0, 10)}</span>
                  </>
                ) : (
                  <span className="vxe-num">{x.updated_at.slice(0, 10)}</span>
                )}
              </span>
            </button>
          ))}
        </section>
      ) : v.isError ? (
        <div className="vxe-card vxe-bad">{(v.error as Error).message}</div>
      ) : !v.data ? (
        <div className="vxe-card text-[var(--e-muted)]">بيحمّل الخطة…</div>
      ) : (
        <Editor
          key={`${v.data.id}:${v.data.updated_at}`}
          v={v.data}
          onApproved={() => {
            setShown(null);
            setTab("progress");
          }}
          onDiscarded={() => setShown(null)}
        />
      )}
    </>
  );
}

// ── progress ──────────────────────────────────────────────────────────────────────────────────────────────
function tone(pct: number | undefined) {
  const t = pctTone(pct);
  return t === "good" ? "vxe-good" : t === "warn" ? "vxe-warn" : t === "bad" ? "vxe-bad" : "";
}

export function ProgressView({ p }: { p: PlanProgress }) {
  const st = p.status;
  return (
    <>
      <section className="vxe-card grid gap-4 md:grid-cols-4">
        <Big label="الإنجاز الموزون" value={p.achievement == null ? "—" : `${p.achievement}%`} />
        <Big label="تغطية القياس" value={`${p.coverage}%`} />
        <div className="vxe-sub grid content-center gap-2 rounded-xl p-4">
          <div className="text-sm font-semibold text-[var(--e-tx2)]">حالة الأداء</div>
          <span
            className={cn(
              "vxe-chip w-fit text-base",
              st === "on_track"
                ? "vxe-good"
                : st === "at_risk"
                  ? "vxe-warn"
                  : st === "behind"
                    ? "vxe-bad"
                    : "",
            )}
          >
            {STATUS_LABEL[st]}
          </span>
          <span className="text-xs text-[var(--e-muted)]">
            كل هدف بحد أقصى 100%، والأوزان بتقرر.
          </span>
        </div>
        <div className="vxe-sub rounded-xl p-4 text-sm">
          <div className="font-semibold text-[var(--e-tx2)]">النسخة</div>
          <div className="mt-1">
            <span className="vxe-num">{p.version}</span> — اعتمدها {p.approved_by ?? "—"}
          </div>
          <div className="text-xs text-[var(--e-muted)]">
            لحد <span className="vxe-num">{p.as_of}</span>: هدف اللي فات من الشهور + الشهر الحالي
            بالأيام.
          </div>
        </div>
      </section>
      {p.objectives.map((o) => (
        <section key={o.metric} className="vxe-card space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="vxe-h2">
              {o.title || METRIC[o.metric].label}{" "}
              <span className="text-sm font-normal text-[var(--e-muted)]">· وزن {o.weight}%</span>
            </h2>
            <span className={cn("vxe-chip vxe-num text-base", tone(o.pct))}>
              {o.state === "measured" ? `${o.pct}%` : STATE_WORD[o.state]}
            </span>
          </div>
          <div className="grid gap-3 sm:grid-cols-4 text-sm">
            <Fact label="الهدف لحد النهارده" value={fmtTarget(o.target_cum, o.metric)} />
            <Fact label="الفعلي" value={fmtTarget(o.actual, o.metric)} />
            <Fact
              label="هدف الفترة كلها"
              value={fmtTarget(METRIC[o.metric].kind === "sum" ? o.target_total : null, o.metric)}
            />
            {o.original_target_cum != null && o.original_target_cum !== o.target_cum ? (
              <Fact
                label="الهدف الأصلي (أول نسخة)"
                value={fmtTarget(o.original_target_cum, o.metric)}
              />
            ) : null}
          </div>
          <Bar pct={o.pct} />
          {o.allocations.length ? (
            <div className="space-y-1">
              {o.allocations.map((a) => (
                <div key={`${a.dim}:${a.ref}`} className="vxe-row">
                  <span className="min-w-0">
                    <span className="text-xs text-[var(--e-muted)]">{DIM_LABEL[a.dim]} · </span>
                    {refLabel({ dim: a.dim, ref: a.ref, label: a.label ?? "" })}
                    <span className="block text-xs text-[var(--e-muted)]">
                      الفعلي {fmtTarget(a.actual, o.metric)} من {fmtTarget(a.target_cum, o.metric)}
                    </span>
                  </span>
                  <span className={cn("vxe-num font-semibold", tone(a.pct))}>
                    {a.state === "measured" ? `${a.pct}%` : STATE_WORD[a.state] || "—"}
                  </span>
                </div>
              ))}
            </div>
          ) : null}
        </section>
      ))}
    </>
  );
}

function Big({ label, value }: { label: string; value: string }) {
  return (
    <div className="vxe-sub rounded-xl p-4">
      <div className="text-sm font-semibold text-[var(--e-tx2)]">{label}</div>
      <div className="vxe-num mt-1 text-[30px] font-bold">{value}</div>
    </div>
  );
}
function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div className="text-xs text-[var(--e-muted)]">{label}</div>
      <div className="vxe-num font-semibold">{value}</div>
    </div>
  );
}
function Bar({ pct }: { pct: number | undefined }) {
  return (
    <div className="h-1.5 overflow-hidden rounded-full bg-[var(--e-line)]">
      <div
        className="h-full rounded-full bg-[var(--e-accent)]"
        style={{ width: `${Math.min(pct ?? 0, 100)}%` }}
      />
    </div>
  );
}

// ── editor ────────────────────────────────────────────────────────────────────────────────────────────────
function Editor({
  v,
  onApproved,
  onDiscarded,
}: {
  v: PlanVersion;
  onApproved: () => void;
  onDiscarded: () => void;
}) {
  const qc = useQueryClient();
  const editable = v.status === "draft" && v.can_manage;
  const [content, setContent] = useState<PlanContent>(() => ({
    objectives: (v.content.objectives ?? []).map((o) => ({
      ...o,
      allocations: o.allocations ?? [],
      months: o.months ?? {},
    })),
  }));
  const [dirty, setDirty] = useState(false);
  const [reason, setReason] = useState("");
  const months = v.months;
  const problems = useMemo(() => planProblems(content, months), [content, months]);
  const used = new Set(content.objectives.map((o) => o.metric));
  const weights = content.objectives.reduce((a, o) => a + (o.weight || 0), 0);

  const change = (i: number, o: Objective) => {
    setContent((c) => ({ objectives: c.objectives.map((x, j) => (j === i ? o : x)) }));
    setDirty(true);
  };
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ["strategy", "plans"] });
    void qc.invalidateQueries({ queryKey: ["strategy", "plan"] });
    void qc.invalidateQueries({ queryKey: ["strategy", "plan-progress"] });
    void qc.invalidateQueries({ queryKey: ["strategy", "alerts"] });
  };
  const save = useMutation({
    mutationFn: () => planApi.save(v.id, content, null),
    onSuccess: () => {
      setDirty(false);
      toast.success("اتحفظت المسودة");
      refresh();
    },
    onError: (e) => toast.error((e as Error).message),
  });
  const approve = useMutation({
    mutationFn: async () => {
      if (dirty) await planApi.save(v.id, content, null);
      return planApi.approve(v.id, reason.trim() || null);
    },
    onSuccess: () => {
      toast.success("اتعتمدت الخطة — الإنجاز بيتحسب من دلوقتي");
      refresh();
      onApproved();
    },
    onError: (e) => toast.error((e as Error).message),
  });
  const discard = useMutation({
    mutationFn: () => planApi.discard(v.id),
    onSuccess: () => {
      toast.success(v.version > 1 ? "اتلغت المسودة" : "اتلغت الخطة");
      onDiscarded();
      refresh();
    },
    onError: (e) => toast.error((e as Error).message),
  });

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  return (
    <>
      <section className="vxe-card sticky top-2 z-10 flex flex-wrap items-center justify-between gap-3 shadow-lg">
        <div className="text-sm">
          نسخة <span className="vxe-num">{v.version}</span> ·{" "}
          <span className={cn("vxe-chip", v.status === "approved" && "vxe-good")}>
            {v.status === "discarded" ? "اتلغت" : STATUS_WORD[v.status]}
          </span>{" "}
          · مجموع الأوزان{" "}
          <span
            className={cn(
              "vxe-num font-semibold",
              Math.abs(weights - 100) < 0.01 ? "vxe-good" : "vxe-warn",
            )}
          >
            {weights}%
          </span>
          {!editable ? (
            <span className="block text-xs text-[var(--e-muted)]">
              {v.status === "draft"
                ? "للقراءة بس."
                : "النسخة المعتمدة مابتتعدّلش — «عدّل الخطة» بيفتح نسخة جديدة والقديمة بتفضل ظاهرة."}
            </span>
          ) : null}
        </div>
        {editable ? (
          <div className="flex flex-wrap items-center gap-2">
            <select
              className="vxe-field"
              value=""
              onChange={(e) => {
                const m = e.target.value as PlanMetric;
                if (!m) return;
                setContent((c) => ({ objectives: [...c.objectives, emptyObjective(m)] }));
                setDirty(true);
              }}
            >
              <option value="">+ ضيف هدف…</option>
              {METRIC_ORDER.filter((m) => !used.has(m)).map((m) => (
                <option key={m} value={m}>
                  {METRIC[m].label}
                </option>
              ))}
            </select>
            <button
              type="button"
              className="vxe-btn"
              disabled={!dirty || save.isPending}
              onClick={() => save.mutate()}
            >
              {save.isPending ? "بيحفظ…" : dirty ? "احفظ المسودة" : "محفوظة"}
            </button>
          </div>
        ) : null}
      </section>

      {content.objectives.length === 0 ? (
        <section className="vxe-card text-sm text-[var(--e-tx2)]">
          {editable ? "ضيف أول هدف من «+ ضيف هدف…» فوق." : "النسخة دي فاضية."}
        </section>
      ) : null}

      {content.objectives.map((o, i) => (
        <ObjectiveCard
          key={o.metric}
          o={o}
          months={months}
          editable={editable}
          onChange={(x) => change(i, x)}
          onRemove={() => {
            setContent((c) => ({ objectives: c.objectives.filter((_, j) => j !== i) }));
            setDirty(true);
          }}
        />
      ))}

      {editable ? (
        <section className="vxe-card space-y-3">
          <h2 className="vxe-h2 flex items-center gap-2">
            <CheckCircle2 className="size-5 text-[var(--e-accent)]" aria-hidden /> الاعتماد
          </h2>
          {problems.length ? (
            <ul className="list-disc space-y-1 ps-5 text-sm text-[var(--e-warn)]">
              {problems.slice(0, 12).map((p) => (
                <li key={p}>{p}</li>
              ))}
              {problems.length > 12 ? <li>و{problems.length - 12} حاجة كمان…</li> : null}
            </ul>
          ) : (
            <p className="vxe-good text-sm">كله تمام — الأوزان 100% وكل توزيع مساوي لهدفه.</p>
          )}
          {v.version > 1 ? (
            <label className="grid gap-1 text-sm">
              <span className="text-[var(--e-tx2)]">سبب التعديل (لازم)</span>
              <input
                className="vxe-field"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
              />
            </label>
          ) : null}
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className="vxe-btn on"
              disabled={
                !v.can_approve ||
                problems.length > 0 ||
                approve.isPending ||
                (v.version > 1 && !reason.trim())
              }
              onClick={() => approve.mutate()}
            >
              {approve.isPending ? "بيعتمد…" : "اعتمد الخطة"}
            </button>
            <button
              type="button"
              className="vxe-btn"
              disabled={discard.isPending}
              onClick={() => {
                const msg =
                  v.version > 1
                    ? "تلغي التعديلات دي؟ النسخة المعتمدة هتفضل زي ما هي."
                    : "تلغي الخطة دي؟ هتختفي من القايمة (بتفضل في السجل)، وتقدر تعمل خطة جديدة.";
                if (window.confirm(msg)) discard.mutate();
              }}
            >
              {v.version > 1
                ? "سيب المسودة (النسخة المعتمدة تفضل زي ما هي)"
                : "الغي الخطة دي (مسودة)"}
            </button>
          </div>
          {!v.can_approve ? (
            <p className="text-xs text-[var(--e-muted)]">الاعتماد للمدير العام بس.</p>
          ) : null}
        </section>
      ) : null}
    </>
  );
}

function ObjectiveCard({
  o,
  months,
  editable,
  onChange,
  onRemove,
}: {
  o: Objective;
  months: string[];
  editable: boolean;
  onChange: (o: Objective) => void;
  onRemove: () => void;
}) {
  const meta = METRIC[o.metric];
  const isSum = meta.kind === "sum";
  const [total, setTotal] = useState("");
  const gaps = splitGaps(o, months);
  const dims = [...new Set(o.allocations.map((a) => a.dim))];
  const [dimTab, setDimTab] = useState<PlanDim | null>(dims[0] ?? null);
  const activeDim = dimTab && dims.includes(dimTab) ? dimTab : (dims[0] ?? null);
  const filled = months.filter((m) => o.months[m] != null).length;
  const periodTotal = sumMonths(o.months);

  return (
    <section className="vxe-card space-y-5">
      {/* the objective */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <h2 className="vxe-h2 flex flex-wrap items-center gap-2">
            {o.title || meta.label}
            {o.title ? (
              <span className="text-sm font-normal text-[var(--e-muted)]">· {meta.label}</span>
            ) : null}
          </h2>
          <p className="mt-1 text-xs text-[var(--e-muted)]">{meta.hint}</p>
        </div>
        <div className="flex items-end gap-2">
          <label className="grid gap-1 text-xs">
            <span className="text-[var(--e-tx2)]">الوزن %</span>
            <NumCell
              value={o.weight}
              disabled={!editable}
              className="w-20"
              onChange={(n) => onChange({ ...o, weight: n ?? 0 })}
            />
          </label>
          {editable ? (
            <button
              type="button"
              className="vxe-btn h-9 px-3"
              onClick={onRemove}
              aria-label="شيل الهدف"
              title="شيل الهدف"
            >
              <Trash2 className="size-4" aria-hidden />
            </button>
          ) : null}
        </div>
      </div>

      <div className="flex flex-wrap gap-2 text-sm">
        {isSum ? (
          <span className="vxe-chip">
            هدف الفترة <b className="vxe-num">{fmtTarget(periodTotal, o.metric)}</b>
          </span>
        ) : null}
        <span className={cn("vxe-chip", filled === months.length ? "vxe-good" : "vxe-warn")}>
          الشهور المكتوبة{" "}
          <b className="vxe-num">
            {filled}/{months.length}
          </b>
        </span>
        {dims.length ? (
          <span className={cn("vxe-chip", gaps.length ? "vxe-bad" : "vxe-good")}>
            {gaps.length
              ? `التوزيع مش مظبوط في ${new Set(gaps.map((g) => g.month)).size} شهر`
              : "التوزيع مظبوط ✓"}
          </span>
        ) : null}
        {editable ? (
          <label className="vxe-chip">
            اسم مختصر
            <input
              className="w-36 bg-transparent outline-none"
              placeholder="اختياري"
              value={o.title ?? ""}
              onChange={(e) => onChange({ ...o, title: e.target.value })}
            />
          </label>
        ) : null}
      </div>

      {/* step 1: the company's target, month by month */}
      <div className="vxe-sub space-y-3 rounded-xl p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-bold">١. هدف الشركة لكل شهر</h3>
          {editable ? (
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <input
                className="vxe-field vxe-num h-9 w-40"
                inputMode="decimal"
                placeholder={isSum ? "إجمالي الفترة" : "نفس الرقم"}
                value={total}
                onChange={(e) => setTotal(e.target.value)}
              />
              <button
                type="button"
                className="vxe-btn h-9 px-3 text-sm"
                onClick={() => {
                  const n = readNum(total);
                  if (n == null || Number.isNaN(n) || n < 0) {
                    toast.error("اكتب رقم صح");
                    return;
                  }
                  onChange({ ...o, months: spread(n, months, o.metric) });
                  setTotal("");
                }}
              >
                {isSum ? "وزّعه بالتساوي على الشهور" : "حطه في كل الشهور"}
              </button>
            </div>
          ) : null}
        </div>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6">
          {months.map((m) => (
            <label key={m} className="grid gap-1 rounded-lg bg-[var(--e-card)] p-2 text-xs">
              <span className="font-semibold text-[var(--e-tx2)]">{monthName(m)}</span>
              <NumCell
                value={o.months[m]}
                disabled={!editable}
                className="w-full"
                onChange={(n) => {
                  const next = { ...o.months };
                  if (n == null) delete next[m];
                  else next[m] = n;
                  onChange({ ...o, months: next });
                }}
              />
            </label>
          ))}
        </div>
      </div>

      {/* step 2: the split */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="font-bold">٢. التوزيع</h3>
          {dims.map((d) => (
            <button
              key={d}
              type="button"
              className={cn("vxe-btn h-9 px-3 text-sm", d === activeDim && "on")}
              onClick={() => setDimTab(d)}
            >
              {DIM_LABEL[d]}
              <span className="vxe-num text-xs opacity-80">
                {o.allocations.filter((a) => a.dim === d).length}
              </span>
            </button>
          ))}
          {editable
            ? meta.dims
                .filter((d) => !dims.includes(d))
                .map((d) => (
                  <button
                    key={d}
                    type="button"
                    className="vxe-btn h-9 border-dashed px-3 text-sm"
                    onClick={() => {
                      onChange({
                        ...o,
                        allocations: [...o.allocations, { dim: d, ref: "", months: {} }],
                      });
                      setDimTab(d);
                    }}
                  >
                    <Plus className="size-4" aria-hidden /> {DIM_LABEL[d]}
                  </button>
                ))
            : null}
        </div>
        {!activeDim ? (
          <p className="text-sm text-[var(--e-muted)]">
            {editable
              ? `مش لازم. لو عايز تقسّم الهدف دوس على اللي تحب توزّع عليه.${isSum ? " كل توزيع لازم مجموعه يساوي هدف الشركة في كل شهر." : ""}`
              : "من غير توزيع."}
          </p>
        ) : (
          <DimPanel
            key={activeDim}
            dim={activeDim}
            o={o}
            months={months}
            editable={editable}
            onChange={onChange}
          />
        )}
      </div>
    </section>
  );
}

/** One split (employees / customer types / customers / services): who, his share, then the months in detail. */
function DimPanel({
  dim,
  o,
  months,
  editable,
  onChange,
}: {
  dim: PlanDim;
  o: Objective;
  months: string[];
  editable: boolean;
  onChange: (o: Objective) => void;
}) {
  const isSum = METRIC[o.metric].kind === "sum";
  const rows = o.allocations.map((a, k) => ({ a, k })).filter((x) => x.a.dim === dim);
  const taken = new Set(rows.map((x) => x.a.ref));
  const company = sumMonths(o.months);
  const [pct, setPct] = useState<Record<number, string>>(() =>
    Object.fromEntries(
      rows.map(({ a, k }) => [
        k,
        company > 0 && sumMonths(a.months) > 0
          ? String(Math.round((10000 * sumMonths(a.months)) / company) / 100)
          : "",
      ]),
    ),
  );
  const [open, setOpen] = useState(false);
  const pctSum =
    Math.round(rows.reduce((s, { k }) => s + (readNum(pct[k] ?? "") || 0), 0) * 100) / 100;
  const setAlloc = (k: number, a: Allocation) =>
    onChange({ ...o, allocations: o.allocations.map((x, j) => (j === k ? a : x)) });
  const gapOf = (m: string) =>
    Math.round((rows.reduce((x, r) => x + (r.a.months[m] ?? 0), 0) - (o.months[m] ?? 0)) * 100) /
    100;
  const bad = isSum && rows.length > 0 ? months.filter((m) => gapOf(m) !== 0).length : 0;

  // every month = the company's month × his share; the last line takes the rounding so the sum is exact
  const applyShares = () => {
    if (Math.abs(pctSum - 100) >= 0.01) {
      toast.error(`مجموع النسب ${pctSum}% ولازم يكون 100%`);
      return;
    }
    const next = o.allocations.map((a) => ({ ...a, months: { ...a.months } }));
    for (const m of months) {
      const c = o.months[m] ?? 0;
      let given = 0;
      rows.forEach(({ k }, i) => {
        const v =
          i === rows.length - 1
            ? Math.round((c - given) * 100) / 100
            : Math.round(c * (readNum(pct[k] ?? "") || 0)) / 100;
        given += v;
        next[k]!.months[m] = v;
      });
    }
    onChange({ ...o, allocations: next });
    toast.success("اتوزّع على كل الشهور — تقدر تعدّل أي شهر من «تفاصيل الشهور»");
  };
  const equalShares = () => {
    if (!rows.length) return;
    const each = Math.floor(10000 / rows.length) / 100;
    setPct(
      Object.fromEntries(
        rows.map(({ k }, i) => [
          k,
          String(
            i === rows.length - 1 ? Math.round((100 - each * (rows.length - 1)) * 100) / 100 : each,
          ),
        ]),
      ),
    );
  };
  const sameAsCompany = () =>
    onChange({
      ...o,
      allocations: o.allocations.map((a) =>
        a.dim === dim ? { ...a, months: { ...o.months } } : a,
      ),
    });

  return (
    <div className="vxe-sub min-w-0 space-y-3 rounded-xl p-4">
      <ul className="space-y-2">
        {rows.map(({ a, k }) => (
          <li
            key={k}
            className="flex flex-wrap items-center gap-2 rounded-lg bg-[var(--e-card)] p-2"
          >
            <RefPick
              dim={dim}
              value={a}
              disabled={!editable}
              taken={taken}
              onPick={(ref, label) => setAlloc(k, { ...a, ref, label })}
            />
            {isSum ? (
              <label className="flex items-center gap-1 text-xs text-[var(--e-tx2)]">
                نسبته
                <input
                  className="vxe-field vxe-num h-9 w-20 px-2"
                  inputMode="decimal"
                  disabled={!editable}
                  value={pct[k] ?? ""}
                  onChange={(e) => setPct((p) => ({ ...p, [k]: e.target.value }))}
                />
                %
              </label>
            ) : null}
            <span className="text-xs text-[var(--e-muted)]">
              {isSum ? "هدفه في الفترة " : "متوسط هدفه "}
              <b className="vxe-num text-[var(--e-tx)]">
                {fmtTarget(
                  isSum
                    ? sumMonths(a.months)
                    : Object.keys(a.months).length
                      ? sumMonths(a.months) / Object.keys(a.months).length
                      : null,
                  o.metric,
                )}
              </b>
            </span>
            {editable ? (
              <button
                type="button"
                className="vxe-btn ms-auto h-8 px-2"
                onClick={() =>
                  onChange({ ...o, allocations: o.allocations.filter((_, j) => j !== k) })
                }
                aria-label="شيل"
                title="شيل"
              >
                <Trash2 className="size-3.5" aria-hidden />
              </button>
            ) : null}
          </li>
        ))}
      </ul>

      {editable ? (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <button
            type="button"
            className="vxe-btn h-9 px-3 text-sm"
            onClick={() =>
              onChange({ ...o, allocations: [...o.allocations, { dim, ref: "", months: {} }] })
            }
          >
            <Plus className="size-4" aria-hidden /> ضيف{" "}
            {DIM_LABEL[dim] === "الموظفين" ? "موظف" : "سطر"}
          </button>
          {isSum ? (
            <>
              <button type="button" className="vxe-btn h-9 px-3 text-sm" onClick={equalShares}>
                نسب متساوية
              </button>
              <button
                type="button"
                className="vxe-btn on h-9 px-3 text-sm"
                disabled={!rows.length}
                onClick={applyShares}
              >
                وزّع بالنسب على كل الشهور
              </button>
              <span
                className={cn(
                  "vxe-num text-xs",
                  Math.abs(pctSum - 100) < 0.01 ? "vxe-good" : "vxe-warn",
                )}
              >
                مجموع النسب {pctSum}%
              </span>
            </>
          ) : (
            <button
              type="button"
              className="vxe-btn h-9 px-3 text-sm"
              disabled={!rows.length}
              onClick={sameAsCompany}
            >
              نفس هدف الشركة للكل
            </button>
          )}
        </div>
      ) : null}

      {rows.length ? (
        <div className="space-y-2">
          <button
            type="button"
            className="text-sm font-semibold text-[var(--e-accent)]"
            onClick={() => setOpen((x) => !x)}
          >
            {open ? "▾" : "◂"} تفاصيل الشهور
            {bad ? <span className="vxe-bad"> — {bad} شهر مش مظبوط</span> : null}
          </button>
          {open ? (
            <div className="min-w-0 overflow-x-auto rounded-lg border border-[var(--e-line)] bg-[var(--e-card)]">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-xs text-[var(--e-muted)]">
                    <th className="sticky start-0 bg-[var(--e-card)] p-2 text-start">الشهر</th>
                    <th className="p-2 text-start">الشركة</th>
                    {rows.map(({ a, k }) => (
                      <th key={k} className="max-w-[9rem] truncate p-2 text-start">
                        {refLabel(a) === "—" ? "…" : refLabel(a)}
                      </th>
                    ))}
                    {isSum ? <th className="p-2 text-start">الفرق</th> : null}
                  </tr>
                </thead>
                <tbody>
                  {months.map((m) => {
                    const gap = gapOf(m);
                    return (
                      <tr key={m} className="border-t border-[var(--e-line)]">
                        <td className="sticky start-0 whitespace-nowrap bg-[var(--e-card)] p-2 text-xs font-semibold">
                          {monthName(m)}
                        </td>
                        <td className="vxe-num whitespace-nowrap p-2 text-[var(--e-tx2)]">
                          {fmtTarget(o.months[m], o.metric)}
                        </td>
                        {rows.map(({ a, k }) => (
                          <td key={k} className="p-1">
                            <NumCell
                              value={a.months[m]}
                              disabled={!editable}
                              onChange={(n) => {
                                const next = { ...a.months };
                                if (n == null) delete next[m];
                                else next[m] = n;
                                setAlloc(k, { ...a, months: next });
                              }}
                            />
                          </td>
                        ))}
                        {isSum ? (
                          <td
                            className={cn(
                              "vxe-num whitespace-nowrap p-2 font-semibold",
                              gap === 0 ? "vxe-good" : "vxe-bad",
                            )}
                          >
                            {gap === 0
                              ? "✓"
                              : `${gap > 0 ? "زيادة " : "ناقص "}${fmtTarget(Math.abs(gap), o.metric)}`}
                          </td>
                        ) : null}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function NumCell({
  value,
  disabled,
  onChange,
  className,
}: {
  value: number | undefined;
  disabled: boolean;
  onChange: (n: number | null) => void;
  className?: string;
}) {
  const [raw, setRaw] = useState(value == null ? "" : String(value));
  useEffect(() => setRaw(value == null ? "" : String(value)), [value]);
  const n = readNum(raw);
  return (
    <input
      className={cn("vxe-field vxe-num h-9 w-28 px-2", className, Number.isNaN(n) && "vxe-bad")}
      inputMode="decimal"
      disabled={disabled}
      value={raw}
      onChange={(e) => setRaw(e.target.value)}
      onBlur={() => {
        const x = readNum(raw);
        if (x == null) onChange(null);
        else if (!Number.isNaN(x) && x >= 0) onChange(x);
        else setRaw(value == null ? "" : String(value));
      }}
    />
  );
}

function RefPick({
  dim,
  value,
  disabled,
  taken,
  onPick,
}: {
  dim: PlanDim;
  value: Allocation;
  disabled: boolean;
  taken: Set<string>;
  onPick: (ref: string, label: string) => void;
}) {
  if (dim === "segment" || dim === "service") {
    const refs = dim === "segment" ? SEGMENT_REFS : SERVICE_REFS;
    const label = (r: string) =>
      dim === "segment" ? SEGMENT_LABEL[r as keyof typeof SEGMENT_LABEL] : (SERVICE_LABEL[r] ?? r);
    return (
      <select
        className="vxe-field h-9 w-48"
        disabled={disabled}
        value={value.ref}
        onChange={(e) => onPick(e.target.value, label(e.target.value))}
      >
        <option value="">اختار…</option>
        {refs
          .filter((r) => r === value.ref || !taken.has(r))
          .map((r) => (
            <option key={r} value={r}>
              {label(r)}
            </option>
          ))}
      </select>
    );
  }
  if (dim === "employee")
    return <StaffPick value={value} disabled={disabled} taken={taken} onPick={onPick} />;
  return <CustomerPick value={value} disabled={disabled} onPick={onPick} />;
}

function StaffPick({
  value,
  disabled,
  taken,
  onPick,
}: {
  value: Allocation;
  disabled: boolean;
  taken: Set<string>;
  onPick: (ref: string, label: string) => void;
}) {
  const staff = useQuery(staffQuery);
  const rows = staff.data ?? [];
  return (
    <select
      className="vxe-field h-9 w-48"
      disabled={disabled}
      value={value.ref}
      onChange={(e) =>
        onPick(e.target.value, rows.find((r) => r.id === e.target.value)?.full_name ?? "")
      }
    >
      <option value="">{staff.isLoading ? "بيحمّل…" : "اختار الموظف…"}</option>
      {value.ref && !rows.some((r) => r.id === value.ref) ? (
        <option value={value.ref}>{value.label || "موظف"}</option>
      ) : null}
      {rows
        .filter((r) => r.id === value.ref || !taken.has(r.id))
        .map((r) => (
          <option key={r.id} value={r.id}>
            {r.full_name}
          </option>
        ))}
    </select>
  );
}

function CustomerPick({
  value,
  disabled,
  onPick,
}: {
  value: Allocation;
  disabled: boolean;
  onPick: (ref: string, label: string) => void;
}) {
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const found = useQuery({
    ...partySearchQuery({
      q: q.trim(),
      kind: "customer",
      category: null,
      status: "active",
      page: 1,
    }),
    enabled: open && q.trim().length >= 2,
  });
  if (!open || disabled)
    return (
      <button
        type="button"
        className="vxe-field h-9 w-48 truncate text-start"
        disabled={disabled}
        onClick={() => setOpen(true)}
      >
        {value.ref ? value.label || "عميل" : "اختار العميل…"}
      </button>
    );
  return (
    <div className="relative w-48">
      <input
        autoFocus
        className="vxe-field h-9 w-full"
        placeholder="اسم الشركة…"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
      />
      {q.trim().length >= 2 ? (
        <div className="vxe-card absolute z-20 mt-1 max-h-60 w-64 overflow-y-auto p-1">
          {(found.data?.rows ?? []).map((r) => (
            <button
              key={r.id}
              type="button"
              className="block w-full rounded px-2 py-1.5 text-start text-sm hover:bg-[var(--e-sub)]"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                onPick(r.id, r.name);
                setOpen(false);
                setQ("");
              }}
            >
              {r.name} <span className="vxe-num text-xs text-[var(--e-muted)]">{r.code}</span>
            </button>
          ))}
          {found.data && !found.data.rows.length ? (
            <p className="p-2 text-xs text-[var(--e-muted)]">مفيش عميل بالاسم ده.</p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
