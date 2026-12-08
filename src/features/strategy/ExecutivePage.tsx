// «القيادة التنفيذية» — the first page of the Strategy Command Center (P8 step 4, owner 2026-11-28). Built from the
// owner's dark reference + written specification with the nine approved corrections (research document §17):
// no «total sales» card (confirmed + awaiting are parts of commercial sales), the three completion labels each as
// its own share of all bookings (never summed), supplier payables + our balance with suppliers (refunds due shown
// «منه») + insurance apart, customer accounts as four values, real data by default (the specification's demo
// figures only behind «بيانات تجريبية»), inside the existing menu, pending decisions = links to the GM desk.
// Every figure opens «إزاي اتحسب؟» (ExplainDrawer). Alerts: AlertsPanel = a summary + link to «التنبيهات والقرارات» (GM only).
// Look (owner 2026-11-29, «master-reference» + UI kit + tokens.json): hero header, six KPI cards, sales with the
// cumulative / daily chart, two donuts and the top customers, then profit · money · booking status, then alerts ·
// goals · decisions (links to the GM desk) · departments. Same figures, filters and drawers; nothing invented.
import { useMemo, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import {
  AlertTriangle,
  ArrowUpRight,
  Banknote,
  Building2,
  CalendarDays,
  ChartNoAxesColumnIncreasing,
  ChevronDown,
  CircleCheck,
  CircleX,
  ClipboardCheck,
  Coins,
  Crown,
  Download,
  Gauge,
  Gavel,
  Home,
  Hourglass,
  Landmark,
  Layers,
  Percent,
  RefreshCw,
  Target,
  TrendingUp,
  Trophy,
  UsersRound,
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
import { strategyTaxQuery } from "@/features/wht/form41";
import { ExplainDrawer, type DrawerTarget } from "./ExplainDrawer";
import { dailySeries, overviewCsv } from "./exec-look";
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
.vxe{--e-bg:var(--vx-bg);--e-card:var(--vx-surface);--e-sub:var(--vx-surface-2);--e-in:var(--vx-surface);--e-line:var(--vx-line);--e-accent:var(--vx-teal);
--e-tx:var(--vx-text);--e-tx2:var(--vx-text-2);--e-muted:var(--vx-muted);--e-good:var(--vx-success);--e-warn:var(--vx-warning);--e-bad:var(--vx-danger);--e-info:var(--vx-info);
font-family:"Cairo",var(--font-sans);color:var(--e-tx);background:var(--e-bg);border-radius:16px;padding:24px;display:grid;grid-template-columns:minmax(0,1fr);gap:24px}
.vxe>*{min-width:0}
.dark .vxe,.dark .vxe-drawer{--e-bg:var(--vx-bg);--e-card:var(--vx-surface);--e-sub:var(--vx-surface-2);--e-in:var(--vx-surface);--e-line:var(--vx-line);--e-accent:var(--vx-teal);
--e-tx:var(--vx-text);--e-tx2:var(--vx-text-2);--e-muted:var(--vx-muted);--e-good:var(--vx-success);--e-warn:var(--vx-warning);--e-bad:var(--vx-danger);--e-info:var(--vx-info)}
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

// The owner's tokens (tokens.json): dark under `.dark`, light by default; scoped to this page (`.vxx`), on top of
// EXEC_CSS which the other strategy pages share unchanged.
const LOOK_CSS = `
.vxx{--e-bg:var(--vx-bg);--e-card:var(--vx-surface);--e-sub:var(--vx-surface-2);--e-in:var(--vx-surface);--e-line:var(--vx-line);--e-accent:var(--vx-teal);
--e-tx:var(--vx-text);--e-tx2:var(--vx-text-2);--e-muted:var(--vx-muted);--e-good:var(--vx-success);--e-warn:var(--vx-warning);--e-bad:var(--vx-danger);--e-info:var(--vx-info);
--x-head:var(--vx-bg-2);--x-track:var(--vx-line);--x-grad:linear-gradient(145deg,#FFFFFF,#F4F4F4);--x-fade:var(--vx-bg);
--x-c1:#424242;--x-c2:#B07A00;--x-c3:#7E4FC0;--x-c4:#2F67C2;--x-c5:#6A57C0;--x-c6:#8A8A8A;
--x-shadow:0 4px 16px rgba(23,23,23,.07);gap:16px;padding:20px}
.dark .vxx{--e-bg:#0F0F0F;--e-card:#171717;--e-sub:#1F1F1F;--e-in:#141414;--e-line:#404040;--e-accent:#FF6A3D;
--e-tx:#F6F6F6;--e-tx2:#BEBEBE;--e-muted:#949494;--e-good:#32D69A;--e-warn:#FFD04D;--e-bad:#E97980;--e-info:#649CEC;
--x-head:#222222;--x-track:#2A2A2A;--x-grad:linear-gradient(145deg,#1F1F1F 0%,#141414 100%);--x-fade:#0F0F0F;
--x-c1:#FF6A3D;--x-c2:#FFD04D;--x-c3:#B983EB;--x-c4:#649CEC;--x-c5:#8B78DA;--x-c6:#666666;--x-shadow:0 4px 16px rgba(0,0,0,.2)}
.vxx .vxe-card{background:var(--x-grad);border-radius:14px;padding:16px;box-shadow:var(--x-shadow)}
.vxx .vxe-h2{font-size:18px;font-weight:700}
.vxx .vxe-field,.vxx .vxe-btn{min-height:44px;height:44px;border-radius:8px}
.vxx .vxe-kpi{background:var(--e-sub);border-radius:12px;padding:12px;gap:4px;min-height:44px}
.vxx .vxe-kpi .l{font-size:13px}
.vxx .vxe-kpi .v{font-size:20px}
.vxx .vxe-kpi.big .v{font-size:28px}
.vxx .vxe-row{min-height:44px;align-items:center}
.vxx-grid{display:grid;gap:12px;grid-template-columns:repeat(12,minmax(0,1fr))}
.vxx-grid>*{grid-column:1/-1;min-width:0}
@media(min-width:768px){.vxx .md-6{grid-column:span 6}}
@media(min-width:1280px){.vxx .xl-3{grid-column:span 3}.vxx .xl-4{grid-column:span 4}.vxx .xl-5{grid-column:span 5}.vxx .xl-6{grid-column:span 6}.vxx .xl-7{grid-column:span 7}.vxx .xl-8{grid-column:span 8}.vxx .xl-12{grid-column:span 12}}
/* header */
.vxx-hero{position:relative;overflow:hidden;min-height:100px;border-radius:14px;border:1px solid var(--e-line);background:var(--e-card);display:flex;align-items:center;justify-content:space-between;gap:16px;padding:14px 20px;flex-wrap:wrap}
.vxx-hero .art{position:absolute;inset-block:0;left:0;width:min(60%,720px);pointer-events:none}
.vxx-hero .art img{width:100%;height:100%;object-fit:cover;object-position:left center}
.vxx-hero .art::after{content:"";position:absolute;inset:0;background:linear-gradient(to right,transparent 0%,color-mix(in oklab,var(--x-fade) 25%,transparent) 35%,var(--x-fade) 75%)}
.vxx-hero .art .lt{display:block}.vxx-hero .art .dk{display:none}
.dark .vxx-hero .art .lt{display:none}.dark .vxx-hero .art .dk{display:block}
.vxx-hero>*:not(.art){position:relative}
.vxx-title{display:flex;align-items:center;gap:10px;font-size:28px;font-weight:800;line-height:1.25}
.vxx-title svg{width:30px;height:30px;color:#FFC928}
.vxx-brand{font-family:"Inter",var(--font-sans);font-weight:800;font-size:22px;letter-spacing:-.02em;line-height:1}
.vxx-brand b{color:var(--e-accent)}.vxx-brand small{display:block;font-size:9px;letter-spacing:.35em;font-weight:600;margin-top:2px;color:var(--e-tx2)}
.vxx-act{display:inline-flex;align-items:center;gap:8px;min-height:44px;padding:0 16px;border-radius:999px;border:1px solid var(--e-line);background:color-mix(in oklab,var(--e-card) 70%,transparent);color:var(--e-tx);font-size:13px;font-weight:600;backdrop-filter:blur(4px)}
.vxx-act:hover{border-color:var(--e-accent)}.vxx-act svg{width:18px;height:18px;color:var(--e-accent)}
.vxx-act:disabled{opacity:.6}
.vxx-act.on{background:color-mix(in oklab,var(--e-accent) 18%,transparent);border-color:var(--e-accent)}
/* KPI row: 6 / 3 / 2 */
.vxx-kpis{display:grid;gap:12px;grid-template-columns:repeat(2,minmax(0,1fr))}
@media(min-width:768px){.vxx-kpis{grid-template-columns:repeat(3,minmax(0,1fr))}}
@media(min-width:1280px){.vxx-kpis{grid-template-columns:repeat(6,minmax(0,1fr))}}
.vxx-top{all:unset;box-sizing:border-box;cursor:pointer;display:flex;flex-direction:column;justify-content:space-between;gap:6px;min-height:110px;padding:14px;border-radius:14px;border:1px solid var(--e-line);background:var(--x-grad);box-shadow:var(--x-shadow);min-width:0}
.vxx-top:hover{border-color:var(--e-accent)}
.vxx-top:focus-visible{outline:2px solid var(--e-accent);outline-offset:2px}
.vxx-top .l{display:flex;align-items:center;justify-content:space-between;gap:8px;font-size:14px;font-weight:600}
.vxx-top .l svg{width:22px;height:22px;color:var(--e-accent);flex:none}
.vxx-top{container-type:inline-size}
.vxx-top .v{font-family:"Inter",var(--font-sans);direction:ltr;unicode-bidi:isolate;text-align:center;font-size:clamp(14px,10.5cqi,26px);font-weight:700;line-height:1.15;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.vxx-top .s{font-size:12px;color:var(--e-tx2);text-align:center}
.vxx-ach{flex-direction:row;align-items:center}
.vxx-pill{display:inline-flex;align-items:center;gap:4px;border-radius:999px;padding:2px 10px;font-size:12px;font-weight:700;border:1px solid var(--e-line);color:var(--e-tx2)}
.vxx-pill.good{color:var(--e-good);border-color:color-mix(in oklab,var(--e-good) 45%,transparent);background:color-mix(in oklab,var(--e-good) 12%,transparent)}
.vxx-pill.warn{color:var(--e-warn);border-color:color-mix(in oklab,var(--e-warn) 50%,transparent);background:color-mix(in oklab,var(--e-warn) 12%,transparent)}
.vxx-pill.bad{color:var(--e-bad);border-color:color-mix(in oklab,var(--e-bad) 45%,transparent);background:color-mix(in oklab,var(--e-bad) 12%,transparent)}
/* sales */
.vxx-tabs{display:inline-flex;gap:4px;padding:4px;border-radius:10px;border:1px solid var(--e-line);background:var(--e-in)}
.vxx-tabs button{border-radius:8px;min-height:36px;padding:0 18px;font-size:13px;font-weight:600;color:var(--e-tx2)}
.vxx-tabs button[aria-selected=true]{background:var(--e-sub);color:var(--e-tx);box-shadow:inset 0 0 0 1px var(--e-line)}
.vxx-total{border-radius:12px;border:1px solid var(--e-line);background:var(--e-sub);padding:14px;text-align:center}
.vxx-total .v{font-family:"Inter",var(--font-sans);direction:ltr;unicode-bidi:isolate;font-size:28px;font-weight:800}
.vxx-line{all:unset;box-sizing:border-box;cursor:pointer;display:flex;align-items:center;justify-content:space-between;gap:10px;min-height:48px;padding:0 14px;border-radius:10px;border:1px solid var(--e-line);background:var(--e-sub);font-size:14px;font-weight:600;width:100%}
.vxx-line:hover{border-color:var(--e-accent)}.vxx-line:focus-visible{outline:2px solid var(--e-accent)}
.vxx-line svg{width:20px;height:20px;flex:none}
.vxx-bar{all:unset;box-sizing:border-box;cursor:pointer;display:grid;grid-template-columns:minmax(0,1.2fr) minmax(0,1.6fr) 3.2rem auto;align-items:center;gap:10px;min-height:44px;padding:0 6px;border-radius:8px;width:100%;font-size:13px}
.vxx-bar:hover{background:color-mix(in oklab,var(--e-accent) 8%,transparent)}
.vxx-bar:focus-visible{outline:2px solid var(--e-accent)}
.vxx-track{height:10px;border-radius:999px;background:var(--x-track);overflow:hidden}
.vxx-track i{display:block;height:100%;border-radius:999px;background:var(--e-accent)}
.vxx-legend button{display:flex;align-items:center;gap:8px;width:100%;min-height:36px;border-radius:6px;padding:0 4px;font-size:13px}
.vxx-legend button:hover{background:color-mix(in oklab,var(--e-accent) 8%,transparent)}
.vxx-legend i{width:10px;height:10px;border-radius:999px;flex:none}
/* groups inside «النقد والتحصيل» */
.vxx-grp{display:grid;gap:8px;grid-template-columns:repeat(auto-fit,minmax(9.5rem,1fr))}
.vxx-sub{border-radius:12px;border:1px solid var(--e-line);padding:10px;display:grid;gap:8px;background:color-mix(in oklab,var(--e-sub) 45%,transparent)}
.vxx-sub>h3{font-size:14px;font-weight:700;display:flex;align-items:center;gap:6px}
.vxx-sub>h3 svg{width:18px;height:18px;color:var(--e-accent)}
.vxx-link{display:flex;align-items:center;justify-content:space-between;gap:10px;min-height:48px;padding:0 14px;border-radius:10px;border:1px solid var(--e-line);background:var(--e-sub);font-size:14px;font-weight:600}
.vxx-link:hover{border-color:var(--e-accent)}
@media(max-width:767px){.vxx{padding:12px}.vxx-title{font-size:22px}.vxx-top .v{font-size:clamp(14px,10.5cqi,20px)}.vxx-hero .art{width:100%;opacity:.45}
.vxx-bar{grid-template-columns:minmax(0,1fr) auto auto;row-gap:2px}.vxx-bar .vxx-track{grid-column:1/-1;order:9}}
`;

const SEG_COLORS = [
  "var(--x-c1)",
  "var(--x-c2)",
  "var(--x-c3)",
  "var(--x-c4)",
  "var(--x-c5)",
  "var(--x-c6)",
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
  const exportReport = () => {
    if (!data) return;
    const blob = new Blob([overviewCsv(data)], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `القيادة التنفيذية ${data.from} - ${data.as_of}${demo ? " (تجريبي)" : ""}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="vxe vxx" dir="rtl">
      <style>{EXEC_CSS}</style>
      <style>{LOOK_CSS}</style>
      <header className="vxx-hero">
        <div className="art" aria-hidden="true">
          <img className="dk" src="/brand/executive-hero-dark.webp" alt="" />
          <img className="lt" src="/brand/executive-hero-light.webp" alt="" />
        </div>
        <div className="min-w-0 space-y-1">
          <nav
            className="flex items-center gap-1.5 text-xs font-semibold text-[var(--e-accent)]"
            aria-label="مكانك"
          >
            <Link
              to="/workspace"
              aria-label="الرئيسية"
              className="inline-grid size-6 place-items-center rounded hover:underline"
            >
              <Home className="size-4" aria-hidden />
            </Link>
            <span aria-hidden>‹</span>
            مركز القيادة الاستراتيجية
          </nav>
          <h1 className="vxx-title">
            <Crown aria-hidden /> القيادة التنفيذية
          </h1>
          <p className="max-w-[62ch] text-sm text-[var(--e-tx2)]">
            لوحة قرار للمدير العام: المبيعات والربح والتحصيل والحجوزات. كل رقم بيفتح «إزاي اتحسب؟»
            بالحجوزات والمستندات اللي وراه.
          </p>
          <div className="flex flex-wrap items-center gap-2 pt-1">
            {demo ? <span className="vxx-pill warn">بيانات تجريبية (Demo Data)</span> : null}
            {data?.source === "snapshot" ? (
              <span className="vxx-pill">شهر مقفول — نسخة {data.version}</span>
            ) : null}
            {data && data.quality === "partial" ? (
              <span className="vxx-pill warn">فيه بيانات ناقصة</span>
            ) : null}
          </div>
        </div>
        <div className="flex flex-col items-end gap-3">
          <div className="vxx-brand hidden sm:block" aria-hidden="true">
            Valley<b>X</b>
            <small>TRAVEL</small>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className="vxx-act"
              onClick={() => {
                void live.refetch();
                void salesRows.refetch();
              }}
              disabled={demo || live.isFetching}
            >
              <RefreshCw className={cn(live.isFetching && "animate-spin")} aria-hidden />
              تحديث البيانات
            </button>
            <button type="button" className="vxx-act" onClick={exportReport} disabled={!data}>
              <Download aria-hidden />
              تصدير التقرير
            </button>
          </div>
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

// ── filters ────────────────────────────────────────────────────────────────────────────────────────────
function FilterBar(p: {
  kind: PeriodKind;
  setKind: (k: PeriodKind) => void;
  custom: { from: string; to: string };
  setCustom: (c: { from: string; to: string }) => void;
  asOf: string;
  demo: boolean;
  setDemo: (v: boolean) => void;
}) {
  const plan = useQuery(planProgressQuery(null, p.asOf, !p.demo));
  const kinds: [PeriodKind, string][] = [
    ["month", "الشهر الحالي"],
    ["quarter", "الربع الحالي"],
    ["year", "السنة الحالية"],
    ["custom", "فترة مخصصة / موسم"],
  ];
  const label = "grid min-w-[10rem] flex-1 gap-1 text-xs font-semibold text-[var(--e-tx2)]";
  return (
    <div className="vxe-card sticky top-14 z-10 flex flex-wrap items-end gap-3 !py-3">
      <label className={label}>
        الفترة
        <span className="relative">
          <select
            className="vxe-field w-full appearance-none pe-8"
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
          <label className={label}>
            من
            <input
              type="date"
              className="vxe-field vxe-num"
              value={p.custom.from}
              onChange={(e) => p.setCustom({ ...p.custom, from: e.target.value })}
            />
          </label>
          <label className={label}>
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
      <div className={label}>
        حتى تاريخ
        <span className="vxe-field vxe-num inline-flex items-center justify-between gap-2">
          {p.asOf}
          <CalendarDays className="size-4 text-[var(--e-accent)]" aria-hidden />
        </span>
      </div>
      <label className={label}>
        النطاق
        <span className="relative">
          <select
            className="vxe-field w-full appearance-none pe-8"
            disabled
            title="الإدارات لسه متسجلتش في النظام"
          >
            <option>الشركة كلها</option>
          </select>
          <Layers
            className="pointer-events-none absolute end-2 top-3.5 size-4 text-[var(--e-accent)]"
            aria-hidden
          />
        </span>
      </label>
      <div className={label}>
        حالة الخطة
        <span className="vxe-field inline-flex items-center gap-2">
          {p.demo || plan.data ? (
            <CircleCheck className="size-4 shrink-0 text-[var(--e-good)]" aria-hidden />
          ) : null}
          <span className="truncate">
            {p.demo
              ? "خطة معتمدة (تجريبي)"
              : plan.data
                ? `${plan.data.name} — نسخة ${plan.data.version}`
                : "مفيش خطة معتمدة"}
          </span>
        </span>
      </div>
      <button
        type="button"
        className={cn("vxx-act", p.demo && "on")}
        aria-pressed={p.demo}
        onClick={() => p.setDemo(!p.demo)}
      >
        <ChartNoAxesColumnIncreasing aria-hidden />
        بيانات تجريبية
      </button>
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
      <TopKpis d={d} demo={demo} plan={plan.data ?? null} open={open} />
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
      <div className="vxx-grid">
        <Sales
          d={d}
          period={period}
          asOf={asOf}
          daily={daily}
          demo={demo}
          open={open}
          className="xl-7"
        />
        <div className="vxx-grid xl-5 content-start">
          <Donut
            className="md-6"
            title="توزيع المبيعات حسب نوع العميل"
            total={d.commercial_sales}
            items={d.by_segment
              .filter((s) => s.sales > 0)
              .map((s) => ({ key: s.segment, label: SEGMENT_LABEL[s.segment], value: s.sales }))}
            onPick={(k, l, v) =>
              open({ key: "commercial_sales", value: money(v), filter: { segment: k }, slice: l })
            }
          />
          <Donut
            className="md-6"
            title="توزيع المبيعات حسب نوع الخدمة"
            total={d.commercial_sales}
            items={d.by_service
              .filter((s) => s.sales > 0)
              .map((s) => ({ key: s.service, label: serviceLabel(s.service), value: s.sales }))}
            onPick={(k, l, v) =>
              open({ key: "commercial_sales", value: money(v), filter: { service: k }, slice: l })
            }
          />
          <TopCustomers d={d} open={open} />
        </div>
      </div>
      <div className="vxx-grid">
        <Profit d={d} open={open} className="md-6 xl-3" />
        <Money d={d} open={open} className="xl-6" />
        <Completion d={d} open={open} className="md-6 xl-3" />
      </div>
      {!demo && (
        <div className="vxx-grid">
          <TaxCard from={period.from} to={asOf} className="xl-6" />
        </div>
      )}
      <div className="vxx-grid">
        <div className="md-6 xl-3 min-w-0">
          <AlertsPanel asOf={asOf} demo={demo} />
        </div>
        <Goals demo={demo} plan={plan.data ?? null} className="md-6 xl-3" />
        <Decisions requested={d.requested_pending} className="md-6 xl-3" />
        <Departments className="md-6 xl-3" />
      </div>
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
  className?: string | undefined;
  aside?: ReactNode;
}) {
  return (
    <section className={cn("vxe-card min-w-0 space-y-3", className)}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="vxe-h2 flex items-center gap-2">
          <Icon className="size-[22px] text-[var(--e-accent)]" strokeWidth={2} aria-hidden />
          {title}
        </h2>
        {aside}
      </div>
      {children}
    </section>
  );
}

// ── the six KPI cards ───────────────────────────────────────────────────────────────────────────────────
function TopKpi({
  icon,
  label,
  value,
  sub,
  onClick,
}: {
  icon: ReactNode;
  label: string;
  value: string;
  sub?: ReactNode;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className="vxx-top"
      onClick={onClick}
      aria-label={`${label}: ${value} — إزاي اتحسب؟`}
    >
      <span className="l">
        {label}
        {icon}
      </span>
      <span className="v" title={value}>
        {value}
      </span>
      {sub ? <span className="s">{sub}</span> : null}
    </button>
  );
}

function TopKpis({
  d,
  demo,
  plan,
  open,
}: {
  d: Overview;
  demo: boolean;
  plan: PlanProgress | null;
  open: Open;
}) {
  const p = d.profit;
  const f = d.finance;
  const margin = p ? share(p.profit_realized, f?.revenue_recognized ?? null) : null;
  return (
    <section className="vxx-kpis" aria-label="المؤشرات الرئيسية">
      <AchievementKpi demo={demo} plan={plan} />
      <TopKpi
        icon={<CalendarDays aria-hidden />}
        label="عدد الحجوزات"
        value={String(d.bookings_count)}
        sub={`${d.services_count} خدمة · ${d.new_customers} عميل جديد`}
        onClick={() => open({ key: "bookings_count", value: String(d.bookings_count) })}
      />
      <TopKpi
        icon={<Coins aria-hidden />}
        label="المبيعات التجارية"
        value={money(d.commercial_sales)}
        sub="حسب يوم إنشاء الحجز"
        onClick={() => open({ key: "commercial_sales", value: money(d.commercial_sales) })}
      />
      <TopKpi
        icon={<Wallet aria-hidden />}
        label="التحصيل المؤكد"
        value={f ? money(f.collections_confirmed) : "—"}
        sub={f ? "فلوس اتأكدت في الفترة" : "للحسابات والمدير العام"}
        onClick={() =>
          open({
            key: "collections_confirmed",
            value: f ? money(f.collections_confirmed) : "—",
          })
        }
      />
      <TopKpi
        icon={<ChartNoAxesColumnIncreasing aria-hidden />}
        label="الربح المحقق"
        value={p ? money(p.profit_realized) : "—"}
        sub={p ? "مجمل — خدمات بدأت في الفترة" : "محتاج صلاحية رؤية التكلفة"}
        onClick={() =>
          open({
            key: "profit_realized",
            value: p ? money(p.profit_realized) : "—",
            ...(p
              ? {
                  inputs: [
                    ["ربح الحجوزات", money(p.profit_booking)],
                    ["صافي الإضافات", money(p.additions_net)],
                  ] as [string, string][],
                }
              : {}),
          })
        }
      />
      <TopKpi
        icon={<Percent aria-hidden />}
        label="هامش الربح"
        value={fmtPct(margin)}
        sub="على الإيراد المعترف به"
        onClick={() =>
          open({
            key: "margin",
            value: fmtPct(margin),
            ...(p
              ? {
                  inputs: [
                    ["مجمل الربح المحقق", money(p.profit_realized)],
                    ["الإيراد المعترف به", money(f?.revenue_recognized)],
                  ] as [string, string][],
                }
              : {}),
          })
        }
      />
    </section>
  );
}

/** the plan's weighted achievement — never the collection rate; no approved plan → dashes */
function AchievementKpi({ demo, plan }: { demo: boolean; plan: PlanProgress | null }) {
  const a = demo ? achievement(DEMO_GOALS) : plan;
  const tone = !a
    ? ""
    : a.status === "on_track"
      ? "good"
      : a.status === "at_risk"
        ? "warn"
        : a.status === "behind"
          ? "bad"
          : "";
  return (
    <Link to="/strategy-plan" className="vxx-top vxx-ach" aria-label="الإنجاز العام — الخطة">
      <Ring value={a ? a.achievement : null} />
      <span className="grid min-w-0 flex-1 gap-1.5">
        <span className="l">
          الإنجاز العام
          <Target aria-hidden />
        </span>
        <span className="text-xs text-[var(--e-tx2)]">
          نسبة التغطية: <bdi className="vxe-num">{a ? fmtPct(a.coverage) : "—"}</bdi>
        </span>
        {a ? (
          <span className={cn("vxx-pill w-fit", tone)}>
            {STATUS_LABEL[a.status]}
            {demo ? " · تجريبي" : ""}
          </span>
        ) : (
          <span className="text-xs text-[var(--e-muted)]">مفيش خطة معتمدة — اعمل الخطة</span>
        )}
      </span>
    </Link>
  );
}

// ── sales ───────────────────────────────────────────────────────────────────────────────────────────────
function Sales({
  d,
  period,
  asOf,
  daily,
  demo,
  open,
  className,
}: {
  d: Overview;
  period: Period;
  asOf: string;
  daily: { day?: string | null; egp?: number | null }[];
  demo: boolean;
  open: Open;
  className?: string;
}) {
  const [mode, setMode] = useState<"cum" | "day">("cum");
  const avg = d.bookings_count ? Math.round(d.commercial_sales / d.bookings_count) : null;
  const target = demo ? 900_000 : null;
  const rows = useMemo(() => daily.map((r) => ({ day: r.day ?? null, egp: r.egp ?? 0 })), [daily]);
  const curve = useMemo(
    () =>
      mode === "cum"
        ? cumulative(rows, period.from, asOf, target, period.to)
        : dailySeries(rows, period.from, asOf, period.to).map((x) => ({ ...x, target: null })),
    [rows, mode, period.from, period.to, asOf, target],
  );
  const lines: {
    key: "supplier_confirmed_sales" | "sales_pending_supplier" | "sales_cancelled";
    label: string;
    v: number;
    icon: ReactNode;
    sub?: string;
  }[] = [
    {
      key: "supplier_confirmed_sales",
      label: "مؤكد من المورد",
      v: d.supplier_confirmed_sales,
      icon: <CircleCheck className="text-[var(--e-good)]" aria-hidden />,
      sub: fmtPct(share(d.supplier_confirmed_sales, d.commercial_sales)),
    },
    {
      key: "sales_pending_supplier",
      label: "مستني تأكيد المورد",
      v: d.sales_pending_supplier,
      icon: <Hourglass className="text-[var(--e-warn)]" aria-hidden />,
      sub: fmtPct(share(d.sales_pending_supplier, d.commercial_sales)),
    },
    {
      key: "sales_cancelled",
      label: "قيمة الملغي (لوحده)",
      v: d.sales_cancelled,
      icon: <CircleX className="text-[var(--e-bad)]" aria-hidden />,
      sub: `${d.cancelled_services} خدمة${d.cancelled_without_value ? ` · ${d.cancelled_without_value} من غير قيمة` : ""}`,
    },
  ];
  return (
    <Section
      icon={TrendingUp}
      title="المبيعات التجارية"
      className={className}
      aside={
        <div className="vxx-tabs" role="tablist" aria-label="شكل الرسم">
          <button
            type="button"
            role="tab"
            aria-selected={mode === "cum"}
            onClick={() => setMode("cum")}
          >
            تراكمي
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === "day"}
            onClick={() => setMode("day")}
          >
            يومي
          </button>
        </div>
      }
    >
      <div className="grid gap-3 lg:grid-cols-[minmax(0,15rem)_minmax(0,1fr)]">
        <div className="grid content-start gap-2">
          <button
            type="button"
            className="vxx-total w-full"
            onClick={() => open({ key: "commercial_sales", value: money(d.commercial_sales) })}
          >
            <div className="text-xs font-semibold text-[var(--e-tx2)]">
              إجمالي المبيعات التجارية
            </div>
            <div className="v">{money(d.commercial_sales)}</div>
          </button>
          <button
            type="button"
            className="vxx-line"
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
          >
            <span className="flex items-center gap-2">
              <Gauge className="text-[var(--e-accent)]" aria-hidden /> متوسط قيمة الحجز
            </span>
            <bdi className="vxe-num">{money(avg)}</bdi>
          </button>
          {lines.map((l) => (
            <button
              key={l.key}
              type="button"
              className="vxx-line"
              onClick={() => open({ key: l.key, value: money(l.v) })}
            >
              <span className="flex min-w-0 items-center gap-2">
                {l.icon}
                <span className="min-w-0">
                  {l.label}
                  {l.sub ? (
                    <span className="block text-[11px] font-normal text-[var(--e-muted)]">
                      {l.sub}
                    </span>
                  ) : null}
                </span>
              </span>
              <bdi className="vxe-num">{money(l.v)}</bdi>
            </button>
          ))}
        </div>
        <div className="min-w-0">
          <div className="mb-1 flex items-center justify-between text-xs text-[var(--e-muted)]">
            <span>
              {mode === "cum" ? "المبيعات التراكمية" : "المبيعات كل يوم"}
              {target && mode === "cum" ? " مقابل المستهدف" : ""}
            </span>
            {!target ? <span>مفيش مستهدف معتمد</span> : null}
          </div>
          <div className="h-64" dir="ltr">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart
                data={curve}
                onClick={() => open({ key: "commercial_sales", value: money(d.commercial_sales) })}
                margin={{ left: 0, right: 8, top: 8, bottom: 0 }}
              >
                <defs>
                  <linearGradient id="vxxArea" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="var(--e-accent)" stopOpacity={0.4} />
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
                    n === "actual" ? (mode === "cum" ? "الفعلي" : "مبيعات اليوم") : "المستهدف",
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
                  strokeWidth={2.5}
                  fill="url(#vxxArea)"
                  connectNulls={false}
                />
                {target && mode === "cum" ? (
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
    </Section>
  );
}

function Donut({
  title,
  total,
  items,
  onPick,
  className,
}: {
  title: string;
  total: number;
  items: { key: string; label: string; value: number }[];
  onPick: (key: string, label: string, value: number) => void;
  className?: string;
}) {
  return (
    <section className={cn("vxe-card min-w-0", className)}>
      <h2 className="mb-2 text-sm font-bold">{title}</h2>
      {items.length ? (
        <div className="flex items-center gap-3">
          <div className="relative size-32 shrink-0" dir="ltr">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={items}
                  dataKey="value"
                  nameKey="label"
                  innerRadius="66%"
                  outerRadius="100%"
                  startAngle={90}
                  endAngle={-270}
                  stroke="none"
                  isAnimationActive={false}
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
            <div className="pointer-events-none absolute inset-0 grid place-content-center text-center">
              <span className="vxe-num text-[10px] text-[var(--e-tx2)]">EGP</span>
              <span className="vxe-num text-sm font-bold">{fmtCompact(total)}</span>
            </div>
          </div>
          <ul className="vxx-legend min-w-0 flex-1">
            {items.map((it, i) => (
              <li key={it.key}>
                <button type="button" onClick={() => onPick(it.key, it.label, it.value)}>
                  <i style={{ background: SEG_COLORS[i % SEG_COLORS.length] }} aria-hidden />
                  <span className="min-w-0 flex-1 truncate text-start">{it.label}</span>
                  <bdi className="vxe-num text-xs font-semibold">
                    {fmtPct(share(it.value, total))}
                  </bdi>
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <p className="text-sm text-[var(--e-muted)]">مفيش مبيعات في الفترة.</p>
      )}
    </section>
  );
}

function TopCustomers({ d, open }: { d: Overview; open: Open }) {
  const top = d.top_customers.slice(0, 5);
  return (
    <Section icon={Trophy} title="أكبر العملاء (حسب قيمة البيع)">
      {top.length ? (
        <div>
          {top.map((c) => {
            const pct = share(c.sales, d.commercial_sales);
            return (
              <button
                key={c.id}
                type="button"
                className="vxx-bar"
                onClick={() =>
                  open({
                    key: "commercial_sales",
                    value: money(c.sales),
                    filter: { customer: c.id },
                    slice: c.name,
                  })
                }
              >
                <span className="min-w-0 truncate font-semibold" title={c.name}>
                  {c.name}
                  <span className="block text-[11px] font-normal text-[var(--e-muted)]">
                    {SEGMENT_LABEL[c.segment]} · {c.bookings} حجز
                  </span>
                </span>
                <span className="vxx-track" aria-hidden>
                  <i style={{ width: `${Math.max(2, Math.min(100, pct ?? 0))}%` }} />
                </span>
                <bdi className="vxe-num text-xs text-[var(--e-tx2)]">{fmtPct(pct)}</bdi>
                <bdi className="vxe-num text-xs font-semibold">{money(c.sales)}</bdi>
              </button>
            );
          })}
        </div>
      ) : (
        <p className="text-sm text-[var(--e-muted)]">مفيش مبيعات في الفترة.</p>
      )}
    </Section>
  );
}

// ── profit ──────────────────────────────────────────────────────────────────────────────────────────────
function Profit({ d, open, className }: { d: Overview; open: Open; className?: string }) {
  const p = d.profit;
  if (!p)
    return (
      <Section icon={TrendingUp} title="الربح والهامش" className={className}>
        <p className="text-sm text-[var(--e-muted)]">أرقام الربح محتاجة صلاحية رؤية التكلفة.</p>
      </Section>
    );
  const revenue = d.finance?.revenue_recognized ?? null;
  const margin = share(p.profit_realized, revenue);
  return (
    <Section icon={TrendingUp} title="الربح والهامش" className={className}>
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
function Money({ d, open, className }: { d: Overview; open: Open; className?: string }) {
  const f = d.finance;
  const r = d.receivables;
  const s = d.payables;
  if (!f || !r)
    return (
      <Section icon={Wallet} title="النقد والتحصيل والحسابات" className={className}>
        <p className="text-sm text-[var(--e-muted)]">الأرقام المالية للحسابات والمدير العام.</p>
      </Section>
    );
  return (
    <Section icon={Wallet} title="النقد والتحصيل والحسابات" className={className}>
      <Group title="السيولة والتحصيل" icon={Landmark}>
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
      <Group title="التحصيل" icon={Wallet}>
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
      <div className="grid gap-3 2xl:grid-cols-2">
        <Group title="مستحقات العملاء" icon={UsersRound}>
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
          <Group title="مستحقات الموردين" icon={Building2}>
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
      </div>
    </Section>
  );
}

// ── booking status: three labels, each its own share, never summed (K2) ────────────────────────────────
function Completion({ d, open, className }: { d: Overview; open: Open; className?: string }) {
  const c = d.completion;
  const cards: { key: string; label: string; n: number | null | undefined }[] = [
    { key: "ops_done", label: "مكتمل تشغيلياً", n: c.ops_done },
    { key: "fin_settled", label: "مكتمل مالياً", n: c.fin_settled },
    { key: "completed", label: "مكتمل ومسوّى", n: c.completed },
  ];
  return (
    <Section icon={CalendarDays} title="حالة الحجوزات" className={className}>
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

// ── the 3% withholding (owner 2026-11-30: «حوار الضرائب ده خليه يتسمع في كل حاجة») ─────────────────────────────────
function TaxCard({ from, to, className }: { from: string; to: string; className?: string }) {
  const q = useQuery(strategyTaxQuery(from, to));
  const go = useNavigate();
  const t = q.data;
  if (!t) return null;
  const toForm = () => void go({ to: "/wht-form41" });
  return (
    <Section icon={Landmark} title="الضرائب — الخصم تحت حساب الضريبة" className={className}>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Kpi label="خصمناه من الموردين" value={money(t.supplier_withheld)} sub="في الفترة" onClick={toForm} />
        <Kpi
          label="أمانات لسه ما اتوردتش"
          value={money(t.supplier_held)}
          sub="فلوس الموردين للضرايب — مش علينا"
          tone={t.supplier_held > 0 ? "warn" : undefined}
          onClick={toForm}
        />
        <Kpi label="العملاء خصموه مننا" value={money(t.customer_withheld)} sub="في الفترة — محسوب في التحصيل" onClick={toForm} />
        <Kpi
          label="رصيدنا عند الضرايب"
          value={money(t.customer_balance)}
          sub={t.notices_missing > 0 ? `إشعارات لسه ما وصلتش ${money(t.notices_missing)}` : "بيتخصم من إقرار الشركة"}
          tone={t.notices_missing > 0 ? "warn" : "good"}
          onClick={toForm}
        />
      </div>
      <p className="text-xs text-[var(--e-muted)]">
        مش مصروف ولا إيراد: الموردين بنوردلهم الخصم، والعملاء بيوردوه لحسابنا. خصم العميل بيتحسب في التحصيل لكن مش في السيولة.
      </p>
    </Section>
  );
}

// ── goals ───────────────────────────────────────────────────────────────────────────────────────────────
function Goals({
  demo,
  plan,
  className,
}: {
  demo: boolean;
  plan: PlanProgress | null;
  className?: string;
}) {
  return (
    <Section
      icon={Target}
      title="الأهداف"
      className={className}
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

function Ring({ value }: { value: number | null }) {
  const v = value ?? 0;
  const c = 2 * Math.PI * 34;
  return (
    <span className="relative inline-grid size-[84px] shrink-0 place-items-center">
      <svg viewBox="0 0 80 80" className="absolute inset-0 size-full -rotate-90" aria-hidden>
        <circle cx="40" cy="40" r="34" fill="none" stroke="var(--x-track)" strokeWidth="8" />
        {value != null ? (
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
        ) : null}
      </svg>
      <bdi className="vxe-num text-lg font-bold">{fmtPct(value)}</bdi>
    </span>
  );
}

function Group({
  title,
  icon: Icon,
  children,
}: {
  title: string;
  icon: typeof Target;
  children: ReactNode;
}) {
  return (
    <div className="vxx-sub">
      <h3>
        <Icon aria-hidden /> {title}
      </h3>
      <div className="vxx-grp">{children}</div>
    </div>
  );
}

// ── pending decisions: links to the GM desk only (no checkboxes, nothing decided here) ──────────────────
function Decisions({
  requested,
  className,
}: {
  requested?: Overview["requested_pending"] | undefined;
  className?: string;
}) {
  const inbox = useQuery(gmInboxQuery);
  const tabs = DESK_TABS.filter((t) => t.tab !== "");
  return (
    <Section icon={Gavel} title="قرارات ومعاينات" className={className}>
      <div className="grid gap-2">
        {tabs.map((t) => {
          const n = tabCount(inbox.data, t.tab);
          return (
            <Link key={t.tab} to="/gm-desk" search={{ tab: t.tab } as never} className="vxx-link">
              <span className="flex items-center gap-2">
                <ArrowUpRight className="size-4 text-[var(--e-accent)]" aria-hidden />
                {t.label}
              </span>
              <span className={cn("vxx-pill vxe-num", n ? "warn" : "")}>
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

// ── departments: not registered in the system yet — no figures are made up ─────────────────────────────
function Departments({ className }: { className?: string }) {
  return (
    <Section icon={Building2} title="أداء الإدارات (مختصر)" className={className}>
      <p className="text-sm leading-7 text-[var(--e-tx2)]">
        الإدارات لسه متسجلتش في النظام، فمفيش أرقام بالإدارة. الأرقام المتاحة دلوقتي بالموظف
        والعميل:
      </p>
      <div className="grid gap-2">
        <Link to="/staff-performance" className="vxx-link">
          <span className="flex items-center gap-2">
            <UsersRound className="size-4 text-[var(--e-accent)]" aria-hidden /> أداء الموظفين
          </span>
          <ArrowUpRight className="size-4" aria-hidden />
        </Link>
        <Link to="/customers-analysis" className="vxx-link">
          <span className="flex items-center gap-2">
            <Coins className="size-4 text-[var(--e-accent)]" aria-hidden /> تحليل العملاء
          </span>
          <ArrowUpRight className="size-4" aria-hidden />
        </Link>
        <Link to="/booking-completion" className="vxx-link">
          <span className="flex items-center gap-2">
            <ClipboardCheck className="size-4 text-[var(--e-accent)]" aria-hidden /> كشف الحجوزات
          </span>
          <ArrowUpRight className="size-4" aria-hidden />
        </Link>
      </div>
    </Section>
  );
}
