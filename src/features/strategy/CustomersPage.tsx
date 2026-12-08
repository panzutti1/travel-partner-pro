// «تحليل العملاء» — Strategy Command Center (owner 2026-11-29, on screen: ranking + concentration and risk + who
// grows / shrinks + segments × services; a side panel per customer; GM only; compared with the period just before,
// same length, measured to the same day). Figures follow «القيادة التنفيذية» exactly (public.strategy_customers):
// the customers' profit + supplier-side additions = the executive realized profit.
// Look: the owner's «Customer Analytics» reference + specification (2026-11-29) — dark petrol-teal, hero header,
// six KPI cards, performance bars + concentration donut, quick insights, segments, ranking. Same data and rules.
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import {
  ArrowDown,
  ArrowDownRight,
  ArrowUp,
  ArrowUpRight,
  Award,
  Building2,
  CalendarDays,
  ChartNoAxesColumnIncreasing,
  ChartNoAxesCombined,
  Check,
  ChevronDown,
  Coins,
  Download,
  ExternalLink,
  Home,
  Landmark,
  Layers,
  Lightbulb,
  Percent,
  PieChart as PieIcon,
  RefreshCw,
  Search,
  ShieldAlert,
  Star,
  Target,
  TrendingDown,
  TrendingUp,
  UserRound,
  Users,
  UsersRound,
  Wallet,
} from "lucide-react";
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
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { useStackLabels } from "@/lib/stack-table";
import { cn } from "@/lib/utils";
import { customerDetailQuery, customersQuery, type Segment } from "./api";
import { EXEC_CSS } from "./ExecutivePage";
import {
  MOVE_LABEL,
  PERF_LABEL,
  bySegment,
  change,
  concentration,
  donutSlices,
  filterRows,
  margin,
  mixGrid,
  moveOf,
  movers,
  pct,
  perfBars,
  quickInsights,
  rankingCsv,
  sortRows,
  totals,
  type CustomerRow,
  type CustomersData,
  type Move,
  type Movers,
  type PerfMetric,
  type SortKey,
} from "./customers";
import {
  SEGMENT_LABEL,
  asOfDate,
  cairoToday,
  fmtCompact,
  fmtMoney,
  periodRange,
  serviceLabel,
  type Period,
  type PeriodKind,
} from "./model";

export const money = (v: number | null | undefined) => fmtMoney(v ?? null);
export const dayText = (d: string | null | undefined) =>
  d ? d.split("-").reverse().join("/") : "—";

