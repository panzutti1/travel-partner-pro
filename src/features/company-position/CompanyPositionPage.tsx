// «المركز المالي» (owner 2026-12-11): what the company owns (أصول الشركة), what it owes (الخصوم), the difference
// (الصافي), then the story under them (owner 2026-12-15, `StoryCharts.tsx`): what makes the assets, what makes the
// liabilities, the bridge from assets to the net, and the three by month.
// General manager only (server + `company_position.view`). Always live: it reads ALL the data (from the first ledger
// day) and re-reads itself every few seconds — there is no "last N days" to pick. «إزاي اتحسب» sits behind a small (i).
import { useMemo } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowLeftRight,
  ChartNoAxesCombined,
  Coins,
  Landmark,
  ListChecks,
  RefreshCw,
  Scale,
  Truck,
  Users,
  Wallet,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { companyPositionQuery, type CompanyPosition } from "./api";
import { ASSET_LINES, LIABILITY_LINES, sum } from "./model";
import { FinancialKpiCard, InfoHint } from "./components";
import { PALETTE, egp } from "./tokens";
import type { DetailView, PositionTab } from "./model";
import { BothTab, CustomersTab, SuppliersTab } from "./PartyTabs";
import { BankIllustration, CoinStacksIllustration, WalletIllustration } from "./illustrations";
import {
  assetFamilies,
  bridge,
  headline,
  liabilityFamilies,
  monthChange,
  monthPoints,
  type FamilyKey,
} from "./story";
import {
  AssetsChapter,
  BridgeChapter,
  LiabilitiesChapter,
  MonthsChapter,
  StoryHeadline,
} from "./StoryCharts";

/** the server clamps this to the first ledger day, so "all the data" = from the start until today */
const ALL_DATA_DAYS = 366;

const short = (v: number) =>
  Math.abs(v) >= 1e6
    ? `${(v / 1e6).toFixed(1)}M`
    : Math.abs(v) >= 1e3
      ? `${Math.round(v / 1e3)}K`
      : String(Math.round(v));
const dayLabel = (d: string) => d.slice(5).replace("-", "/");
const axis = { fontSize: 11, fill: PALETTE.muted } as const;
const grid = "#EEF0F5";
const tip = (fmt: (v: number) => string) => ({
  contentStyle: { direction: "rtl" as const, borderRadius: 12, fontSize: 12 },
  formatter: (v: unknown) => fmt(Number(v)),
});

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

function Pill({
  active,
  onClick,
  children,
}: {
  active?: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "cursor-pointer rounded-full border px-3 py-1 text-xs font-semibold transition-colors",
        active
          ? "border-blue-600 bg-blue-600 text-white"
          : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50",
      )}
    >
      {children}
    </button>
  );
}

const TAB_DEFS: { id: PositionTab; label: string; icon: typeof Scale }[] = [
  { id: "overview", label: "المركز المالي", icon: Scale },
  { id: "details", label: "التفاصيل", icon: ListChecks },
];

const VIEW_DEFS: { id: DetailView; label: string; icon: typeof Scale }[] = [
  { id: "customers", label: "العملاء", icon: Users },
  { id: "suppliers", label: "الموردين", icon: Truck },
  { id: "both", label: "عملاء وموردين", icon: ArrowLeftRight },
];

