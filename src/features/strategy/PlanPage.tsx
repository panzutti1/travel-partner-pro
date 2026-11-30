// «الأهداف والتوزيع» (owner 2026-11-29; S1, S7, T3, J3, P2, P3, P7): the General Manager writes the plan —
// objectives with weights, a target for every month, split on business areas (services) / employees / customer
// types / customers — approves it, and follows its achievement. A revision is a new version; the first approved
// targets stay visible. Redesigned 2026-11-30 as a four-step journey (PlanWizard.tsx) from the owner's references;
// every rule is checked again by the server.
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { FilePlus2, History, Target } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { planApi, planProgressQuery, plansQuery, planVersionQuery, type PlanRow } from "./api";
import { EXEC_CSS } from "./ExecutivePage";
import { cairoToday, STATUS_LABEL } from "./model";
import {
  DIM_LABEL,
  METRIC,
  fmtTarget,
  pctTone,
  planMonths,
  refLabel,
  type PlanProgress,
  STATE_WORD,
} from "./plan";
import { presetEnd } from "./plan-wizard";
import { PLAN_CSS, PlanWizard, leaveOk } from "./PlanWizard";

const STATUS_WORD = { draft: "مسودة", approved: "معتمدة", superseded: "نسخة قديمة" } as const;

export function PlanPage() {
  const plans = useQuery(plansQuery);
  const [planId, setPlanId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  // a plan whose only draft was cancelled (and never approved) leaves the list
  const list = (plans.data ?? []).filter((p) => (p.versions ?? []).length > 0);
  const plan = list.find((p) => p.id === planId) ?? list[0] ?? null;

  return (
    <div className="vxe vxp" dir="rtl">
      <style>{EXEC_CSS}</style>
      <style>{PLAN_CSS}</style>
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h1 className="vxp-h1">
            <Target className="size-7" aria-hidden /> الأهداف والتوزيع
          </h1>
          <p className="vxp-sub">
            بناء خطة استراتيجية متكاملة للشركة وتوزيع الأهداف على مجالات العمل والفرق — الإنجاز
            بيتحسب من الأرقام الحقيقية لوحده بعد الاعتماد.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {list.length > 1 ? (
            <select
              className="vxp-field h-11 w-auto py-1"
              aria-label="الخطة"
              value={plan?.id ?? ""}
              onChange={(e) => leaveOk() && setPlanId(e.target.value)}
            >
              {list.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} ({p.from.slice(0, 7)} → {p.to.slice(0, 7)})
                </option>
              ))}
            </select>
          ) : plan ? (
            <span className="vxp-chip text-sm">{plan.name}</span>
          ) : null}
          <Link to="/executive" className="vxp-btn sm">
            القيادة التنفيذية
          </Link>
          <button
            type="button"
            className="vxp-btn sm pri"
            onClick={() => leaveOk() && setCreating(true)}
          >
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
        <div className="vxp-card vxp-err">{(plans.error as Error).message}</div>
      ) : plans.isLoading ? (
        <div className="vxp-card vxp-mu">بيحمّل الخطط…</div>
      ) : !plan ? (
        creating ? null : (
          <div className="vxp-card text-sm vxp-mu">
            مفيش خطة لسه. اضغط «خطة جديدة» واختار فترتها.
          </div>
        )
      ) : (
        <PlanView key={plan.id} plan={plan} />
      )}
    </div>
  );
}