/* The owner's tokens (dark) and a light mapping, on top of EXEC_CSS's `.vxe` (scoped to this page). */
const CUST_CSS = `
.vxc{--e-bg:var(--vx-bg);--e-card:var(--vx-surface);--e-sub:var(--vx-surface-2);--e-in:var(--vx-surface);--e-line:var(--vx-line);--e-accent:var(--vx-teal);--c-act:var(--vx-teal);
--c-head:var(--vx-bg-2);--c-alt:var(--vx-surface-2);--c-hover:var(--vx-bg-2);--c-div:var(--vx-divider);--c-track:var(--vx-line);--c-grad:linear-gradient(145deg,#FFFFFF,#EEF6F6);
--e-tx:var(--vx-text);--e-tx2:var(--vx-text-2);--e-muted:var(--vx-muted);--e-good:var(--vx-success);--e-warn:var(--vx-warning);--e-bad:var(--vx-danger);--c-purple:#7E4FC0;--c-blue:#2F67C2;
--c-shadow:0 4px 16px rgba(5,40,45,.08);--c-hero-fade:var(--vx-bg);gap:16px;padding:20px;background:var(--e-bg)}
.dark .vxc{--e-bg:#0F0F0F;--e-card:#171717;--e-sub:#1F1F1F;--e-in:#141414;--e-line:#404040;--e-accent:#FF6A3D;--c-act:#FF6A3D;
--c-head:#222222;--c-alt:#171717;--c-hover:#282828;--c-div:#2D2D2D;--c-track:#2A2A2A;--c-grad:linear-gradient(145deg,#1F1F1F 0%,#141414 100%);
--e-tx:#F6F6F6;--e-tx2:#BEBEBE;--e-muted:#949494;--e-good:#32D69A;--e-warn:#FFD04D;--e-bad:#E97980;--c-purple:#B983EB;--c-blue:#649CEC;
--c-shadow:0 4px 16px rgba(0,0,0,.18);--c-hero-fade:#0F0F0F}
.vxc .vxe-card{background:var(--e-card);border-color:var(--e-line);border-radius:14px;box-shadow:var(--c-shadow);padding:16px}
.vxc .vxe-h2{font-size:18px;font-weight:700;display:flex;align-items:center;gap:8px}
.vxc .vxe-h2 svg{color:var(--e-accent);width:22px;height:22px}
.vxc .vxe-field{height:40px;border-radius:8px;background:var(--e-in);border-color:var(--e-line);font-size:13px}
.vxc .vxe-field:focus-visible{border-color:var(--c-act);outline:2px solid var(--c-act);outline-offset:1px}
/* header */
.vxc-hero{position:relative;overflow:hidden;min-height:100px;border-radius:14px;border:1px solid var(--e-line);background:var(--e-card);display:flex;align-items:center;justify-content:space-between;gap:16px;padding:14px 20px;flex-wrap:wrap}
.vxc-hero .art{position:absolute;inset-block:0;left:0;width:min(62%,760px);pointer-events:none}
.vxc-hero .art img{width:100%;height:100%;object-fit:cover;object-position:left center}
.vxc-hero .art::after{content:"";position:absolute;inset:0;background:linear-gradient(to right,transparent 0%,color-mix(in oklab,var(--c-hero-fade) 25%,transparent) 35%,var(--c-hero-fade) 75%)}
.vxc-hero .art .lt{display:block}.vxc-hero .art .dk{display:none}
.dark .vxc-hero .art .lt{display:none}.dark .vxc-hero .art .dk{display:block}
.vxc-hero>*:not(.art){position:relative}
.vxc-crumb{display:flex;align-items:center;gap:6px;font-size:12px;font-weight:600;color:var(--e-accent)}
.vxc-title{display:flex;align-items:center;gap:10px;font-size:28px;font-weight:800;line-height:1.25;margin:2px 0}
.vxc-title svg{width:30px;height:30px;color:var(--e-accent)}
.vxc-brand{font-family:"Inter",var(--font-sans);font-weight:800;font-size:22px;letter-spacing:-.02em;line-height:1;color:var(--e-tx)}
.vxc-brand b{color:var(--e-accent)}.vxc-brand small{display:block;font-size:9px;letter-spacing:.35em;font-weight:600;margin-top:2px;color:var(--e-tx2)}
.vxc-act{display:inline-flex;align-items:center;gap:8px;height:38px;padding:0 16px;border-radius:999px;border:1px solid var(--e-line);background:color-mix(in oklab,var(--e-card) 70%,transparent);color:var(--e-tx);font-size:13px;font-weight:600;backdrop-filter:blur(4px)}
.vxc-act:hover{border-color:var(--c-act)}.vxc-act svg{width:18px;height:18px;color:var(--e-accent)}
.vxc-act:disabled{opacity:.6}
/* filters */
.vxc-filters{display:flex;flex-wrap:wrap;align-items:end;gap:12px;padding:12px 16px}
.vxc-filters label,.vxc-filters .f{display:grid;gap:4px;font-size:12px;font-weight:600;color:var(--e-tx2);min-width:180px}
/* kpi */
.vxc-kpis{display:grid;gap:12px;grid-template-columns:repeat(2,minmax(0,1fr))}
@media(min-width:768px){.vxc-kpis{grid-template-columns:repeat(3,minmax(0,1fr))}}
@media(min-width:1280px){.vxc-kpis{grid-template-columns:repeat(6,minmax(0,1fr))}}
.vxc-kpi{display:flex;flex-direction:column;justify-content:space-between;gap:6px;min-height:114px;padding:14px;border-radius:14px;border:1px solid var(--e-line);background:var(--c-grad);box-shadow:var(--c-shadow);min-width:0}
.vxc-kpi .l{display:flex;align-items:center;justify-content:space-between;gap:8px;font-size:14px;font-weight:600;color:var(--e-tx)}
.vxc-kpi .l svg{width:22px;height:22px;color:var(--e-accent);flex:none}
.vxc-kpi{container-type:inline-size}
.vxc-kpi .v{font-family:"Inter",var(--font-sans);direction:ltr;unicode-bidi:isolate;text-align:end;font-size:clamp(14px,10.5cqi,26px);font-weight:700;line-height:1.15;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.vxc-kpi .s{font-size:12px;color:var(--e-tx2)}
.vxc-pill{display:inline-flex;align-items:center;gap:4px;border-radius:999px;padding:2px 10px;font-size:12px;font-weight:700;font-family:"Inter",var(--font-sans)}
.vxc-pill.up{background:color-mix(in oklab,var(--e-good) 16%,transparent);color:var(--e-good)}
.vxc-pill.down{background:color-mix(in oklab,var(--e-bad) 16%,transparent);color:var(--e-bad)}
/* main grid */
.vxc-main{display:grid;gap:16px;grid-template-columns:1fr}
@media(min-width:1280px){.vxc-main{grid-template-columns:minmax(0,62fr) minmax(0,38fr)}}
.vxc-col{display:grid;grid-template-columns:minmax(0,1fr);gap:16px;align-content:start;min-width:0}
.vxc-col>*,.vxc-main>*{min-width:0;max-width:100%}
.vxc-tabs{display:flex;flex-wrap:wrap;gap:4px;padding:4px;border-radius:999px;border:1px solid var(--e-line);background:var(--e-in);width:max-content;max-width:100%}
.vxc-tabs button{border-radius:999px;padding:6px 16px;font-size:13px;font-weight:600;color:var(--e-tx2)}
.vxc-tabs button[aria-selected=true]{background:linear-gradient(90deg,#00C5B8,#38F0DE);color:#03262A;box-shadow:0 0 12px rgba(0,217,203,.12)}
.vxc-bars{border-radius:12px;border:1px solid var(--e-line);background:var(--e-in);padding:8px 12px}
.vxc-bar{all:unset;box-sizing:border-box;cursor:pointer;display:grid;grid-template-columns:minmax(0,1.3fr) auto minmax(0,1.6fr) 3.2rem;align-items:center;gap:12px;padding:7px 4px;border-radius:8px;width:100%;font-size:13px}
.vxc-bar:hover{background:var(--c-hover)}
.vxc-bar:focus-visible{outline:2px solid var(--c-act)}
.vxc-bar .n{display:flex;align-items:center;gap:8px;min-width:0;font-weight:600}
.vxc-bar .n span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.vxc-bar .n svg{width:16px;height:16px;color:var(--e-tx2);flex:none}
.vxc-track{height:10px;border-radius:999px;background:var(--c-track);overflow:hidden;direction:ltr}
.vxc-track i{display:block;height:100%;border-radius:999px;background:var(--e-accent)}
.vxc-track.rtl{direction:rtl}
.vxc-mini{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}
.vxc-mk{display:flex;align-items:center;justify-content:space-between;gap:10px;border-radius:12px;border:1px solid var(--e-line);background:var(--c-grad);padding:12px}
.vxc-mk .t{font-size:12px;font-weight:600;color:var(--e-tx2)}
.vxc-mk .v{font-family:"Inter",var(--font-sans);font-size:20px;font-weight:700;color:var(--e-warn);direction:ltr;unicode-bidi:isolate}
.vxc-mk svg{width:24px;height:24px;color:var(--e-accent);flex:none}
.vxc-donut{display:grid;gap:12px;align-items:center;grid-template-columns:1fr}
@media(min-width:480px){.vxc-donut{grid-template-columns:180px minmax(0,1fr)}}
.vxc-legend li{display:flex;align-items:center;gap:8px;padding:4px 0;font-size:13px}
.vxc-legend i{width:10px;height:10px;border-radius:999px;flex:none}
.vxc-legend span{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.vxc-legend b{margin-inline-start:auto;font-family:"Inter",var(--font-sans);font-weight:700}
.vxc-ins{position:relative;overflow:hidden;border-radius:14px;border:1px solid var(--e-line);background:var(--c-grad);padding:14px 16px;min-height:120px}
.vxc-ins .bg{position:absolute;left:0;bottom:0;width:55%;height:100%;object-fit:cover;object-position:left bottom;opacity:.55;pointer-events:none;
-webkit-mask-image:linear-gradient(to right,#000 0%,transparent 95%);mask-image:linear-gradient(to right,#000 0%,transparent 95%)}
.vxc-ins>*:not(.bg){position:relative}
.vxc-ins h3{display:flex;align-items:center;gap:6px;font-size:15px;font-weight:700;margin:0 0 6px}
.vxc-ins h3 svg{width:20px;height:20px;color:#FFD04D}
.vxc-ins li{font-size:12.5px;line-height:1.8;color:var(--e-tx)}
.vxc-ins li::before{content:"•";color:var(--e-accent);margin-inline-end:6px}
/* tables */
.vxc-table{width:100%;border-collapse:separate;border-spacing:0;font-size:13px;font-weight:500}
.vxc-table th{background:var(--c-head);height:44px;padding:0 12px;text-align:start;font-size:12px;font-weight:700;color:var(--e-tx2);white-space:nowrap}
.vxc-scroll .vxc-table th{position:sticky;top:0;z-index:1}
.vxc-table th:first-child{border-start-start-radius:10px}.vxc-table th:last-child{border-start-end-radius:10px}
.vxc-table td{height:50px;padding:0 12px;border-bottom:1px solid var(--c-div);white-space:nowrap}
.vxc-table tbody tr{background:var(--e-card)}
.vxc-table tbody tr:nth-child(even){background:var(--c-alt)}
.vxc-table tbody tr.click{cursor:pointer}
.vxc-table tbody tr:hover{background:var(--c-hover)}
.vxc-table tbody tr:focus-visible{outline:2px solid var(--c-act);outline-offset:-2px}
.vxc-table .num{font-family:"Inter",var(--font-sans);direction:ltr;unicode-bidi:isolate;text-align:end;font-variant-numeric:tabular-nums}
.vxc-scroll{max-height:640px;overflow:auto;border-radius:10px;border:1px solid var(--e-line)}
.vxc-seg{display:inline-flex;align-items:center;border-radius:999px;padding:2px 10px;font-size:11.5px;font-weight:700;border:1px solid}
.vxc-seg.travel_agency{color:var(--e-accent);border-color:color-mix(in oklab,var(--e-accent) 45%,transparent);background:color-mix(in oklab,var(--e-accent) 10%,transparent)}
.vxc-seg.staff_travel{color:var(--c-purple);border-color:color-mix(in oklab,var(--c-purple) 45%,transparent);background:color-mix(in oklab,var(--c-purple) 12%,transparent)}
.vxc-seg.authority{color:var(--c-blue);border-color:color-mix(in oklab,var(--c-blue) 45%,transparent);background:color-mix(in oklab,var(--c-blue) 12%,transparent)}
.vxc-seg.individual{color:#fff;border-color:transparent;background:color-mix(in oklab,var(--c-purple) 70%,#000)}
.vxc-seg.unclassified{color:var(--e-tx2);border-color:var(--e-line)}
.vxc-st{display:inline-flex;align-items:center;gap:4px;border-radius:999px;padding:2px 10px;font-size:11.5px;font-weight:700;border:1px solid var(--e-line);color:var(--e-tx2)}
.vxc-st svg{width:12px;height:12px}
.vxc-st.good{color:var(--e-good);border-color:color-mix(in oklab,var(--e-good) 45%,transparent);background:color-mix(in oklab,var(--e-good) 10%,transparent)}
.vxc-st.warn{color:var(--e-warn);border-color:color-mix(in oklab,var(--e-warn) 50%,transparent);background:color-mix(in oklab,var(--e-warn) 10%,transparent)}
.vxc-st.bad{color:var(--e-bad);border-color:color-mix(in oklab,var(--e-bad) 45%,transparent);background:color-mix(in oklab,var(--e-bad) 10%,transparent)}
.vxc-share{display:flex;align-items:center;gap:8px;min-width:130px}
.vxc-share .vxc-track{flex:1;height:8px}
@media(max-width:767px){.vxc{padding:12px}.vxc-title{font-size:22px}.vxc-kpi .v{font-size:clamp(14px,10.5cqi,20px)}.vxc-hero .art{width:100%;opacity:.45}
.vxc-bar{grid-template-columns:minmax(0,1fr) auto;row-gap:4px}.vxc-bar .vxc-track{grid-column:1/-1;order:3}
.vxc-scroll{max-height:none;overflow:visible;border:0}.vxc-table th{position:static}}
`;