export function CompanyPositionPage({
  tab = "overview",
  view: detailView = "customers",
}: {
  tab?: PositionTab;
  view?: DetailView;
}) {
  const nav = useNavigate();
  const q = useQuery(companyPositionQuery(ALL_DATA_DAYS));
  const d: CompanyPosition | undefined = q.data;

  const view = useMemo(() => {
    if (!d) return null;
    const assets = sum(d.now.assets);
    const liab = sum(d.now.liabilities);
    return {
      assets,
      liab,
      net: Math.round((assets - liab) * 100) / 100,
      // the % on the cards: against the last day of the month before (owner 2026-12-15)
      a: monthChange(d.series, d.today, "assets"),
      l: monthChange(d.series, d.today, "liabilities"),
      n: monthChange(d.series, d.today, "net"),
    };
  }, [d]);
  const story = useMemo(() => {
    if (!d) return null;
    const assets = assetFamilies(d.now);
    const liabilities = liabilityFamilies(d.now);
    return {
      assets,
      liabilities,
      bridge: bridge(assets, liabilities),
      months: monthPoints(d.series, d.today),
      headline: headline(assets, liabilities),
    };
  }, [d]);
  const pick = (k: FamilyKey) =>
    void nav({
      to: "/company-position",
      search: (k === "suppliers"
        ? { tab: "details", view: "suppliers" }
        : { tab: "details" }) as never,
    });

  const stamp = d
    ? new Date(d.generated_at).toLocaleTimeString("ar-EG", {
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
      })
    : "";

  return (
    <div className="space-y-5" style={{ color: PALETTE.text }}>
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
            أصول الشركة وخصومها والصافي — لايف على كل البيانات من أول يوم، وبتتحدث لوحدها.
          </p>
        </div>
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

      <nav role="tablist" aria-label="أقسام المركز المالي" className="flex flex-wrap gap-2">
        {TAB_DEFS.map((t) => {
          const on = tab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={on}
              onClick={() =>
                void nav({
                  to: "/company-position",
                  search: (t.id === "overview" ? {} : { tab: t.id }) as never,
                })
              }
              className={cn(
                "inline-flex cursor-pointer items-center gap-2 rounded-full border px-4 py-2 text-sm font-bold shadow-sm transition-colors",
                on
                  ? "border-orange-500 bg-orange-500 text-white"
                  : "border-slate-200 bg-white text-slate-700 hover:bg-orange-50",
              )}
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
      {!d || !view || !story ? (
        <p className="text-sm text-muted-foreground">بيتحمل…</p>
      ) : tab === "details" ? (
        <div className="space-y-4">
          <div
            role="tablist"
            aria-label="تفاصيل"
            className="inline-flex gap-1 rounded-full bg-slate-100 p-1"
          >
            {VIEW_DEFS.map((v) => (
              <button
                key={v.id}
                type="button"
                role="tab"
                aria-selected={detailView === v.id}
                onClick={() =>
                  void nav({
                    to: "/company-position",
                    search: (v.id === "customers"
                      ? { tab: "details" }
                      : { tab: "details", view: v.id }) as never,
                  })
                }
                className={cn(
                  "inline-flex cursor-pointer items-center gap-2 rounded-full px-4 py-1.5 text-sm font-bold transition-colors",
                  detailView === v.id
                    ? "bg-white text-orange-600 shadow-sm"
                    : "text-slate-500 hover:text-slate-800",
                )}
              >
                <v.icon className="size-4" />
                {v.label}
              </button>
            ))}
          </div>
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

          <StoryHeadline text={story.headline} />

          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            <FinancialKpiCard
              tone="green"
              title="أصول الشركة"
              amount={view.assets}
              icon={<Landmark className="size-5" />}
              illustration={<BankIllustration className="w-full" />}
              pct={view.a.pct}
              delta={view.a.delta}
              info={
                <InfoHint title="أصول الشركة — إزاي اتحسبت">
                  <Lines
                    rows={ASSET_LINES.map((x) => ({ label: x.label, value: d.now.assets[x.key] }))}
                  />
                  <p>
                    من اللي عند الموردين: تأمين {egp(d.insurance)} ورصيد{" "}
                    {egp(Math.max(d.now.assets.suppliers_held - d.insurance, 0))}.
                  </p>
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
                d.now.future_supplier_cost > 0 ? (
                  <>
                    حجوزات جاية لسه ما بدأتش:{" "}
                    <bdi className="whitespace-nowrap">{egp(d.now.future_supplier_cost)}</bdi> — مش
                    داخلة في الخصوم
                  </>
                ) : undefined
              }
              info={
                <InfoHint title="الخصوم — إزاي اتحسبت">
                  <Lines
                    rows={LIABILITY_LINES.map((x) => ({
                      label: x.label,
                      value: d.now.liabilities[x.key] ?? 0,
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
                    علينا للموظفين.
                    {d.now.missing_cost_bookings > 0 &&
                      ` (${d.now.missing_cost_bookings} حجز تكلفته لسه ما اتسجلتش فمش محسوب.)`}
                  </p>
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

          <AssetsChapter families={story.assets} onPick={pick} />
          <LiabilitiesChapter
            families={story.liabilities}
            future={d.now.future_supplier_cost}
            onPick={pick}
          />
          <BridgeChapter steps={story.bridge} />
          <MonthsChapter points={story.months} />
        </>
      )}
    </div>
  );
}