function NewPlan({ onDone }: { onDone: (planId: string | null) => void }) {
  const qc = useQueryClient();
  const now = cairoToday().slice(0, 7);
  const [name, setName] = useState("");
  const [from, setFrom] = useState(now);
  const [to, setTo] = useState(presetEnd(now, "annual"));
  const n = planMonths(`${from}-01`, `${to}-01`).length;
  const kind =
    to === presetEnd(from, "annual")
      ? "annual"
      : to === presetEnd(from, "quarter")
        ? "quarter"
        : "custom";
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
      toast.success("اتعملت الخطة — ابدأ برؤية الشركة");
      void qc.invalidateQueries({ queryKey: ["strategy", "plans"] });
      onDone(r.plan_id);
    },
    onError: (e) => toast.error((e as Error).message),
  });
  return (
    <section className="vxp-card space-y-4">
      <h2 className="vxp-h2">
        <FilePlus2 className="size-5" aria-hidden /> خطة جديدة
      </h2>
      <div className="flex flex-wrap items-end gap-3">
        <label className="grid gap-1 text-sm">
          <span className="vxp-mu">اسم الخطة</span>
          <input
            className="vxp-field h-11 w-64 py-1"
            value={name}
            placeholder="مثلاً: خطة 2027"
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        <div className="grid gap-1 text-sm">
          <span className="vxp-mu">نوع الخطة</span>
          <div className="flex gap-2">
            <button
              type="button"
              className={cn("vxp-btn sm h-11", kind === "annual" && "pri")}
              onClick={() => setTo(presetEnd(from, "annual"))}
            >
              سنوية
            </button>
            <button
              type="button"
              className={cn("vxp-btn sm h-11", kind === "quarter" && "pri")}
              onClick={() => setTo(presetEnd(from, "quarter"))}
            >
              ربع سنوية
            </button>
          </div>
        </div>
        <label className="grid gap-1 text-sm">
          <span className="vxp-mu">من شهر</span>
          <input
            type="month"
            className="vxp-field vxp-num h-11 py-1"
            value={from}
            onChange={(e) => {
              const f = e.target.value;
              setFrom(f);
              if (kind !== "custom" && f) setTo(presetEnd(f, kind));
            }}
          />
        </label>
        <label className="grid gap-1 text-sm">
          <span className="vxp-mu">لحد شهر</span>
          <input
            type="month"
            className="vxp-field vxp-num h-11 py-1"
            value={to}
            onChange={(e) => setTo(e.target.value)}
          />
        </label>
        <span className="text-sm vxp-mu">
          <span className="vxp-num">{n}</span> شهر — سنة، ربع سنة، موسم أو أي فترة.
        </span>
      </div>
      {problem ? <p className="vxp-warn text-sm">{problem}</p> : null}
      <div className="flex gap-2">
        <button
          type="button"
          className="vxp-btn pri"
          disabled={!!problem || create.isPending}
          onClick={() => create.mutate()}
        >
          اعمل الخطة
        </button>
        <button type="button" className="vxp-btn" onClick={() => onDone(null)}>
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
  const [tab, setTab] = useState<"progress" | "plan" | "history">(
    approved && !draft ? "progress" : "plan",
  );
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
        <button
          type="button"
          className={cn("vxp-btn sm", tab === "plan" && "on")}
          onClick={() => {
            setShown(null);
            setTab("plan");
          }}
        >
          {draft ? "المسودة" : "الخطة"}
        </button>
        {approved ? (
          <button
            type="button"
            className={cn("vxp-btn sm", tab === "progress" && "on")}
            onClick={() => leaveOk() && setTab("progress")}
          >
            <Target className="size-4" aria-hidden /> الإنجاز
          </button>
        ) : null}
        <button
          type="button"
          className={cn("vxp-btn sm", tab === "history" && "on")}
          onClick={() => leaveOk() && setTab("history")}
        >
          <History className="size-4" aria-hidden /> النسخ
          <span className="vxp-chip vxp-num">{versions.length}</span>
        </button>
        {shown && shown !== (draft?.id ?? approved?.id) ? (
          <span className="vxp-chip warn">بتشوف نسخة قديمة</span>
        ) : null}
      </div>

      {tab === "progress" ? (
        progress.isError ? (
          <div className="vxp-card vxp-err">{(progress.error as Error).message}</div>
        ) : !progress.data ? (
          <div className="vxp-card vxp-mu">بيحسب الإنجاز…</div>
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
        <div className="vxp-card vxp-err">{(v.error as Error).message}</div>
      ) : !v.data ? (
        <div className="vxp-card vxp-mu">بيحمّل الخطة…</div>
      ) : (
        <PlanWizard
          key={v.data.id}
          plan={plan}
          v={v.data}
          progress={v.data.status === "approved" ? progress.data : null}
          onApproved={() => {
            setShown(null);
            setTab("progress");
          }}
          onDiscarded={() => setShown(null)}
          onRevise={
            v.data.status === "approved" && !draft && v.data.can_manage
              ? () => revise.mutate()
              : null
          }
          revising={revise.isPending}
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