const MOVE_TONE: Record<Move, string> = {
  new: "good",
  returned: "good",
  growing: "good",
  declining: "warn",
  stopped: "bad",
  steady: "",
  idle: "",
};

const SEG_ICON: Record<Segment, typeof Building2> = {
  travel_agency: Building2,
  staff_travel: Building2,
  authority: Landmark,
  individual: UserRound,
  unclassified: Building2,
};

export function CustomersPage() {
  const today = cairoToday();
  const [kind, setKind] = useState<PeriodKind>("month");
  const [custom, setCustom] = useState({ from: today.slice(0, 8) + "01", to: today });
  const [open, setOpen] = useState<string | null>(null);
  const exportRef = useRef<() => void>(() => {});

  const period: Period =
    kind === "custom"
      ? { kind, from: custom.from, to: custom.to < custom.from ? custom.from : custom.to }
      : periodRange(kind, today);
  const asOf = asOfDate(period, today);
  const validDates =
    /^\d{4}-\d{2}-\d{2}$/.test(period.from) && /^\d{4}-\d{2}-\d{2}$/.test(period.to);
  const q = useQuery(customersQuery(period.from, period.to, validDates));
  const openRow = q.data?.customers.find((c) => c.id === open) ?? null;

  return (
    <div className="vxe vxc" dir="rtl">
      <style>{EXEC_CSS}</style>
      <style>{CUST_CSS}</style>

      <header className="vxc-hero">
        <div className="art" aria-hidden="true">
          <img className="dk" src="/brand/customer-analytics-hero.webp" alt="" />
          <img className="lt" src="/brand/customer-analytics-hero-light.webp" alt="" />
        </div>
        <div className="min-w-0 space-y-1">
          <nav className="vxc-crumb" aria-label="مكانك">
            <Link to="/workspace" aria-label="الرئيسية" className="hover:underline">
              <Home className="size-4" aria-hidden />
            </Link>
            <span aria-hidden>‹</span>
            <Link to="/executive" className="hover:underline">
              مركز القيادة الاستراتيجية
            </Link>
          </nav>
          <h1 className="vxc-title">
            <UsersRound aria-hidden /> تحليل العملاء
          </h1>
          <p className="max-w-[62ch] text-sm text-[var(--e-tx2)]">
            مين بيشتري، مين بيكسّبنا، مين بيكبر ومين بيقل، والشركة معتمدة على مين. نفس أرقام
            «القيادة التنفيذية».
          </p>
        </div>
        <div className="flex flex-col items-end gap-3">
          <div className="vxc-brand hidden sm:block" aria-hidden="true">
            Valley <b>X</b>
            <small>TRAVEL</small>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className="vxc-act"
              onClick={() => void q.refetch()}
              disabled={q.isFetching}
            >
              <RefreshCw className={cn(q.isFetching && "animate-spin")} aria-hidden />
              تحديث البيانات
            </button>
            <button
              type="button"
              className="vxc-act"
              onClick={() => exportRef.current()}
              disabled={!q.data}
            >
              <Download aria-hidden />
              تصدير التقرير
            </button>
          </div>
        </div>
      </header>

      <div className="vxe-card vxc-filters sticky top-14 z-10">
        <label>
          الفترة
          <span className="relative">
            <select
              className="vxe-field w-full appearance-none pe-8"
              value={kind}
              onChange={(e) => setKind(e.target.value as PeriodKind)}
            >
              <option value="month">الشهر الحالي</option>
              <option value="quarter">الربع الحالي</option>
              <option value="year">السنة الحالية</option>
              <option value="custom">فترة مخصصة / موسم</option>
            </select>
            <ChevronDown className="pointer-events-none absolute end-2 top-3 size-4" aria-hidden />
          </span>
        </label>
        {kind === "custom" ? (
          <>
            <label>
              من
              <input
                type="date"
                className="vxe-field vxe-num"
                value={custom.from}
                onChange={(e) => setCustom({ ...custom, from: e.target.value })}
              />
            </label>
            <label>
              إلى
              <input
                type="date"
                className="vxe-field vxe-num"
                value={custom.to}
                onChange={(e) => setCustom({ ...custom, to: e.target.value })}
              />
            </label>
          </>
        ) : null}
        <div className="f">
          حتى تاريخ
          <span className="vxe-field vxe-num inline-flex items-center justify-between gap-2">
            {asOf}
            <CalendarDays className="size-4 text-[var(--e-accent)]" aria-hidden />
          </span>
        </div>
        {q.data ? (
          <div className="f">
            مقارنة بـ
            <span className="vxe-field inline-flex items-center justify-between gap-2">
              <bdi className="vxe-num">
                {dayText(q.data.previous.from)} – {dayText(q.data.previous.to)}
              </bdi>
              <CalendarDays className="size-4 text-[var(--e-accent)]" aria-hidden />
            </span>
          </div>
        ) : null}
      </div>

      {!validDates ? (
        <div className="vxe-card text-[var(--e-muted)]">اختار تاريخ البداية والنهاية.</div>
      ) : q.error ? (
        <div className="vxe-card vxe-bad">{(q.error as Error).message}</div>
      ) : !q.data ? (
        <div className="vxe-card text-[var(--e-muted)]">بيحمّل العملاء…</div>
      ) : (
        <Body d={q.data} onOpen={setOpen} exportRef={exportRef} />
      )}

      <CustomerPanel id={open} row={openRow} period={period} onClose={() => setOpen(null)} />
    </div>
  );
}

