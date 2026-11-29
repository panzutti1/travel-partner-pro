// «القيادة التنفيذية» — the first page of the Strategy Command Center (P8 step 4, owner 2026-11-28). Built from the
// owner's dark reference + written specification with the nine approved corrections (research document §17):
// no «total sales» card (confirmed + awaiting are parts of commercial sales), the three completion labels each as
// its own share of all bookings (never summed), supplier payables + our balance with suppliers (refunds due shown
// «منه») + insurance apart, customer accounts as four values, real data by default (the specification's demo
// figures only behind «بيانات تجريبية»), inside the existing menu, pending decisions = links to the GM desk.
// Every figure opens «إزاي اتحسب؟» (ExplainDrawer). Alerts: AlertsPanel = a summary + link to «التنبيهات والقرارات» (GM only).
import { useMemo, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import {
  AlertTriangle,
  Banknote,
  CalendarDays,
  ChevronDown,
  CircleCheck,
  Crown,
  Gauge,
  Hourglass,
  Landmark,
  ListChecks,
  RefreshCw,
  ShoppingBag,
  Target,
  TrendingUp,
  Users,
  Wallet,
  XCircle,
} from "lucide-react";
import {
  Area,
  ComposedChart,
  CartesianGrid,
  Cell,
  Line,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { cn } from "@/lib/utils";
import { gmInboxQuery, tabCount, DESK_TABS } from "@/features/gm/api";
import { explainQuery, overviewQuery, planProgressQuery, type Overview } from "./api";
import { METRIC, fmtTarget, pctTone, type PlanProgress } from "./plan";
import { AlertsPanel } from "./AlertsPanel";
import { ExplainDrawer, type DrawerTarget } from "./ExplainDrawer";
import {
  DEMO_GOALS,
  SEGMENT_LABEL,
  STATUS_LABEL,
  achievement,
  asOfDate,
  cairoToday,
  cumulative,
  demoDaily,
  demoOverview,
  fmtCompact,
  fmtMoney,
  fmtPct,
  periodRange,
  serviceLabel,
  share,
  type Period,
  type PeriodKind,
} from "./model";
import "@fontsource/cairo/400.css";
import "@fontsource/cairo/600.css";
import "@fontsource/cairo/700.css";
import "@fontsource/cairo/800.css";
import "@fontsource/inter/400.css";
import "@fontsource/inter/600.css";
import "@fontsource/inter/700.css";

// the specification's tokens (§13): light by default, dark under the app's `.dark`
export const EXEC_CSS = `
.vxe{--e-bg:#F3F6F7;--e-card:#FFFFFF;--e-sub:#EAF1F2;--e-in:#FFFFFF;--e-line:#DCE6E7;--e-accent:#087D76;
--e-tx:#142C32;--e-tx2:#52686D;--e-muted:#60777C;--e-good:#15774C;--e-warn:#956200;--e-bad:#C43B4A;--e-info:#216C9E;
font-family:"Cairo",var(--font-sans);color:var(--e-tx);background:var(--e-bg);border-radius:16px;padding:24px;display:grid;grid-template-columns:minmax(0,1fr);gap:24px}
.vxe>*{min-width:0}
.dark .vxe,.dark .vxe-drawer{--e-bg:#041A1E;--e-card:#0B2C31;--e-sub:#10373C;--e-in:#062428;--e-line:#25474C;--e-accent:#43D9C6;
--e-tx:#F1F8F7;--e-tx2:#ADC5C5;--e-muted:#89A7A9;--e-good:#46D6A0;--e-warn:#E7B64B;--e-bad:#F07880;--e-info:#78C8F2}
.vxe-drawer{--e-bg:#F3F6F7;--e-card:#FFFFFF;--e-in:#FFFFFF;--e-info:#216C9E;--e-sub:#EAF1F2;--e-line:#DCE6E7;--e-accent:#087D76;--e-tx:#142C32;--e-tx2:#52686D;
--e-muted:#60777C;--e-good:#15774C;--e-warn:#956200;--e-bad:#C43B4A;font-family:"Cairo",var(--font-sans);background:var(--e-bg);color:var(--e-tx)}
.vxe-num{font-family:"Inter",var(--font-sans);direction:ltr;unicode-bidi:isolate;font-variant-numeric:tabular-nums}
.vxe-card{background:var(--e-card);border:1px solid var(--e-line);border-radius:16px;padding:20px}
.vxe-sub{background:var(--e-sub);border:1px solid var(--e-line)}
.vxe-h1{font-size:28px;font-weight:800;line-height:1.3}
.vxe-h2{font-size:20px;font-weight:700}
.vxe-kpi{all:unset;box-sizing:border-box;cursor:pointer;display:flex;flex-direction:column;gap:6px;background:var(--e-sub);
border:1px solid var(--e-line);border-radius:14px;padding:16px;min-width:0;transition:border-color .15s}
.vxe-kpi:hover{border-color:var(--e-accent)}
.vxe-kpi:focus-visible,.vxe button:focus-visible,.vxe select:focus-visible,.vxe input:focus-visible,.vxe a:focus-visible{outline:2px solid var(--e-accent);outline-offset:2px}
.vxe-kpi .l{font-size:14px;font-weight:600;color:var(--e-tx2);display:flex;align-items:center;gap:6px}
.vxe-kpi .v{font-size:26px;font-weight:700}
.vxe-kpi.big .v{font-size:36px}
.vxe-kpi .s{font-size:12px;color:var(--e-muted)}
.vxe-chip{display:inline-flex;align-items:center;gap:4px;border-radius:999px;padding:2px 10px;font-size:12px;font-weight:600;
background:var(--e-sub);color:var(--e-tx2);border:1px solid var(--e-line)}
.vxe-good{color:var(--e-good);border-color:color-mix(in oklab,var(--e-good) 40%,transparent)}
.vxe-warn{color:var(--e-warn);border-color:color-mix(in oklab,var(--e-warn) 45%,transparent)}
.vxe-bad{color:var(--e-bad);border-color:color-mix(in oklab,var(--e-bad) 45%,transparent)}
.vxe-field{height:44px;border-radius:10px;background:var(--e-in);border:1px solid var(--e-line);color:var(--e-tx);padding:0 12px;font-size:14px}
.vxe-btn{height:44px;border-radius:10px;padding:0 16px;font-weight:600;display:inline-flex;align-items:center;gap:8px;border:1px solid var(--e-line);background:var(--e-sub);color:var(--e-tx)}
.vxe-btn.on{background:var(--e-accent);color:var(--e-card);border-color:var(--e-accent)}
.vxe-row{all:unset;cursor:pointer;display:grid;grid-template-columns:1fr auto;gap:8px;padding:8px 0;border-bottom:1px solid var(--e-line);font-size:14px}
.vxe-row:last-child{border-bottom:0}
@media (max-width:640px){.vxe{padding:12px;gap:16px}.vxe-card{padding:14px}.vxe-kpi.big .v{font-size:30px}.vxe-kpi .v{font-size:22px}}
`;

const SEG_COLORS = [
  "var(--e-accent)",
  "var(--e-info)",
  "var(--e-good)",
  "var(--e-warn)",
  "var(--e-muted)",
];

export function ExecutivePage() {
  const today = cairoToday();
  const [kind, setKind] = useState<PeriodKind>("month");
  const [custom, setCustom] = useState({ from: today.slice(0, 8) + "01", to: today });
  const [demo, setDemo] = useState(false);
  const [drawer, setDrawer] = useState<DrawerTarget | null>(null);

  const period: Period = demo
    ? { kind: "month", from: "2026-11-01", to: "2026-11-30" }
    : kind === "custom"
      ? { kind, from: custom.from, to: custom.to < custom.from ? custom.from : custom.to }
      : periodRange(kind, today);
  const asOf = demo ? "2026-11-28" : asOfDate(period, today);

  const live = useQuery({ ...overviewQuery(period.from, asOf), enabled: !demo });
  const salesRows = useQuery({
    ...explainQuery(demo ? null : "sales", period.from, asOf),
    enabled: !demo,
  });
  const data: Overview | undefined = demo ? demoOverview() : live.data;

  const partial = useMemo(() => partialNotes(data), [data]);
  const open = (t: DrawerTarget) => setDrawer(t);

  return (
    <div className="vxe" dir="rtl">
      <style>{EXEC_CSS}</style>
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-sm font-semibold text-[var(--e-accent)]">
            <Crown className="size-4" aria-hidden /> مركز القيادة الاستراتيجية
          </div>
          <h1 className="vxe-h1">القيادة التنفيذية</h1>
          <p className="text-sm text-[var(--e-tx2)]">
            لوحة قرار للمدير العام. كل رقم بيفتح «إزاي اتحسب؟» بالحجوزات والمستندات اللي وراه.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {demo ? <span className="vxe-chip vxe-warn">بيانات تجريبية (Demo Data)</span> : null}
          {data?.source === "snapshot" ? (
            <span className="vxe-chip">شهر مقفول — نسخة {data.version}</span>
          ) : null}
          {data && data.quality === "partial" ? (
            <span className="vxe-chip vxe-warn">فيه بيانات ناقصة</span>
          ) : null}
        </div>
      </header>

      <FilterBar
        kind={kind}
        setKind={setKind}
        custom={custom}
        setCustom={setCustom}
        asOf={asOf}
        demo={demo}
        setDemo={setDemo}
        fetching={live.isFetching}
        refresh={() => {
          void live.refetch();
          void salesRows.refetch();
        }}
      />

      {!demo && live.error ? (
        <div className="vxe-card vxe-bad">{(live.error as Error).message}</div>
      ) : !data ? (
        <div className="vxe-card text-[var(--e-muted)]">بيحمّل الأرقام…</div>
      ) : (
        <Body
          d={data}
          demo={demo}
          period={period}
          asOf={asOf}
          daily={demo ? demoDaily() : (salesRows.data?.rows ?? [])}
          open={open}
        />
      )}

      <ExplainDrawer
        target={drawer}
        period={period}
        asOf={asOf}
        demo={demo}
        partial={partial}
        onClose={() => setDrawer(null)}
      />
    </div>
  );
}

function partialNotes(d: Overview | undefined): string[] {
  if (!d) return [];
  const out: string[] = [];
  if (d.profit?.missing_cost_lines) out.push(`${d.profit.missing_cost_lines} خدمة تكلفتها ناقصة`);
  if (d.unconverted?.length || d.profit?.unconverted?.length || d.fx_missing?.length)
    out.push("مبالغ بعملة مالهاش سعر صرف في يومها");
  if (d.cancelled_without_value)
    out.push(`${d.cancelled_without_value} إلغاء قديم من غير قيمة متسجلة`);
  return out;
}

// ── filters ────────────────────────────────────────────────────────────────────────────────────────────
function FilterBar(p: {
  kind: PeriodKind;
  setKind: (k: PeriodKind) => void;
  custom: { from: string; to: string };
  setCustom: (c: { from: string; to: string }) => void;
  asOf: string;
  demo: boolean;
  setDemo: (v: boolean) => void;
  fetching: boolean;
  refresh: () => void;
}) {
  const plan = useQuery(planProgressQuery(null, p.asOf, !p.demo));
  const kinds: [PeriodKind, string][] = [
    ["month", "الشهر الحالي"],
    ["quarter", "الربع الحالي"],
    ["year", "السنة الحالية"],
    ["custom", "فترة مخصصة / موسم"],
  ];
  return (
    <div className="vxe-card sticky top-14 z-10 flex flex-wrap items-end gap-3 shadow-sm">
      <label className="grid gap-1 text-xs font-semibold text-[var(--e-tx2)]">
        الفترة
        <span className="relative">
          <select
            className="vxe-field appearance-none pe-8"
            value={p.kind}
            disabled={p.demo}
            onChange={(e) => p.setKind(e.target.value as PeriodKind)}
          >
            {kinds.map(([k, l]) => (
              <option key={k} value={k}>
                {l}
              </option>
            ))}
          </select>
          <ChevronDown className="pointer-events-none absolute end-2 top-3.5 size-4" aria-hidden />
        </span>
      </label>
      {p.kind === "custom" && !p.demo ? (
        <>
          <label className="grid gap-1 text-xs font-semibold text-[var(--e-tx2)]">
            من
            <input
              type="date"
              className="vxe-field vxe-num"
              value={p.custom.from}
              onChange={(e) => p.setCustom({ ...p.custom, from: e.target.value })}
            />
          </label>
          <label className="grid gap-1 text-xs font-semibold text-[var(--e-tx2)]">
            إلى
            <input
              type="date"
              className="vxe-field vxe-num"
              value={p.custom.to}
              onChange={(e) => p.setCustom({ ...p.custom, to: e.target.value })}
            />
          </label>
        </>
      ) : null}
      <div className="grid gap-1 text-xs font-semibold text-[var(--e-tx2)]">
        حتى تاريخ
        <span className="vxe-field vxe-num inline-flex items-center gap-2">
          <CalendarDays className="size-4" aria-hidden />
          {p.asOf}
        </span>
      </div>
      <label className="grid gap-1 text-xs font-semibold text-[var(--e-tx2)]">
        النطاق
        <select className="vxe-field" disabled title="الإدارات لسه متسجلتش في النظام">
          <option>الشركة كلها</option>
        </select>
      </label>
      <div className="grid gap-1 text-xs font-semibold text-[var(--e-tx2)]">
        حالة الخطة
        <span className="vxe-field inline-flex items-center">
          {p.demo
            ? "خطة معتمدة (تجريبي)"
            : plan.data
              ? `${plan.data.name} — نسخة ${plan.data.version}`
              : "مفيش خطة معتمدة"}
        </span>
      </div>
      <div className="ms-auto flex flex-wrap items-center gap-2">
        <button
          type="button"
          className={cn("vxe-btn", p.demo && "on")}
          aria-pressed={p.demo}
          onClick={() => p.setDemo(!p.demo)}
        >
          بيانات تجريبية
        </button>
        <button type="button" className="vxe-btn" onClick={p.refresh} disabled={p.demo}>
          <RefreshCw className={cn("size-4", p.fetching && "animate-spin")} aria-hidden />
          تحديث البيانات
        </button>
      </div>
    </div>
  );
}

// ── the page body ───────────────────────────────────────────────────────────────────────────────────────
type Open = (t: DrawerTarget) => void;

function Body({
  d,
  demo,
  period,
  asOf,
  daily,
  open,
}: {
  d: Overview;
  demo: boolean;
  period: Period;
  asOf: string;
  daily: { day?: string | null; egp?: number | null }[];
  open: Open;
}) {
  const plan = useQuery(planProgressQuery(null, asOf, !demo));
  const noData =
    !d.data_since ||
    (d.commercial_sales === 0 && d.bookings_count === 0 && !d.finance?.collections_confirmed);
  return (
    <>
      <Achievement demo={demo} plan={plan.data ?? null} />
      {noData ? (
        <div className="vxe-card text-sm text-[var(--e-tx2)]">
          مفيش حجوزات في الفترة دي.{" "}
          {d.data_since ? (
            <>
              أول بيانات حقيقية من <span className="vxe-num">{d.data_since}</span>.
            </>
          ) : null}
        </div>
      ) : null}
      <Sales d={d} period={period} asOf={asOf} daily={daily} demo={demo} open={open} />
      <div className="grid gap-6 xl:grid-cols-[1fr_1.6fr]">
        <Profit d={d} open={open} />
        <Money d={d} open={open} />
      </div>
      <div className="grid gap-6 xl:grid-cols-3">
        <Completion d={d} open={open} />
        <Goals demo={demo} plan={plan.data ?? null} />
        <AlertsPanel asOf={asOf} demo={demo} />
      </div>
      <Decisions requested={d.requested_pending} />
    </>
  );
}

function Section({
  icon: Icon,
  title,
  children,
  className,
  aside,
}: {
  icon: typeof Target;
  title: string;
  children: ReactNode;
  className?: string;
  aside?: ReactNode;
}) {
  return (
    <section className={cn("vxe-card space-y-4", className)}>
      <div className="flex items-center justify-between gap-2">
        <h2 className="vxe-h2 flex items-center gap-2">
          <Icon className="size-6 text-[var(--e-accent)]" strokeWidth={1.75} aria-hidden />
          {title}
        </h2>
        {aside}
      </div>
      {children}
    </section>
  );
}

function Kpi({
  label,
  value,
  sub,
  big,
  icon: Icon,
  tone,
  onClick,
}: {
  label: string;
  value: string;
  sub?: ReactNode;
  big?: boolean | undefined;
  icon?: typeof Target | undefined;
  tone?: "good" | "warn" | "bad" | undefined;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className={cn("vxe-kpi", big && "big")}
      onClick={onClick}
      aria-label={`${label}: ${value} — إزاي اتحسب؟`}
    >
      <span className="l">
        {Icon ? (
          <Icon
            className={cn(
              "size-5",
              tone === "good"
                ? "text-[var(--e-good)]"
                : tone === "warn"
                  ? "text-[var(--e-warn)]"
                  : tone === "bad"
                    ? "text-[var(--e-bad)]"
                    : "text-[var(--e-accent)]",
            )}
            strokeWidth={1.75}
            aria-hidden
          />
        ) : null}
        {label}
      </span>
      <span className="v vxe-num">{value}</span>
      {sub ? <span className="s">{sub}</span> : null}
    </button>
  );
}

const money = (v: number | null | undefined) => fmtMoney(v ?? null);

// ── achievement ─────────────────────────────────────────────────────────────────────────────────────────
function Achievement({ demo, plan }: { demo: boolean; plan: PlanProgress | null }) {
  if (!demo && plan) {
    const st = plan.status;
    const tone =
      st === "on_track"
        ? "vxe-good"
        : st === "at_risk"
          ? "vxe-warn"
          : st === "behind"
            ? "vxe-bad"
            : "";
    return (
      <Section
        icon={Target}
        title="الإنجاز العام"
        aside={
          <Link to="/strategy-plan" className="vxe-chip">
            {plan.name} · نسخة <span className="vxe-num">{plan.version}</span>
          </Link>
        }
      >
        <div className="grid gap-4 md:grid-cols-4">
          <Ring label="الإنجاز الموزون" value={plan.achievement} />
          <Ring label="تغطية القياس" value={plan.coverage} />
          <div className="vxe-sub grid content-center gap-2 rounded-xl p-4">
            <div className="text-sm font-semibold text-[var(--e-tx2)]">حالة الأداء</div>
            <span className={cn("vxe-chip w-fit text-base", tone)}>{STATUS_LABEL[st]}</span>
            <span className="text-xs text-[var(--e-muted)]">كل هدف محسوب بحد أقصى 100%.</span>
          </div>
          <div className="vxe-sub rounded-xl p-4">
            <div className="text-sm font-semibold text-[var(--e-tx2)]">أهداف فوق 100%</div>
            {plan.over.length ? (
              <ul className="mt-2 space-y-1 text-sm">
                {plan.over.map((o) => (
                  <li key={o.metric} className="flex justify-between">
                    {o.title || METRIC[o.metric].label}{" "}
                    <span className="vxe-num font-semibold text-[var(--e-good)]">{o.pct}%</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-2 text-sm text-[var(--e-muted)]">مفيش.</p>
            )}
          </div>
        </div>
      </Section>
    );
  }
  if (!demo)
    return (
      <Section icon={Target} title="الإنجاز العام">
        <div className="grid gap-4 md:grid-cols-3">
          <div className="vxe-sub rounded-xl p-4">
            <div className="text-sm font-semibold text-[var(--e-tx2)]">الإنجاز الموزون</div>
            <div className="mt-1 text-[26px] font-bold">—</div>
            <div className="text-xs text-[var(--e-muted)]">
              مفيش خطة معتمدة للفترة دي — بنعرض الأرقام الفعلية من غير نسب إنجاز.{" "}
              <Link to="/strategy-plan" className="underline">
                اعمل الخطة
              </Link>
            </div>
          </div>
          <div className="vxe-sub rounded-xl p-4">
            <div className="text-sm font-semibold text-[var(--e-tx2)]">تغطية القياس</div>
            <div className="mt-1 text-[26px] font-bold">—</div>
            <div className="text-xs text-[var(--e-muted)]">
              بتتحسب من أوزان الأهداف لما الخطة تتعتمد.
            </div>
          </div>
          <div className="vxe-sub rounded-xl p-4">
            <div className="text-sm font-semibold text-[var(--e-tx2)]">حالة الأداء</div>
            <div className="mt-1 text-[26px] font-bold">—</div>
            <div className="text-xs text-[var(--e-muted)]">
              على المسار ≥ 95% · مهدد 80–95% · متأخر أقل من 80%.
            </div>
          </div>
        </div>
      </Section>
    );
  const a = achievement(DEMO_GOALS);
  const tone =
    a.status === "on_track" ? "vxe-good" : a.status === "at_risk" ? "vxe-warn" : "vxe-bad";
  return (
    <Section
      icon={Target}
      title="الإنجاز العام"
      aside={<span className="vxe-chip vxe-warn">تجريبي</span>}
    >
      <div className="grid gap-4 md:grid-cols-4">
        <Ring label="الإنجاز الموزون" value={a.achievement} />
        <Ring label="تغطية القياس" value={a.coverage} />
        <div className="vxe-sub grid content-center gap-2 rounded-xl p-4">
          <div className="text-sm font-semibold text-[var(--e-tx2)]">حالة الأداء</div>
          <span className={cn("vxe-chip w-fit text-base", tone)}>{STATUS_LABEL[a.status]}</span>
          <span className="text-xs text-[var(--e-muted)]">كل هدف محسوب بحد أقصى 100%.</span>
        </div>
        <div className="vxe-sub rounded-xl p-4">
          <div className="text-sm font-semibold text-[var(--e-tx2)]">أهداف فوق 100%</div>
          {a.over.length ? (
            <ul className="mt-2 space-y-1 text-sm">
              {a.over.map((o) => (
                <li key={o.name} className="flex justify-between">
                  {o.name}{" "}
                  <span className="vxe-num font-semibold text-[var(--e-good)]">{o.pct}%</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-2 text-sm text-[var(--e-muted)]">مفيش.</p>
          )}
        </div>
      </div>
    </Section>
  );
}

function Ring({ label, value }: { label: string; value: number | null }) {
  const v = value ?? 0;
  const c = 2 * Math.PI * 34;
  return (
    <div className="vxe-sub flex items-center gap-4 rounded-xl p-4">
      <svg viewBox="0 0 80 80" className="size-20 -rotate-90" aria-hidden>
        <circle cx="40" cy="40" r="34" fill="none" stroke="var(--e-line)" strokeWidth="8" />
        <circle
          cx="40"
          cy="40"
          r="34"
          fill="none"
          stroke="var(--e-accent)"
          strokeWidth="8"
          strokeLinecap="round"
          strokeDasharray={`${(c * Math.min(v, 100)) / 100} ${c}`}
        />
      </svg>
      <div>
        <div className="text-sm font-semibold text-[var(--e-tx2)]">{label}</div>
        <div className="vxe-num text-[28px] font-bold">{fmtPct(value)}</div>
      </div>
    </div>
  );
}

// ── sales (the biggest section) ─────────────────────────────────────────────────────────────────────────
function Sales({
  d,
  period,
  asOf,
  daily,
  demo,
  open,
}: {
  d: Overview;
  period: Period;
  asOf: string;
  daily: { day?: string | null; egp?: number | null }[];
  demo: boolean;
  open: Open;
}) {
  const avg = d.bookings_count ? Math.round(d.commercial_sales / d.bookings_count) : null;
  const target = demo ? 900_000 : null;
  const curve = useMemo(
    () =>
      cumulative(
        daily.map((r) => ({ day: r.day ?? null, egp: r.egp ?? 0 })),
        period.from,
        asOf,
        target,
        period.to,
      ),
    [daily, period.from, period.to, asOf, target],
  );
  const segs = d.by_segment.filter((s) => s.sales > 0);
  const svcs = d.by_service.filter((s) => s.sales > 0);
  return (
    <Section icon={ShoppingBag} title="المبيعات">
      <div className="grid gap-4 lg:grid-cols-[1.15fr_1fr]">
        <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
          <div className="col-span-2 md:col-span-3">
            <Kpi
              big
              icon={TrendingUp}
              label="المبيعات التجارية"
              value={money(d.commercial_sales)}
              sub={`${d.bookings_count} حجز · ${d.services_count} خدمة · حسب يوم إنشاء الحجز`}
              onClick={() => open({ key: "commercial_sales", value: money(d.commercial_sales) })}
            />
          </div>
          <Kpi
            icon={CircleCheck}
            tone="good"
            label="مؤكد من المورد"
            value={money(d.supplier_confirmed_sales)}
            sub={`${fmtPct(share(d.supplier_confirmed_sales, d.commercial_sales))} من المبيعات`}
            onClick={() =>
              open({ key: "supplier_confirmed_sales", value: money(d.supplier_confirmed_sales) })
            }
          />
          <Kpi
            icon={Hourglass}
            tone="warn"
            label="مستني تأكيد المورد"
            value={money(d.sales_pending_supplier)}
            sub={`${fmtPct(share(d.sales_pending_supplier, d.commercial_sales))} من المبيعات`}
            onClick={() =>
              open({ key: "sales_pending_supplier", value: money(d.sales_pending_supplier) })
            }
          />
          <Kpi
            icon={XCircle}
            tone="bad"
            label="قيمة الملغي (لوحده)"
            value={money(d.sales_cancelled)}
            sub={`${d.cancelled_services} خدمة اتلغت${d.cancelled_without_value ? ` · ${d.cancelled_without_value} من غير قيمة متسجلة` : ""}`}
            onClick={() => open({ key: "sales_cancelled", value: money(d.sales_cancelled) })}
          />
          <Kpi
            icon={ListChecks}
            label="عدد الحجوزات"
            value={String(d.bookings_count)}
            sub={`${d.new_customers} عميل جديد`}
            onClick={() => open({ key: "bookings_count", value: String(d.bookings_count) })}
          />
          <Kpi
            icon={Gauge}
            label="متوسط قيمة الحجز"
            value={money(avg)}
            onClick={() =>
              open({
                key: "avg_booking",
                value: money(avg),
                inputs: [
                  ["المبيعات التجارية", money(d.commercial_sales)],
                  ["عدد الحجوزات", String(d.bookings_count)],
                ],
              })
            }
          />
        </div>
        <div className="vxe-sub rounded-xl p-4">
          <div className="mb-2 flex items-center justify-between text-sm font-semibold">
            <span>المبيعات التراكمية{target ? " مقابل المستهدف" : ""}</span>
            {!target ? (
              <span className="text-xs font-normal text-[var(--e-muted)]">مفيش مستهدف معتمد</span>
            ) : null}
          </div>
          <div className="h-56" dir="ltr">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart
                data={curve}
                onClick={() => open({ key: "commercial_sales", value: money(d.commercial_sales) })}
                margin={{ left: 0, right: 8, top: 8, bottom: 0 }}
              >
                <defs>
                  <linearGradient id="vxeArea" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="var(--e-accent)" stopOpacity={0.35} />
                    <stop offset="100%" stopColor="var(--e-accent)" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid stroke="var(--e-line)" strokeDasharray="3 3" vertical={false} />
                <XAxis
                  dataKey="day"
                  tickFormatter={(v: string) => v.slice(8)}
                  tick={{ fill: "var(--e-muted)", fontSize: 11 }}
                />
                <YAxis
                  tickFormatter={(v: number) => fmtCompact(v)}
                  tick={{ fill: "var(--e-muted)", fontSize: 11 }}
                  width={44}
                />
                <Tooltip
                  formatter={(v, n) => [
                    fmtMoney(Number(v)),
                    n === "actual" ? "الفعلي" : "المستهدف",
                  ]}
                  labelFormatter={(l) => String(l)}
                  contentStyle={{
                    background: "var(--e-card)",
                    border: "1px solid var(--e-line)",
                    borderRadius: 10,
                  }}
                />
                <Area
                  type="monotone"
                  dataKey="actual"
                  stroke="var(--e-accent)"
                  strokeWidth={2}
                  fill="url(#vxeArea)"
                  connectNulls={false}
                />
                {target ? (
                  <Line
                    type="linear"
                    dataKey="target"
                    stroke="var(--e-muted)"
                    strokeDasharray="6 4"
                    dot={false}
                  />
                ) : null}
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Donut
          title="حسب نوع العميل"
          total={d.commercial_sales}
          items={segs.map((s) => ({
            key: s.segment,
            label: SEGMENT_LABEL[s.segment],
            value: s.sales,
          }))}
          onPick={(k, l, v) =>
            open({ key: "commercial_sales", value: money(v), filter: { segment: k }, slice: l })
          }
        />
        <Donut
          title="حسب نوع الخدمة"
          total={d.commercial_sales}
          items={svcs.map((s) => ({
            key: s.service,
            label: serviceLabel(s.service),
            value: s.sales,
          }))}
          onPick={(k, l, v) =>
            open({ key: "commercial_sales", value: money(v), filter: { service: k }, slice: l })
          }
        />
        <div className="vxe-sub rounded-xl p-4">
          <div className="mb-2 flex items-center gap-2 text-sm font-semibold">
            <Users className="size-4" aria-hidden /> أكبر العملاء
          </div>
          {d.top_customers.length ? (
            <div>
              {d.top_customers.slice(0, 6).map((c) => (
                <button
                  key={c.id}
                  type="button"
                  className="vxe-row w-full"
                  onClick={() =>
                    open({
                      key: "commercial_sales",
                      value: money(c.sales),
                      filter: { customer: c.id },
                      slice: c.name,
                    })
                  }
                >
                  <span className="min-w-0 truncate">
                    {c.name}
                    <span className="block text-xs text-[var(--e-muted)]">
                      {SEGMENT_LABEL[c.segment]} · {c.bookings} حجز
                    </span>
                  </span>
                  <span className="vxe-num font-semibold">{money(c.sales)}</span>
                </button>
              ))}
            </div>
          ) : (
            <p className="text-sm text-[var(--e-muted)]">مفيش مبيعات في الفترة.</p>
          )}
        </div>
      </div>
    </Section>
  );
}

function Donut({
  title,
  total,
  items,
  onPick,
}: {
  title: string;
  total: number;
  items: { key: string; label: string; value: number }[];
  onPick: (key: string, label: string, value: number) => void;
}) {
  return (
    <div className="vxe-sub rounded-xl p-4">
      <div className="mb-2 text-sm font-semibold">{title}</div>
      {items.length ? (
        <div className="flex items-center gap-3">
          <div className="size-32 shrink-0" dir="ltr">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={items}
                  dataKey="value"
                  nameKey="label"
                  innerRadius="62%"
                  outerRadius="100%"
                  stroke="none"
                >
                  {items.map((it, i) => (
                    <Cell
                      key={it.key}
                      fill={SEG_COLORS[i % SEG_COLORS.length]}
                      className="cursor-pointer"
                      onClick={() => onPick(it.key, it.label, it.value)}
                    />
                  ))}
                </Pie>
              </PieChart>
            </ResponsiveContainer>
          </div>
          <ul className="min-w-0 flex-1 space-y-1 text-sm">
            {items.map((it, i) => (
              <li key={it.key}>
                <button
                  type="button"
                  className="flex w-full items-center justify-between gap-2 rounded px-1 hover:bg-[var(--e-card)]"
                  onClick={() => onPick(it.key, it.label, it.value)}
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <span
                      className="size-2.5 shrink-0 rounded-full"
                      style={{ background: SEG_COLORS[i % SEG_COLORS.length] }}
                    />
                    <span className="truncate">{it.label}</span>
                  </span>
                  <span className="vxe-num text-xs text-[var(--e-tx2)]">
                    {fmtPct(share(it.value, total))}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <p className="text-sm text-[var(--e-muted)]">مفيش مبيعات في الفترة.</p>
      )}
    </div>
  );
}

// ── profit ──────────────────────────────────────────────────────────────────────────────────────────────
function Profit({ d, open }: { d: Overview; open: Open }) {
  const p = d.profit;
  if (!p)
    return (
      <Section icon={TrendingUp} title="الربح والهامش">
        <p className="text-sm text-[var(--e-muted)]">أرقام الربح محتاجة صلاحية رؤية التكلفة.</p>
      </Section>
    );
  const revenue = d.finance?.revenue_recognized ?? null;
  const margin = share(p.profit_realized, revenue);
  return (
    <Section icon={TrendingUp} title="الربح والهامش">
      <div className="grid grid-cols-2 gap-3">
        <Kpi
          icon={Banknote}
          tone="good"
          label="مجمل الربح المحقق"
          value={money(p.profit_realized)}
          sub={p.additions_net ? `منه إضافات ${money(p.additions_net)}` : "خدمات بدأت في الفترة"}
          onClick={() =>
            open({
              key: "profit_realized",
              value: money(p.profit_realized),
              inputs: [
                ["ربح الحجوزات", money(p.profit_booking)],
                ["صافي الإضافات", money(p.additions_net)],
              ],
            })
          }
        />
        <Kpi
          icon={Gauge}
          label="هامش الربح المحقق"
          value={fmtPct(margin)}
          onClick={() =>
            open({
              key: "margin",
              value: fmtPct(margin),
              inputs: [
                ["مجمل الربح المحقق", money(p.profit_realized)],
                ["الإيراد المعترف به", money(revenue)],
              ],
            })
          }
        />
        <Kpi
          icon={Hourglass}
          label="مجمل الربح المتوقع"
          value={money(p.profit_expected)}
          sub="مش داخل في الإنجاز"
          onClick={() => open({ key: "profit_expected", value: money(p.profit_expected) })}
        />
        <Kpi
          icon={XCircle}
          tone={p.cancel_net_impact < 0 ? "bad" : undefined}
          label="صافي أثر الإلغاء المعتمد"
          value={money(p.cancel_net_impact)}
          sub={p.cancel_pending ? `${p.cancel_pending} إلغاء مستني قرار (مش محسوب)` : undefined}
          onClick={() => open({ key: "cancel_net_impact", value: money(p.cancel_net_impact) })}
        />
      </div>
      <button
        type="button"
        className={cn(
          "vxe-chip w-full justify-between py-2 text-sm",
          p.missing_cost_lines ? "vxe-warn" : "vxe-good",
        )}
        onClick={() => open({ key: "cost_coverage", value: fmtPct(p.cost_coverage) })}
      >
        <span className="flex items-center gap-2">
          {p.missing_cost_lines ? (
            <AlertTriangle className="size-4" aria-hidden />
          ) : (
            <CircleCheck className="size-4" aria-hidden />
          )}
          تغطية التكلفة
          {p.missing_cost_lines ? ` — ${p.missing_cost_lines} خدمة تكلفتها ناقصة` : ""}
        </span>
        <span className="vxe-num">{fmtPct(p.cost_coverage)}</span>
      </button>
    </Section>
  );
}

// ── money: collections, customer and supplier accounts, liquidity ───────────────────────────────────────
function Money({ d, open }: { d: Overview; open: Open }) {
  const f = d.finance;
  const r = d.receivables;
  const s = d.payables;
  if (!f || !r)
    return (
      <Section icon={Wallet} title="النقد والتحصيل والحسابات">
        <p className="text-sm text-[var(--e-muted)]">الأرقام المالية للحسابات والمدير العام.</p>
      </Section>
    );
  return (
    <Section icon={Wallet} title="النقد والتحصيل والحسابات">
      <Group title="التحصيل">
        <Kpi
          icon={CircleCheck}
          tone="good"
          label="التحصيل المؤكد"
          value={money(f.collections_confirmed)}
          onClick={() =>
            open({ key: "collections_confirmed", value: money(f.collections_confirmed) })
          }
        />
        <Kpi
          icon={Hourglass}
          tone="warn"
          label="تحويلات مستنية تأكيد"
          value={money(f.pending_transfer)}
          onClick={() => open({ key: "pending_transfer", value: money(f.pending_transfer) })}
        />
        <Kpi
          icon={Hourglass}
          tone="warn"
          label="نقدية مستنية تأكيد الخزنة"
          value={money(f.pending_cashbox)}
          onClick={() => open({ key: "pending_cashbox", value: money(f.pending_cashbox) })}
        />
        <Kpi
          icon={Landmark}
          label="بيتدفع عند مقدم الخدمة"
          value={money(r.paid_at_supplier_planned)}
          sub="مش تحصيل لينا ولا مستحق لينا"
          onClick={() =>
            open({ key: "paid_at_supplier_planned", value: money(r.paid_at_supplier_planned) })
          }
        />
      </Group>
      <Group title="حسابات العملاء">
        <Kpi
          label="مستحق الحجوزات"
          value={money(r.booking_level)}
          sub={
            r.fees_not_approved
              ? `ورسوم إلغاء مستنية قرار ${money(r.fees_not_approved)} (مش داخلة)`
              : undefined
          }
          onClick={() => open({ key: "receivables", value: money(r.booking_level) })}
        />
        <Kpi
          label="افتتاحي وإضافات مفتوحة"
          value={money(r.adjustments_open)}
          sub={`افتتاحي ${money(r.openings_open)} · إضافات ${money(r.additions_open)}`}
          onClick={() =>
            open({
              key: "adjustments_open",
              value: money(r.adjustments_open),
              inputs: [
                ["الأرصدة الافتتاحية", money(r.openings)],
                ["الإضافات", money(r.additions)],
                ["اتغطى من رصيد العميل", money(r.covered)],
              ],
            })
          }
        />
        <Kpi
          label="إجمالي حساب العملاء"
          value={money(r.whole_account)}
          sub={r.free_credit ? `بعد خصم رصيد العملاء ${money(r.free_credit)}` : undefined}
          onClick={() =>
            open({
              key: "whole_account",
              value: money(r.whole_account),
              inputs: [
                ["مستحق الحجوزات", money(r.booking_level)],
                ["+ افتتاحي وإضافات مفتوحة", money(r.adjustments_open)],
                ["− رصيد العملاء", money(r.free_credit)],
              ],
            })
          }
        />
        <Kpi
          label="الفرق عن مستحق الحجوزات"
          value={money(r.difference)}
          onClick={() =>
            open({
              key: "difference",
              value: money(r.difference),
              inputs: [
                ["إجمالي الحساب", money(r.whole_account)],
                ["− مستحق الحجوزات", money(r.booking_level)],
              ],
            })
          }
        />
      </Group>
      {s ? (
        <Group title="حسابات الموردين">
          <Kpi
            tone="bad"
            label="مستحق للموردين"
            value={money(s.booking_level)}
            sub={
              s.incomplete_cost || s.mixed_customers
                ? `${s.incomplete_cost + s.mixed_customers} حجز مش متجمع (تكلفة ناقصة)`
                : undefined
            }
            onClick={() => open({ key: "payables", value: money(s.booking_level) })}
          />
          <Kpi
            label="رصيدنا عند الموردين"
            value={money(s.free_balance)}
            sub={s.refunds_due ? `منه جديات راجعة ${money(s.refunds_due)}` : undefined}
            onClick={() =>
              open({
                key: "free_balance",
                value: money(s.free_balance),
                inputs: [["منه جديات راجعة", money(s.refunds_due)]],
              })
            }
          />
          <Kpi
            label="تأمين عند الموردين"
            value={money(s.insurance)}
            sub="منفصل ومش داخل في أي صافي"
            onClick={() => open({ key: "insurance", value: money(s.insurance) })}
          />
        </Group>
      ) : null}
      <Group title="السيولة">
        <Kpi
          icon={Landmark}
          tone="good"
          label="السيولة المؤكدة"
          value={money(d.cash?.confirmed)}
          sub="خزن وبنوك بعد استبعاد المعلق"
          onClick={() =>
            open({
              key: "cash_confirmed",
              value: money(d.cash?.confirmed),
              inputs: [
                ["الرصيد الدفتري", money(d.cash?.accounting)],
                [
                  "− تحويلات مستنية تأكيد",
                  money((d.cash?.accounting ?? 0) - (d.cash?.operational ?? 0)),
                ],
                ["− نقدية مستنية تأكيد الخزنة", money(d.cash?.pending_cashbox)],
              ],
            })
          }
        />
        <Kpi
          icon={Gauge}
          label="نسبة التحصيل"
          value={fmtPct(f.collection_rate.rate)}
          sub="من حجوزات الفترة"
          onClick={() =>
            open({
              key: "collection_rate",
              value: fmtPct(f.collection_rate.rate),
              inputs: [
                ["اتحصل مؤكد", money(f.collection_rate.collected)],
                ["مدينلنا بيه", money(f.collection_rate.owed_to_us)],
              ],
            })
          }
        />
      </Group>
    </Section>
  );
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="space-y-2">
      <div className="text-sm font-semibold text-[var(--e-tx2)]">{title}</div>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">{children}</div>
    </div>
  );
}

// ── booking status: three labels, each its own share, never summed (K2) ────────────────────────────────
function Completion({ d, open }: { d: Overview; open: Open }) {
  const c = d.completion;
  const cards: { key: string; label: string; n: number | null | undefined }[] = [
    { key: "ops_done", label: "مكتمل تشغيلياً", n: c.ops_done },
    { key: "fin_settled", label: "مكتمل مالياً", n: c.fin_settled },
    { key: "completed", label: "مكتمل ومسوّى", n: c.completed },
  ];
  return (
    <Section icon={CircleCheck} title="حالة الحجوزات">
      <div className="grid grid-cols-3 gap-2">
        {cards.map((x) => (
          <Kpi
            key={x.key}
            label={x.label}
            value={x.n == null ? "—" : String(x.n)}
            sub={
              x.n == null
                ? "للحسابات والمدير العام"
                : `${fmtPct(share(x.n, c.bookings))} من ${c.bookings}`
            }
            onClick={() =>
              open({ key: x.key, value: x.n == null ? "—" : `${x.n} من ${c.bookings}` })
            }
          />
        ))}
      </div>
      <p className="text-xs text-[var(--e-muted)]">
        كل نسبة من إجمالي حجوزات الفترة لوحدها، والنسب مش بتتجمع: «مكتمل ومسوّى» جزء من التانيين.
      </p>
    </Section>
  );
}

// ── goals ───────────────────────────────────────────────────────────────────────────────────────────────
function Goals({ demo, plan }: { demo: boolean; plan: PlanProgress | null }) {
  return (
    <Section
      icon={Target}
      title="الأهداف"
      aside={demo ? <span className="vxe-chip vxe-warn">تجريبي</span> : undefined}
    >
      {demo ? (
        <ul className="space-y-2 text-sm">
          {DEMO_GOALS.map((g) => {
            const pct =
              g.target && g.actual != null ? Math.round((100 * g.actual) / g.target) : null;
            return (
              <li key={g.name} className="space-y-1">
                <div className="flex justify-between gap-2">
                  <span>
                    {g.name}{" "}
                    <span className="text-xs text-[var(--e-muted)]">
                      · {g.owner} · وزن {g.weight}%
                    </span>
                  </span>
                  <span
                    className={cn(
                      "vxe-num font-semibold",
                      pct != null && pct >= 95 ? "text-[var(--e-good)]" : "text-[var(--e-warn)]",
                    )}
                  >
                    {fmtPct(pct)}
                  </span>
                </div>
                <div className="h-1.5 overflow-hidden rounded-full bg-[var(--e-line)]">
                  <div
                    className="h-full rounded-full bg-[var(--e-accent)]"
                    style={{ width: `${Math.min(pct ?? 0, 100)}%` }}
                  />
                </div>
              </li>
            );
          })}
        </ul>
      ) : plan ? (
        <ul className="space-y-2 text-sm">
          {plan.objectives.map((o) => (
            <li key={o.metric} className="space-y-1">
              <div className="flex justify-between gap-2">
                <span>
                  {o.title || METRIC[o.metric].label}{" "}
                  <span className="text-xs text-[var(--e-muted)]">
                    · وزن {o.weight}% · {fmtTarget(o.actual, o.metric)} من{" "}
                    {fmtTarget(o.target_cum, o.metric)}
                  </span>
                </span>
                <span
                  className={cn(
                    "vxe-num font-semibold",
                    pctTone(o.pct) === "good" ? "text-[var(--e-good)]" : "text-[var(--e-warn)]",
                  )}
                >
                  {o.state === "measured"
                    ? `${o.pct}%`
                    : o.state === "no_data"
                      ? "مفيش بيانات"
                      : "—"}
                </span>
              </div>
              <div className="h-1.5 overflow-hidden rounded-full bg-[var(--e-line)]">
                <div
                  className="h-full rounded-full bg-[var(--e-accent)]"
                  style={{ width: `${Math.min(o.pct ?? 0, 100)}%` }}
                />
              </div>
            </li>
          ))}
          <li>
            <Link to="/strategy-plan" className="text-xs underline">
              التوزيع على الموظفين والعملاء والخدمات ←
            </Link>
          </li>
        </ul>
      ) : (
        <p className="text-sm leading-7 text-[var(--e-tx2)]">
          مفيش خطة معتمدة للفترة دي.{" "}
          <Link to="/strategy-plan" className="underline">
            اعمل الخطة من «الأهداف والتوزيع»
          </Link>
          .
        </p>
      )}
    </Section>
  );
}

// ── pending decisions: links to the GM desk only ────────────────────────────────────────────────────────
function Decisions({ requested }: { requested?: Overview["requested_pending"] }) {
  const inbox = useQuery(gmInboxQuery);
  const tabs = DESK_TABS.filter((t) => t.tab !== "");
  return (
    <Section icon={ListChecks} title="القرارات المعلقة والأولويات">
      <div className="flex flex-wrap gap-2">
        {tabs.map((t) => {
          const n = tabCount(inbox.data, t.tab);
          return (
            <Link key={t.tab} to="/gm-desk" search={{ tab: t.tab } as never} className="vxe-btn">
              {t.label}
              <span className={cn("vxe-chip vxe-num", n ? "vxe-warn" : "")}>
                {inbox.data ? n : "…"}
              </span>
            </Link>
          );
        })}
      </div>
      {requested ? (
        <p className="text-xs text-[var(--e-muted)]">
          أسعار مطلوبة مستنية موافقة:{" "}
          <span className="vxe-num">{requested.held_sells + requested.price_approvals}</span>
          {requested.amend_approvals ? (
            <>
              {" "}
              · تعديلات مستنية: <span className="vxe-num">{requested.amend_approvals}</span>
            </>
          ) : null}{" "}
          — مش محسوبة في المبيعات، وتفاصيلها في مكتب المدير العام.
        </p>
      ) : null}
    </Section>
  );
}
