// «الأهداف والتوزيع» — the four-step planning journey (owner 2026-11-30, master prompt + four references):
// ١ رؤية الشركة · ٢ الأهداف الرئيسية · ٣ التوزيع · ٤ المراجعة والاعتماد. Same plan content, same RPCs
// (strategy_plan_save / approve / discard / revise), plus the company vision (strategy_vision[_save]).
// Charts are Recharts (as on «القيادة التنفيذية»); nothing is invented: no data → an empty state.
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Bar,
  CartesianGrid,
  Cell,
  ComposedChart,
  Line,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  BarChart3,
  CalendarDays,
  Check,
  CheckCircle2,
  ChevronDown,
  ClipboardList,
  Coins,
  Diamond,
  Eye,
  Flag,
  Info,
  Layers,
  Lightbulb,
  EllipsisVertical,
  Pencil,
  Percent,
  Plus,
  Save,
  Sparkles,
  Target,
  Trash2,
  UserPlus,
  Wallet,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  overviewQuery,
  planApi,
  saveVision,
  visionQuery,
  type PlanRow,
  type PlanVersion,
} from "./api";
import { cairoToday } from "./model";
import {
  METRIC,
  METRIC_ORDER,
  emptyObjective,
  fmtTarget,
  monthName,
  planProblems,
  readNum,
  sumMonths,
  type Objective,
  type PlanContent,
  type PlanMetric,
  type PlanProgress,
} from "./plan";
import {
  AREA_REFS,
  DIM_ADVANCED,
  MISSION_MAX,
  MISSION_SUGGESTIONS,
  STEPS,
  VALUE_SUGGESTIONS,
  VISION_MAX,
  VISION_SUGGESTIONS,
  addArea,
  addMonths,
  addValue,
  areaLabel,
  areaRows,
  areaState,
  checklist,
  distribute,
  extraProblems,
  historyByMonth,
  historyReliable,
  historyWeights,
  insights,
  monthsFilled,
  objectiveTotal,
  readyToApprove,
  removeAllocation,
  seasonWeights,
  setAreaFlat,
  setAreaShares,
  setObjectiveTotal,
  sharesOf,
  supportsAreas,
  visionProblems,
  withCompanyMonth,
  withCompanyMonths,
  type Insight,
  type Step,
  type Vision,
} from "./plan-wizard";
import { DimPanel, NumCell } from "./PlanParts";

// ── look: the owner's palette (dark), mapped to the app's light theme by default ──
export const PLAN_CSS = `
.vxp{--p-bg:var(--vx-bg);--p-bg2:var(--vx-bg-2);--p-card:var(--vx-surface);--p-el:var(--vx-surface-2);--p-acc:var(--vx-teal);--p-cy:var(--vx-teal);--p-tx:var(--vx-text);
--p-tx2:var(--vx-text-2);--p-mu:var(--vx-muted);--p-ok:var(--vx-success);--p-warn:var(--vx-warning);--p-err:var(--vx-danger);--p-info:var(--vx-info);--p-line:rgba(20,80,85,.14);
--p-on:#FFFFFF}
.dark .vxp{--p-bg:#031316;--p-bg2:#061E22;--p-card:#0B292E;--p-el:#10343A;--p-acc:#22D3C5;--p-cy:#36CFC9;--p-tx:#F4F8F8;
--p-tx2:#9CB5B8;--p-mu:#6F9296;--p-ok:#19C78A;--p-warn:#F5B942;--p-err:#EF6262;--p-info:#45B8E8;--p-line:rgba(120,190,190,.16);
--p-on:#031316}
.vxe.vxp{--e-bg:var(--p-bg);--e-card:var(--p-card);--e-sub:var(--p-el);--e-in:var(--p-bg2);--e-line:var(--p-line);--e-accent:var(--p-acc);
--e-tx:var(--p-tx);--e-tx2:var(--p-tx2);--e-muted:var(--p-mu);--e-good:var(--p-ok);--e-warn:var(--p-warn);--e-bad:var(--p-err);--e-info:var(--p-info);
font-family:"IBM Plex Sans Arabic","Cairo",var(--font-sans);background:linear-gradient(180deg,var(--p-bg2),var(--p-bg) 260px);gap:20px}
.vxp-num{font-family:"Inter",var(--font-sans);direction:ltr;unicode-bidi:isolate;font-variant-numeric:tabular-nums}
.vxp-card{background:linear-gradient(180deg,color-mix(in oklab,var(--p-card) 100%,transparent),color-mix(in oklab,var(--p-card) 88%,var(--p-bg)));
border:1px solid var(--p-line);border-radius:18px;padding:20px;box-shadow:0 18px 40px -30px rgba(0,0,0,.55)}
.vxp-el{background:var(--p-el);border:1px solid var(--p-line);border-radius:14px}
.vxp-h1{font-size:26px;font-weight:800;line-height:1.35;display:flex;align-items:center;gap:10px}
.vxp-h2{font-size:19px;font-weight:700;display:flex;align-items:center;gap:8px}
.vxp-h2 svg,.vxp-h1 svg{color:var(--p-acc)}
.vxp-sub{font-size:13px;color:var(--p-tx2)}
.vxp-mu{color:var(--p-mu)}
.vxp-btn{height:44px;border-radius:12px;padding:0 18px;font-weight:700;font-size:14px;display:inline-flex;align-items:center;justify-content:center;gap:8px;
border:1px solid var(--p-line);background:transparent;color:var(--p-tx);transition:background .15s,border-color .15s}
.vxp-btn:hover:not(:disabled){border-color:var(--p-acc)}
.vxp-btn:disabled{opacity:.5;cursor:not-allowed}
.vxp-btn.pri{background:linear-gradient(90deg,var(--p-acc),var(--p-cy));color:var(--p-on);border-color:transparent}
.vxp-btn.gold{border-color:color-mix(in oklab,var(--p-warn) 70%,transparent)}
.vxp-btn.sm{height:36px;padding:0 12px;font-size:13px;border-radius:10px}
.vxp-btn.on{border-color:var(--p-acc);color:var(--p-acc);background:color-mix(in oklab,var(--p-acc) 12%,transparent)}
.vxp-field{width:100%;border-radius:12px;background:var(--p-bg2);border:1px solid var(--p-line);color:var(--p-tx);padding:10px 14px;font-size:14px;line-height:1.7}
.vxp-field:focus{outline:none;border-color:var(--p-acc)}
.vxp textarea.vxp-field{resize:vertical;min-height:72px}
.vxp button:focus-visible,.vxp input:focus-visible,.vxp textarea:focus-visible,.vxp select:focus-visible{outline:2px solid var(--p-acc);outline-offset:2px}
.vxp-chip{display:inline-flex;align-items:center;gap:6px;border-radius:999px;padding:4px 12px;font-size:12px;font-weight:700;
background:var(--p-el);color:var(--p-tx2);border:1px solid var(--p-line)}
.vxp-chip.ok{color:var(--p-ok);border-color:color-mix(in oklab,var(--p-ok) 45%,transparent);background:color-mix(in oklab,var(--p-ok) 12%,transparent)}
.vxp-chip.warn{color:var(--p-warn);border-color:color-mix(in oklab,var(--p-warn) 45%,transparent);background:color-mix(in oklab,var(--p-warn) 10%,transparent)}
.vxp-chip.err{color:var(--p-err);border-color:color-mix(in oklab,var(--p-err) 45%,transparent);background:color-mix(in oklab,var(--p-err) 10%,transparent)}
.vxp-chip.info{color:var(--p-info);border-color:color-mix(in oklab,var(--p-info) 45%,transparent)}
.vxp-ok{color:var(--p-ok)}.vxp-warn{color:var(--p-warn)}.vxp-err{color:var(--p-err)}.vxp-acc{color:var(--p-acc)}
.vxp-steps{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));align-items:center;padding:14px 20px}
.vxp-step{all:unset;cursor:pointer;display:flex;align-items:center;gap:10px;position:relative;font-weight:700;font-size:15px;color:var(--p-tx2)}
.vxp-step .d{flex:none;width:34px;height:34px;border-radius:999px;display:grid;place-items:center;font-family:Inter;font-weight:700;font-size:14px;
background:var(--p-el);border:1px solid var(--p-line);color:var(--p-tx2)}
.vxp-step .ln{flex:1;height:2px;border-radius:2px;background:var(--p-line);margin-inline:8px}
.vxp-step.done .d{background:var(--p-acc);color:var(--p-on);border-color:var(--p-acc)}
.vxp-step.done .ln{background:var(--p-acc)}
.vxp-step.cur{color:var(--p-acc)}
.vxp-step.cur .d{background:var(--p-acc);color:var(--p-on);border-color:var(--p-acc);box-shadow:0 0 0 5px color-mix(in oklab,var(--p-acc) 22%,transparent)}
.vxp-step:last-child .ln{display:none}
.vxp-hero{position:relative;border-radius:18px;overflow:hidden;color:#F4F8F8;background:#0B292E url(/brand/plan-hero.webp) left center/cover no-repeat}
.vxp-hero::before{content:"";position:absolute;inset:0;background:linear-gradient(270deg,rgba(6,30,34,.97) 0%,rgba(6,30,34,.9) 38%,rgba(6,30,34,.45) 68%,rgba(3,19,22,.05) 100%)}
.vxp-hero>*{position:relative}
.vxp-hero .vxp-sub{color:#B9CFD1}
.vxp-stat{display:flex;align-items:center;gap:12px;padding:12px 14px;border-radius:14px;background:var(--p-el);border:1px solid var(--p-line);min-width:0}
.vxp-stat .ic{flex:none;width:36px;height:36px;border-radius:10px;display:grid;place-items:center;color:var(--p-acc);background:color-mix(in oklab,var(--p-acc) 12%,transparent)}
.vxp-stat .l{font-size:12px;color:var(--p-tx2)}
.vxp-stat .v{font-size:17px;font-weight:800}
.vxp-obj{position:relative;padding:18px;border-radius:16px;background:var(--p-el);border:1px solid var(--p-line);transition:border-color .15s}
.vxp-obj.sel{border-color:var(--p-acc);box-shadow:0 0 0 1px var(--p-acc) inset}
.vxp-obj .big{font-size:28px;font-weight:800}
.vxp-tbl{width:100%;font-size:14px;border-collapse:collapse}
.vxp-tbl th{font-size:12px;font-weight:700;color:var(--p-tx2);text-align:start;padding:10px 10px;border-bottom:1px solid var(--p-line)}
.vxp-tbl td{padding:10px 10px;border-bottom:1px solid var(--p-line);vertical-align:middle}
.vxp-tbl tr:last-child td{border-bottom:0}
.vxp-tbl tr.click{cursor:pointer}.vxp-tbl tr.click:hover td{background:color-mix(in oklab,var(--p-acc) 5%,transparent)}
.vxp-tbl tr.sel td{background:color-mix(in oklab,var(--p-acc) 9%,transparent)}
.vxp-total{background:color-mix(in oklab,var(--p-acc) 14%,var(--p-el));border:1px solid color-mix(in oklab,var(--p-acc) 40%,transparent);border-radius:12px}
.vxp-bar{height:6px;border-radius:999px;background:var(--p-line);overflow:hidden}
.vxp-bar>i{display:block;height:100%;border-radius:999px;background:linear-gradient(90deg,var(--p-acc),var(--p-cy))}
.vxp-ins{border-radius:14px;padding:14px 16px;border:1px solid var(--p-line)}
.vxp-ins.strategy{background:color-mix(in oklab,var(--p-ok) 9%,var(--p-el));border-color:color-mix(in oklab,var(--p-ok) 30%,transparent)}
.vxp-ins.warning{background:color-mix(in oklab,var(--p-warn) 10%,var(--p-el));border-color:color-mix(in oklab,var(--p-warn) 35%,transparent)}
.vxp-ins.missing{background:color-mix(in oklab,var(--p-info) 9%,var(--p-el));border-color:color-mix(in oklab,var(--p-info) 30%,transparent)}
.vxp-ready{display:flex;align-items:center;gap:14px;padding:16px 18px;border-radius:16px}
.vxp-ready.ok{background:color-mix(in oklab,var(--p-ok) 12%,var(--p-card));border:1px solid color-mix(in oklab,var(--p-ok) 40%,transparent)}
.vxp-ready.no{background:color-mix(in oklab,var(--p-warn) 10%,var(--p-card));border:1px solid color-mix(in oklab,var(--p-warn) 40%,transparent)}
.vxp-foot{position:sticky;bottom:8px;z-index:5;display:flex;flex-wrap:wrap;align-items:center;gap:10px;padding:12px 16px;
background:color-mix(in oklab,var(--p-card) 94%,transparent);backdrop-filter:blur(8px);border:1px solid var(--p-line);border-radius:16px}
@media (max-width:1023px){.vxp-foot{bottom:calc(5.3rem + env(safe-area-inset-bottom))}}
.vxp-mgrid{display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:8px}
@media (max-width:1024px){.vxp-mgrid{grid-template-columns:repeat(4,minmax(0,1fr))}}
@media (max-width:767px){.vxp-steps{grid-template-columns:repeat(4,auto);gap:4px;padding:10px;justify-content:space-between}
.vxp-step{flex-direction:column;gap:4px;font-size:12px;text-align:center}.vxp-step .ln{display:none}.vxp-step:not(.cur)>span:nth-child(2){display:none}.vxp-foot{padding:8px 10px;gap:6px}.vxp-foot .vxp-btn{height:38px;padding:0 10px;font-size:13px}.vxp-foot>span.ms-auto{width:100%;font-size:11px}.vxp-foot>span.ms-auto:empty{display:none}
.vxp-mgrid{grid-template-columns:repeat(2,minmax(0,1fr))}.vxp-h1{font-size:21px}.vxp-card{padding:14px}.vxp-obj .big{font-size:23px}}
`;