function Body({
  d,
  onOpen,
  exportRef,
}: {
  d: CustomersData;
  onOpen: (id: string) => void;
  exportRef: { current: () => void };
}) {
  const t = useMemo(() => totals(d), [d]);
  const conc = useMemo(() => concentration(d.customers), [d]);
  const mv = useMemo(() => movers(d.customers, d.from), [d]);
  const notes = useMemo(() => quickInsights(d), [d]);
  const thin = d.data_since != null && d.data_since > d.previous.from;
  return (
    <>
      {thin ? (
        <div className="vxe-card text-sm text-[var(--e-tx2)]">
          البيانات في النظام بادئة من <bdi className="vxe-num">{dayText(d.data_since)}</bdi>،
          فالمقارنة بالفترة اللي فاتت لسه مش كاملة: أي عميل اشترى دلوقتي هيبان «جديد» أو «رجع يحجز».
        </div>
      ) : null}

      {d.fx_missing?.length ? (
        <div className="vxe-card vxe-warn text-sm">
          فيه بيانات ناقصة: مبالغ بعملة مالهاش سعر صرف تلقائي في يومها (
          {d.fx_missing.map((f) => `${f.currency} ${dayText(f.day)}`).join("، ")}) — مش محسوبة في
          الأرقام لحد ما السعر يتسجل، زي «القيادة التنفيذية».
        </div>
      ) : null}

      <section className="vxc-kpis" aria-label="المؤشرات">
        <CKpi
          icon={<Users aria-hidden />}
          label="عملاء اشتروا"
          value={String(t.buyers)}
          sub={<Trend now={t.buyers} prev={t.buyers_prev} count />}
        />
        <CKpi
          icon={<Coins aria-hidden />}
          label="المبيعات"
          value={money(t.sales)}
          sub={<Trend now={t.sales} prev={t.sales_prev} />}
        />
        <CKpi
          icon={<ChartNoAxesColumnIncreasing aria-hidden />}
          label="مجمل الربح المحقق"
          value={money(t.profit)}
          sub={<Trend now={t.profit} prev={t.profit_prev} />}
        />
        <CKpi
          icon={<Percent aria-hidden />}
          label="هامش الربح"
          value={t.margin == null ? "—" : `${t.margin}%`}
          sub="على الإيراد المحقق"
        />
        <CKpi
          icon={<Wallet aria-hidden />}
          label="التحصيل المؤكد"
          value={money(t.collections)}
          sub="في الفترة"
        />
        <CKpi
          icon={<Target aria-hidden />}
          label="عليهم دلوقتي"
          value={money(t.owed)}
          sub={`حتى ${dayText(d.owed_as_of)} — شامل الافتتاحي`}
        />
      </section>

      <section className="vxc-main">
        <div className="vxc-col">
          <PerformanceCard d={d} onOpen={onOpen} />
          <SegmentsCard d={d} />
          <MoversCard key={`${d.from}|${d.to}`} m={mv} onOpen={onOpen} />
        </div>
        <div className="vxc-col">
          <ConcentrationCard c={conc} onOpen={onOpen} total={t.sales} notes={notes} />
        </div>
      </section>

      <RankingCard d={d} onOpen={onOpen} exportRef={exportRef} />
    </>
  );
}

function CKpi({
  icon,
  label,
  value,
  sub,
}: {
  icon: ReactNode;
  label: string;
  value: string;
  sub?: ReactNode;
}) {
  return (
    <div className="vxc-kpi">
      <span className="l">
        {label}
        {icon}
      </span>
      <span className="v" title={value}>
        {value}
      </span>
      {sub ? <span className="s">{sub}</span> : null}
    </div>
  );
}

/** Change vs the period just before, only when there was something before (never invented). */
function Trend({ now, prev, count }: { now: number; prev: number; count?: boolean }) {
  const c = change(now, prev);
  if (c == null) return <span>{prev ? "" : "مفيش أرقام في الفترة اللي فاتت"}</span>;
  const up = c >= 0;
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      <span className={cn("vxc-pill", up ? "up" : "down")}>
        {up ? (
          <TrendingUp className="size-3.5" aria-hidden />
        ) : (
          <TrendingDown className="size-3.5" aria-hidden />
        )}
        <bdi>{`${up ? "+" : ""}${c}%`}</bdi>
      </span>
      <span>عن قبلها ({count ? prev : fmtCompact(prev)})</span>
    </span>
  );
}

function PerformanceCard({ d, onOpen }: { d: CustomersData; onOpen: (id: string) => void }) {
  const [metric, setMetric] = useState<PerfMetric>("sales");
  const p = useMemo(() => perfBars(d.customers, metric), [d, metric]);
  const fmt = (v: number) => (metric === "bookings" ? `${v} حجز` : money(v));
  return (
    <div className="vxe-card space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="vxe-h2">
          <ChartNoAxesCombined aria-hidden /> أداء العملاء وقيمتهم
        </h2>
        <div className="vxc-tabs" role="tablist" aria-label="رتّب بـ">
          {(Object.keys(PERF_LABEL) as PerfMetric[]).map((k) => (
            <button
              key={k}
              type="button"
              role="tab"
              aria-selected={metric === k}
              onClick={() => setMetric(k)}
            >
              {PERF_LABEL[k]}
            </button>
          ))}
        </div>
      </div>
      {p.bars.length ? (
        <div className="vxc-bars">
          {p.bars.map((b) => {
            const I = SEG_ICON[b.segment] ?? Building2;
            return (
              <button key={b.id} type="button" className="vxc-bar" onClick={() => onOpen(b.id)}>
                <span className="n">
                  <I aria-hidden />
                  <span title={b.name}>{b.name}</span>
                </span>
                <bdi className="vxe-num text-[var(--e-tx2)]">{fmt(b.value)}</bdi>
                <span className="vxc-track rtl" aria-hidden>
                  <i style={{ width: `${Math.max(2, Math.min(100, b.share))}%` }} />
                </span>
                <bdi className="vxe-num text-end font-semibold">{b.share}%</bdi>
              </button>
            );
          })}
        </div>
      ) : (
        <p className="text-sm text-[var(--e-muted)]">مفيش أرقام هنا في الفترة دي.</p>
      )}
      <p className="text-xs text-[var(--e-muted)]">
        النسبة من إجمالي {PERF_LABEL[metric].replace("حسب ", "")} للعملاء
        {metric === "profit" ? " اللي كسّبونا (الربح بالسالب مش داخل)" : ""}
        {p.count > p.bars.length ? ` — أكبر ${p.bars.length} من ${p.count}` : ""}. دوس على أي عميل
        يفتح تحليله.
      </p>
    </div>
  );
}

