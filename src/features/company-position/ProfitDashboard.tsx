// «تحليل الربح» inside «المركز المالي» (owner 2026-12-15, «Valley X – Financial Center: Profit Analysis Section»),
// beside «قائمة الدخل» and in its look (the shared kit `@/components/finance`). Read only.
// Totals = the income statement's own (`ledger_monthly` → `incomeStatement()`); the split by customer / supplier /
// service / period = the same period's ledger lines (recognition entries carry the booking line, its customer and its
// supplier) — see `profit.ts`. Every sentence, alert and recommendation is computed from those figures.
import { useMemo, useState, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import {
  AlertTriangle,
  BadgeDollarSign,
  CalendarDays,
  ExternalLink,
  FileSpreadsheet,
  Filter,
  Layers,
  LineChart,
  Printer,
  RefreshCw,
  Sparkles,
  Truck,
  Users,
  X,
} from "lucide-react";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { cn } from "@/lib/utils";
import { todayCairo } from "@/features/finance/model";
import { accountsQuery, monthlyQuery } from "@/features/ledger/api";
import {
  incomeStatement,
  ALL_CUR,
  REPORT_CURRENCIES,
  type IncomeStatement,
} from "@/features/ledger/model";
import { download } from "@/features/crm/excel";
import {
  AlertList,
  ChangeBadge,
  ComparisonBars,
  DonutChart,
  PairBars,
  RankBars,
  RecommendationsPanel,
  SectionCard,
  SegmentedPills,
  TrendChart,
  CARD_SHADOW,
  TONE,
  VX,
  compact,
  chipClass,
  chipStyle,
  type Tone,
} from "@/components/finance";
import { totalsOf } from "./income";
import { profitDataQuery, type ProfitData } from "./profit-api";
import {
  bigMoves,
  bookingMargin,
  buildBooks,
  change,
  daysBetween,
  executiveInsight,
  groupFacts,
  insights as insightsOf,
  lossBookings,
  previousPeriod,
  quickOf,
  quickRange,
  recommendations as recommendationsOf,
  timeline,
  CATEGORY_LABEL,
  GRANS,
  NONE,
  QUICK,
  type Books,
  type Category,
  type Fact,
  type Gran,
  type Group,
  type Insight,
  type QuickRange,
  type Story,
  type Target,
  type Totals,
} from "./profit";

const nf = new Intl.NumberFormat("en-EG", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const dmy = (d: string) => d.split("-").reverse().join("/");
const has = (pl: IncomeStatement | null) =>
  !!pl && pl.sections.some((s) => s.lines.some((l) => Math.abs(l.amount) > 0.004));
const pctTxt = (v: number | null) => (v === null ? "غير متاح" : `${v}%`);

type Drill = Target & { title: string };

function books(d: ProfitData | undefined): Books | null {
  return d ? buildBooks(d.lines, d.tags, d.meta, d.res) : null;
}

export function ProfitDashboard({ can }: { can: boolean }) {
  const today = todayCairo();
  const [quick, setQuick] = useState<QuickRange | null>("month");
  const [range, setRange] = useState(() => quickRange("month", today));
  const [cur, setCur] = useState<string>(ALL_CUR);
  const [gran, setGran] = useState<Gran>("day");
  const [focus, setFocus] = useState<Category | null>(null);
  const [drill, setDrill] = useState<Drill | null>(null);
  const { from, to } = range;
  const prevRange = useMemo(() => previousPeriod(quick, from, to), [quick, from, to]);

  const accounts = useQuery({ ...accountsQuery("", cur), enabled: can });
  const monthly = useQuery({ ...monthlyQuery(from, to, cur), enabled: can });
  const prevMonthly = useQuery({
    ...monthlyQuery(prevRange.from, prevRange.to, cur),
    enabled: can,
  });
  // after ledger_monthly (it brings the books up to date) → the same lines it summed
  const data = useQuery(profitDataQuery(from, to, cur, accounts.data, can && !!monthly.data));
  const prevData = useQuery(
    profitDataQuery(prevRange.from, prevRange.to, cur, accounts.data, can && !!prevMonthly.data),
  );

  const pl = useMemo(
    () =>
      accounts.data && monthly.data ? incomeStatement(accounts.data, monthly.data, from, to) : null,
    [accounts.data, monthly.data, from, to],
  );
  const prevPl = useMemo(() => {
    const p =
      accounts.data && prevMonthly.data
        ? incomeStatement(accounts.data, prevMonthly.data, prevRange.from, prevRange.to)
        : null;
    return has(p) ? p : null;
  }, [accounts.data, prevMonthly.data, prevRange]);

  const unit = cur === ALL_CUR ? "EGP" : cur;
  const money = (v: number) => `${unit} ${nf.format(v)}`;
  const short = (v: number) => `${compact(v)} ${cur === ALL_CUR ? "جنيه" : cur}`;

  const bk = useMemo(() => books(data.data), [data.data]);
  const pbk = useMemo(() => (prevPl ? books(prevData.data) : null), [prevData.data, prevPl]);
  const names = data.data?.names;
  const nameOf = (side: "customer" | "supplier") => (k: string) =>
    k === NONE
      ? side === "customer"
        ? "بدون عميل"
        : "بدون مورد محدد"
      : (names?.get(k) ?? "غير متاح (بدون صلاحية)");

  const facts = useMemo(
    () => (bk ? (focus ? bk.facts.filter((f) => f.category === focus) : bk.facts) : []),
    [bk, focus],
  );
  const effGran: Gran = gran === "day" && daysBetween(from, to) > 120 ? "week" : gran;

  const story = useMemo((): (Story & { groupsAll: Group[] }) | null => {
    if (!pl || !bk || !data.data) return null;
    const now: Totals = totalsOf(pl);
    const prev: Totals | null = prevPl ? totalsOf(prevPl) : null;
    const services = groupFacts(
      bk.facts,
      (f) => f.category,
      (k) => CATEGORY_LABEL[k as Category] ?? k,
    );
    const customers = groupFacts(facts, (f) => f.customer_id, nameOf("customer"));
    const suppliers = groupFacts(facts, (f) => f.supplier_id, nameOf("supplier"));
    const prevServices = pbk
      ? groupFacts(
          pbk.facts,
          (f) => f.category,
          (k) => CATEGORY_LABEL[k as Category] ?? k,
        )
      : null;
    const only = focus ? new Set(facts.map((f) => f.line_id)) : null;
    const points = timeline(data.data.lines, from, to, effGran, only);
    const exp = pl.sections.find((s) => s.key === "expense")?.lines ?? [];
    const te = [...exp].sort((a, b) => b.amount - a.amount)[0];
    return {
      now,
      prev,
      services,
      customers,
      suppliers,
      prevServices,
      losses: lossBookings(facts),
      points,
      gran: effGran,
      topExpense: te && te.amount > 0 ? { name: te.name, amount: te.amount } : null,
      groupsAll: services,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pl, prevPl, bk, pbk, facts, focus, data.data, from, to, effGran]);

  if (!can)
    return (
      <p className="rounded-xl border bg-white p-4 text-sm text-muted-foreground">
        تحليل الربح محتاج صلاحية «المالية» وصلاحية رؤية تكلفة الموردين.
      </p>
    );

  const pickQuick = (q: QuickRange) => {
    setQuick(q);
    setRange(quickRange(q, today));
  };
  const pickDate = (k: "from" | "to", v: string) => {
    if (!v) return;
    const r = { ...range, [k]: v };
    if (r.from > r.to) return;
    setRange(r);
    setQuick(quickOf(r.from, r.to, today));
  };
  const fetching =
    accounts.isFetching || monthly.isFetching || prevMonthly.isFetching || data.isFetching;
  const err = accounts.error ?? monthly.error ?? prevMonthly.error ?? data.error ?? prevData.error;
  const updated = Math.max(monthly.dataUpdatedAt, data.dataUpdatedAt);
  const period = `${dmy(from)} — ${dmy(to)}`;
  const prevTxt = `${dmy(prevRange.from)} — ${dmy(prevRange.to)}`;
  const refresh = () => {
    void accounts.refetch();
    void monthly.refetch().then(() => void data.refetch());
    void prevMonthly.refetch().then(() => void prevData.refetch());
  };
  const items = story ? insightsOf(story, short) : [];
  const recs = story ? recommendationsOf(story, short) : [];
  const exportXlsx = async () => {
    if (!story || !bk) return;
    download(
      await workbook(story, bk, items, recs, period, prevTxt, focus, names),
      `تحليل الربح ${from} - ${to}.xlsx`,
    );
  };
  const open = (t: Target) => {
    const title =
      t.type === "losses"
        ? "حجوزات بخسارة"
        : t.type === "service"
          ? (CATEGORY_LABEL[t.key as Category] ?? t.key)
          : nameOf(t.type)(t.key);
    setDrill({ ...t, title });
  };
  const gap =
    story && bk ? Math.abs(bk.revenue - story.now.revenue) + Math.abs(bk.cost - story.now.cost) : 0;

  return (
    <div className="relative space-y-4 print:space-y-3">
      <div
        aria-hidden
        className="pointer-events-none absolute -inset-x-4 -top-6 -z-10 h-[520px] opacity-70 print:hidden"
        style={{
          background:
            "radial-gradient(60% 50% at 85% 0%, rgba(255,106,0,.14), transparent 70%), radial-gradient(40% 40% at 10% 30%, rgba(139,92,246,.10), transparent 70%)",
        }}
      />
      {/* header */}
      <div
        className="flex flex-wrap items-start justify-between gap-3 rounded-[20px] border bg-white/90 p-4 backdrop-blur"
        style={{ borderColor: VX.border, boxShadow: CARD_SHADOW }}
      >
        <div className="min-w-0">
          <h2 className="flex items-center gap-2 text-[22px] font-black" style={{ color: VX.ink }}>
            <BadgeDollarSign className="size-6" style={{ color: VX.orange }} />
            تحليل الربح
          </h2>
          <p className="mt-1 text-sm text-slate-500">
            تحليل مصادر الربح وتوزيعه حسب العملاء والموردين والخدمات والفترات الزمنية.
          </p>
          <div className="mt-3 print:hidden">
            <SegmentedPills
              options={QUICK}
              value={quick}
              onChange={pickQuick}
              label="الفترة"
              extra={
                quick === null && (
                  <span className="rounded-full border border-blue-300 bg-blue-50 px-4 py-1.5 text-sm font-bold text-blue-700">
                    فترة مخصصة
                  </span>
                )
              }
            />
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {(["from", "to"] as const).map((k) => (
            <label key={k} className={cn(chipClass, "cursor-default")} style={chipStyle}>
              <CalendarDays className="size-4 text-slate-500" />
              <span className="text-xs text-slate-500">
                {k === "from" ? "من تاريخ" : "إلى تاريخ"}
              </span>
              <input
                type="date"
                value={range[k]}
                {...(k === "from" ? { max: to } : { min: from })}
                onChange={(e) => pickDate(k, e.target.value)}
                className="bg-transparent text-sm outline-none"
              />
            </label>
          ))}
          <select
            value={cur}
            onChange={(e) => setCur(e.target.value)}
            aria-label="العملة"
            className={cn(chipClass, "print:hidden")}
            style={chipStyle}
          >
            {REPORT_CURRENCIES.map((c) => (
              <option key={c.value} value={c.value}>
                {c.label}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => void exportXlsx()}
            disabled={!story}
            className={cn(chipClass, "print:hidden")}
            style={chipStyle}
          >
            <FileSpreadsheet className="size-4" style={{ color: VX.green }} />
            Excel
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className={cn(chipClass, "print:hidden")}
            style={chipStyle}
          >
            <Printer className="size-4" />
            طباعة
          </button>
          <button
            type="button"
            onClick={refresh}
            className={cn(chipClass, "print:hidden")}
            style={chipStyle}
            title="تحديث"
          >
            <RefreshCw className={cn("size-4", fetching && "animate-spin")} />
            {updated
              ? `آخر تحديث ${new Date(updated).toLocaleTimeString("ar-EG", { hour: "2-digit", minute: "2-digit" })}`
              : "تحديث"}
          </button>
        </div>
      </div>

      {err && (
        <p className="rounded-xl border border-destructive/40 bg-white p-3 text-sm text-destructive">
          {(err as Error).message}
        </p>
      )}
      {!story || !bk ? (
        !err && (
          <div className="grid gap-4 md:grid-cols-2">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="h-48 animate-pulse rounded-[20px] bg-slate-100" />
            ))}
          </div>
        )
      ) : (
        <>
          <p className="text-xs text-slate-500">
            الفترة: <bdi>{period}</bdi> · الفترة السابقة المماثلة: <bdi>{prevTxt}</bdi>
            {!story.prev && " (لا توجد فيها قيود، فالمقارنة غير متاحة — الدفاتر بدأت 30/11/2026)"} ·
            الإجماليات هي نفس أرقام{" "}
            <Link
              to="/income-statement"
              search={{ from, to, cur } as never}
              className="font-semibold text-orange-600 hover:underline"
            >
              قائمة الدخل
            </Link>
            ، والتوزيع من قيود الإيراد والتكلفة لكل خدمة بدأت (الحجوزات اللي لسه ما بدأتش مش داخلة
            في الربح).
          </p>
          {gap > 0.05 && (
            <p className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
              التفصيل مختلف عن قائمة الدخل بـ {money(gap)} — غالبًا قيود اتسجلت دلوقتي. اضغط
              «تحديث».
            </p>
          )}

          <ExecutiveSummary story={story} money={money} short={short} items={items} onOpen={open} />

          {focus && (
            <div className="flex flex-wrap items-center gap-2 rounded-xl border border-blue-200 bg-blue-50 px-3 py-2 text-sm text-blue-800 print:hidden">
              <Filter className="size-4" />
              العملاء والموردين والتحليل الزمني مفلترين على خدمة «{CATEGORY_LABEL[focus]}».
              <button
                type="button"
                onClick={() => setFocus(null)}
                className="inline-flex cursor-pointer items-center gap-1 rounded-full bg-white px-2.5 py-0.5 text-xs font-bold hover:bg-blue-100"
              >
                <X className="size-3.5" /> إلغاء الفلتر
              </button>
            </div>
          )}

          <ServicesSection
            story={story}
            money={money}
            focus={focus}
            onFocus={(k) => setFocus((f) => (f === k ? null : k))}
            onOpen={open}
          />
          <CustomersSection groups={story.customers} money={money} onOpen={open} />
          <SuppliersSection
            groups={story.suppliers}
            facts={facts}
            lines={data.data?.lines ?? []}
            from={from}
            to={to}
            gran={effGran}
            money={money}
            onOpen={open}
          />
          <TimeSection
            story={story}
            gran={gran}
            effGran={effGran}
            setGran={setGran}
            money={money}
            prevTxt={prevTxt}
            filtered={!!focus}
            days={daysBetween(from, to)}
          />

          <div className="grid gap-4 xl:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
            <AlertList
              title="أهم الاستنتاجات والتنبيهات"
              empty="لا توجد تنبيهات — الأرقام في الحدود الطبيعية."
              items={items.map((a, i) => ({
                key: `${i}${a.title}`,
                level: a.level,
                title: a.title,
                text: a.text,
                ...(a.target ? { onClick: () => open(a.target as Target) } : {}),
              }))}
            />
            <RecommendationsPanel
              title="توصيات لتحسين الربحية"
              items={recs}
              note="مبنية على أرقام الفترة المحددة — اقتراحات وليست قرارات."
              empty="لا توجد توصيات للفترة دي."
            />
          </div>

          <DrillSheet
            drill={drill}
            facts={bk.facts}
            names={names}
            money={money}
            onClose={() => setDrill(null)}
          />
        </>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ executive summary

function ExecutiveSummary({
  story,
  money,
  short,
  items,
  onOpen,
}: {
  story: Story;
  money: (v: number) => string;
  short: (v: number) => string;
  items: Insight[];
  onOpen: (t: Target) => void;
}) {
  const { now, prev } = story;
  const nm = now.revenue ? Math.round((now.net / now.revenue) * 1000) / 10 : null;
  const pnm = prev && prev.revenue ? Math.round((prev.net / prev.revenue) * 1000) / 10 : null;
  const cells: {
    label: string;
    value: string;
    pct: number | null;
    good: boolean | null;
    tone: Tone;
    prev?: string;
  }[] = [
    {
      label: "إجمالي الإيرادات",
      value: money(now.revenue),
      pct: prev ? change(prev.revenue, now.revenue) : null,
      good: null,
      tone: "purple",
      ...(prev ? { prev: money(prev.revenue) } : {}),
    },
    {
      label: "إجمالي تكلفة الخدمات والمبيعات",
      value: money(now.cost),
      pct: prev ? change(prev.cost, now.cost) : null,
      good: null,
      tone: "amber",
      ...(prev ? { prev: money(prev.cost) } : {}),
    },
    {
      label: "مجمل الربح",
      value: money(now.gross),
      pct: prev ? change(prev.gross, now.gross) : null,
      good: null,
      tone: "blue",
      ...(prev ? { prev: money(prev.gross) } : {}),
    },
    {
      label: "المصروفات التشغيلية",
      value: money(now.expenses),
      pct: prev ? change(prev.expenses, now.expenses) : null,
      good: null,
      tone: "red",
      ...(prev ? { prev: money(prev.expenses) } : {}),
    },
    {
      label: "صافي الربح",
      value: money(now.net),
      pct: prev ? change(prev.net, now.net) : null,
      good: null,
      tone: now.net < 0 ? "red" : "green",
      ...(prev ? { prev: money(prev.net) } : {}),
    },
    {
      label: "هامش صافي الربح",
      value: pctTxt(nm),
      pct: nm !== null && pnm !== null ? Math.round((nm - pnm) * 10) / 10 : null,
      good: null,
      tone: "orange",
      ...(pnm !== null ? { prev: `${pnm}%` } : {}),
    },
  ];
  // costs / expenses going up is bad news
  const goodWhenUp = [true, false, true, false, true, true];
  const warns = items.filter(
    (i) =>
      i.level === "critical" &&
      (i.title.startsWith("الإيرادات ترتفع") ||
        i.title.startsWith("خدمة تحقق") ||
        i.title.includes("عميل") ||
        i.title.includes("عملاء")),
  );
  return (
    <section
      className="rounded-[24px] border p-4 sm:p-5"
      style={{
        background: "linear-gradient(135deg, #FFF7ED 0%, #FFFFFF 55%, #F5F3FF 100%)",
        borderColor: TONE.orange.border,
        boxShadow: CARD_SHADOW,
      }}
    >
      <header className="mb-3 flex items-center gap-2">
        <Sparkles className="size-6" style={{ color: VX.orange }} />
        <h3 className="text-[18px] font-black" style={{ color: VX.ink }}>
          الملخص التنفيذي للربح
        </h3>
      </header>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-6">
        {cells.map((c, i) => (
          <div
            key={c.label}
            className="min-w-0 rounded-2xl border bg-white/80 p-3"
            style={{ borderColor: TONE[c.tone].border }}
          >
            <p className="truncate text-xs font-bold text-slate-500" title={c.label}>
              {c.label}
            </p>
            <p
              dir="ltr"
              className="mt-1 truncate text-right text-[19px] font-black tabular-nums"
              style={{ color: TONE[c.tone].ink }}
              title={c.value}
            >
              {c.value}
            </p>
            <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
              {i === 5 ? (
                c.pct === null ? (
                  <span className="text-[11px] font-semibold text-slate-400">مفيش مقارنة</span>
                ) : (
                  <span
                    className="rounded-full px-2 py-0.5 text-[11px] font-bold"
                    style={{
                      background: c.pct >= 0 ? TONE.green.chip : TONE.red.chip,
                      color: c.pct >= 0 ? VX.green : VX.red,
                    }}
                    dir="ltr"
                  >
                    {c.pct > 0 ? "+" : ""}
                    {c.pct} pt
                  </span>
                )
              ) : (
                <ChangeBadge
                  pct={c.pct}
                  good={c.pct === null ? null : c.pct >= 0 === goodWhenUp[i]}
                  size="sm"
                />
              )}
              {c.prev && (
                <span className="truncate text-[11px] text-slate-400">
                  السابقة: <bdi dir="ltr">{c.prev}</bdi>
                </span>
              )}
            </div>
          </div>
        ))}
      </div>
      <p className="mt-4 rounded-2xl bg-white/80 p-3 text-[15px] font-semibold leading-7 text-slate-800">
        {executiveInsight(now, prev, short)}
      </p>
      {warns.length > 0 && (
        <ul className="mt-2 space-y-1.5">
          {warns.slice(0, 3).map((w) => (
            <li key={w.title}>
              <button
                type="button"
                disabled={!w.target}
                onClick={() => w.target && onOpen(w.target)}
                className="flex w-full items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-2.5 text-right text-sm text-rose-900 enabled:cursor-pointer enabled:hover:bg-rose-100"
              >
                <AlertTriangle className="mt-0.5 size-4 shrink-0 text-rose-600" />
                <span>
                  <b>{w.title}</b> — {w.text}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

// ------------------------------------------------------------------ helpers

function marginTone(m: number | null, gross: number): { t: string; c: string } {
  if (gross < -0.004) return { t: "خسارة", c: "bg-rose-100 text-rose-700" };
  if (m === null) return { t: "—", c: "bg-slate-100 text-slate-500" };
  if (m >= 15) return { t: "ربح عالي", c: "bg-emerald-100 text-emerald-700" };
  if (m >= 5) return { t: "ربح متوسط", c: "bg-blue-100 text-blue-700" };
  return { t: "ربح منخفض", c: "bg-amber-100 text-amber-700" };
}

function GroupTable({
  rows,
  money,
  onPick,
  first,
  extra,
}: {
  rows: Group[];
  money: (v: number) => string;
  onPick: (g: Group) => void;
  first: string;
  extra?: { head: string; cell: (g: Group) => ReactNode }[];
}) {
  const [all, setAll] = useState(false);
  const shown = all ? rows : rows.slice(0, 10);
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[760px] text-sm">
        <thead>
          <tr className="text-right text-xs text-slate-500">
            <th className="py-2 font-semibold">{first}</th>
            <th className="py-2 font-semibold">الإيرادات</th>
            <th className="py-2 font-semibold">التكلفة المباشرة</th>
            <th className="py-2 font-semibold">مجمل الربح</th>
            <th className="py-2 font-semibold">الهامش</th>
            <th className="py-2 font-semibold">الحجوزات</th>
            {extra?.map((e) => (
              <th key={e.head} className="py-2 font-semibold">
                {e.head}
              </th>
            ))}
            <th className="py-2 font-semibold">المؤشر</th>
          </tr>
        </thead>
        <tbody>
          {shown.map((g) => {
            const mt = marginTone(g.margin, g.gross);
            return (
              <tr
                key={g.key}
                onClick={() => onPick(g)}
                className="cursor-pointer border-t hover:bg-slate-50"
                style={{ borderColor: VX.border }}
              >
                <td className="max-w-[14rem] truncate py-2 font-semibold">{g.label}</td>
                <td dir="ltr" className="py-2 text-right tabular-nums">
                  {money(g.revenue)}
                </td>
                <td dir="ltr" className="py-2 text-right tabular-nums">
                  {money(g.cost)}
                </td>
                <td
                  dir="ltr"
                  className={cn(
                    "py-2 text-right font-bold tabular-nums",
                    g.gross < 0 && "text-rose-600",
                  )}
                >
                  {money(g.gross)}
                </td>
                <td className="py-2 tabular-nums">{pctTxt(g.margin)}</td>
                <td className="py-2 tabular-nums">{g.bookings}</td>
                {extra?.map((e) => (
                  <td key={e.head} className="py-2 tabular-nums">
                    {e.cell(g)}
                  </td>
                ))}
                <td className="py-2">
                  <span className={cn("rounded-full px-2 py-0.5 text-[11px] font-bold", mt.c)}>
                    {mt.t}
                  </span>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {rows.length > 10 && (
        <button
          type="button"
          onClick={() => setAll((a) => !a)}
          className="mt-2 cursor-pointer text-xs font-bold text-orange-600 hover:underline print:hidden"
        >
          {all ? "عرض أول 10" : `عرض الكل (${rows.length})`}
        </button>
      )}
    </div>
  );
}

const rankNote = (g: Group) => `هامش ${pctTxt(g.margin)} · ${g.bookings} حجز`;

// ------------------------------------------------------------------ services

function ServicesSection({
  story,
  money,
  focus,
  onFocus,
  onOpen,
}: {
  story: Story;
  money: (v: number) => string;
  focus: Category | null;
  onFocus: (k: Category) => void;
  onOpen: (t: Target) => void;
}) {
  const s = story.services;
  const total = s.reduce((a, g) => a + Math.max(g.revenue, 0), 0);
  const donut = s
    .filter((g) => g.revenue > 0.004)
    .sort((a, b) => b.revenue - a.revenue)
    .map((g) => ({
      key: g.key,
      label: g.label,
      value: g.revenue,
      pct: total ? Math.round((g.revenue / total) * 1000) / 10 : 0,
    }));
  const avg = bookingMargin(s);
  return (
    <SectionCard
      title="تحليل الربح حسب الخدمات"
      icon={<Layers className="size-6" style={{ color: VX.purple }} />}
      hint="اضغط على خدمة في الرسم الدائري لفلترة باقي الصفحة عليها، أو على سطر لعرض حجوزاتها وتكلفتها."
    >
      {s.length === 0 ? (
        <p className="py-10 text-center text-sm text-slate-400">لا توجد خدمات بدأت في الفترة دي.</p>
      ) : (
        <>
          <div className="grid gap-5 xl:grid-cols-3">
            <div>
              <p className="mb-2 text-sm font-bold text-slate-600">توزيع الإيرادات حسب الخدمة</p>
              <DonutChart
                data={donut}
                centerLabel="الإيرادات"
                unit={money(0).split(" ")[0] ?? ""}
                money={money}
                onPick={(x) => onFocus(x.key as Category)}
              />
              {focus && (
                <p className="mt-1 text-[11px] text-blue-600">مفلتر: {CATEGORY_LABEL[focus]}</p>
              )}
            </div>
            <div>
              <p className="mb-2 text-sm font-bold text-slate-600">الإيرادات مقابل التكلفة</p>
              <PairBars
                rows={[...s]
                  .sort((a, b) => b.revenue - a.revenue)
                  .map((g) => ({ key: g.key, label: g.label, a: g.revenue, b: g.cost }))}
                aLabel="الإيرادات"
                bLabel="التكلفة المباشرة"
                money={money}
                onPick={(r) => onOpen({ type: "service", key: r.key })}
              />
            </div>
            <div>
              <p className="mb-2 text-sm font-bold text-slate-600">ترتيب الخدمات حسب مجمل الربح</p>
              <RankBars
                rows={s.map((g) => ({
                  key: g.key,
                  label: g.label,
                  value: g.gross,
                  note: rankNote(g),
                }))}
                money={money}
                onPick={(r) => onOpen({ type: "service", key: r.key })}
              />
            </div>
          </div>
          <div className="mt-4">
            <GroupTable
              rows={s}
              money={money}
              first="الخدمة"
              onPick={(g) => onOpen({ type: "service", key: g.key })}
              extra={[
                {
                  head: "متوسط الربح للحجز",
                  cell: (g) => (g.avg === null ? "—" : <bdi dir="ltr">{money(g.avg)}</bdi>),
                },
                {
                  head: "توزيع المصروفات / صافي الربح",
                  cell: () => (
                    <span
                      className="text-slate-400"
                      title="المصروفات التشغيلية مش متسجلة على خدمة في الدفاتر، فمفيش أساس محاسبي لتوزيعها — صافي الربح متاح للشركة كلها بس."
                    >
                      غير متاح
                    </span>
                  ),
                },
              ]}
            />
            {avg !== null &&
              s.some(
                (g) =>
                  (g.revShare ?? 0) >= 20 &&
                  g.margin !== null &&
                  g.margin < Math.min(avg * 0.6, avg - 3),
              ) && (
                <p className="mt-2 rounded-xl bg-amber-50 p-2.5 text-xs font-semibold text-amber-900">
                  خدمات بإيرادات عالية وهامش منخفض:{" "}
                  {s
                    .filter(
                      (g) =>
                        (g.revShare ?? 0) >= 20 &&
                        g.margin !== null &&
                        g.margin < Math.min(avg * 0.6, avg - 3),
                    )
                    .map((g) => `${g.label} (${g.revShare}% من الإيرادات، هامش ${g.margin}%)`)
                    .join("، ")}
                  .
                </p>
              )}
          </div>
        </>
      )}
    </SectionCard>
  );
}

// ------------------------------------------------------------------ customers

function CustomersSection({
  groups,
  money,
  onOpen,
}: {
  groups: Group[];
  money: (v: number) => string;
  onOpen: (t: Target) => void;
}) {
  const real = groups.filter((g) => g.key !== NONE);
  const top = real.slice(0, 10);
  const low = [...real]
    .filter((g) => g.gross >= 0)
    .sort((a, b) => a.gross - b.gross)
    .slice(0, 5);
  const loss = real.filter((g) => g.gross < -0.004);
  const byRev = [...real].sort((a, b) => b.revenue - a.revenue).slice(0, 8);
  const byMargin = [...real]
    .filter((g) => g.margin !== null)
    .sort((a, b) => (b.margin ?? 0) - (a.margin ?? 0))
    .slice(0, 10);
  const pick = (k: string) => onOpen({ type: "customer", key: k });
  return (
    <SectionCard
      title="تحليل الربح حسب العملاء"
      icon={<Users className="size-6" style={{ color: VX.blue }} />}
      hint="مجمل الربح = إيراد خدمات العميل المعترف بها − تكلفتها المباشرة. اضغط على عميل لعرض حجوزاته وملفه."
    >
      {real.length === 0 ? (
        <p className="py-10 text-center text-sm text-slate-400">
          لا توجد حجوزات بدأت في الفترة دي.
        </p>
      ) : (
        <>
          <div className="grid gap-5 xl:grid-cols-3">
            <div>
              <p className="mb-2 text-sm font-bold text-slate-600">أعلى 10 عملاء ربحًا</p>
              <RankBars
                rows={top.map((g) => ({
                  key: g.key,
                  label: g.label,
                  value: g.gross,
                  note: rankNote(g),
                }))}
                money={money}
                onPick={(r) => pick(r.key)}
              />
            </div>
            <div>
              <p className="mb-2 text-sm font-bold text-slate-600">الإيرادات مقابل التكلفة</p>
              <PairBars
                rows={byRev.map((g) => ({ key: g.key, label: g.label, a: g.revenue, b: g.cost }))}
                aLabel="الإيرادات"
                bLabel="التكلفة المباشرة"
                money={money}
                onPick={(r) => pick(r.key)}
              />
            </div>
            <div>
              <p className="mb-2 text-sm font-bold text-slate-600">مقارنة هامش الربح</p>
              <RankBars
                rows={byMargin.map((g) => ({
                  key: g.key,
                  label: g.label,
                  value: g.margin ?? 0,
                  note: `مجمل ربح ${compact(g.gross)}`,
                  color: (g.margin ?? 0) < 0 ? VX.red : VX.blue,
                }))}
                money={(v) => `${v}%`}
                format={(v) => `${v}%`}
                onPick={(r) => pick(r.key)}
              />
            </div>
          </div>
          <div className="mt-4 grid gap-3 md:grid-cols-3">
            <MiniList
              title="الأعلى ربحًا"
              tone="green"
              rows={real.slice(0, 5)}
              money={money}
              onPick={pick}
            />
            <MiniList title="الأقل ربحًا" tone="amber" rows={low} money={money} onPick={pick} />
            <MiniList
              title="عملاء بخسارة"
              tone="red"
              rows={loss}
              money={money}
              onPick={pick}
              empty="لا يوجد عملاء بخسارة."
            />
          </div>
          <div className="mt-4">
            <GroupTable
              rows={groups}
              money={money}
              first="العميل"
              onPick={(g) => pick(g.key)}
              extra={[{ head: "المساهمة في مجمل الربح", cell: (g) => pctTxt(g.share) }]}
            />
          </div>
        </>
      )}
    </SectionCard>
  );
}

function MiniList({
  title,
  tone,
  rows,
  money,
  onPick,
  empty = "—",
}: {
  title: string;
  tone: Tone;
  rows: Group[];
  money: (v: number) => string;
  onPick: (k: string) => void;
  empty?: string;
}) {
  return (
    <div
      className="rounded-2xl border p-3"
      style={{ borderColor: TONE[tone].border, background: TONE[tone].from }}
    >
      <p className="mb-1.5 text-sm font-extrabold" style={{ color: TONE[tone].ink }}>
        {title}
      </p>
      {rows.length === 0 ? (
        <p className="text-xs text-slate-500">{empty}</p>
      ) : (
        <ul className="space-y-1">
          {rows.map((g) => (
            <li key={g.key}>
              <button
                type="button"
                onClick={() => onPick(g.key)}
                className="flex w-full cursor-pointer items-center justify-between gap-2 rounded-lg px-1.5 py-1 text-right text-[13px] hover:bg-white"
              >
                <span className="truncate font-semibold">{g.label}</span>
                <bdi
                  dir="ltr"
                  className={cn("shrink-0 tabular-nums", g.gross < 0 && "text-rose-600")}
                >
                  {money(g.gross)}
                </bdi>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ suppliers

function SuppliersSection({
  groups,
  facts,
  lines,
  from,
  to,
  gran,
  money,
  onOpen,
}: {
  groups: Group[];
  facts: Fact[];
  lines: ProfitData["lines"];
  from: string;
  to: string;
  gran: Gran;
  money: (v: number) => string;
  onOpen: (t: Target) => void;
}) {
  const byCost = [...groups].sort((a, b) => b.cost - a.cost);
  const totalCost = byCost.reduce((a, g) => a + Math.max(g.cost, 0), 0);
  const donut = byCost
    .filter((g) => g.cost > 0.004)
    .map((g) => ({
      key: g.key,
      label: g.label,
      value: g.cost,
      pct: totalCost ? Math.round((g.cost / totalCost) * 1000) / 10 : 0,
    }));
  const donutTop =
    donut.length > 6
      ? [
          ...donut.slice(0, 5),
          {
            key: "other",
            label: "أخرى",
            value: Math.round(donut.slice(5).reduce((a, x) => a + x.value, 0) * 100) / 100,
            pct: Math.round(donut.slice(5).reduce((a, x) => a + x.pct, 0) * 10) / 10,
          },
        ]
      : donut;
  const trend = useMemo(() => {
    const top = byCost.filter((g) => g.key !== NONE).slice(0, 3);
    const total = timeline(lines, from, to, gran, new Set(facts.map((f) => f.line_id)));
    const per = top.map((g) =>
      timeline(
        lines,
        from,
        to,
        gran,
        new Set(facts.filter((f) => f.supplier_id === g.key).map((f) => f.line_id)),
      ),
    );
    return {
      top,
      pts: total.map((p, i) => {
        const row: Record<string, string | number> = { label: p.label, total: p.cost };
        per.forEach((s, j) => (row[`s${j}`] = s[i]?.cost ?? 0));
        return row;
      }),
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [groups, facts, lines, from, to, gran]);
  const pick = (k: string) => k !== "other" && onOpen({ type: "supplier", key: k });
  const colors = [VX.purple, VX.blue, VX.amber];
  return (
    <SectionCard
      title="تحليل الربح حسب الموردين"
      icon={<Truck className="size-6" style={{ color: VX.amber }} />}
      hint="التكلفة هنا = تكلفة الخدمات المعترف بها في الدفاتر عند بدء الخدمة، مش المدفوع للمورد ولا رصيده. اضغط على مورد لعرض حجوزاته وصفحته."
    >
      {groups.length === 0 ? (
        <p className="py-10 text-center text-sm text-slate-400">
          لا توجد تكاليف خدمات في الفترة دي.
        </p>
      ) : (
        <>
          <div className="grid gap-5 xl:grid-cols-3">
            <div>
              <p className="mb-2 text-sm font-bold text-slate-600">أعلى الموردين تكلفة</p>
              <RankBars
                rows={byCost.slice(0, 10).map((g) => ({
                  key: g.key,
                  label: g.label,
                  value: g.cost,
                  note: `${pctTxt(g.costShare)} من التكلفة · ${g.bookings} حجز`,
                  color: VX.amber,
                }))}
                money={money}
                onPick={(r) => pick(r.key)}
              />
            </div>
            <div>
              <p className="mb-2 text-sm font-bold text-slate-600">ترتيب الموردين حسب الربحية</p>
              <RankBars
                rows={groups
                  .slice(0, 10)
                  .map((g) => ({ key: g.key, label: g.label, value: g.gross, note: rankNote(g) }))}
                money={money}
                onPick={(r) => pick(r.key)}
              />
            </div>
            <div>
              <p className="mb-2 text-sm font-bold text-slate-600">توزيع تكلفة الموردين</p>
              <DonutChart
                data={donutTop}
                centerLabel="التكلفة"
                unit={money(0).split(" ")[0] ?? ""}
                money={money}
                onPick={(x) => pick(x.key)}
              />
            </div>
          </div>
          <div className="mt-4 grid gap-5 xl:grid-cols-2">
            <div>
              <p className="mb-2 text-sm font-bold text-slate-600">الإيرادات مقابل تكلفة المورد</p>
              <PairBars
                rows={byCost
                  .slice(0, 8)
                  .map((g) => ({ key: g.key, label: g.label, a: g.revenue, b: g.cost }))}
                aLabel="إيراد خدماته"
                bLabel="تكلفته"
                money={money}
                onPick={(r) => pick(r.key)}
              />
            </div>
            <div>
              <p className="mb-2 text-sm font-bold text-slate-600">اتجاه تكلفة الموردين</p>
              {trend.pts.some((p) => Number(p["total"])) ? (
                <TrendChart
                  data={trend.pts}
                  xKey="label"
                  money={money}
                  series={[
                    { key: "total", label: "إجمالي التكلفة", color: VX.red, area: true },
                    ...trend.top.map((g, j) => ({
                      key: `s${j}`,
                      label: g.label,
                      color: colors[j] ?? VX.grey,
                    })),
                  ]}
                />
              ) : (
                <p className="py-10 text-center text-sm text-slate-400">لا توجد تكلفة للرسم.</p>
              )}
            </div>
          </div>
          <div className="mt-4">
            <GroupTable
              rows={byCost}
              money={money}
              first="المورد"
              onPick={(g) => pick(g.key)}
              extra={[{ head: "من إجمالي التكلفة", cell: (g) => pctTxt(g.costShare) }]}
            />
          </div>
        </>
      )}
    </SectionCard>
  );
}

// ------------------------------------------------------------------ time

function TimeSection({
  story,
  gran,
  effGran,
  setGran,
  money,
  prevTxt,
  filtered,
  days,
}: {
  story: Story;
  gran: Gran;
  effGran: Gran;
  setGran: (g: Gran) => void;
  money: (v: number) => string;
  prevTxt: string;
  filtered: boolean;
  days: number;
}) {
  const pts = story.points.map((p) => ({ ...p, margin: p.margin ?? 0 }));
  const live = story.points.some((p) => p.revenue || p.cost || p.expenses);
  const moves = bigMoves(story.points, money);
  const { now, prev } = story;
  return (
    <SectionCard
      title="التحليل الزمني للربح"
      icon={<LineChart className="size-6" style={{ color: VX.orange }} />}
      actions={
        <div className="print:hidden">
          <SegmentedPills options={GRANS} value={gran} onChange={setGran} label="التقسيم" />
        </div>
      }
    >
      {gran !== effGran && (
        <p className="mb-2 text-[11px] text-slate-500">
          الفترة أطول من 120 يوم، فالرسم اليومي اتعرض أسبوعي.
        </p>
      )}
      {gran === "day" && days === 1 && (
        <p className="mb-2 text-[11px] text-slate-500">
          يوم واحد — اختار فترة أطول عشان تشوف الحركة.
        </p>
      )}
      {filtered && (
        <p className="mb-2 text-[11px] text-blue-600">
          مفلتر على خدمة: المصروفات التشغيلية مش موزعة على الخدمات، فصافي الربح هنا = مجمل الربح.
        </p>
      )}
      {!live ? (
        <p className="py-10 text-center text-sm text-slate-400">لا توجد قيود للرسم في الفترة دي.</p>
      ) : (
        <div className="grid gap-5 xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
          <div>
            <p className="mb-2 text-sm font-bold text-slate-600">
              الإيرادات والتكلفة المباشرة ومجمل وصافي الربح
            </p>
            <TrendChart
              data={pts}
              xKey="label"
              money={money}
              height={260}
              series={[
                { key: "revenue", label: "الإيرادات", color: VX.purple, area: true },
                { key: "cost", label: "التكلفة المباشرة", color: VX.amber },
                { key: "gross", label: "مجمل الربح", color: VX.blue },
                ...(filtered ? [] : [{ key: "net", label: "صافي الربح", color: "#22C55E" }]),
              ]}
            />
          </div>
          <div>
            <p className="mb-2 text-sm font-bold text-slate-600">
              اتجاه هامش {filtered ? "مجمل" : "صافي"} الربح
            </p>
            <TrendChart
              data={pts.map((p) => ({
                ...p,
                m: filtered
                  ? p.revenue
                    ? Math.round((p.gross / p.revenue) * 1000) / 10
                    : 0
                  : p.margin,
              }))}
              xKey="label"
              money={(v) => `${v}%`}
              height={200}
              series={[{ key: "m", label: "الهامش %", color: VX.orange, area: true }]}
            />
          </div>
        </div>
      )}
      <div className="mt-4 grid gap-5 xl:grid-cols-2">
        <div>
          <p className="mb-2 text-sm font-bold text-slate-600">مقارنة بالفترة السابقة</p>
          {!prev ? (
            <p className="py-10 text-center text-sm leading-7 text-slate-400">
              لا توجد قيود في الفترة السابقة (<bdi>{prevTxt}</bdi>) — المقارنة غير متاحة.
              <br />
              الدفاتر بدأت 30/11/2026.
            </p>
          ) : (
            <ComparisonBars
              money={money}
              groups={[
                {
                  label: "الإيرادات",
                  prev: prev.revenue,
                  now: now.revenue,
                  pct: change(prev.revenue, now.revenue),
                  good: null,
                  color: VX.purple,
                },
                {
                  label: "مجمل الربح",
                  prev: prev.gross,
                  now: now.gross,
                  pct: change(prev.gross, now.gross),
                  good: null,
                  color: VX.blue,
                },
                {
                  label: "صافي الربح",
                  prev: prev.net,
                  now: now.net,
                  pct: change(prev.net, now.net),
                  good: null,
                  color: "#22C55E",
                },
              ]}
            />
          )}
        </div>
        <div>
          <p className="mb-2 text-sm font-bold text-slate-600">أكبر التغيرات وأسبابها</p>
          {moves.length === 0 ? (
            <p className="py-10 text-center text-sm text-slate-400">
              لا توجد فترات كفاية للمقارنة بينها.
            </p>
          ) : (
            <ul className="space-y-2">
              {moves.map((m) => (
                <li
                  key={m.label}
                  className="rounded-xl border p-3 text-sm"
                  style={{ borderColor: VX.border }}
                >
                  <span className="flex items-center justify-between gap-2">
                    <b>{m.label}</b>
                    <bdi
                      dir="ltr"
                      className={cn(
                        "font-bold tabular-nums",
                        m.delta < 0 ? "text-rose-600" : "text-emerald-600",
                      )}
                    >
                      {m.delta > 0 ? "+" : ""}
                      {money(m.delta)}
                    </bdi>
                  </span>
                  <span className="mt-0.5 block text-xs text-slate-500">
                    {filtered ? "مجمل" : "صافي"} الربح {m.delta > 0 ? "ارتفع" : "انخفض"} عن الفترة
                    اللي قبلها
                    {m.cause ? ` — أكبر سبب: ${m.cause}` : ""}.
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </SectionCard>
  );
}

// ------------------------------------------------------------------ drill

type BookingRow = {
  id: string;
  ref: string;
  customer: string | null;
  revenue: number;
  cost: number;
  gross: number;
  titles: string[];
};
function byBooking(facts: readonly Fact[], names: Map<string, string> | undefined): BookingRow[] {
  const m = new Map<string, BookingRow>();
  for (const f of facts) {
    const id = f.reservation_id ?? f.line_id;
    let b = m.get(id);
    if (!b) {
      b = {
        id,
        ref: f.ref ?? "—",
        customer: f.customer_id ? (names?.get(f.customer_id) ?? null) : null,
        revenue: 0,
        cost: 0,
        gross: 0,
        titles: [],
      };
      m.set(id, b);
    }
    b.revenue = Math.round((b.revenue + f.revenue) * 100) / 100;
    b.cost = Math.round((b.cost + f.cost) * 100) / 100;
    b.gross = Math.round((b.revenue - b.cost) * 100) / 100;
    const t = `${CATEGORY_LABEL[f.category]}${f.title && f.title !== CATEGORY_LABEL[f.category] ? ` · ${f.title}` : ""}${f.cancelled ? " (رسوم إلغاء)" : ""}`;
    if (!b.titles.includes(t)) b.titles.push(t);
  }
  return [...m.values()].sort((a, b) => a.gross - b.gross);
}

function DrillSheet({
  drill,
  facts,
  names,
  money,
  onClose,
}: {
  drill: Drill | null;
  facts: Fact[];
  names: Map<string, string> | undefined;
  money: (v: number) => string;
  onClose: () => void;
}) {
  const rows = useMemo(() => {
    if (!drill) return [];
    if (drill.type === "losses") return facts;
    if (drill.type === "service") return facts.filter((f) => f.category === drill.key);
    if (drill.type === "customer")
      return facts.filter((f) => (f.customer_id ?? NONE) === drill.key);
    return facts.filter((f) => (f.supplier_id ?? NONE) === drill.key);
  }, [drill, facts]);
  const list = useMemo(() => {
    const b = byBooking(rows, names);
    return drill?.type === "losses" ? b.filter((x) => x.gross < -0.004) : b;
  }, [rows, names, drill]);
  const sup = useMemo(
    () =>
      drill?.type === "service"
        ? groupFacts(
            rows,
            (f) => f.supplier_id,
            (k) => (k === NONE ? "بدون مورد محدد" : (names?.get(k) ?? "غير متاح")),
          )
        : [],
    [drill, rows, names],
  );
  const rev = list.reduce((a, b) => a + b.revenue, 0);
  const cost = list.reduce((a, b) => a + b.cost, 0);
  const gross = rev - cost;
  return (
    <Sheet open={!!drill} onOpenChange={(o) => !o && onClose()}>
      <SheetContent
        side="right"
        dir="rtl"
        className="w-full overflow-y-auto bg-slate-50 sm:max-w-xl"
      >
        <SheetHeader className="pr-8 text-right sm:text-right">
          <SheetTitle className="text-xl">{drill?.title}</SheetTitle>
          <SheetDescription>
            الأرقام من قيود الإيراد والتكلفة في الفترة المحددة — اضغط على حجز لفتحه.
          </SheetDescription>
        </SheetHeader>
        <div className="mt-4 space-y-3">
          {drill &&
            (drill.type === "customer" || drill.type === "supplier") &&
            drill.key !== NONE && (
              <Link
                to={drill.type === "customer" ? "/customer" : "/suppliers"}
                search={{ id: drill.key } as never}
                className="flex items-center justify-between rounded-xl border bg-white p-3 text-sm font-bold text-orange-600 hover:bg-orange-50"
                style={{ borderColor: VX.border }}
              >
                {drill.type === "customer"
                  ? "فتح الملف المالي للعميل"
                  : "فتح صفحة المورد وكشف حسابه"}
                <ExternalLink className="size-4" />
              </Link>
            )}
          <div className="grid grid-cols-3 gap-2">
            {[
              { l: "الإيرادات", v: rev, c: VX.purple },
              { l: "التكلفة", v: cost, c: VX.amber },
              { l: "مجمل الربح", v: gross, c: gross < 0 ? VX.red : VX.green },
            ].map((x) => (
              <div
                key={x.l}
                className="rounded-xl border bg-white p-2.5"
                style={{ borderColor: VX.border }}
              >
                <p className="text-[11px] font-bold text-slate-500">{x.l}</p>
                <p
                  dir="ltr"
                  className="truncate text-right text-sm font-black tabular-nums"
                  style={{ color: x.c }}
                  title={money(x.v)}
                >
                  {money(Math.round(x.v * 100) / 100)}
                </p>
              </div>
            ))}
          </div>
          {sup.length > 0 && (
            <div className="rounded-xl border bg-white p-3" style={{ borderColor: VX.border }}>
              <p className="mb-2 text-sm font-bold">تفصيل التكلفة حسب المورد</p>
              <ul className="divide-y text-sm" style={{ borderColor: VX.border }}>
                {[...sup]
                  .sort((a, b) => b.cost - a.cost)
                  .map((g) => (
                    <li key={g.key} className="flex items-center justify-between gap-2 py-1.5">
                      <span className="truncate">{g.label}</span>
                      <span className="shrink-0 text-xs text-slate-500">
                        تكلفة <bdi dir="ltr">{money(g.cost)}</bdi> · هامش {pctTxt(g.margin)}
                      </span>
                    </li>
                  ))}
              </ul>
            </div>
          )}
          <div className="rounded-xl border bg-white p-3" style={{ borderColor: VX.border }}>
            <p className="mb-2 text-sm font-bold">الحجوزات ({list.length})</p>
            {list.length === 0 ? (
              <p className="text-xs text-slate-400">لا توجد حجوزات.</p>
            ) : (
              <ul className="divide-y" style={{ borderColor: VX.border }}>
                {list.map((b) => (
                  <li key={b.id}>
                    <Link
                      to="/booking-stages"
                      search={{ open: b.id } as never}
                      className="flex items-center gap-2 py-2 hover:bg-slate-50"
                    >
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm font-bold tabular-nums">{b.ref}</span>
                        <span className="block truncate text-[11px] text-slate-500">
                          {[b.customer, ...b.titles].filter(Boolean).join(" · ")}
                        </span>
                        <span className="block text-[11px] text-slate-400">
                          إيراد <bdi dir="ltr">{money(b.revenue)}</bdi> · تكلفة{" "}
                          <bdi dir="ltr">{money(b.cost)}</bdi>
                        </span>
                      </span>
                      <b
                        dir="ltr"
                        className={cn(
                          "shrink-0 text-sm tabular-nums",
                          b.gross < 0 ? "text-rose-600" : "text-emerald-700",
                        )}
                      >
                        {money(b.gross)}
                      </b>
                      <ExternalLink className="size-3.5 shrink-0 text-orange-500" />
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </SheetContent>
    </Sheet>
  );
}

// ------------------------------------------------------------------ Excel

async function workbook(
  s: Story,
  bk: Books,
  items: Insight[],
  recs: string[],
  period: string,
  prevTxt: string,
  focus: Category | null,
  names: Map<string, string> | undefined,
): Promise<Blob> {
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  const sheet = (name: string, head: string[], rows: (string | number | null)[][]) => {
    const ws = wb.addWorksheet(name, {
      views: [{ rightToLeft: true, state: "frozen", ySplit: 1 }],
    });
    ws.addRow(head);
    ws.getRow(1).font = { bold: true };
    ws.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFDEEE5" } };
    rows.forEach((r) => ws.addRow(r));
    ws.columns.forEach((c, i) => {
      c.width = i === 0 ? 34 : 18;
    });
  };
  const { now, prev } = s;
  const ch = (k: keyof Totals) => (prev ? change(prev[k], now[k]) : null);
  sheet(
    "الملخص",
    ["البند", "الفترة", "الفترة السابقة", "التغير %"],
    [
      ["إجمالي الإيرادات", now.revenue, prev?.revenue ?? null, ch("revenue")],
      ["إجمالي تكلفة الخدمات والمبيعات", now.cost, prev?.cost ?? null, ch("cost")],
      ["مجمل الربح", now.gross, prev?.gross ?? null, ch("gross")],
      ["المصروفات التشغيلية", now.expenses, prev?.expenses ?? null, ch("expenses")],
      ["صافي الربح", now.net, prev?.net ?? null, ch("net")],
      [
        "هامش صافي الربح %",
        now.revenue ? Math.round((now.net / now.revenue) * 1000) / 10 : null,
        prev && prev.revenue ? Math.round((prev.net / prev.revenue) * 1000) / 10 : null,
        null,
      ],
      [],
      ["إيرادات غير مرتبطة بحجز", bk.unlinkedRevenue, null, null],
      ["تكاليف غير مرتبطة بحجز", bk.unlinkedCost, null, null],
      ["الفترة", period, prevTxt, null],
      [
        "فلتر الخدمة (العملاء / الموردين / الزمني)",
        focus ? CATEGORY_LABEL[focus] : "كل الخدمات",
        null,
        null,
      ],
    ],
  );
  const g = (
    rows: Group[],
    first: string,
    extra: [string, (x: Group) => string | number | null][] = [],
  ) =>
    sheet(
      first,
      [
        first,
        "الإيرادات",
        "التكلفة المباشرة",
        "مجمل الربح",
        "الهامش %",
        "الحجوزات",
        "متوسط الربح للحجز",
        ...extra.map((e) => e[0]),
      ],
      rows.map((x) => [
        x.label,
        x.revenue,
        x.cost,
        x.gross,
        x.margin,
        x.bookings,
        x.avg,
        ...extra.map((e) => e[1](x)),
      ]),
    );
  g(s.services, "الخدمات", [
    ["% من الإيرادات", (x) => x.revShare],
    ["المصروفات الموزعة / صافي الربح", () => "غير متاح"],
  ]);
  g(s.customers, "العملاء", [["المساهمة في مجمل الربح %", (x) => x.share]]);
  g(
    [...s.suppliers].sort((a, b) => b.cost - a.cost),
    "الموردين",
    [["% من التكلفة", (x) => x.costShare]],
  );
  sheet(
    "التحليل الزمني",
    [
      "الفترة",
      "الإيرادات",
      "التكلفة المباشرة",
      "مجمل الربح",
      "المصروفات",
      "صافي الربح",
      "الهامش %",
    ],
    s.points.map((p) => [p.label, p.revenue, p.cost, p.gross, p.expenses, p.net, p.margin]),
  );
  sheet(
    "حجوزات بخسارة",
    ["الحجز", "العميل", "الإيرادات", "التكلفة", "الخسارة"],
    s.losses.map((b) => [
      b.ref,
      b.customer_id ? (names?.get(b.customer_id) ?? "") : "",
      b.revenue,
      b.cost,
      b.gross,
    ]),
  );
  sheet(
    "الاستنتاجات",
    ["المستوى", "العنوان", "التفاصيل"],
    items.map((i) => [
      { critical: "حرج", warning: "تحذير", positive: "إيجابي", info: "معلومة" }[i.level],
      i.title,
      i.text,
    ]),
  );
  sheet(
    "التوصيات",
    ["التوصية"],
    recs.map((r) => [r]),
  );
  const buf = await wb.xlsx.writeBuffer();
  return new Blob([buf], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
}