/** in-app guard: PlanPage / PlanView ask before leaving the wizard with unsaved edits */
export const unsavedPlan = { current: false };
export const leaveOk = () =>
  !unsavedPlan.current || window.confirm("فيه تعديلات مش محفوظة في الخطة. تسيبها؟");

const METRIC_ICON: Record<PlanMetric, typeof Target> = {
  sales: BarChart3,
  bookings: CalendarDays,
  profit: Layers,
  margin: Percent,
  collections: Wallet,
  receivables: Coins,
  new_customers: UserPlus,
};
const UNIT_WORD: Record<"money" | "count" | "pct", string> = { money: "EGP", count: "", pct: "%" };
const AREA_COLORS = [
  "#22D3C5",
  "#45B8E8",
  "#19C78A",
  "#F5B942",
  "#8B7CF6",
  "#EF6262",
  "#36CFC9",
  "#9CB5B8",
];

function compact(v: number): string {
  const a = Math.abs(v);
  if (a >= 1_000_000) return `${Math.round(v / 100_000) / 10}M`;
  if (a >= 1_000) return `${Math.round(v / 100) / 10}K`;
  return String(Math.round(v * 100) / 100);
}
const shortMonth = (ym: string) => monthName(ym).split(" ")[0] ?? ym;
const objName = (o: Objective) => o.title || METRIC[o.metric].label;