const LEVEL: Record<string, [string, string]> = {
  high: ["تركّز عالي", "bad"],
  medium: ["تركّز متوسط", "warn"],
  low: ["موزّعة كويس", "good"],
  none: ["مفيش مبيعات", ""],
};

function ConcentrationCard({
  c,
  onOpen,
  total,
  notes,
}: {
  c: ReturnType<typeof concentration>;
  onOpen: (id: string) => void;
  total: number;
  notes: string[];
}) {
  const [word, tone] = LEVEL[c.level] ?? ["", ""];
  const slices = useMemo(() => donutSlices(c), [c]);
  const val = (v: number | null) => (v == null ? "—" : `${v}%`);
  return (
    <div className="vxe-card space-y-4">
      <div className="flex items-center justify-between gap-2">
        <h2 className="vxe-h2">
          <ShieldAlert aria-hidden /> التركّز والخطر
        </h2>
        {word ? <span className={cn("vxc-st", tone)}>{word}</span> : null}
      </div>
      <div className="vxc-mini">
        <MiniFact icon={<Target aria-hidden />} label="أكبر عميل من المبيعات" value={val(c.top1)} />
        <MiniFact
          icon={<Users aria-hidden />}
          label="أكبر 5 عملاء من المبيعات"
          value={val(c.top5)}
        />
        <MiniFact
          icon={<Coins aria-hidden />}
          label="أكبر عميل من الربح"
          value={val(c.top1Profit)}
        />
        <MiniFact
          icon={<ChartNoAxesColumnIncreasing aria-hidden />}
          label="أكبر 5 عملاء من الربح"
          value={val(c.top5Profit)}
        />
      </div>
      <p className="text-xs text-[var(--e-muted)]">
        نسب الربح من ربح العملاء اللي كسّبونا بس (العميل اللي ربحه بالسالب مش داخل فيها).
      </p>

      {slices.length ? (
        <div className="space-y-2">
          <h3 className="flex items-center gap-2 text-sm font-bold">
            <PieIcon className="size-4 text-[var(--e-accent)]" aria-hidden /> توزيع المبيعات حسب
            العميل (أكبر 5)
          </h3>
          <div className="vxc-donut">
            <div className="relative mx-auto size-[180px]" dir="ltr">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={slices}
                    dataKey="share"
                    nameKey="name"
                    innerRadius={60}
                    outerRadius={86}
                    startAngle={90}
                    endAngle={-270}
                    stroke="none"
                    isAnimationActive={false}
                  >
                    {slices.map((s) => (
                      <Cell key={s.id} fill={s.color} />
                    ))}
                  </Pie>
                </PieChart>
              </ResponsiveContainer>
              <div className="pointer-events-none absolute inset-0 grid place-content-center text-center">
                <span className="vxe-num text-xs text-[var(--e-tx2)]">EGP</span>
                <span className="vxe-num text-base font-bold">{fmtCompact(total)}</span>
                <span className="text-[11px] font-semibold text-[var(--e-warn)]">
                  إجمالي المبيعات
                </span>
              </div>
            </div>
            <ul className="vxc-legend min-w-0">
              {slices.map((s) => (
                <li key={s.id}>
                  <i style={{ background: s.color }} aria-hidden />
                  {s.id === "rest" ? (
                    <span>{s.name}</span>
                  ) : (
                    <button
                      type="button"
                      className="min-w-0 truncate text-start hover:underline"
                      onClick={() => onOpen(s.id)}
                    >
                      {s.name}
                    </button>
                  )}
                  <b className="vxe-num">{s.share}%</b>
                </li>
              ))}
            </ul>
          </div>
          {c.customers ? (
            <p className="text-sm text-[var(--e-tx2)]">
              <bdi className="vxe-num font-semibold">{c.to80}</bdi> من{" "}
              <bdi className="vxe-num">{c.customers}</bdi> عميل بيعملوا 80% من المبيعات.
              {c.level === "high" ? " لو واحد منهم وقف، المبيعات هتقع بشكل واضح." : ""}
            </p>
          ) : null}
        </div>
      ) : null}

      {notes.length ? (
        <div className="vxc-ins">
          <img className="bg" src="/brand/customer-analytics-insights.webp" alt="" aria-hidden />
          <h3>
            <Lightbulb aria-hidden /> ملاحظات سريعة
          </h3>
          <ul>
            {notes.map((n) => (
              <li key={n}>{n}</li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}

function MiniFact({ icon, label, value }: { icon: ReactNode; label: string; value: string }) {
  return (
    <div className="vxc-mk">
      <div className="min-w-0">
        <div className="t">{label}</div>
        <div className="v">{value}</div>
      </div>
      {icon}
    </div>
  );
}

const MOVER_TABS: [keyof Movers, string][] = [
  ["growing", "بيكبر"],
  ["declining", "بيقل"],
  ["new", "جديد"],
  ["returned", "رجع يحجز"],
  ["stopped", "وقف"],
];

function MoversCard({ m, onOpen }: { m: Movers; onOpen: (id: string) => void }) {
  const first = MOVER_TABS.find(([k]) => m[k].length)?.[0] ?? "growing";
  const [tab, setTab] = useState<keyof Movers>(first);
  const rows = m[tab];
  return (
    <div className="vxe-card space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="vxe-h2">
          <TrendingUp aria-hidden /> مين بيكبر ومين بيقل
        </h2>
        <div className="vxc-tabs" role="tablist" aria-label="الحالة">
          {MOVER_TABS.map(([k, l]) => (
            <button
              key={k}
              type="button"
              role="tab"
              aria-selected={tab === k}
              onClick={() => setTab(k)}
            >
              {l} <bdi className="vxe-num">{m[k].length}</bdi>
            </button>
          ))}
        </div>
      </div>
      <p className="text-xs text-[var(--e-muted)]">
        بالمبيعات مقارنة بالفترة اللي قبلها بنفس الطول لنفس اليوم؛ «بيكبر / بيقل» = تغيير 10% أو
        أكتر.
      </p>
      {rows.length ? (
        <div className="vxc-bars">
          {rows.slice(0, 8).map((r) => {
            const c = change(r.sales, r.sales_prev);
            return (
              <button key={r.id} type="button" className="vxc-bar" onClick={() => onOpen(r.id)}>
                <span className="n">
                  <span title={r.name}>{r.name}</span>
                </span>
                <bdi className="vxe-num text-[var(--e-tx2)]">
                  {fmtCompact(r.sales_prev)} ← {fmtCompact(r.sales)}
                </bdi>
                <span />
                <bdi
                  className={cn(
                    "vxe-num text-end font-semibold",
                    c != null && (c >= 0 ? "text-[var(--e-good)]" : "text-[var(--e-bad)]"),
                  )}
                >
                  {c != null ? `${c > 0 ? "+" : ""}${c}%` : "—"}
                </bdi>
              </button>
            );
          })}
        </div>
      ) : (
        <p className="text-sm text-[var(--e-muted)]">مفيش عملاء هنا في الفترة دي.</p>
      )}
    </div>
  );
}

function SegmentsCard({ d }: { d: CustomersData }) {
  const segs = useMemo(() => bySegment(d.customers), [d]);
  const grid = useMemo(() => mixGrid(d.mix), [d]);
  const all = segs.reduce((s, r) => s + r.sales, 0);
  return (
    <div className="vxe-card space-y-4">
      <h2 className="vxe-h2">
        <Layers aria-hidden /> أنواع العملاء والخدمات
      </h2>
      <div className="overflow-x-auto rounded-[10px] border border-[var(--e-line)]">
        <table className="vxc-table">
          <thead>
            <tr>
              <th>النوع</th>
              <th>عملاء اشتروا</th>
              <th>المبيعات</th>
              <th>عن قبلها</th>
              <th>الربح</th>
              <th>الهامش</th>
              <th>التحصيل</th>
              <th>عليهم</th>
              <th>من الإجمالي</th>
            </tr>
          </thead>
          <tbody>
            {segs.map((s) => {
              const c = change(s.sales, s.sales_prev);
              const m = margin(s.profit, s.revenue);
              const share = pct(s.sales, all);
              const I = SEG_ICON[s.segment] ?? Building2;
              return (
                <tr key={s.segment}>
                  <td className="font-semibold">
                    <span className="inline-flex items-center gap-2">
                      <I className="size-4 text-[var(--e-tx2)]" aria-hidden />
                      {SEGMENT_LABEL[s.segment]}
                    </span>
                  </td>
                  <td className="num">{s.customers}</td>
                  <td className="num">{money(s.sales)}</td>
                  <td
                    className={cn(
                      "num",
                      c != null && (c >= 0 ? "text-[var(--e-good)]" : "text-[var(--e-bad)]"),
                    )}
                  >
                    {c == null ? "—" : `${c > 0 ? "+" : ""}${c}%`}
                  </td>
                  <td className="num">{money(s.profit)}</td>
                  <td className="num text-[var(--e-good)]">{m == null ? "—" : `${m}%`}</td>
                  <td className="num">{money(s.collections)}</td>
                  <td className="num">{money(s.owed)}</td>
                  <td>
                    <span className="vxc-share">
                      <bdi className="vxe-num w-12 text-end font-semibold">
                        {share == null ? "—" : `${share}%`}
                      </bdi>
                      <span className="vxc-track rtl" aria-hidden>
                        <i style={{ width: `${Math.min(100, share ?? 0)}%` }} />
                      </span>
                    </span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {grid.services.length ? (
        <div className="space-y-2">
          <h3 className="flex items-center gap-2 font-semibold">
            <PieIcon className="size-4 text-[var(--e-accent)]" aria-hidden /> كل نوع بيشتري إيه
          </h3>
          <p className="text-xs text-[var(--e-muted)]">
            في كل خانة: المبيعات، وتحتها هامش ربح الحجوزات (من غير الإضافات على الحساب، لأنها مش تبع
            خدمة).
          </p>
          <div className="overflow-x-auto rounded-[10px] border border-[var(--e-line)]">
            <table className="vxc-table">
              <thead>
                <tr>
                  <th>النوع</th>
                  {grid.services.map((s) => (
                    <th key={s}>{serviceLabel(s)}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {grid.segments.map((seg) => (
                  <tr key={seg}>
                    <td className="font-semibold">{SEGMENT_LABEL[seg]}</td>
                    {grid.services.map((s) => {
                      const cell = grid.cell(seg, s);
                      const m = cell ? margin(cell.profit_booking, cell.revenue) : null;
                      return (
                        <td key={s} className="py-2 align-top">
                          {cell && (cell.sales || cell.revenue) ? (
                            <>
                              <div className="vxe-num">{fmtCompact(cell.sales)}</div>
                              <div className="vxe-num text-xs text-[var(--e-muted)]">
                                {m == null ? "لسه مابدأتش" : `هامش ${m}%`}
                              </div>
                            </>
                          ) : (
                            <span className="text-[var(--e-muted)]">—</span>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}
    </div>
  );
}

const COLS: [SortKey, string][] = [
  ["sales", "المبيعات"],
  ["change", "عن قبلها"],
  ["bookings", "الحجوزات"],
  ["profit", "الربح"],
  ["margin", "الهامش"],
  ["collections", "التحصيل"],
  ["owed", "عليه دلوقتي"],
  ["last_booking", "آخر حجز"],
];

function RankingCard({
  d,
  onOpen,
  exportRef,
}: {
  d: { customers: CustomerRow[]; from: string; to: string };
  onOpen: (id: string) => void;
  exportRef: { current: () => void };
}) {
  const [key, setKey] = useState<SortKey>("sales");
  const [dir, setDir] = useState<"desc" | "asc">("desc");
  const [f, setF] = useState<{ q: string; segment: Segment | ""; move: Move | "" }>({
    q: "",
    segment: "",
    move: "",
  });
  const rows = useMemo(
    () => sortRows(filterRows(d.customers, f, d.from), key, dir),
    [d, f, key, dir],
  );
  const ref = useRef<HTMLDivElement>(null);
  useStackLabels(ref);
  // «تصدير التقرير» in the header: the ranking as it is on screen (filters + order)
  useEffect(() => {
    exportRef.current = () => {
      const blob = new Blob([rankingCsv(rows, d.from, (s) => SEGMENT_LABEL[s])], {
        type: "text/csv;charset=utf-8",
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `تحليل العملاء ${d.from} - ${d.to}.csv`;
      a.click();
      URL.revokeObjectURL(url);
    };
  }, [exportRef, rows, d.from, d.to]);
  const sortBy = (k: SortKey) => {
    if (k === key) setDir(dir === "desc" ? "asc" : "desc");
    else {
      setKey(k);
      setDir("desc");
    }
  };
  const segments = [...new Set(d.customers.map((c) => c.segment))];
  return (
    <div className="vxe-card space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h2 className="vxe-h2">
          <Award aria-hidden /> ترتيب العملاء
        </h2>
        <div className="flex flex-wrap items-end gap-3">
          <label className="grid gap-1 text-xs font-semibold text-[var(--e-tx2)]">
            رتّب بـ
            <select
              className="vxe-field"
              value={`${key}:${dir}`}
              onChange={(e) => {
                const [k, dd] = e.target.value.split(":");
                setKey(k as SortKey);
                setDir(dd === "asc" ? "asc" : "desc");
              }}
            >
              {COLS.flatMap(([k, l]) => [
                <option key={`${k}:desc`} value={`${k}:desc`}>
                  {l} (الأكبر الأول)
                </option>,
                <option key={`${k}:asc`} value={`${k}:asc`}>
                  {l} (الأصغر الأول)
                </option>,
              ])}
            </select>
          </label>
          <label className="grid gap-1 text-xs font-semibold text-[var(--e-tx2)]">
            النوع
            <select
              className="vxe-field"
              value={f.segment}
              onChange={(e) => setF({ ...f, segment: e.target.value as Segment | "" })}
            >
              <option value="">كل الأنواع</option>
              {segments.map((s) => (
                <option key={s} value={s}>
                  {SEGMENT_LABEL[s]}
                </option>
              ))}
            </select>
          </label>
          <label className="grid gap-1 text-xs font-semibold text-[var(--e-tx2)]">
            الحالة
            <select
              className="vxe-field"
              value={f.move}
              onChange={(e) => setF({ ...f, move: e.target.value as Move | "" })}
            >
              <option value="">كل الحالات</option>
              {(Object.keys(MOVE_LABEL) as Move[]).map((m) => (
                <option key={m} value={m}>
                  {MOVE_LABEL[m]}
                </option>
              ))}
            </select>
          </label>
          <label className="relative grid gap-1 text-xs font-semibold text-[var(--e-tx2)]">
            <span className="sr-only">دوّر</span>
            <Search className="pointer-events-none absolute start-3 bottom-3 size-4" aria-hidden />
            <input
              className="vxe-field w-56 max-w-full ps-9"
              value={f.q}
              placeholder="ابحث عن عميل…"
              aria-label="ابحث عن عميل"
              onChange={(e) => setF({ ...f, q: e.target.value })}
            />
          </label>
        </div>
      </div>
      <p className="text-xs text-[var(--e-muted)]">
        <bdi className="vxe-num">{rows.length}</bdi> عميل — دوس على أي عنوان عمود للترتيب، وعلى أي
        عميل يفتح تحليله.
      </p>
      <div className="vx-stack vxc-scroll" ref={ref}>
        <table className="vxc-table">
          <thead>
            <tr>
              <th>#</th>
              <th>العميل</th>
              <th>النوع / الشريحة</th>
              {COLS.map(([k, l]) => (
                <th
                  key={k}
                  aria-sort={key === k ? (dir === "desc" ? "descending" : "ascending") : "none"}
                >
                  <button
                    type="button"
                    className={cn(
                      "inline-flex items-center gap-1",
                      key === k && "text-[var(--e-accent)]",
                    )}
                    onClick={() => sortBy(k)}
                  >
                    {l}
                    {key === k ? (
                      dir === "desc" ? (
                        <ArrowDown className="size-3" aria-hidden />
                      ) : (
                        <ArrowUp className="size-3" aria-hidden />
                      )
                    ) : null}
                  </button>
                </th>
              ))}
              <th>الحالة</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => {
              const c = change(r.sales, r.sales_prev);
              const m = margin(r.profit, r.revenue);
              const mv = moveOf(r, d.from);
              const over =
                r.mode === "credit" && (r.credit_limit ?? 0) > 0 && r.owed > (r.credit_limit ?? 0);
              const tone = MOVE_TONE[mv];
              return (
                <tr
                  key={r.id}
                  className="click"
                  tabIndex={0}
                  onClick={() => onOpen(r.id)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      onOpen(r.id);
                    }
                  }}
                >
                  <td className="num text-[var(--e-muted)]">{i + 1}</td>
                  <td className="font-semibold">
                    {r.name}
                    <div className="text-xs font-normal text-[var(--e-muted)]">
                      {r.mode === "credit" ? "كريديت" : "كاش"}
                    </div>
                  </td>
                  <td>
                    <span className={cn("vxc-seg", r.segment)}>{SEGMENT_LABEL[r.segment]}</span>
                  </td>
                  <td className="num">{money(r.sales)}</td>
                  <td
                    className={cn(
                      "num",
                      c != null && (c >= 0 ? "text-[var(--e-good)]" : "text-[var(--e-bad)]"),
                    )}
                  >
                    {c == null ? "—" : `${c > 0 ? "+" : ""}${c}%`}
                  </td>
                  <td className="num">{r.bookings}</td>
                  <td className="num">
                    {money(r.profit)}
                    {r.missing_cost ? (
                      <div className="text-xs text-[var(--e-warn)]">
                        {r.missing_cost} خدمة من غير تكلفة
                      </div>
                    ) : null}
                  </td>
                  <td className="num text-[var(--e-accent)]">{m == null ? "—" : `${m}%`}</td>
                  <td className="num">{money(r.collections)}</td>
                  <td className={cn("num", over && "text-[var(--e-bad)]")}>
                    {money(r.owed)}
                    {over ? <div className="text-xs">فوق حد الكريديت</div> : null}
                  </td>
                  <td className="num">{dayText(r.last_booking)}</td>
                  <td>
                    <span className={cn("vxc-st", tone)}>
                      {tone === "good" ? (
                        <Check aria-hidden />
                      ) : tone === "warn" ? (
                        <ArrowDownRight aria-hidden />
                      ) : tone === "bad" ? (
                        <ArrowUpRight className="rotate-90" aria-hidden />
                      ) : mv === "steady" ? (
                        <Star aria-hidden />
                      ) : null}
                      {MOVE_LABEL[mv]}
                    </span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {!rows.length ? (
          <p className="p-4 text-center text-sm text-[var(--e-muted)]">مفيش عملاء بالفلاتر دي.</p>
        ) : null}
      </div>
    </div>
  );
}

/* Kept for «أداء الموظفين» (StaffPage imports these) — unchanged. */
export function Kpi({
  icon,
  label,
  value,
  sub,
}: {
  icon?: ReactNode;
  label: string;
  value: string;
  sub?: ReactNode;
}) {
  return (
    <div className="vxe-kpi" style={{ cursor: "default" }}>
      <span className="l">
        {icon}
        {label}
      </span>
      <span className="v vxe-num">{value}</span>
      {sub ? <span className="s">{sub}</span> : null}
    </div>
  );
}

export function Delta({ now, prev, count }: { now: number; prev: number; count?: boolean }) {
  const c = change(now, prev);
  if (c == null) return <span>{prev ? "" : "مفيش أرقام في الفترة اللي فاتت"}</span>;
  const up = c >= 0;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1",
        up ? "text-[var(--e-good)]" : "text-[var(--e-bad)]",
      )}
    >
      {up ? (
        <ArrowUpRight className="size-3.5" aria-hidden />
      ) : (
        <ArrowDownRight className="size-3.5" aria-hidden />
      )}
      <bdi className="vxe-num">{`${up ? "+" : ""}${c}%`}</bdi>
      <span className="text-[var(--e-muted)]">عن قبلها ({count ? prev : fmtCompact(prev)})</span>
    </span>
  );
}

export function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div className="vxe-sub rounded-xl p-3">
      <div className="text-xs text-[var(--e-tx2)]">{label}</div>
      <div className="vxe-num text-lg font-bold">{value}</div>
    </div>
  );
}

function CustomerPanel({
  id,
  row,
  period,
  onClose,
}: {
  id: string | null;
  row: CustomerRow | null;
  period: Period;
  onClose: () => void;
}) {
  const q = useQuery(customerDetailQuery(id, period.from, period.to));
  const d = q.data;
  const m = row ? margin(row.profit, row.revenue) : null;
  return (
    <Sheet open={!!id} onOpenChange={(o) => !o && onClose()}>
      <SheetContent
        side="left"
        className="vxe-drawer w-full max-w-none overflow-y-auto p-0 sm:w-[560px] sm:max-w-[560px]"
      >
        <div className="space-y-5 p-5" dir="rtl">
          <div className="space-y-1 pe-8">
            <SheetTitle className="text-xl font-bold">{row?.name ?? d?.name ?? "…"}</SheetTitle>
            <SheetDescription className="text-sm text-[var(--e-tx2)]">
              {d ? (
                <>
                  {SEGMENT_LABEL[d.segment]} · {d.mode === "credit" ? "كريديت" : "كاش"}
                  {d.mode === "credit" && d.credit_limit ? ` · حد ${money(d.credit_limit)}` : ""}
                </>
              ) : (
                "بيحمّل…"
              )}
            </SheetDescription>
            {id ? (
              <Link
                to="/customer"
                search={{ id } as never}
                className="inline-flex items-center gap-1 text-sm font-semibold text-[var(--e-accent)] hover:underline"
              >
                افتح صفحة العميل <ExternalLink className="size-3.5" aria-hidden />
              </Link>
            ) : null}
          </div>

          {row ? (
            <div className="grid grid-cols-2 gap-2">
              <Fact label="المبيعات في الفترة" value={money(row.sales)} />
              <Fact label="مبيعات الفترة اللي قبلها" value={money(row.sales_prev)} />
              <Fact label="مجمل الربح المحقق" value={money(row.profit)} />
              <Fact label="الهامش" value={m == null ? "—" : `${m}%`} />
              <Fact label="التحصيل المؤكد" value={money(row.collections)} />
              <Fact label="عليه دلوقتي" value={money(row.owed)} />
            </div>
          ) : null}
          {row && row.additions ? (
            <p className="text-xs text-[var(--e-muted)]">
              الربح فيه إضافات على حسابه {money(row.additions)}.
            </p>
          ) : null}

          {q.error ? <p className="vxe-bad text-sm">{(q.error as Error).message}</p> : null}
          {d ? (
            <>
              <section className="space-y-2">
                <h3 className="font-semibold">آخر 12 شهر</h3>
                <div className="h-48" dir="ltr">
                  <ResponsiveContainer width="100%" height="100%">
                    <ComposedChart
                      data={d.months}
                      margin={{ left: 0, right: 8, top: 8, bottom: 0 }}
                    >
                      <CartesianGrid
                        stroke="var(--e-line)"
                        strokeDasharray="3 3"
                        vertical={false}
                      />
                      <XAxis
                        dataKey="month"
                        tickFormatter={(v: string) => v.slice(5, 7)}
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
                          n === "sales" ? "المبيعات" : n === "profit" ? "الربح" : "التحصيل",
                        ]}
                        contentStyle={{
                          background: "var(--e-card)",
                          border: "1px solid var(--e-line)",
                          borderRadius: 10,
                        }}
                      />
                      <Bar dataKey="sales" fill="var(--e-accent)" radius={[4, 4, 0, 0]} />
                      <Line dataKey="profit" stroke="var(--e-good)" strokeWidth={2} dot={false} />
                      <Line
                        dataKey="collections"
                        stroke="var(--e-info)"
                        strokeWidth={2}
                        dot={false}
                      />
                    </ComposedChart>
                  </ResponsiveContainer>
                </div>
                <p className="text-xs text-[var(--e-muted)]">
                  العواميد المبيعات، الخط الأخضر الربح، والأزرق التحصيل.
                </p>
              </section>

              <section className="space-y-2">
                <h3 className="font-semibold">بيشتري إيه (في الفترة)</h3>
                {d.services.length ? (
                  <ul>
                    {d.services.map((s) => {
                      const sm = margin(s.profit_booking, s.revenue);
                      return (
                        <li key={s.service} className="vxe-row">
                          <span>{serviceLabel(s.service)}</span>
                          <span className="vxe-num text-[var(--e-tx2)]">
                            {money(s.sales)}
                            {sm == null ? "" : ` · هامش ${sm}%`}
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                ) : (
                  <p className="text-sm text-[var(--e-muted)]">مفيش مبيعات في الفترة.</p>
                )}
              </section>

              <section className="space-y-2">
                <h3 className="font-semibold">مين بيبيعله</h3>
                {d.sellers.length ? (
                  <ul>
                    {d.sellers.map((s) => (
                      <li key={s.user_id} className="vxe-row">
                        <span>{s.name ?? "—"}</span>
                        <span className="vxe-num text-[var(--e-tx2)]">
                          {money(s.sales)} · {s.bookings} حجز
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-sm text-[var(--e-muted)]">—</p>
                )}
              </section>

              <section className="space-y-2">
                <h3 className="font-semibold">بيدفع بسرعة إزاي</h3>
                {d.pay && d.pay.payments ? (
                  <p className="text-sm">
                    في المتوسط بيدفع بعد{" "}
                    <bdi className="vxe-num font-semibold">{d.pay.days ?? 0}</bdi> يوم من عمل الحجز
                    <span className="text-[var(--e-muted)]">
                      {" "}
                      (<bdi className="vxe-num">{d.pay.payments}</bdi> دفعة مؤكدة في آخر سنة،
                      بالمبلغ)
                    </span>
                  </p>
                ) : (
                  <p className="text-sm text-[var(--e-muted)]">مفيش دفعات مؤكدة في آخر سنة.</p>
                )}
              </section>

              <section className="space-y-2">
                <h3 className="font-semibold">عليه إيه دلوقتي</h3>
                {d.opening_owed ? (
                  <p className="text-sm">رصيد افتتاحي / إضافات لسه عليه: {money(d.opening_owed)}</p>
                ) : null}
                {d.open.length ? (
                  <ul>
                    {d.open.map((o) => (
                      <li key={`${o.rid}-${o.currency}`} className="vxe-row">
                        <Link
                          to="/booking-stages"
                          search={{ open: o.rid } as never}
                          className="vxe-num inline-flex items-center gap-1 font-semibold text-[var(--e-accent)] hover:underline"
                        >
                          {o.ref}
                          <ExternalLink className="size-3.5" aria-hidden />
                        </Link>
                        <span className="text-end">
                          <bdi className="vxe-num">{fmtMoney(o.owed, o.currency)}</bdi>
                          <span
                            className={cn(
                              "block text-xs",
                              o.days_late ? "text-[var(--e-bad)]" : "text-[var(--e-muted)]",
                            )}
                          >
                            {o.due_date
                              ? o.days_late
                                ? `فات ميعاده بـ ${o.days_late} يوم (${dayText(o.due_date)})`
                                : `ميعاده ${dayText(o.due_date)}`
                              : "من غير ميعاد"}
                          </span>
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : !d.opening_owed ? (
                  <p className="text-sm text-[var(--e-muted)]">مفيش حاجة عليه.</p>
                ) : null}
              </section>
            </>
          ) : id && !q.error ? (
            <p className="text-sm text-[var(--e-muted)]">بيحمّل تحليل العميل…</p>
          ) : null}
        </div>
      </SheetContent>
    </Sheet>
  );
}
