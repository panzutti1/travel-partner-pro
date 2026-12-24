// «المركز المالي» (owner 2026-12-11): what the company owns (أصول الشركة), what it owes (الخصوم), the difference
// (الصافي), then everything under them (owner 2026-12-15, «Exact UI/UX Redesign», `FinancialStory.tsx`): insight
// banner, the two doughnuts, the waterfall to the net, the history, the accounts table, the note; every slice / bar /
// row opens the drill-down drawer (`DrillDrawer.tsx`) with the actual records.
// General manager only (server + `company_position.view`). Live: it reads ALL the data (from the first ledger
// day) and re-reads itself every 2 minutes (one read ≈ 8 s of database time) — there is no "last N days" to pick. «إزاي اتحسب» sits behind a small (i).
import { useMemo } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Link } from "@tanstack/react-router";
import {
  ArrowLeftRight,
  BadgeDollarSign,
  CalendarDays,
  ChartNoAxesCombined,
  ChevronLeft,
  Coins,
  FileBarChart,
  Landmark,
  LayoutDashboard,
  Receipt,
  RefreshCw,
  Truck,
  Users,
  Wallet,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { companyPositionPartiesQuery, companyPositionQuery, type CompanyPosition } from "./api";
import { netPosition, netSeries } from "./netting";
import { ASSET_LINES, LIABILITY_LINES, sum } from "./model";
import { FinancialKpiCard, InfoHint } from "./components";
import { PALETTE, egp } from "./tokens";
import type { DetailView, PositionTab } from "./model";
import { BothTab, CustomersTab, SuppliersTab } from "./PartyTabs";
import {
  BankIllustration,
  CoinStacksIllustration,
  WalletIllustration,
} from "@/components/finance/illustrations";
import { monthChange } from "./breakdown";
import {
  AccountsTable,
  Doughnuts,
  FutureCostNote,
  History,
  InsightBanner,
  Waterfall,
} from "./FinancialStory";
import { DrillDrawer, type DrillTarget } from "./DrillDrawer";
import { CashBoard } from "@/features/cash-balances/CashBoard";
import { useAuth } from "@/lib/auth";
import { IncomeDashboard } from "./IncomeDashboard";
import { ProfitDashboard } from "./ProfitDashboard";

/** the server clamps this to the first ledger day, so "all the data" = from the start until today */
const ALL_DATA_DAYS = 366;

function Lines({ rows }: { rows: { label: string; value: number }[] }) {
  return (
    <ul className="divide-y rounded-xl border px-3">
      {rows
        .filter((r) => Math.abs(r.value) > 0.004)
        .map((r) => (
          <li key={r.label} className="flex items-center justify-between gap-3 py-2">
            <span className="text-muted-foreground">{r.label}</span>
            <b dir="ltr" className="tabular-nums">
              {egp(r.value)}
            </b>
          </li>
        ))}
    </ul>
  );
}

/** small line under a card: the figure before netting */
function Before({ v }: { v: number }) {
  return (
    <span className="block">
      قبل المقاصة: <bdi className="whitespace-nowrap">{egp(v)}</bdi>
    </span>
  );
}

/** inside the (i): what the netting took off */
function NettingNote({ n }: { n: import("./netting").Netted | null }) {
  if (!n || n.offset.total <= 0) return null;
  return (
    <p className="rounded-lg bg-sky-50 p-3 text-sky-900">
      الأرقام بعد المقاصة: لو عميل عليه فلوس وليه فلوس عندنا في نفس الوقت (أو مورد علينا له ولينا
      رصيد عنده)، بنشيل الأقل من الناحيتين. اتشال {egp(n.offset.total)}
      {n.offset.customers > 0 && ` (عملاء ${egp(n.offset.customers)})`}
      {n.offset.suppliers > 0 && ` (موردين ${egp(n.offset.suppliers)})`} من الأصول ومن الخصوم،
      والصافي ما اتغيرش. ده عرض في التقرير بس — حسابات العملاء والموردين ما اتغيرتش. التأمين عند
      الموردين مش بيدخل في المقاصة.
    </p>
  );
}

/** the pills under the title (design): the overview, the parties' views, and links to the cash and report pages */
type PillDef = { id: string; label: string; icon: typeof Users } & (
  { tab: PositionTab; view?: DetailView } | { href: "/balance-sheet" }
);
const PILLS: PillDef[] = [
  { id: "overview", label: "نظرة عامة", icon: LayoutDashboard, tab: "overview" },
  { id: "cash", label: "الخزائن والبنوك", icon: Landmark, tab: "cash" },
  { id: "customers", label: "العملاء", icon: Users, tab: "details", view: "customers" },
  { id: "suppliers", label: "الموردين", icon: Truck, tab: "details", view: "suppliers" },
  { id: "both", label: "العملاء والموردين", icon: ArrowLeftRight, tab: "details", view: "both" },
  { id: "income", label: "قائمة الدخل", icon: Receipt, tab: "income" },
  { id: "profit", label: "تحليل الربح", icon: BadgeDollarSign, tab: "profit" },
  { id: "reports", label: "التقارير", icon: FileBarChart, href: "/balance-sheet" },
];

export function CompanyPositionPage({
  tab = "overview",
  view: detailView = "customers",
  account,
  onAccount,
}: {
  tab?: PositionTab;
  view?: DetailView;
  /** the account picked on the treasuries tab */
  account?: string | undefined;
  onAccount?: (id: string) => void;
}) {
  const nav = useNavigate();
  const { allows } = useAuth();
  const q = useQuery(companyPositionQuery(ALL_DATA_DAYS));
  // the overview is shown AFTER netting (owner 2026-12-15, `netting.ts`): it needs the parties' rows too
  const pq = useQuery(companyPositionPartiesQuery(tab === "overview"));
  const d: CompanyPosition | undefined = q.data;
  const netted = useMemo(() => (d && pq.data ? netPosition(d.now, pq.data) : null), [d, pq.data]);
  const hist = useMemo(() => (d ? netSeries(d.series, d.today, netted) : null), [d, netted]);
  const now = netted?.now ?? d?.now;

  const view = useMemo(() => {
    if (!d || !now || !hist) return null;
    const assets = sum(now.assets);
    const liab = sum(now.liabilities);
    const none = { pct: null as number | null, delta: undefined, since: null };
    return {
      assets,
      liab,
      net: Math.round((assets - liab) * 100) / 100,
      // the % on the cards: against the last day of the month before (owner 2026-12-15); netted against netted —
      // without the history migration the assets / liabilities % would compare netted with gross, so it is hidden
      a: hist.netted ? monthChange(hist.series, d.today, "assets") : none,
      l: hist.netted ? monthChange(hist.series, d.today, "liabilities") : none,
      n: monthChange(hist.series, d.today, "net"),
    };
  }, [d, now, hist]);
  const [drill, setDrill] = useState<DrillTarget | null>(null);

  const stamp = d
    ? new Date(d.generated_at).toLocaleTimeString("ar-EG", {
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
      })
    : "";

  return (
    <div className="space-y-5" style={{ color: PALETTE.text }}>
      <nav aria-label="مسار الصفحة" className="flex items-center gap-1 text-xs text-slate-500">
        <Link to="/" className="hover:text-orange-600">
          الرئيسية
        </Link>
        <ChevronLeft className="size-3.5" />
        <span className="font-semibold text-slate-700">المركز المالي</span>
      </nav>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h1 className="text-[1.75rem] font-bold leading-tight tracking-normal">
              المركز المالي
            </h1>
            <ChartNoAxesCombined className="size-6" style={{ color: PALETTE.orange }} />
          </div>
          <p className="text-xs font-semibold tracking-wide text-slate-400">Financial Center</p>
          <p className="mt-1 max-w-[70ch] text-sm text-muted-foreground">
            نظرة شاملة على الأصول والخصوم وصافي المركز المالي.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {d && (
            <span
              className="inline-flex items-center gap-2 rounded-full border bg-white px-4 py-2 text-sm font-semibold shadow-sm"
              style={{ borderColor: PALETTE.border }}
              title="الأرقام لايف لحد النهارده — مفيش فلتر تاريخ أو فرع في النظام"
            >
              <CalendarDays className="size-4" style={{ color: PALETTE.orange }} />
              حتى {d.today.split("-").reverse().join("/")}
            </span>
          )}
          <button
            type="button"
            onClick={() => void q.refetch()}
            className="inline-flex cursor-pointer items-center gap-2 rounded-full border bg-white px-4 py-2 text-sm font-semibold shadow-sm hover:bg-slate-50"
            style={{ borderColor: PALETTE.border }}
          >
            <RefreshCw className={cn("size-4", q.isFetching && "animate-spin")} />
            {stamp ? `آخر تحديث ${stamp}` : "تحديث"}
          </button>
        </div>
      </div>

      <nav role="tablist" aria-label="أقسام المركز المالي" className="flex flex-wrap gap-2">
        {PILLS.map((t) => {
          const on =
            "tab" in t &&
            (t.tab === "overview" || t.tab === "cash" || t.tab === "income" || t.tab === "profit"
              ? tab === t.tab
              : tab === "details" && detailView === t.view);
          const cls = cn(
            "inline-flex cursor-pointer items-center gap-2 rounded-full border px-4 py-2 text-sm font-bold shadow-sm transition-colors",
            on
              ? "border-orange-500 bg-orange-500 text-white"
              : "border-slate-200 bg-white text-slate-700 hover:bg-orange-50",
          );
          if ("href" in t)
            return (
              <Link key={t.id} to={t.href} className={cls}>
                <t.icon className="size-4" />
                {t.label}
              </Link>
            );
          return (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={on}
              onClick={() =>
                void nav({
                  to: "/company-position",
                  search: (t.tab === "overview"
                    ? {}
                    : t.tab === "cash" || t.tab === "income" || t.tab === "profit"
                      ? { tab: t.tab }
                      : t.view === "customers"
                        ? { tab: "details" }
                        : { tab: "details", view: t.view }) as never,
                })
              }
              className={cls}
            >
              <t.icon className="size-4" />
              {t.label}
            </button>
          );
        })}
      </nav>

      {q.isError && (
        <p className="rounded-xl border border-destructive/40 p-3 text-sm text-destructive">
          {(q.error as Error).message}
        </p>
      )}
      {tab === "income" ? (
        <IncomeDashboard can={allows("finance.view")} />
      ) : tab === "profit" ? (
        <ProfitDashboard can={allows("finance.view") && allows("supplier_costs.view")} />
      ) : tab === "cash" ? (
        <CashBoard selectedId={account} onSelect={onAccount ?? (() => undefined)} />
      ) : !d || !view || !now || (tab === "overview" && !netted && !pq.isError) ? (
        <p className="text-sm text-muted-foreground">بيتحمل…</p>
      ) : tab === "details" ? (
        <div className="space-y-4">
          {detailView === "suppliers" ? (
            <SuppliersTab />
          ) : detailView === "both" ? (
            <BothTab />
          ) : (
            <CustomersTab />
          )}
        </div>
      ) : (
        <>
          {d.other_currencies.length > 0 && (
            <p className="rounded-xl border bg-white p-3 text-sm">
              فيه حجوزات بعملات تانية ({d.other_currencies.join("، ")}) — الصفحة بتحسب الجنيه المصري
              بس.
            </p>
          )}

          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            <FinancialKpiCard
              tone="green"
              title="أصول الشركة"
              amount={view.assets}
              icon={<Landmark className="size-5" />}
              illustration={<BankIllustration className="w-full" />}
              pct={view.a.pct}
              delta={view.a.delta}
              subtitle={
                netted && netted.offset.total > 0 ? <Before v={netted.gross.assets} /> : undefined
              }
              info={
                <InfoHint title="أصول الشركة — إزاي اتحسبت">
                  <Lines
                    rows={ASSET_LINES.map((x) => ({ label: x.label, value: now.assets[x.key] }))}
                  />
                  <p>
                    من اللي عند الموردين: تأمين {egp(d.insurance)} ورصيد{" "}
                    {egp(Math.max(now.assets.suppliers_held - d.insurance, 0))}.
                  </p>
                  <NettingNote n={netted} />
                  <p className="text-muted-foreground">
                    إزاي اتحسب: أرصدة كل الخزن والبنوك من الدفاتر (من غير التحويلات اللي لسه
                    الحسابات ما أكدتهاش) + اللي العملاء عليهم على حجوزات بدأت تنفيذها (سعر البيع −
                    المدفوع؛ الحجز اللي لسه ما بدأش مش بيتحسب دين على العميل) + رصيدهم الافتتاحي
                    وإضافاتهم + كل التأمين والرصيد اللي دفعناه للموردين ولسه ما اتخصمش من حجز +
                    العهد والسلف عند الموظفين.
                  </p>
                </InfoHint>
              }
            />
            <FinancialKpiCard
              tone="red"
              title="الخصوم"
              amount={view.liab}
              icon={<Wallet className="size-5" />}
              illustration={<WalletIllustration className="w-full" />}
              pct={view.l.pct}
              delta={view.l.delta}
              subtitle={
                <>
                  {netted && netted.offset.total > 0 && <Before v={netted.gross.liabilities} />}
                  {d.now.future_supplier_cost > 0 && (
                    <span className="block">
                      حجوزات جاية لسه ما بدأتش:{" "}
                      <bdi className="whitespace-nowrap">{egp(d.now.future_supplier_cost)}</bdi> —
                      مش داخلة في الخصوم
                    </span>
                  )}
                </>
              }
              info={
                <InfoHint title="الخصوم — إزاي اتحسبت">
                  <Lines
                    rows={LIABILITY_LINES.map((x) => ({
                      label: x.label,
                      value: now.liabilities[x.key] ?? 0,
                    }))}
                  />
                  <p className="rounded-lg bg-amber-50 p-3 text-amber-800">
                    ملحوظة: حجوزات جاية لسه ما بدأتش تنفيذ، علينا للموردين فيها{" "}
                    {egp(d.now.future_supplier_cost)} — مش داخلة في الخصوم، وهتتضاف أول ما الحجز
                    يبدأ تنفيذ.
                  </p>
                  <p className="text-muted-foreground">
                    إزاي اتحسب: رصيد العملاء الحر + اللي العملاء دفعوه على حجوزات لسه ما بدأتش
                    (مقدم، علينا ليهم لحد ما التنفيذ يبدأ) + اللي علينا للمورد على الحجز أول ما يبدأ
                    تنفيذ (تشيك إن أو «بدأ التنفيذ») بعد اللي دفعناه ومن غير الحجوزات الجاية + رصيد
                    المورد الافتتاحي وإضافاته + المرتبات والضرائب المستحقة حسب الدفاتر + العهد اللي
                    علينا للموظفين + اللي على الشركة لمستر عاطف (حساب تمويل الشركة).
                    {d.now.missing_cost_bookings > 0 &&
                      ` (${d.now.missing_cost_bookings} حجز تكلفته لسه ما اتسجلتش فمش محسوب.)`}
                  </p>
                  <NettingNote n={netted} />
                </InfoHint>
              }
            />
            <FinancialKpiCard
              tone="blue"
              title="الصافي"
              amount={view.net}
              negative={view.net < 0}
              icon={<Coins className="size-5" />}
              illustration={<CoinStacksIllustration tone="blue" className="w-full" />}
              pct={view.n.pct}
              delta={view.n.delta}
              info={
                <InfoHint title="الصافي — إزاي اتحسب">
                  <Lines
                    rows={[
                      { label: "أصول الشركة", value: view.assets },
                      { label: "الخصوم", value: -view.liab },
                    ]}
                  />
                  <p className="text-muted-foreground">
                    الصافي = أصول الشركة − الخصوم. أرقام الأيام اللي فاتت متحسوبة بأثر رجعي من
                    التواريخ المسجلة (مدفوعات، تخصيصات، تشيك إن، قيود الدفاتر) بأسعار الحجوزات
                    الحالية، وبنفس قواعد النهارده. النسبة هي التغيير من آخر يوم في الشهر اللي فات
                    لحد النهارده.
                  </p>
                </InfoHint>
              }
            />
          </div>

          {pq.isError && (
            <p className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-800">
              مقدرناش نجيب جدول الأطراف، فالأرقام دي قبل المقاصة. {(pq.error as Error).message}
            </p>
          )}
          <InsightBanner now={now} />
          <Doughnuts now={now} onPick={setDrill} />
          <Waterfall now={now} onPick={setDrill} />
          <History
            series={hist?.series ?? d.series}
            today={d.today}
            beforeNetting={!hist?.netted}
          />
          <AccountsTable now={now} onPick={setDrill} />
          <FutureCostNote
            amount={d.now.future_supplier_cost}
            missing={d.now.missing_cost_bookings}
          />
          <DrillDrawer
            target={drill}
            now={now}
            {...(netted ? { parties: netted.parties } : {})}
            onClose={() => setDrill(null)}
            onOpenCash={() =>
              void nav({ to: "/company-position", search: { tab: "cash" } as never })
            }
          />
        </>
      )}
    </div>
  );
}