// ═══════════════════════════════════════════════════════════════════════════════════════════════════════════
export function PlanWizard({
  plan,
  v,
  progress,
  onApproved,
  onDiscarded,
  onRevise,
  revising,
}: {
  plan: PlanRow;
  v: PlanVersion;
  progress: PlanProgress | null | undefined;
  onApproved: () => void;
  onDiscarded: () => void;
  onRevise: (() => void) | null;
  revising: boolean;
}) {
  const qc = useQueryClient();
  const editable = v.status === "draft" && v.can_manage;
  const months = v.months;
  const [content, setContent] = useState<PlanContent>(() => ({
    objectives: (v.content.objectives ?? []).map((o) => ({
      ...o,
      allocations: o.allocations ?? [],
      months: o.months ?? {},
    })),
  }));
  const [dirty, setDirty] = useState(false);
  const [step, setStep] = useState<Step>(() =>
    v.status !== "draft" ? 4 : (v.content.objectives ?? []).length ? 2 : 1,
  );
  const [sel, setSel] = useState<PlanMetric | null>(content.objectives[0]?.metric ?? null);
  const [notes, setNotes] = useState("");
  const [confirm, setConfirm] = useState(false);

  // company vision (one for the company)
  const visionQ = useQuery(visionQuery);
  const [vision, setVision] = useState<Vision | null>(null);
  const [visionDirty, setVisionDirty] = useState(false);
  useEffect(() => {
    if (visionQ.data && !visionDirty)
      setVision({
        vision: visionQ.data.vision,
        mission: visionQ.data.mission,
        values: visionQ.data.values ?? [],
      });
  }, [visionQ.data, visionDirty]);
  const visionEditable = !!visionQ.data?.can_manage;

  // the last 12 months (history for seasonality and recommendations; empty → said so)
  const today = cairoToday();
  const histFrom = `${addMonths(today.slice(0, 7), -11)}-01`;
  const hist = useQuery(overviewQuery(histFrom, today));
  const trend = hist.data?.trend;

  const change = (o: Objective) => {
    setContent((c) => ({ objectives: c.objectives.map((x) => (x.metric === o.metric ? o : x)) }));
    setDirty(true);
  };
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ["strategy", "plans"] });
    void qc.invalidateQueries({ queryKey: ["strategy", "plan"] });
    void qc.invalidateQueries({ queryKey: ["strategy", "plan-progress"] });
    void qc.invalidateQueries({ queryKey: ["strategy", "alerts"] });
  };
  const saveV = useMutation({
    mutationFn: (x: Vision) => saveVision(x.vision, x.mission, x.values),
    onSuccess: (r) => {
      qc.setQueryData(visionQuery.queryKey, r);
      setVisionDirty(false);
    },
  });
  const save = useMutation({
    mutationFn: async () => {
      if (visionDirty && vision && visionEditable) await saveV.mutateAsync(vision);
      if (dirty && editable) await planApi.save(v.id, content, null);
    },
    onSuccess: () => {
      setDirty(false);
      toast.success("اتحفظت المسودة");
      refresh();
    },
    onError: (e) => toast.error((e as Error).message),
  });
  const approve = useMutation({
    mutationFn: async () => {
      if (visionDirty && vision && visionEditable) await saveV.mutateAsync(vision);
      if (dirty) await planApi.save(v.id, content, null);
      return planApi.approve(v.id, notes.trim() || null);
    },
    onSuccess: () => {
      toast.success("اتعتمدت الخطة — الإنجاز بيتحسب من دلوقتي");
      setDirty(false);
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
    if (!dirty && !visionDirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty, visionDirty]);
  useEffect(() => {
    unsavedPlan.current = dirty || visionDirty;
    return () => {
      unsavedPlan.current = false;
    };
  }, [dirty, visionDirty]);

  const checks = useMemo(() => checklist(content, months, vision), [content, months, vision]);
  const serverProblems = useMemo(
    () => [
      ...new Set([
        ...planProblems(content, months),
        ...extraProblems(content),
        // the server's own answer for what is saved (employees / customers that no longer exist…)
        ...(dirty ? [] : (v.check?.errors ?? [])),
      ]),
    ],
    [content, months, dirty, v.check],
  );
  const histState = hist.isError ? "error" : hist.isLoading ? "loading" : "ready";
  const ins = useMemo(
    () => insights(content, months, trend, hist.data?.by_service, histState),
    [content, months, trend, hist.data?.by_service, histState],
  );
  const ready = readyToApprove(checks) && serverProblems.length === 0;
  const busy = save.isPending || approve.isPending;

  const go = (to: Step) => {
    if (to > 1 && step === 1 && vision && visionEditable && visionDirty) {
      const p = visionProblems(vision);
      if (p.length) {
        toast.error(p.join(" · "));
        return;
      }
      if (visionDirty) saveV.mutate(vision, { onError: (e) => toast.error((e as Error).message) });
    }
    setStep(to);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };
  const selected =
    content.objectives.find((o) => o.metric === sel) ?? content.objectives[0] ?? null;

  const statusChip =
    v.status === "approved" ? (
      <span className="vxp-chip ok">معتمدة</span>
    ) : v.status === "draft" ? (
      <span className="vxp-chip warn">
        <span className="size-2 rounded-full bg-[var(--p-warn)]" /> مسودة
      </span>
    ) : (
      <span className="vxp-chip">{v.status === "superseded" ? "نسخة قديمة" : "اتلغت"}</span>
    );

  return (
    <>
      {step > 1 ? (
        <TopSummary plan={plan} content={content} vision={vision} statusChip={statusChip} />
      ) : null}
      <Stepper step={step} onGo={go} />

      {step === 1 ? (
        <VisionStep
          plan={plan}
          months={months}
          vision={vision}
          loading={visionQ.isLoading}
          error={visionQ.isError ? (visionQ.error as Error).message : null}
          editable={visionEditable}
          onChange={(x) => {
            setVision(x);
            setVisionDirty(true);
          }}
        />
      ) : step === 2 ? (
        <ObjectivesStep
          content={content}
          months={months}
          editable={editable}
          selected={selected}
          onSelect={setSel}
          progress={progress}
          insights={ins}
          onChange={change}
          onAdd={(m) => {
            setContent((c) => ({ objectives: [...c.objectives, emptyObjective(m)] }));
            setSel(m);
            setDirty(true);
          }}
          onRemove={(m) => {
            setContent((c) => ({ objectives: c.objectives.filter((o) => o.metric !== m) }));
            setDirty(true);
          }}
          onWeights={() => {
            const n = content.objectives.length;
            if (!n) return;
            const each = Math.floor(100 / n);
            setContent((c) => ({
              objectives: c.objectives.map((o, i) => ({
                ...o,
                weight: i === n - 1 ? 100 - each * (n - 1) : each,
              })),
            }));
            setDirty(true);
          }}
        />
      ) : step === 3 ? (
        <AllocationStep
          content={content}
          months={months}
          editable={editable}
          selected={selected}
          onSelect={setSel}
          trend={trend}
          histLoading={hist.isLoading}
          insights={ins}
          checks={checks}
          onChange={change}
        />
      ) : (
        <ReviewStep
          plan={plan}
          v={v}
          content={content}
          months={months}
          checks={checks}
          serverProblems={serverProblems}
          ready={ready}
          insights={ins}
          notes={notes}
          onNotes={setNotes}
          editable={editable}
        />
      )}

      {/* footer actions */}
      <div className="vxp-foot">
        {step === 4 && editable ? (
          <>
            <button
              type="button"
              className="vxp-btn pri"
              disabled={!v.can_approve || !ready || busy || (v.version > 1 && !notes.trim())}
              onClick={() => setConfirm(true)}
            >
              <Check className="size-4" aria-hidden />{" "}
              {approve.isPending ? "بيعتمد…" : "اعتماد الخطة"}
            </button>
            <button type="button" className="vxp-btn" onClick={() => go(2)}>
              <Pencil className="size-4" aria-hidden /> إعادة إلى التعديل
            </button>
          </>
        ) : step < 4 ? (
          <button type="button" className="vxp-btn pri" onClick={() => go((step + 1) as Step)}>
            التالي: {STEPS[step]?.label} <ArrowLeft className="size-4" aria-hidden />
          </button>
        ) : null}
        {step > 1 && step < 4 ? (
          <button type="button" className="vxp-btn" onClick={() => go((step - 1) as Step)}>
            <ArrowRight className="size-4" aria-hidden /> السابق: {STEPS[step - 2]?.label}
          </button>
        ) : null}
        {editable || visionEditable ? (
          <button
            type="button"
            className="vxp-btn gold"
            disabled={busy || (!dirty && !visionDirty)}
            onClick={() => save.mutate()}
          >
            <Save className="size-4" aria-hidden />
            {save.isPending ? "بيحفظ…" : dirty || visionDirty ? "حفظ كمسودة" : "محفوظة"}
          </button>
        ) : null}
        {step === 4 && !editable && onRevise ? (
          <button type="button" className="vxp-btn pri" disabled={revising} onClick={onRevise}>
            <Pencil className="size-4" aria-hidden /> عدّل الخطة (نسخة جديدة)
          </button>
        ) : null}
        <span className="ms-auto flex flex-wrap items-center gap-3 text-xs vxp-mu">
          {dirty || visionDirty ? <span className="vxp-warn">فيه تعديلات مش محفوظة</span> : null}
          {step === 4 && editable && !v.can_approve ? <span>الاعتماد للمدير العام بس.</span> : null}
          {step === 4 && editable ? (
            <button
              type="button"
              className="underline-offset-4 hover:underline"
              disabled={discard.isPending}
              onClick={() => {
                const msg =
                  v.version > 1
                    ? "تلغي التعديلات دي؟ النسخة المعتمدة هتفضل زي ما هي."
                    : "تلغي الخطة دي؟ هتختفي من القايمة (بتفضل في السجل)، وتقدر تعمل خطة جديدة.";
                if (window.confirm(msg)) discard.mutate();
              }}
            >
              {v.version > 1 ? "سيب المسودة (المعتمدة تفضل زي ما هي)" : "الغي الخطة دي (مسودة)"}
            </button>
          ) : null}
        </span>
      </div>

      <AlertDialog open={confirm} onOpenChange={setConfirm}>
        <AlertDialogContent dir="rtl">
          <AlertDialogHeader>
            <AlertDialogTitle>تعتمد «{plan.name}»؟</AlertDialogTitle>
            <AlertDialogDescription>
              النسخة <span className="vxp-num">{v.version}</span> هتتقفل ومش هتتعدّل، والإنجاز
              هيتحسب من الأرقام الحقيقية من دلوقتي. أي تعديل بعد كده بيفتح نسخة جديدة والقديمة بتفضل
              ظاهرة.
              {checks.some((c) => !c.ok && !c.blocking)
                ? ` ملاحظات مش مانعة: ${checks
                    .filter((c) => !c.ok && !c.blocking)
                    .map((c) => c.label)
                    .join("، ")}.`
                : ""}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="gap-2">
            <AlertDialogCancel>رجوع</AlertDialogCancel>
            <AlertDialogAction onClick={() => approve.mutate()}>اعتمد الخطة</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

// ── shared pieces ──────────────────────────────────────────────────────────────────────────────────────────
function Stepper({ step, onGo }: { step: Step; onGo: (s: Step) => void }) {
  return (
    <nav className="vxp-card vxp-steps" aria-label="خطوات الخطة">
      {STEPS.map((s) => (
        <button
          key={s.n}
          type="button"
          className={cn("vxp-step", s.n < step && "done", s.n === step && "cur")}
          aria-current={s.n === step ? "step" : undefined}
          onClick={() => onGo(s.n)}
        >
          <span className="d">{s.n < step ? <Check className="size-4" aria-hidden /> : s.n}</span>
          <span className="whitespace-nowrap">{s.label}</span>
          <span className="ln" aria-hidden />
        </button>
      ))}
    </nav>
  );
}

function Stat({
  icon: Icon,
  label,
  value,
}: {
  icon: typeof Target;
  label: string;
  value: ReactNode;
}) {
  return (
    <div className="vxp-stat">
      <span className="ic">
        <Icon className="size-5" aria-hidden />
      </span>
      <span className="min-w-0">
        <span className="l block">{label}</span>
        <span className="v block truncate">{value}</span>
      </span>
    </div>
  );
}

const totalOf = (c: PlanContent, m: PlanMetric) => {
  const o = c.objectives.find((x) => x.metric === m);
  return o ? objectiveTotal(o) : null;
};
const shortMoney = (v: number | null) => (v == null ? "—" : `${compact(v)} EGP`);

function TopSummary({
  plan,
  content,
  vision,
  statusChip,
}: {
  plan: PlanRow;
  content: PlanContent;
  vision: Vision | null;
  statusChip: ReactNode;
}) {
  const bookings = totalOf(content, "bookings");
  return (
    <section className="grid gap-3 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)]">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5">
        <Stat
          icon={CalendarDays}
          label="فترة التخطيط"
          value={
            <span className="text-sm">
              {monthName(plan.from.slice(0, 7))} – {monthName(plan.to.slice(0, 7))}
            </span>
          }
        />
        <Stat
          icon={BarChart3}
          label="هدف المبيعات"
          value={<span className="vxp-num">{shortMoney(totalOf(content, "sales"))}</span>}
        />
        <Stat
          icon={CalendarDays}
          label="هدف الحجوزات"
          value={
            <span className="vxp-num">
              {bookings == null ? "—" : fmtTarget(bookings, "bookings")}
            </span>
          }
        />
        <Stat
          icon={Layers}
          label="هدف الربح"
          value={<span className="vxp-num">{shortMoney(totalOf(content, "profit"))}</span>}
        />
        <div className="vxp-stat">
          <span className="min-w-0">
            <span className="l block">حالة الخطة</span>
            <span className="mt-1 block">{statusChip}</span>
          </span>
        </div>
      </div>
      <div className="vxp-hero flex min-h-[96px] items-center p-5">
        <div className="max-w-[70%]">
          <div className="text-sm font-bold text-[#22D3C5]">رؤيتنا</div>
          <p className="mt-1 line-clamp-2 text-sm leading-7">
            {vision == null
              ? "…"
              : vision.vision.trim()
                ? vision.vision
                : "لسه مافيش رؤية مكتوبة — اكتبها في «رؤية الشركة»."}
          </p>
        </div>
      </div>
    </section>
  );
}

function Ring({
  pct,
  size = 92,
  label,
  empty,
}: {
  pct: number | null;
  size?: number;
  label?: string;
  empty?: string;
}) {
  const r = size / 2 - 8;
  const c = 2 * Math.PI * r;
  const p = pct == null ? 0 : Math.max(0, Math.min(100, pct));
  return (
    <div
      className="relative grid shrink-0 place-items-center"
      style={{ width: size, height: size }}
    >
      <svg width={size} height={size} className="-rotate-90" aria-hidden>
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke="var(--p-line)"
          strokeWidth={8}
        />
        {pct != null ? (
          <circle
            cx={size / 2}
            cy={size / 2}
            r={r}
            fill="none"
            stroke="var(--p-acc)"
            strokeWidth={8}
            strokeLinecap="round"
            strokeDasharray={`${(c * p) / 100} ${c}`}
          />
        ) : null}
      </svg>
      <span className="absolute grid place-items-center text-center leading-tight">
        {label ? <span className="text-[10px] vxp-mu">{label}</span> : null}
        <span className={cn("vxp-num font-extrabold", size > 100 ? "text-2xl" : "text-base")}>
          {pct == null ? (empty ?? "—") : `${Math.round(p * 10) / 10}%`}
        </span>
      </span>
    </div>
  );
}

function Empty({ children }: { children: ReactNode }) {
  return (
    <div className="grid min-h-[140px] place-items-center rounded-xl border border-dashed border-[var(--p-line)] p-4 text-center text-sm vxp-mu">
      {children}
    </div>
  );
}

function ChartTip({
  active,
  payload,
  label,
  metric,
}: {
  active?: boolean;
  payload?: { name?: string; value?: number; color?: string }[];
  label?: string;
  metric: PlanMetric;
}) {
  if (!active || !payload?.length) return null;
  return (
    <div
      className="rounded-lg border border-[var(--p-line)] bg-[var(--p-card)] px-3 py-2 text-xs shadow-lg"
      dir="rtl"
    >
      <div className="mb-1 font-bold">{label}</div>
      {payload.map((p) => (
        <div key={p.name} className="flex items-center gap-2">
          <span className="size-2 rounded-full" style={{ background: p.color }} />
          {p.name}: <span className="vxp-num font-bold">{fmtTarget(p.value ?? null, metric)}</span>
        </div>
      ))}
    </div>
  );
}

/** monthly target bars (+ last year's actual of the same month when it exists) */
function MonthlyChart({
  o,
  months,
  history,
  height = 220,
}: {
  o: Objective;
  months: string[];
  history?: Record<string, number> | null;
  height?: number;
}) {
  const data = months.map((m) => ({
    m: shortMonth(m),
    target: o.months[m] ?? null,
    hist: history ? (history[m.slice(5, 7)] ?? null) : null,
  }));
  const any = data.some((d) => d.target != null);
  if (!any) return <Empty>لسه مافيش مستهدف شهري للهدف ده — اكتب المستهدف وهيظهر هنا.</Empty>;
  const showHist = !!history && data.some((d) => d.hist != null);
  return (
    <div style={{ height }} className="w-full" dir="ltr">
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart data={data} margin={{ top: 8, right: 4, left: 4, bottom: 0 }}>
          <defs>
            <linearGradient id="vxpBar" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#22D3C5" stopOpacity={0.95} />
              <stop offset="100%" stopColor="#22D3C5" stopOpacity={0.35} />
            </linearGradient>
          </defs>
          <CartesianGrid vertical={false} stroke="var(--p-line)" />
          <XAxis
            dataKey="m"
            reversed
            tick={{ fill: "var(--p-tx2)", fontSize: 11 }}
            tickLine={false}
            axisLine={false}
            interval={0}
          />
          <YAxis
            orientation="right"
            tick={{ fill: "var(--p-tx2)", fontSize: 11 }}
            tickLine={false}
            axisLine={false}
            width={44}
            tickFormatter={(x: number) => compact(x)}
          />
          <Tooltip
            content={<ChartTip metric={o.metric} />}
            cursor={{ fill: "rgba(34,211,197,.08)" }}
          />
          <Bar
            dataKey="target"
            name="المستهدف الشهري"
            fill="url(#vxpBar)"
            radius={[6, 6, 0, 0]}
            maxBarSize={34}
          />
          {showHist ? (
            <Line
              dataKey="hist"
              name="فعلي نفس الشهر (آخر 12 شهر)"
              stroke="#F5B942"
              strokeWidth={2}
              dot={{ r: 3 }}
              connectNulls
            />
          ) : null}
        </ComposedChart>
      </ResponsiveContainer>
      <div className="mt-2 flex flex-wrap justify-center gap-4 text-xs vxp-mu" dir="rtl">
        <span className="flex items-center gap-1.5">
          <span className="size-2.5 rounded-sm bg-[#22D3C5]" /> المستهدف الشهري
        </span>
        {showHist ? (
          <span className="flex items-center gap-1.5">
            <span className="h-0.5 w-4 bg-[#F5B942]" /> فعلي نفس الشهر (آخر 12 شهر)
          </span>
        ) : null}
      </div>
    </div>
  );
}

function AreaDonut({ o }: { o: Objective }) {
  const rows = areaRows(o).filter((r) => r.ref && r.value > 0);
  const sum = METRIC[o.metric].kind === "sum";
  if (!rows.length || !sum)
    return (
      <Empty>
        {sum ? "لسه مش موزّع على مجالات العمل." : "النسب مابتتجمعش — كل مجال ليه هدفه."}
      </Empty>
    );
  const total = sumMonths(o.months);
  return (
    <div className="grid items-center gap-4 sm:grid-cols-[180px_minmax(0,1fr)]">
      <div className="relative h-[180px]" dir="ltr">
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie
              data={rows}
              dataKey="value"
              nameKey="label"
              innerRadius={56}
              outerRadius={80}
              paddingAngle={2}
              stroke="none"
            >
              {rows.map((r, i) => (
                <Cell key={r.index} fill={AREA_COLORS[i % AREA_COLORS.length]} />
              ))}
            </Pie>
            <Tooltip
              formatter={(x, n) => [fmtTarget(Number(x), o.metric), String(n)]}
              contentStyle={{
                background: "var(--p-card)",
                border: "1px solid var(--p-line)",
                borderRadius: 8,
                fontSize: 12,
              }}
            />
          </PieChart>
        </ResponsiveContainer>
        <span className="absolute inset-0 grid place-items-center text-center text-xs vxp-mu">
          <span>
            الإجمالي
            <span className="vxp-num block text-sm font-bold text-[var(--p-tx)]">
              {compact(total)}
            </span>
          </span>
        </span>
      </div>
      <ul className="space-y-2 text-sm" aria-label="مجالات العمل">
        {rows.map((r, i) => (
          <li key={r.index} className="flex items-center gap-2">
            <span
              className="size-2.5 shrink-0 rounded-full"
              style={{ background: AREA_COLORS[i % AREA_COLORS.length] }}
            />
            <span className="min-w-0 flex-1 truncate">{r.label}</span>
            <span className="vxp-num vxp-mu">{r.pct}%</span>
            <span className="vxp-num w-28 text-end font-semibold">
              {fmtTarget(r.value, o.metric)}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function InsightCard({ x, compactView }: { x: Insight; compactView?: boolean }) {
  return (
    <div className={cn("vxp-ins", x.kind)}>
      <div className="flex flex-wrap items-center gap-2">
        {x.kind === "warning" ? (
          <AlertTriangle className="size-4 vxp-warn" aria-hidden />
        ) : x.kind === "missing" ? (
          <Info className="size-4" style={{ color: "var(--p-info)" }} aria-hidden />
        ) : (
          <Lightbulb className="size-4 vxp-ok" aria-hidden />
        )}
        <span className="font-bold">{x.title}</span>
        <span className={cn("vxp-chip ms-auto", x.source === "data" ? "info" : "")}>
          {x.source === "data" ? "من أرقامك" : "اقتراح عام"}
        </span>
      </div>
      <p className="mt-2 text-sm leading-7">{x.what}</p>
      {compactView ? null : (
        <>
          <p className="text-xs leading-6 vxp-mu">ليه مهم: {x.why}</p>
          <p className="text-xs font-semibold leading-6">تعمل إيه: {x.action}</p>
        </>
      )}
    </div>
  );
}

function ChecklistCard({ checks }: { checks: ReturnType<typeof checklist> }) {
  return (
    <section className="vxp-card space-y-3">
      <h2 className="vxp-h2">
        <ClipboardList className="size-5" aria-hidden /> حالة التحقق
      </h2>
      <ul className="space-y-2.5">
        {checks.map((c) => (
          <li key={c.key} className="flex items-start gap-2 text-sm">
            {c.ok ? (
              <CheckCircle2 className="mt-0.5 size-4 shrink-0 vxp-ok" aria-hidden />
            ) : c.blocking ? (
              <X className="mt-0.5 size-4 shrink-0 vxp-err" aria-hidden />
            ) : (
              <AlertTriangle className="mt-0.5 size-4 shrink-0 vxp-warn" aria-hidden />
            )}
            <span className="min-w-0">
              {c.label}
              {!c.ok && c.detail ? <span className="block text-xs vxp-mu">{c.detail}</span> : null}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

// ═══ step 1: company vision ═══════════════════════════════════════════════════════════════════════════════
function VisionStep({
  plan,
  months,
  vision,
  loading,
  error,
  editable,
  onChange,
}: {
  plan: PlanRow;
  months: string[];
  vision: Vision | null;
  loading: boolean;
  error: string | null;
  editable: boolean;
  onChange: (v: Vision) => void;
}) {
  const [draft, setDraft] = useState("");
  const [open, setOpen] = useState<"vision" | "mission" | "values" | null>(null);
  if (error) return <section className="vxp-card vxp-err">تعذر تحميل رؤية الشركة: {error}</section>;
  if (loading || !vision) return <section className="vxp-card vxp-mu">بيحمّل رؤية الشركة…</section>;
  const kind =
    months.length === 12 ? "سنوية" : months.length === 3 ? "ربع سنوية" : `${months.length} شهور`;
  const put = (field: "vision" | "mission", text: string) => {
    if (vision[field].trim() && vision[field].trim() !== text) {
      if (!window.confirm("فيه نص مكتوب. تستبدله بالاقتراح؟ (تقدر تعدّله بعدها)")) return;
    }
    onChange({ ...vision, [field]: text });
  };
  return (
    <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_340px]">
      <section className="vxp-card space-y-5 p-0">
        <div className="vxp-hero flex min-h-[150px] items-center rounded-b-none px-6 py-6">
          <div className="max-w-[640px]">
            <h2 className="vxp-h1 text-[24px]">
              <Target className="size-7" aria-hidden /> رؤية الشركة واستراتيجيتها
            </h2>
            <p className="vxp-sub mt-2 leading-7">
              حدد رؤية شركتك، رسالتها، وقيمها، واجعلها الأساس الذي تستند إليه الأهداف الاستراتيجية.
            </p>
          </div>
        </div>
        <div className="space-y-5 px-5 pb-5">
          <div className="grid gap-3 md:grid-cols-2">
            <div className="vxp-el space-y-2 p-4">
              <div className="flex items-center gap-2 text-sm font-bold">
                <CalendarDays className="size-4 vxp-acc" aria-hidden /> فترة التخطيط
              </div>
              <div className="vxp-field flex items-center justify-between">
                <span>
                  {monthName(plan.from.slice(0, 7))} – {monthName(plan.to.slice(0, 7))}
                </span>
                <span className="vxp-num text-xs vxp-mu">{months.length} شهر</span>
              </div>
              <p className="text-xs vxp-mu">فترة الخطة بتتحدد وإنت بتعملها («خطة جديدة»).</p>
            </div>
            <div className="vxp-el space-y-2 p-4">
              <div className="flex items-center gap-2 text-sm font-bold">
                <Layers className="size-4 vxp-acc" aria-hidden /> نوع الخطة
              </div>
              <div className="flex gap-2">
                {["سنوية", "ربع سنوية"].map((k) => (
                  <span
                    key={k}
                    className={cn("vxp-btn sm flex-1", kind === k && "pri")}
                    aria-current={kind === k}
                  >
                    {k}
                  </span>
                ))}
              </div>
              {kind !== "سنوية" && kind !== "ربع سنوية" ? (
                <p className="text-xs vxp-mu">فترة مخصصة: {kind}.</p>
              ) : null}
            </div>
          </div>

          <p className="vxp-chip info w-fit">
            <Info className="size-3.5" aria-hidden /> الرؤية والرسالة والقيم واحدة للشركة كلها — مش
            لكل خطة.
          </p>

          <Field
            icon={Eye}
            title="رؤية الشركة"
            count={`${vision.vision.length} / ${VISION_MAX}`}
            over={vision.vision.length > VISION_MAX}
          >
            <textarea
              className="vxp-field"
              rows={2}
              maxLength={VISION_MAX + 50}
              disabled={!editable}
              placeholder="أين تريد الشركة أن تصل خلال السنوات القادمة؟"
              value={vision.vision}
              onChange={(e) => onChange({ ...vision, vision: e.target.value })}
            />
          </Field>
          <Field
            icon={Flag}
            title="رسالة الشركة"
            count={`${vision.mission.length} / ${MISSION_MAX}`}
            over={vision.mission.length > MISSION_MAX}
          >
            <textarea
              className="vxp-field"
              rows={3}
              maxLength={MISSION_MAX + 50}
              disabled={!editable}
              placeholder="ما الذي تقدمه الشركة؟ ولمن؟ وما القيمة التي تضيفها؟"
              value={vision.mission}
              onChange={(e) => onChange({ ...vision, mission: e.target.value })}
            />
          </Field>
          <Field icon={Diamond} title="قيم الشركة">
            <div className="flex flex-wrap items-center gap-2">
              {vision.values.map((x) => (
                <span key={x} className="vxp-chip text-sm text-[var(--p-tx)]">
                  {x}
                  {editable ? (
                    <button
                      type="button"
                      aria-label={`شيل ${x}`}
                      onClick={() =>
                        onChange({ ...vision, values: vision.values.filter((y) => y !== x) })
                      }
                    >
                      <X className="size-3.5" aria-hidden />
                    </button>
                  ) : null}
                </span>
              ))}
              {editable ? (
                <form
                  className="flex items-center gap-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    onChange({ ...vision, values: addValue(vision.values, draft) });
                    setDraft("");
                  }}
                >
                  <input
                    className="vxp-field h-9 w-40 py-1"
                    placeholder="قيمة جديدة…"
                    value={draft}
                    maxLength={40}
                    onChange={(e) => setDraft(e.target.value)}
                  />
                  <button type="submit" className="vxp-btn sm on" disabled={!draft.trim()}>
                    <Plus className="size-4" aria-hidden /> إضافة قيمة
                  </button>
                </form>
              ) : null}
              {!vision.values.length && !editable ? (
                <span className="text-sm vxp-mu">مفيش قيم مكتوبة.</span>
              ) : null}
            </div>
          </Field>
        </div>
      </section>

      <aside className="space-y-5">
        <section className="vxp-card space-y-3">
          <h2 className="vxp-h2">
            <Sparkles className="size-5" aria-hidden /> مساعدة ذكية
          </h2>
          <p className="vxp-sub">
            اقتراحات عامة جاهزة — مش مبنية على بياناتك. أي اقتراح بيتعدّل بعد ما تختاره.
          </p>
          <Assist
            icon={Target}
            title="اقتراح رؤية مناسبة"
            open={open === "vision"}
            onToggle={() => setOpen(open === "vision" ? null : "vision")}
          >
            {VISION_SUGGESTIONS.map((s) => (
              <Suggestion key={s} text={s} disabled={!editable} onUse={() => put("vision", s)} />
            ))}
          </Assist>
          <Assist
            icon={ClipboardList}
            title="أمثلة على رسائل استراتيجية"
            open={open === "mission"}
            onToggle={() => setOpen(open === "mission" ? null : "mission")}
          >
            {MISSION_SUGGESTIONS.map((s) => (
              <Suggestion key={s} text={s} disabled={!editable} onUse={() => put("mission", s)} />
            ))}
          </Assist>
          <Assist
            icon={Diamond}
            title="أهم القيم في قطاع السياحة"
            open={open === "values"}
            onToggle={() => setOpen(open === "values" ? null : "values")}
          >
            <div className="flex flex-wrap gap-2">
              {VALUE_SUGGESTIONS.map((s) => {
                const has = vision.values.includes(s);
                return (
                  <button
                    key={s}
                    type="button"
                    className={cn("vxp-chip", has && "ok")}
                    disabled={!editable || has}
                    onClick={() => onChange({ ...vision, values: addValue(vision.values, s) })}
                  >
                    {has ? (
                      <Check className="size-3" aria-hidden />
                    ) : (
                      <Plus className="size-3" aria-hidden />
                    )}{" "}
                    {s}
                  </button>
                );
              })}
            </div>
          </Assist>
        </section>
        <section className="vxp-card space-y-3">
          <h2 className="vxp-h2">
            <Lightbulb className="size-5" style={{ color: "var(--p-warn)" }} aria-hidden /> لماذا
            نبدأ بالرؤية؟
          </h2>
          <ul className="space-y-2.5 text-sm">
            {[
              "توجّه الأهداف والقرارات لباقي فترة الخطة.",
              "توحّد جهود الفرق حول هدف واضح.",
              "تساعد في قياس نجاح الخطة لاحقًا.",
            ].map((t) => (
              <li key={t} className="flex items-start gap-2">
                <Check className="mt-0.5 size-4 shrink-0 vxp-ok" aria-hidden /> {t}
              </li>
            ))}
          </ul>
        </section>
      </aside>
    </div>
  );
}

function Field({
  icon: Icon,
  title,
  count,
  over,
  children,
}: {
  icon: typeof Target;
  title: string;
  count?: string;
  over?: boolean;
  children: ReactNode;
}) {
  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2 font-bold">
        <Icon className="size-4 vxp-acc" aria-hidden /> {title}
        {count ? (
          <span className={cn("vxp-num ms-auto text-xs vxp-mu", over && "vxp-err")}>{count}</span>
        ) : null}
      </div>
      {children}
    </div>
  );
}

function Assist({
  icon: Icon,
  title,
  open,
  onToggle,
  children,
}: {
  icon: typeof Target;
  title: string;
  open: boolean;
  onToggle: () => void;
  children: ReactNode;
}) {
  return (
    <div className="vxp-el">
      <button
        type="button"
        className="flex w-full items-center gap-3 p-3.5 text-start text-sm font-bold"
        aria-expanded={open}
        onClick={onToggle}
      >
        <Icon className="size-5 vxp-acc" aria-hidden />
        <span className="flex-1">{title}</span>
        <ChevronDown
          className={cn("size-4 transition-transform", open && "rotate-180")}
          aria-hidden
        />
      </button>
      {open ? <div className="space-y-2 px-3.5 pb-3.5">{children}</div> : null}
    </div>
  );
}

function Suggestion({
  text,
  disabled,
  onUse,
}: {
  text: string;
  disabled: boolean;
  onUse: () => void;
}) {
  return (
    <div className="rounded-lg border border-[var(--p-line)] p-2.5 text-sm leading-7">
      {text}
      <button type="button" className="vxp-btn sm on mt-1 h-8" disabled={disabled} onClick={onUse}>
        استخدمه
      </button>
    </div>
  );
}

// ═══ step 2: objectives ═══════════════════════════════════════════════════════════════════════════════════
function ObjectivesStep({
  content,
  months,
  editable,
  selected,
  onSelect,
  progress,
  insights: ins,
  onChange,
  onAdd,
  onRemove,
  onWeights,
}: {
  content: PlanContent;
  months: string[];
  editable: boolean;
  selected: Objective | null;
  onSelect: (m: PlanMetric) => void;
  progress: PlanProgress | null | undefined;
  insights: Insight[];
  onChange: (o: Objective) => void;
  onAdd: (m: PlanMetric) => void;
  onRemove: (m: PlanMetric) => void;
  onWeights: () => void;
}) {
  const used = new Set(content.objectives.map((o) => o.metric));
  const free = METRIC_ORDER.filter((m) => !used.has(m));
  const weights = content.objectives.reduce((a, o) => a + (o.weight || 0), 0);
  return (
    <div className="grid gap-5 xl:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)]">
      <section className="vxp-card space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="vxp-h2">
              <Target className="size-5" aria-hidden /> الأهداف الرئيسية للشركة
            </h2>
            <p className="vxp-sub mt-1">
              حدد الأهداف الرئيسية للشركة، ثم حوّل رؤيتك إلى نتائج قابلة للقياس.
            </p>
          </div>
          {editable && free.length ? (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button type="button" className="vxp-btn sm on">
                  <Plus className="size-4" aria-hidden /> إضافة هدف
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                {free.map((m) => {
                  const Icon = METRIC_ICON[m];
                  return (
                    <DropdownMenuItem key={m} onSelect={() => onAdd(m)}>
                      <Icon className="size-4" aria-hidden /> {METRIC[m].label}
                    </DropdownMenuItem>
                  );
                })}
              </DropdownMenuContent>
            </DropdownMenu>
          ) : null}
        </div>
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className={cn("vxp-chip", Math.abs(weights - 100) < 0.01 ? "ok" : "warn")}>
            مجموع الأوزان <b className="vxp-num">{weights}%</b>
          </span>
          {editable && content.objectives.length > 1 ? (
            <button type="button" className="vxp-btn sm" onClick={onWeights}>
              أوزان متساوية
            </button>
          ) : null}
          <span className="text-xs vxp-mu">الأوزان بتقرر نصيب كل هدف من الإنجاز العام.</span>
        </div>
        {content.objectives.length === 0 ? (
          <Empty>{editable ? "ضيف أول هدف من «إضافة هدف»." : "النسخة دي فاضية."}</Empty>
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            {content.objectives.map((o) => (
              <ObjectiveCard
                key={o.metric}
                o={o}
                months={months}
                editable={editable}
                selected={selected?.metric === o.metric}
                actual={progress?.objectives.find((x) => x.metric === o.metric)}
                onSelect={() => onSelect(o.metric)}
                onChange={onChange}
                onRemove={() => onRemove(o.metric)}
              />
            ))}
          </div>
        )}
      </section>

      <aside className="space-y-5">
        <section className="vxp-card space-y-4">
          <div>
            <h2 className="vxp-h2">
              <Eye className="size-5" aria-hidden /> معاينة الخطة
            </h2>
            <p className="vxp-sub mt-1">نظرة سريعة على أهدافك وتوزيعها — بتتغيّر مع كل تعديل.</p>
          </div>
          {selected ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-bold">توزيع هدف {objName(selected)} على الفترة</span>
                <select
                  className="vxp-field h-9 w-auto py-1"
                  value={selected.metric}
                  aria-label="اختار الهدف"
                  onChange={(e) => onSelect(e.target.value as PlanMetric)}
                >
                  {content.objectives.map((o) => (
                    <option key={o.metric} value={o.metric}>
                      {objName(o)}
                    </option>
                  ))}
                </select>
              </div>
              <MonthlyChart o={selected} months={months} height={200} />
              <AllocationSummary o={selected} months={months} />
            </>
          ) : (
            <Empty>اختار هدف عشان تشوف معاينته.</Empty>
          )}
        </section>
        <section className="vxp-card space-y-3">
          <h2 className="vxp-h2">
            <Lightbulb className="size-5" style={{ color: "var(--p-warn)" }} aria-hidden /> توصيات
            ذكية
          </h2>
          <div className="grid gap-3">
            {ins.slice(0, 3).map((x) => (
              <InsightCard key={x.title} x={x} compactView />
            ))}
          </div>
        </section>
      </aside>
    </div>
  );
}

function AllocationSummary({ o, months }: { o: Objective; months: string[] }) {
  if (!supportsAreas(o.metric) || METRIC[o.metric].kind !== "sum") {
    const f = monthsFilled(o, months);
    return (
      <div className="vxp-el flex items-center gap-4 p-4">
        <Ring pct={months.length ? (100 * f) / months.length : 0} label="الشهور" />
        <div className="text-sm">
          <div>
            الشهور المكتوبة{" "}
            <b className="vxp-num">
              {f}/{months.length}
            </b>
          </div>
          <p className="mt-1 text-xs vxp-mu">
            {supportsAreas(o.metric)
              ? "نسبة — كل مجال عمل ليه هدفه، مش بيتجمع."
              : "الهدف ده مابيتوزّعش على مجالات العمل (تقدر توزّعه على تاني في «التوزيع»)."}
          </p>
        </div>
      </div>
    );
  }
  const s = areaState(o, months);
  return (
    <div className="vxp-el flex flex-wrap items-center gap-5 p-4">
      <Ring pct={s.total > 0 ? s.pct : null} size={112} label="تقدم التوزيع" empty="—" />
      <dl className="grid flex-1 gap-2 text-sm">
        <Legend
          color="var(--p-acc)"
          label="الموزّع على مجالات العمل"
          value={fmtTarget(s.allocated, o.metric)}
        />
        <Legend color="var(--p-warn)" label="المتبقي" value={fmtTarget(s.remaining, o.metric)} />
        <Legend
          color="var(--p-mu)"
          label="إجمالي الهدف"
          value={fmtTarget(s.total || null, o.metric)}
        />
      </dl>
    </div>
  );
}
function Legend({ color, label, value }: { color: string; label: string; value: string }) {
  return (
    <div className="flex items-center gap-2">
      <span className="size-2.5 rounded-sm" style={{ background: color }} />
      <dt className="flex-1 vxp-mu">{label}</dt>
      <dd className="vxp-num font-bold">{value}</dd>
    </div>
  );
}

function ObjectiveCard({
  o,
  months,
  editable,
  selected,
  actual,
  onSelect,
  onChange,
  onRemove,
}: {
  o: Objective;
  months: string[];
  editable: boolean;
  selected: boolean;
  actual: PlanProgress["objectives"][number] | undefined;
  onSelect: () => void;
  onChange: (o: Objective) => void;
  onRemove: () => void;
}) {
  const meta = METRIC[o.metric];
  const Icon = METRIC_ICON[o.metric];
  const total = objectiveTotal(o);
  const [edit, setEdit] = useState(false);
  const [raw, setRaw] = useState("");
  const [rename, setRename] = useState(false);
  const f = monthsFilled(o, months);
  const area = areaState(o, months);
  const allocPct =
    supportsAreas(o.metric) && meta.kind === "sum"
      ? area.total > 0
        ? area.pct
        : null
      : months.length
        ? (100 * f) / months.length
        : null;
  const commit = () => {
    const n = readNum(raw);
    if (n == null || Number.isNaN(n) || n < 0) {
      toast.error("اكتب رقم صح");
      return;
    }
    onChange(setObjectiveTotal(o, n, months));
    setEdit(false);
  };
  return (
    <article
      className={cn("vxp-obj", selected && "sel")}
      onClick={onSelect}
      onKeyDown={(e) => {
        if (e.key === "Enter" && e.target === e.currentTarget) onSelect();
      }}
      tabIndex={0}
      aria-label={objName(o)}
    >
      <div className="flex items-start gap-3">
        <Icon className="mt-0.5 size-6 shrink-0 vxp-acc" aria-hidden />
        <div className="min-w-0 flex-1">
          {rename && editable ? (
            <input
              autoFocus
              className="vxp-field h-9 py-1"
              placeholder={meta.label}
              value={o.title ?? ""}
              onClick={(e) => e.stopPropagation()}
              onChange={(e) => onChange({ ...o, title: e.target.value })}
              onBlur={() => setRename(false)}
              onKeyDown={(e) => e.key === "Enter" && setRename(false)}
            />
          ) : (
            <h3 className="truncate text-lg font-extrabold">{objName(o)}</h3>
          )}
          <p className="line-clamp-2 text-xs leading-5 vxp-mu" title={meta.hint}>
            {o.title ? `${meta.label} · ` : ""}
            {meta.hint}
          </p>
        </div>
        {editable ? (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                className="rounded p-1 vxp-mu hover:text-[var(--p-tx)]"
                aria-label="خيارات الهدف"
                onClick={(e) => e.stopPropagation()}
              >
                <EllipsisVertical className="size-4" aria-hidden />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start">
              <DropdownMenuItem onSelect={() => setRename(true)}>
                <Pencil className="size-4" aria-hidden /> اسم مختصر للهدف
              </DropdownMenuItem>
              <DropdownMenuItem
                className="text-destructive"
                onSelect={() => {
                  if (window.confirm(`تشيل هدف «${objName(o)}» وتوزيعه؟`)) onRemove();
                }}
              >
                <Trash2 className="size-4" aria-hidden /> شيل الهدف
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        ) : null}
      </div>

      <div className="mt-4 flex items-end justify-between gap-3">
        <div className="min-w-0">
          <div className="text-xs vxp-mu">
            {meta.kind === "sum"
              ? "مستهدف الفترة"
              : meta.kind === "ratio"
                ? "متوسط المستهدف"
                : "أقصى رصيد (متوسط)"}
          </div>
          {edit ? (
            <div className="mt-1 flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
              <input
                autoFocus
                className="vxp-field vxp-num h-10 w-36 py-1"
                inputMode="decimal"
                value={raw}
                onChange={(e) => setRaw(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") commit();
                  if (e.key === "Escape") setEdit(false);
                }}
              />
              <button
                type="button"
                className="vxp-btn sm pri h-10"
                onClick={commit}
                aria-label="تأكيد"
              >
                <Check className="size-4" aria-hidden />
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-2">
              <span className="vxp-num big">
                {total == null ? "—" : fmtTarget(total, o.metric).replace(/\s*EGP$/, "")}
              </span>
              {editable ? (
                <button
                  type="button"
                  className="rounded-md border border-[var(--p-line)] p-1.5 vxp-mu hover:text-[var(--p-acc)]"
                  aria-label={`عدّل مستهدف ${objName(o)}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    setRaw(total == null ? "" : String(total));
                    setEdit(true);
                  }}
                >
                  <Pencil className="size-3.5" aria-hidden />
                </button>
              ) : null}
            </div>
          )}
          <div className="text-xs vxp-mu">
            {UNIT_WORD[meta.unit] || (o.metric === "bookings" ? "حجز" : "عميل")}
          </div>
        </div>
        <Ring pct={allocPct} label="التوزيع" />
      </div>

      <div className="mt-3 grid grid-cols-2 gap-2 text-xs" onClick={(e) => e.stopPropagation()}>
        <label className="flex items-center gap-2">
          <span className="vxp-mu">الوزن</span>
          <NumCell
            value={o.weight}
            disabled={!editable}
            className="h-8 w-16"
            onChange={(n) => onChange({ ...o, weight: n ?? 0 })}
          />
          <span className="vxp-mu">%</span>
        </label>
        <div className="text-end">
          <span className="vxp-mu">الأداء الفعلي: </span>
          {actual?.state === "measured" && actual.pct != null ? (
            <b className="vxp-num">{actual.pct}%</b>
          ) : (
            <span className="vxp-mu">لا توجد بيانات فعلية بعد</span>
          )}
        </div>
      </div>
    </article>
  );
}

// ═══ step 3: allocation ═══════════════════════════════════════════════════════════════════════════════════
type DistMode = "equal" | "history" | "season" | "manual";

function AllocationStep({
  content,
  months,
  editable,
  selected,
  onSelect,
  trend,
  histLoading,
  insights: ins,
  checks,
  onChange,
}: {
  content: PlanContent;
  months: string[];
  editable: boolean;
  selected: Objective | null;
  onSelect: (m: PlanMetric) => void;
  trend: Parameters<typeof historyByMonth>[0];
  histLoading: boolean;
  insights: Insight[];
  checks: ReturnType<typeof checklist>;
  onChange: (o: Objective) => void;
}) {
  return (
    <>
      <section className="vxp-card space-y-3">
        <div>
          <h2 className="vxp-h2">
            <Layers className="size-5" aria-hidden /> توزيع الأهداف
          </h2>
          <p className="vxp-sub mt-1">
            وزّع أهداف الشركة على مجالات العمل والفترات الزمنية، وراجع تأثير كل قرار على الخطة
            بالكامل.
          </p>
        </div>
        {content.objectives.length ? (
          <div className="overflow-x-auto">
            <table className="vxp-tbl">
              <thead>
                <tr>
                  <th>الهدف</th>
                  <th>مستهدف الفترة</th>
                  <th>الموزّع على مجالات العمل</th>
                  <th className="w-[22%]">اكتمال التوزيع</th>
                  <th>الحالة</th>
                </tr>
              </thead>
              <tbody>
                {content.objectives.map((o) => {
                  const s = areaState(o, months);
                  const f = monthsFilled(o, months);
                  const areas = supportsAreas(o.metric) && METRIC[o.metric].kind === "sum";
                  const pct = areas
                    ? s.total > 0
                      ? s.pct
                      : 0
                    : months.length
                      ? (100 * f) / months.length
                      : 0;
                  const balanced = f === months.length;
                  const problems = planProblems({ objectives: [o] }, months).filter(
                    (p) => !p.startsWith("مجموع الأوزان"),
                  );
                  const Icon = METRIC_ICON[o.metric];
                  return (
                    <tr
                      key={o.metric}
                      className={cn("click", selected?.metric === o.metric && "sel")}
                      onClick={() => onSelect(o.metric)}
                    >
                      <td>
                        <span className="flex items-center gap-2 font-bold">
                          <Icon className="size-4 vxp-acc" aria-hidden /> {objName(o)}
                        </span>
                      </td>
                      <td className="vxp-num">{fmtTarget(objectiveTotal(o), o.metric)}</td>
                      <td className="vxp-num">
                        {areas ? (
                          fmtTarget(s.rows ? s.allocated : null, o.metric)
                        ) : (
                          <span className="vxp-mu">—</span>
                        )}
                      </td>
                      <td>
                        <div className="flex items-center gap-2">
                          <div className="vxp-bar flex-1">
                            <i style={{ width: `${Math.min(100, pct)}%` }} />
                          </div>
                          <span className="vxp-num w-12 text-xs">{Math.round(pct)}%</span>
                        </div>
                      </td>
                      <td>
                        {problems.length ? (
                          <span className="vxp-chip err" title={problems.join("\n")}>
                            محتاج مراجعة
                          </span>
                        ) : balanced && (!areas || s.complete) ? (
                          <span className="vxp-chip ok">مكتمل</span>
                        ) : (
                          <span className="vxp-chip warn">
                            {areas && !s.rows ? "مش موزّع" : "ناقص"}
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty>مفيش أهداف لسه — ارجع لـ «الأهداف الرئيسية».</Empty>
        )}
      </section>

      {selected ? (
        <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_360px]">
          <div className="min-w-0 space-y-5">
            <MonthlyDistribution
              key={`m:${selected.metric}`}
              o={selected}
              months={months}
              editable={editable}
              trend={trend}
              histLoading={histLoading}
              onChange={onChange}
            />
            <BusinessAreas
              key={`a:${selected.metric}`}
              o={selected}
              months={months}
              editable={editable}
              onChange={onChange}
            />
            <AdvancedSplits o={selected} months={months} editable={editable} onChange={onChange} />
          </div>
          <aside className="space-y-5">
            <section className="vxp-card space-y-3">
              <h2 className="vxp-h2">
                <Sparkles className="size-5" aria-hidden /> رؤى وتوصيات النظام
              </h2>
              <p className="vxp-sub">
                «من أرقامك» = محسوبة من بيانات الشركة. «اقتراح عام» = خبرة عامة مش من بياناتك.
              </p>
              {(["strategy", "warning", "missing"] as const).map((k) => {
                const xs = ins.filter((x) => x.kind === k);
                if (!xs.length) return null;
                return (
                  <div key={k} className="space-y-2">
                    <div className="text-sm font-bold">
                      {k === "strategy"
                        ? "توصيات استراتيجية"
                        : k === "warning"
                          ? "تنبيهات مهمة"
                          : "بيانات مطلوبة"}
                    </div>
                    {xs.map((x) => (
                      <InsightCard key={x.title} x={x} />
                    ))}
                  </div>
                );
              })}
            </section>
            <ChecklistCard checks={checks} />
          </aside>
        </div>
      ) : null}
    </>
  );
}

function MonthlyDistribution({
  o,
  months,
  editable,
  trend,
  histLoading,
  onChange,
}: {
  o: Objective;
  months: string[];
  editable: boolean;
  trend: Parameters<typeof historyByMonth>[0];
  histLoading: boolean;
  onChange: (o: Objective) => void;
}) {
  const [mode, setMode] = useState<DistMode>("manual");
  const sum = METRIC[o.metric].kind === "sum";
  const total = objectiveTotal(o);
  const reliable = historyReliable(trend, o.metric);
  const history = historyByMonth(trend, o.metric);
  const apply = (m: DistMode) => {
    setMode(m);
    if (m === "manual" || total == null) {
      if (m !== "manual" && total == null)
        toast.error("اكتب مستهدف الفترة الأول في «الأهداف الرئيسية»");
      return;
    }
    const w =
      m === "history"
        ? historyWeights(trend, o.metric, months)
        : m === "season"
          ? seasonWeights(months)
          : null;
    onChange(withCompanyMonths(o, distribute(total, months, o.metric, w)));
  };
  const modes: { k: DistMode; label: string; hint: string; disabled?: boolean }[] = sum
    ? [
        { k: "equal", label: "بالتساوي", hint: "نفس الرقم كل شهر" },
        {
          k: "history",
          label: "حسب أداء آخر 12 شهر",
          hint: reliable
            ? "من أرقامك الفعلية (شهر من غير تاريخ = المتوسط)"
            : histLoading
              ? "بيحمّل…"
              : "مفيش بيانات فعلية كفاية",
          disabled: !reliable,
        },
        { k: "season", label: "موسمي (إرشادي)", hint: "شكل عام لموسم السياحة — مش من أرقامك" },
        { k: "manual", label: "يدوي", hint: "اكتب كل شهر بنفسك" },
      ]
    : [
        { k: "equal", label: "نفس الرقم كل شهر", hint: "المتوسط على كل الشهور" },
        { k: "manual", label: "يدوي", hint: "اكتب كل شهر بنفسك" },
      ];
  return (
    <section className="vxp-card space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="vxp-h2">
            <BarChart3 className="size-5" aria-hidden /> التوزيع الشهري لهدف {objName(o)}
          </h2>
          <p className="vxp-sub mt-1">
            مستهدف الفترة <b className="vxp-num">{fmtTarget(total, o.metric)}</b> — الطرق التلقائية
            بتحافظ على الإجمالي وتوزيعات الهدف بتمشي معاه.
          </p>
        </div>
      </div>
      {editable ? (
        <div
          className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4"
          role="radiogroup"
          aria-label="طريقة التوزيع"
        >
          {modes.map((x) => (
            <button
              key={x.k}
              type="button"
              role="radio"
              aria-checked={mode === x.k}
              disabled={x.disabled}
              className={cn(
                "vxp-el p-3 text-start transition-colors disabled:opacity-50",
                mode === x.k && "border-[var(--p-acc)]",
              )}
              onClick={() => apply(x.k)}
            >
              <span className="block text-sm font-bold">{x.label}</span>
              <span className="block text-xs vxp-mu">{x.hint}</span>
            </button>
          ))}
        </div>
      ) : null}
      {mode === "season" ? (
        <p className="vxp-chip warn w-fit">
          توزيع إرشادي عام — مش مبني على أداء شركتك. راجعه وعدّل يدوي.
        </p>
      ) : null}
      <MonthlyChart o={o} months={months} history={Object.keys(history).length ? history : null} />
      <details open={mode === "manual"} className="group">
        <summary className="cursor-pointer text-sm font-bold vxp-acc">
          الشهور بالتفصيل ({monthsFilled(o, months)}/{months.length} مكتوب)
        </summary>
        <div className="vxp-mgrid mt-3">
          {months.map((m) => (
            <label key={m} className="vxp-el grid gap-1 p-2 text-xs">
              <span className="font-semibold vxp-mu">{monthName(m)}</span>
              <NumCell
                value={o.months[m]}
                disabled={!editable}
                className="w-full"
                onChange={(n) => {
                  setMode("manual");
                  onChange(withCompanyMonth(o, m, n));
                }}
              />
            </label>
          ))}
        </div>
      </details>
    </section>
  );
}

function BusinessAreas({
  o,
  months,
  editable,
  onChange,
}: {
  o: Objective;
  months: string[];
  editable: boolean;
  onChange: (o: Objective) => void;
}) {
  const sum = METRIC[o.metric].kind === "sum";
  const rows = areaRows(o);
  const s = areaState(o, months);
  const total = sumMonths(o.months);
  const [pctRaw, setPctRaw] = useState<Record<number, string>>({});
  if (!supportsAreas(o.metric))
    return (
      <section className="vxp-card space-y-2">
        <h2 className="vxp-h2">
          <Layers className="size-5" aria-hidden /> التوزيع على مجالات العمل
        </h2>
        <p className="text-sm vxp-mu">
          «{METRIC[o.metric].label}» مابيتقاسش على مستوى مجال العمل في النظام — تقدر توزّعه على{" "}
          {METRIC[o.metric].dims.map((d) => DIM_WORD[d]).join(" / ")} من «توزيعات تانية» تحت.
        </p>
      </section>
    );
  const taken = new Set(rows.map((r) => r.ref));
  const setPct = (index: number, pct: number) =>
    onChange(setAreaShares(o, { ...sharesOf(o), [index]: pct }));
  const pctSum = Math.round(rows.reduce((a, r) => a + r.pct, 0) * 100) / 100;
  return (
    <section className="vxp-card space-y-4">
      <div>
        <h2 className="vxp-h2">
          <Layers className="size-5" aria-hidden /> توزيع هدف {objName(o)} على مجالات العمل
        </h2>
        <p className="vxp-sub mt-1">
          مجالات العمل = أنواع الخدمات في النظام.{" "}
          {sum
            ? "النسب لازم مجموعها 100% وكل شهر بيتوزّع بنفس النسبة."
            : "نسبة — كل مجال ليه هدفه ومش لازم تتجمع."}
        </p>
      </div>
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,0.8fr)]">
        <div className="min-w-0 space-y-3">
          <div className="overflow-x-auto">
            <table className="vxp-tbl">
              <thead>
                <tr>
                  <th>مجال العمل</th>
                  {sum ? <th className="w-24">النسبة</th> : null}
                  <th>{sum ? "القيمة" : "الهدف %"}</th>
                  {editable ? <th className="w-10" /> : null}
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.index}>
                    <td>
                      {editable ? (
                        <select
                          className="vxp-field h-9 py-1"
                          value={r.ref}
                          aria-label="مجال العمل"
                          onChange={(e) =>
                            onChange({
                              ...o,
                              allocations: o.allocations.map((a, i) =>
                                i === r.index
                                  ? { ...a, ref: e.target.value, label: areaLabel(e.target.value) }
                                  : a,
                              ),
                            })
                          }
                        >
                          <option value="">اختار…</option>
                          {AREA_REFS.filter((x) => x === r.ref || !taken.has(x)).map((x) => (
                            <option key={x} value={x}>
                              {areaLabel(x)}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <span className="font-semibold">{r.label}</span>
                      )}
                    </td>
                    {sum ? (
                      <td>
                        <input
                          className="vxp-field vxp-num h-9 w-20 px-2 py-1"
                          inputMode="decimal"
                          disabled={!editable || total <= 0}
                          aria-label={`نسبة ${r.label}`}
                          value={pctRaw[r.index] ?? String(r.pct)}
                          onChange={(e) => setPctRaw((p) => ({ ...p, [r.index]: e.target.value }))}
                          onBlur={() => {
                            const raw = pctRaw[r.index];
                            setPctRaw((p) => {
                              const n = { ...p };
                              delete n[r.index];
                              return n;
                            });
                            if (raw == null) return;
                            const n = readNum(raw);
                            if (n == null || Number.isNaN(n) || n < 0 || n > 100) {
                              toast.error("النسبة بين 0 و100");
                              return;
                            }
                            setPct(r.index, n);
                          }}
                        />
                      </td>
                    ) : null}
                    <td>
                      {sum ? (
                        <span className="vxp-num font-semibold">
                          {fmtTarget(r.value, o.metric)}
                        </span>
                      ) : (
                        <NumCell
                          value={
                            Object.keys(o.allocations[r.index]?.months ?? {}).length
                              ? r.value
                              : undefined
                          }
                          disabled={!editable}
                          className="h-9 w-24"
                          onChange={(n) => onChange(setAreaFlat(o, r.index, n))}
                        />
                      )}
                    </td>
                    {editable ? (
                      <td>
                        <button
                          type="button"
                          className="rounded p-1 vxp-mu hover:text-[var(--p-err)]"
                          aria-label={`شيل ${r.label}`}
                          onClick={() => onChange(removeAllocation(o, r.index))}
                        >
                          <Trash2 className="size-4" aria-hidden />
                        </button>
                      </td>
                    ) : null}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {sum && rows.length ? (
            <div className="vxp-total flex flex-wrap items-center gap-3 px-4 py-2.5 text-sm font-bold">
              <span className="flex-1">الإجمالي</span>
              <span className={cn("vxp-chip", Math.abs(pctSum - 100) < 0.01 ? "ok" : "warn")}>
                <span className="vxp-num">{pctSum}%</span>
              </span>
              <span className="vxp-num">{fmtTarget(s.allocated, o.metric)}</span>
            </div>
          ) : null}
          {sum && rows.length && Math.abs(s.remaining) >= 0.01 ? (
            <p className={cn("text-sm", s.remaining > 0 ? "vxp-warn" : "vxp-err")}>
              {s.remaining > 0
                ? `فاضل ${fmtTarget(s.remaining, o.metric)} من الهدف مش متوزّع — النسب لازم توصل 100%.`
                : `الموزّع أكتر من الهدف بـ ${fmtTarget(-s.remaining, o.metric)}.`}
            </p>
          ) : null}
          {editable ? (
            <div className="flex flex-wrap gap-2">
              {AREA_REFS.some((x) => !taken.has(x)) ? (
                <select
                  className="vxp-field h-9 w-auto py-1"
                  value=""
                  aria-label="ضيف مجال عمل"
                  onChange={(e) => e.target.value && onChange(addArea(o, e.target.value))}
                >
                  <option value="">+ ضيف مجال عمل…</option>
                  {AREA_REFS.filter((x) => !taken.has(x)).map((x) => (
                    <option key={x} value={x}>
                      {areaLabel(x)}
                    </option>
                  ))}
                </select>
              ) : null}
              {sum && rows.length > 1 ? (
                <button
                  type="button"
                  className="vxp-btn sm"
                  disabled={total <= 0}
                  onClick={() => {
                    const each = Math.floor(10000 / rows.length) / 100;
                    onChange(
                      setAreaShares(
                        o,
                        Object.fromEntries(
                          rows.map((r, i) => [
                            r.index,
                            i === rows.length - 1
                              ? Math.round((100 - each * (rows.length - 1)) * 100) / 100
                              : each,
                          ]),
                        ),
                      ),
                    );
                  }}
                >
                  نسب متساوية
                </button>
              ) : null}
            </div>
          ) : null}
          {sum && total <= 0 ? (
            <p className="text-xs vxp-mu">اكتب مستهدف الهدف الأول عشان توزّعه بالنسب.</p>
          ) : null}
        </div>
        <AreaDonut o={o} />
      </div>
    </section>
  );
}

const DIM_WORD: Record<string, string> = {
  employee: "الموظفين",
  segment: "أنواع العملاء",
  customer: "العملاء",
  service: "مجالات العمل",
};

function AdvancedSplits({
  o,
  months,
  editable,
  onChange,
}: {
  o: Objective;
  months: string[];
  editable: boolean;
  onChange: (o: Objective) => void;
}) {
  const dims = DIM_ADVANCED.filter((d) => METRIC[o.metric].dims.includes(d));
  const used = dims.filter((d) => o.allocations.some((a) => a.dim === d));
  const [tab, setTab] = useState(used[0] ?? null);
  const [open, setOpen] = useState(used.length > 0);
  if (!dims.length) return null;
  const active = tab && (used.includes(tab) || dims.includes(tab)) ? tab : null;
  return (
    <section className="vxp-card space-y-3">
      <button
        type="button"
        className="flex w-full items-center gap-2 text-start"
        aria-expanded={open}
        onClick={() => setOpen((x) => !x)}
      >
        <span className="vxp-h2 flex-1">
          <Layers className="size-5" aria-hidden /> توزيعات تانية (اختياري)
        </span>
        {used.length ? (
          <span className="vxp-chip">{used.map((d) => DIM_WORD[d]).join("، ")}</span>
        ) : null}
        <ChevronDown
          className={cn("size-4 transition-transform", open && "rotate-180")}
          aria-hidden
        />
      </button>
      {open ? (
        <>
          <p className="vxp-sub">
            على الموظفين وأنواع العملاء والعملاء — كل توزيع لمقياس بيتجمع لازم يساوي هدف الشركة كل
            شهر.
          </p>
          <div className="flex flex-wrap gap-2">
            {dims.map((d) => {
              const has = used.includes(d);
              return (
                <button
                  key={d}
                  type="button"
                  className={cn("vxp-btn sm", active === d && "on", !has && "border-dashed")}
                  onClick={() => {
                    if (!has && editable)
                      onChange({
                        ...o,
                        allocations: [...o.allocations, { dim: d, ref: "", months: {} }],
                      });
                    setTab(d);
                  }}
                  disabled={!has && !editable}
                >
                  {has ? null : <Plus className="size-4" aria-hidden />} {DIM_WORD[d]}
                  {has ? (
                    <span className="vxp-num text-xs opacity-80">
                      {o.allocations.filter((a) => a.dim === d).length}
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>
          {active && used.includes(active) ? (
            <DimPanel
              key={`${active}:${o.allocations.map((a, i) => (a.dim === active ? i : "")).join(",")}`}
              dim={active}
              o={o}
              months={months}
              editable={editable}
              onChange={onChange}
            />
          ) : null}
        </>
      ) : null}
    </section>
  );
}

// ═══ step 4: review & approval ════════════════════════════════════════════════════════════════════════════
function ReviewStep({
  plan,
  v,
  content,
  months,
  checks,
  serverProblems,
  ready,
  insights: ins,
  notes,
  onNotes,
  editable,
}: {
  plan: PlanRow;
  v: PlanVersion;
  content: PlanContent;
  months: string[];
  checks: ReturnType<typeof checklist>;
  serverProblems: string[];
  ready: boolean;
  insights: Insight[];
  notes: string;
  onNotes: (s: string) => void;
  editable: boolean;
}) {
  const [chart, setChart] = useState<PlanMetric | null>(content.objectives[0]?.metric ?? null);
  const shown = content.objectives.find((o) => o.metric === chart) ?? content.objectives[0] ?? null;
  const donutObj =
    content.objectives.find((o) => o.metric === "sales" && areaRows(o).length) ??
    content.objectives.find((o) => METRIC[o.metric].kind === "sum" && areaRows(o).length) ??
    null;
  const sumObjs = content.objectives.filter(
    (o) => supportsAreas(o.metric) && METRIC[o.metric].kind === "sum",
  );
  const allocTotal = sumObjs.length
    ? Math.round(
        (sumObjs.reduce((a, o) => a + areaState(o, months).pct, 0) / sumObjs.length) * 10,
      ) / 10
    : null;
  const sales = totalOf(content, "sales");
  const blocking = [
    ...new Set([
      ...checks.filter((c) => !c.ok && c.blocking).map((c) => c.detail ?? c.label),
      ...serverProblems,
    ]),
  ];
  const warnings = checks.filter((c) => !c.ok && !c.blocking);
  const approvedRow = (plan.versions ?? []).find((x) => x.id === v.id);
  return (
    <>
      <section className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="vxp-h1">
            <Target className="size-7" aria-hidden /> مراجعة الخطة الاستراتيجية
          </h2>
          <p className="vxp-sub mt-1">
            راجع تفاصيل الخطة، الأهداف، التوزيع، والأثر المتوقع قبل الاعتماد النهائي.
          </p>
        </div>
      </section>

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)_minmax(0,1fr)]">
        {/* main: objectives, areas, months */}
        <section className="vxp-card min-w-0 space-y-5 xl:order-1">
          <div className="space-y-2">
            <h3 className="vxp-h2">
              <Target className="size-5" aria-hidden /> الأهداف الاستراتيجية للشركة
            </h3>
            <div className="overflow-x-auto">
              <table className="vxp-tbl">
                <thead>
                  <tr>
                    <th>الهدف</th>
                    <th>المستهدف</th>
                    <th>الموزّع</th>
                    <th className="w-[26%]">التوزيع</th>
                    <th>التحقق</th>
                  </tr>
                </thead>
                <tbody>
                  {content.objectives.map((o) => {
                    const Icon = METRIC_ICON[o.metric];
                    const s = areaState(o, months);
                    const areas = supportsAreas(o.metric) && METRIC[o.metric].kind === "sum";
                    const f = monthsFilled(o, months);
                    const pct = areas ? s.pct : months.length ? (100 * f) / months.length : 0;
                    const bad = planProblems({ objectives: [o] }, months).filter(
                      (p) => !p.startsWith("مجموع الأوزان"),
                    );
                    return (
                      <tr key={o.metric}>
                        <td>
                          <span className="flex items-center gap-2 font-bold">
                            <Icon className="size-4 vxp-acc" aria-hidden /> {objName(o)}
                            <span className="vxp-num text-xs font-normal vxp-mu">{o.weight}%</span>
                          </span>
                        </td>
                        <td className="vxp-num whitespace-nowrap">
                          {fmtTarget(objectiveTotal(o), o.metric)}
                        </td>
                        <td className="vxp-num whitespace-nowrap">
                          {areas && s.rows ? fmtTarget(s.allocated, o.metric) : "—"}
                        </td>
                        <td>
                          <div className="flex items-center gap-2">
                            <div className="vxp-bar flex-1">
                              <i style={{ width: `${Math.min(100, pct)}%` }} />
                            </div>
                            <span className="vxp-num text-xs">{Math.round(pct)}%</span>
                          </div>
                        </td>
                        <td>
                          {bad.length ? (
                            <span className="vxp-chip err" title={bad.join("\n")}>
                              {bad.length} ملاحظة
                            </span>
                          ) : (
                            <CheckCircle2 className="size-4 vxp-ok" aria-label="سليم" />
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
          <div className="space-y-2">
            <h3 className="vxp-h2">
              <Layers className="size-5" aria-hidden /> توزيع{" "}
              {donutObj ? `هدف ${objName(donutObj)}` : "الأهداف"} على مجالات العمل
            </h3>
            {donutObj ? (
              <AreaDonut o={donutObj} />
            ) : (
              <Empty>مفيش هدف متوزّع على مجالات العمل.</Empty>
            )}
          </div>
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="vxp-h2">
                <BarChart3 className="size-5" aria-hidden /> التوزيع الشهري للهدف
              </h3>
              {content.objectives.length > 1 ? (
                <select
                  className="vxp-field h-9 w-auto py-1"
                  value={shown?.metric ?? ""}
                  aria-label="اختار الهدف"
                  onChange={(e) => setChart(e.target.value as PlanMetric)}
                >
                  {content.objectives.map((o) => (
                    <option key={o.metric} value={o.metric}>
                      {objName(o)}
                    </option>
                  ))}
                </select>
              ) : null}
            </div>
            {shown ? <MonthlyChart o={shown} months={months} /> : <Empty>مفيش أهداف.</Empty>}
          </div>
        </section>

        {/* summary */}
        <section className="vxp-card space-y-4 xl:order-2">
          <h3 className="vxp-h2">
            <ClipboardList className="size-5" aria-hidden /> ملخص الخطة
          </h3>
          <div className="vxp-el flex items-center justify-between gap-3 p-4">
            <div>
              <div className="text-sm vxp-mu">هدف المبيعات للفترة</div>
              <div className="vxp-num mt-1 text-2xl font-extrabold vxp-acc">
                {sales == null ? "—" : fmtTarget(sales, "sales")}
              </div>
            </div>
            <Target className="size-8 vxp-acc" aria-hidden />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <MiniStat label="عدد الأهداف" value={String(content.objectives.length)} />
            <MiniStat
              label="متوسط هدف المبيعات الشهري"
              value={
                sales == null
                  ? "—"
                  : fmtTarget(Math.round(sales / Math.max(1, months.length)), "sales")
              }
            />
            <MiniStat
              label="هدف الحجوزات"
              value={fmtTarget(totalOf(content, "bookings"), "bookings")}
            />
            <MiniStat
              label="هدف مجمل الربح"
              value={fmtTarget(totalOf(content, "profit"), "profit")}
            />
          </div>
          <div className="vxp-el flex items-center gap-4 p-4">
            <Ring pct={allocTotal} size={110} empty="—" />
            <div className="min-w-0 space-y-2 text-sm">
              <div className="font-bold">حالة التوزيع</div>
              {checks
                .filter((c) => ["targets", "months", "balanced", "areas"].includes(c.key))
                .map((c) => (
                  <div key={c.key} className="flex items-center gap-2">
                    {c.ok ? (
                      <CheckCircle2 className="size-4 shrink-0 vxp-ok" aria-hidden />
                    ) : (
                      <AlertTriangle
                        className={cn("size-4 shrink-0", c.blocking ? "vxp-err" : "vxp-warn")}
                        aria-hidden
                      />
                    )}
                    <span className="truncate">{c.label}</span>
                  </div>
                ))}
            </div>
          </div>
          <dl className="vxp-el divide-y divide-[var(--p-line)] text-sm">
            <Row
              label="فترة الخطة"
              value={`${monthName(plan.from.slice(0, 7))} – ${monthName(plan.to.slice(0, 7))}`}
            />
            <Row
              label="النسخة"
              value={`${v.version} · ${v.status === "approved" ? "معتمدة" : v.status === "draft" ? "مسودة" : v.status === "superseded" ? "قديمة" : "اتلغت"}`}
            />
            {approvedRow?.approved_at ? (
              <Row
                label="اعتمدها"
                value={`${approvedRow.approved_by ?? "—"} · ${approvedRow.approved_at.slice(0, 10)}`}
              />
            ) : null}
            <Row label="نطاق التوزيع" value="مجالات العمل + توزيعات اختيارية" />
          </dl>
        </section>

        {/* insights + approval */}
        <aside className="space-y-5 xl:order-3">
          <section className="vxp-card space-y-3">
            <h3 className="vxp-h2">
              <Sparkles className="size-5" aria-hidden /> رؤى وتوصيات النظام
            </h3>
            {ins.slice(0, 4).map((x) => (
              <InsightCard key={x.title} x={x} compactView />
            ))}
          </section>
          {editable ? (
            <section className="vxp-card space-y-2">
              <h3 className="vxp-h2">
                <Pencil className="size-5" aria-hidden /> ملاحظات الاعتماد
              </h3>
              <textarea
                className="vxp-field"
                rows={3}
                placeholder={v.version > 1 ? "سبب التعديل (لازم من النسخة التانية)" : "اختياري"}
                value={notes}
                onChange={(e) => onNotes(e.target.value)}
              />
              {v.version > 1 && !notes.trim() ? (
                <p className="text-xs vxp-warn">اكتب سبب التعديل عشان تعتمد.</p>
              ) : null}
            </section>
          ) : null}
        </aside>
      </div>

      {v.status === "approved" ? (
        <div className="vxp-ready ok">
          <CheckCircle2 className="size-10 shrink-0 vxp-ok" aria-hidden />
          <div>
            <div className="text-lg font-extrabold">الخطة معتمدة</div>
            <p className="text-sm vxp-mu">
              النسخة دي مقفولة — «عدّل الخطة» بيفتح نسخة جديدة والقديمة بتفضل ظاهرة.
            </p>
          </div>
        </div>
      ) : editable ? (
        <div className={cn("vxp-ready", ready ? "ok" : "no")}>
          {ready ? (
            <CheckCircle2 className="size-10 shrink-0 vxp-ok" aria-hidden />
          ) : (
            <AlertTriangle className="size-10 shrink-0 vxp-warn" aria-hidden />
          )}
          <div className="min-w-0">
            <div className="text-lg font-extrabold">
              {ready ? "الخطة جاهزة للاعتماد" : "الخطة تحتاج إلى مراجعة"}
            </div>
            {ready ? (
              <p className="text-sm vxp-mu">
                كل الأهداف ليها مستهدف والتوزيعات متوازنة — تقدر تعتمد الخطة دلوقتي.
              </p>
            ) : (
              <ul className="mt-1 list-disc space-y-0.5 ps-5 text-sm">
                {blocking.slice(0, 8).map((p) => (
                  <li key={p}>{p}</li>
                ))}
                {blocking.length > 8 ? <li>و{blocking.length - 8} حاجة كمان…</li> : null}
              </ul>
            )}
            {warnings.length ? (
              <p className="mt-1 text-xs vxp-warn">
                مش مانع: {warnings.map((w) => w.label).join("، ")}
              </p>
            ) : null}
          </div>
        </div>
      ) : null}
    </>
  );
}

function MiniStat({ label, value }: { label: string; value: string }) {
  return (
    <div className="vxp-el p-3">
      <div className="text-xs vxp-mu">{label}</div>
      <div className="vxp-num mt-1 font-extrabold">{value}</div>
    </div>
  );
}
function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between gap-3 px-4 py-2.5">
      <dt className="vxp-mu">{label}</dt>
      <dd className="text-end font-semibold">{value}</dd>
    </div>
  );
}
