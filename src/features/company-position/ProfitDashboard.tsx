// «تحليل الربح» inside «المركز المالي» (owner 2026-12-15; redesign 2026-12-16 «Profit Analysis Redesign &
// Full-Height Details Drawer»). Profit only: the period's net profit on top (the income statement's own figure,
// `ledger_monthly` → `incomeStatement()` → `totalsOf()`), then gross profit by customer / supplier / service from the
// same period's recognition ledger lines (see `profit.ts`) — top 5 per card, everything in a full-height drawer.
// No revenue, cost or expense figure is shown. Read only.
import { useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowDownWideNarrow,
  ArrowUpNarrowWide,
  BadgeDollarSign,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  FileSpreadsheet,
  Layers,
  Printer,
  RefreshCw,
  Search,
  Sparkles,
  Truck,
  Users,
  type LucideIcon,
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
  GrowthBarsIllustration,
  CARD_SHADOW,
  VX,
  chipClass,
  chipStyle,
} from "@/components/finance";
import { totalsOf } from "./income";
import { profitDataQuery, type ProfitData } from "./profit-api";
import {
  buildBooks,
  change,
  groupFacts,
  netInsight,
  normalizeName,
  pageList,
  previousPeriod,
  quickOf,
  quickRange,
  CATEGORY_LABEL,
  NONE,
  QUICK,
  type Category,
  type Group,
  type QuickRange,
} from "./profit";

const nf = new Intl.NumberFormat("en-EG", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const dmy = (d: string) => d.split("-").reverse().join("/");
const has = (pl: IncomeStatement | null) =>
  !!pl && pl.sections.some((s) => s.lines.some((l) => Math.abs(l.amount) > 0.004));
const neg = (v: number) => v < -0.004;

type Section = "customers" | "suppliers" | "services";
const SECTIONS: {
  key: Section;
  pill: string;
  title: string;
  subtitle: string;
  drawer: string;
  noun: string;
  icon: LucideIcon;
  color: string;
}[] = [
  {
    key: "customers",
    pill: "العملاء",
    title: "أرباح العملاء",
    subtitle: "ترتيب العملاء حسب إجمالي مجمل الربح خلال الفترة",
    drawer: "تفاصيل أرباح العملاء",
    noun: "عميل",
    icon: Users,
    color: VX.blue,
  },
  {
    key: "suppliers",
    pill: "الموردين",
    title: "أرباح الموردين",
    subtitle: "ترتيب الموردين حسب إجمالي مجمل الربح خلال الفترة",
    drawer: "تفاصيل أرباح الموردين",
    noun: "مورد",
    icon: Truck,
    color: VX.purple,
  },
  {
    key: "services",
    pill: "الخدمات",
    title: "أرباح الخدمات",
    subtitle: "ترتيب الخدمات حسب إجمالي مجمل الربح خلال الفترة",
    drawer: "تفاصيل أرباح الخدمات",
    noun: "خدمة",
    icon: Layers,
    color: VX.orange,
  },
];
const SEC = (k: Section) => SECTIONS.find((s) => s.key === k)!;

const serviceLabel = (k: string) => CATEGORY_LABEL[k as Category] ?? k;

function grossPill(v: number) {
  return neg(v)
    ? "bg-red-50 text-red-600 ring-red-200"
    : "bg-green-50 text-green-700 ring-green-200";
}

export function ProfitDashboard({ can }: { can: boolean }) {
  const today = todayCairo();
  const [quick, setQuick] = useState<QuickRange | null>("last30");
  const [range, setRange] = useState(() => quickRange("last30", today));
  const [cur, setCur] = useState<string>(ALL_CUR);
  const [open, setOpen] = useState<Section | null>(null);
  const { from, to } = range;
  const prevRange = useMemo(() => previousPeriod(from, to), [from, to]);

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

  const view = useMemo(() => build(data.data, pl), [data.data, pl]);
  const prevServices = useMemo(() => {
    if (!prevPl || !prevData.data) return null;
    const b = buildBooks(
      prevData.data.lines,
      prevData.data.tags,
      prevData.data.meta,
      prevData.data.res,
    );
    return groupFacts(b.facts, (f) => f.category, serviceLabel);
  }, [prevPl, prevData.data]);

  if (!can)
    return (
      <p className="rounded-xl border bg-white p-4 text-sm text-muted-foreground">
        تحليل الربح محتاج صلاحية «المالية» وصلاحية رؤية تكلفة الموردين.
      </p>
    );

  const net = pl ? totalsOf(pl).net : 0;
  const prevNet = prevPl ? totalsOf(prevPl).net : null;
  const pct = prevNet === null ? null : change(prevNet, net);
  const insight = view ? netInsight(net, prevNet, view.services, prevServices, money) : "";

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
  const period = `${dmy(from)} — ${dmy(to)}`;
  const refresh = () => {
    void accounts.refetch();
    void monthly.refetch().then(() => void data.refetch());
    void prevMonthly.refetch().then(() => void prevData.refetch());
  };
  const exportAll = async () => {
    if (!view) return;
    download(
      await workbook(
        [
          ["صافي الربح", net],
          ["صافي الربح في الفترة السابقة", prevNet],
          ["التغير %", pct],
          ["الفترة", period],
          ["العملة", unit],
        ],
        SECTIONS.map((s) => ({ name: s.pill, first: s.pill, rows: view[s.key] })),
      ),
      `تحليل الربح ${from} - ${to}.xlsx`,
    );
  };

  return (
    <div className="space-y-4 print:space-y-3">
      {/* header */}
      <div
        className="flex flex-wrap items-start justify-between gap-3 rounded-[20px] border bg-white p-4"
        style={{ borderColor: VX.border, boxShadow: CARD_SHADOW }}
      >
        <div className="min-w-0">
          <h2 className="flex items-center gap-2 text-[22px] font-black" style={{ color: VX.ink }}>
            <BadgeDollarSign className="size-6" style={{ color: VX.orange }} />
            تحليل الربح
          </h2>
          <p className="mt-1 text-sm text-slate-500">
            تحليل مصادر الربح وتوزيعه حسب العملاء والموردين والخدمات.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 print:hidden">
          <select
            value={cur}
            onChange={(e) => setCur(e.target.value)}
            aria-label="العملة"
            className={chipClass}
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
            onClick={() => void exportAll()}
            disabled={!view}
            className={chipClass}
            style={chipStyle}
          >
            <FileSpreadsheet className="size-4" style={{ color: VX.green }} />
            Excel
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className={chipClass}
            style={chipStyle}
          >
            <Printer className="size-4" />
            طباعة
          </button>
          <button
            type="button"
            onClick={refresh}
            className={chipClass}
            style={chipStyle}
            title="تحديث"
            aria-label="تحديث"
          >
            <RefreshCw className={cn("size-4", fetching && "animate-spin")} />
          </button>
        </div>
      </div>

      {/* date filters */}
      <div
        className="flex flex-wrap items-center gap-2 rounded-[20px] border bg-white p-3"
        style={{ borderColor: VX.border }}
      >
        <div role="group" aria-label="الفترة" className="flex flex-wrap gap-1.5 print:hidden">
          {QUICK.map((q) => (
            <button
              key={q.key}
              type="button"
              aria-pressed={quick === q.key}
              onClick={() => pickQuick(q.key)}
              className={cn(
                "cursor-pointer rounded-full border px-4 py-1.5 text-sm font-bold transition-colors",
                quick === q.key
                  ? "border-transparent text-white"
                  : "border-slate-200 bg-white text-slate-600 hover:bg-orange-50",
              )}
              style={quick === q.key ? { background: VX.orange } : undefined}
            >
              {q.label}
            </button>
          ))}
          {quick === null && (
            <span className="rounded-full border border-orange-300 bg-orange-50 px-4 py-1.5 text-sm font-bold text-orange-700">
              فترة مخصصة
            </span>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2 ms-auto">
          {(["from", "to"] as const).map((k) => (
            <label key={k} className={cn(chipClass, "cursor-default")} style={chipStyle}>
              <CalendarDays className="size-4 text-slate-500" />
              <span className="text-xs text-slate-500">{k === "from" ? "من" : "إلى"}</span>
              <input
                type="date"
                value={range[k]}
                aria-label={k === "from" ? "من تاريخ" : "إلى تاريخ"}
                {...(k === "from" ? { max: to } : { min: from, max: today })}
                onChange={(e) => pickDate(k, e.target.value)}
                className="bg-transparent text-sm outline-none"
              />
            </label>
          ))}
        </div>
      </div>

      {err && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-destructive/40 bg-white p-3 text-sm text-destructive">
          <span>تعذر تحميل تحليل الربح: {(err as Error).message}</span>
          <button type="button" onClick={refresh} className={chipClass} style={chipStyle}>
            <RefreshCw className="size-4" /> إعادة المحاولة
          </button>
        </div>
      )}

      {!view ? (
        !err && (
          <div className="space-y-4" aria-busy="true" aria-label="جاري التحميل">
            <div className="h-40 animate-pulse rounded-[20px] bg-slate-100" />
            <div className="grid gap-4 lg:grid-cols-3">
              {[0, 1, 2].map((i) => (
                <div key={i} className="h-72 animate-pulse rounded-[20px] bg-slate-100" />
              ))}
            </div>
          </div>
        )
      ) : (
        <>
          {/* net profit */}
          <section
            aria-label="صافي الربح"
            className="relative flex flex-wrap items-center justify-between gap-4 overflow-hidden rounded-[20px] border bg-white p-5"
            style={{ borderColor: VX.border, boxShadow: CARD_SHADOW }}
          >
            <div className="min-w-0 flex-1 space-y-3">
              <div className="text-sm font-bold text-slate-500">صافي الربح</div>
              <div className="flex flex-wrap items-center gap-3">
                <bdi
                  className="text-3xl font-black tabular-nums"
                  style={{ color: neg(net) ? VX.red : VX.ink }}
                >
                  {money(net)}
                </bdi>
                {pct === null ? (
                  <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-bold text-slate-500">
                    المقارنة غير متاحة
                  </span>
                ) : (
                  <span
                    className={cn(
                      "rounded-full px-3 py-1 text-xs font-bold ring-1",
                      pct < 0 ? grossPill(-1) : grossPill(1),
                    )}
                  >
                    {pct >= 0 ? "▲" : "▼"} {Math.abs(pct)}%
                  </span>
                )}
              </div>
              <div className="text-xs text-slate-500">
                {prevNet !== null ? (
                  <>
                    مقابل <bdi>{money(prevNet)}</bdi> في الفترة السابقة (
                    <bdi>
                      {dmy(prevRange.from)} — {dmy(prevRange.to)}
                    </bdi>
                    )
                  </>
                ) : (
                  "لا توجد قيود في الفترة السابقة المماثلة للمقارنة."
                )}
              </div>
              <div className="flex items-start gap-2 rounded-xl bg-orange-50/70 p-3 text-sm text-slate-700">
                <Sparkles className="mt-0.5 size-4 shrink-0" style={{ color: VX.orange }} />
                <p>
                  <span className="font-bold">أبرز نتيجة: </span>
                  {insight}
                </p>
              </div>
              <p className="text-[11px] text-slate-400">
                الفترة <bdi>{period}</bdi> · صافي الربح هو نفس رقم{" "}
                <Link
                  to="/income-statement"
                  search={{ from, to, cur } as never}
                  className="font-semibold text-orange-600 hover:underline"
                >
                  قائمة الدخل
                </Link>{" "}
                لنفس الفترة، والكروت تحت = مجمل الربح من الخدمات اللي بدأت.
              </p>
            </div>
            <GrowthBarsIllustration className="hidden h-28 w-32 shrink-0 sm:block" />
          </section>

          {/* three cards */}
          <div className="grid gap-4 lg:grid-cols-3">
            {SECTIONS.map((s) => (
              <TopCard
                key={s.key}
                section={s.key}
                rows={view[s.key]}
                money={money}
                onOpen={() => setOpen(s.key)}
              />
            ))}
          </div>
        </>
      )}

      <DetailsDrawer
        section={open}
        onSection={setOpen}
        view={view}
        period={period}
        money={money}
        file={`${from} - ${to}`}
      />
    </div>
  );
}

type View = Record<Section, Group[]>;

/** groups with real activity only (a group whose lines net to exactly 0 is dropped) */
function build(d: ProfitData | undefined, pl: IncomeStatement | null): View | null {
  if (!d || !pl) return null;
  const bk = buildBooks(d.lines, d.tags, d.meta, d.res);
  const nameOf = (side: "customer" | "supplier") => (k: string) =>
    k === NONE
      ? side === "customer"
        ? "بدون عميل"
        : "بدون مورد محدد"
      : (d.names.get(k) ?? "غير متاح (بدون صلاحية)");
  const active = (g: Group[]) =>
    g.filter(
      (x) => Math.abs(x.gross) > 0.004 || Math.abs(x.revenue) > 0.004 || Math.abs(x.cost) > 0.004,
    );
  return {
    customers: active(groupFacts(bk.facts, (f) => f.customer_id, nameOf("customer"))),
    suppliers: active(groupFacts(bk.facts, (f) => f.supplier_id, nameOf("supplier"))),
    services: active(groupFacts(bk.facts, (f) => f.category, serviceLabel)),
  };
}

function TopCard({
  section,
  rows,
  money,
  onOpen,
}: {
  section: Section;
  rows: Group[];
  money: (v: number) => string;
  onOpen: () => void;
}) {
  const s = SEC(section);
  const Icon = s.icon;
  return (
    <section
      aria-label={s.title}
      className="flex flex-col rounded-[20px] border bg-white p-4"
      style={{ borderColor: VX.border, boxShadow: CARD_SHADOW }}
    >
      <div className="flex items-start gap-3">
        <span
          className="grid size-10 shrink-0 place-items-center rounded-xl"
          style={{ background: `${s.color}14`, color: s.color }}
        >
          <Icon className="size-5" />
        </span>
        <div className="min-w-0">
          <h3 className="text-base font-black" style={{ color: VX.ink }}>
            {s.title}
          </h3>
          <p className="text-xs text-slate-500">{s.subtitle}</p>
        </div>
      </div>
      <ol className="mt-4 flex-1 space-y-2">
        {rows.length === 0 && (
          <li className="rounded-xl bg-slate-50 p-4 text-center text-sm text-slate-500">
            لا توجد أرباح مسجلة في هذه الفترة.
          </li>
        )}
        {rows.slice(0, 5).map((g, i) => (
          <li
            key={g.key}
            className={cn(
              "flex items-center gap-3 rounded-xl px-2 py-2",
              neg(g.gross) ? "bg-red-50/60" : "hover:bg-slate-50",
            )}
          >
            <span className="grid size-7 shrink-0 place-items-center rounded-full bg-slate-100 text-xs font-black text-slate-600">
              {i + 1}
            </span>
            <span className="min-w-0 flex-1 truncate text-sm font-semibold" title={g.label}>
              {g.label}
            </span>
            <bdi
              className={cn(
                "shrink-0 rounded-full px-2.5 py-1 text-xs font-bold tabular-nums ring-1",
                grossPill(g.gross),
              )}
            >
              {money(g.gross)}
            </bdi>
          </li>
        ))}
      </ol>
      <button
        type="button"
        onClick={onOpen}
        className="mt-3 inline-flex cursor-pointer items-center justify-center gap-1 rounded-xl border px-3 py-2 text-sm font-bold text-orange-600 hover:bg-orange-50 print:hidden"
        style={{ borderColor: VX.border }}
      >
        عرض التفاصيل الكاملة
        <ChevronLeft className="size-4" />
      </button>
    </section>
  );
}

const PAGE_SIZES = [10, 25, 50, 100] as const;

function DetailsDrawer({
  section,
  onSection,
  view,
  period,
  money,
  file,
}: {
  section: Section | null;
  onSection: (s: Section | null) => void;
  view: View | null;
  period: string;
  money: (v: number) => string;
  file: string;
}) {
  const [q, setQ] = useState("");
  const [dir, setDir] = useState<"desc" | "asc">("desc");
  const [size, setSize] = useState<number>(10);
  const [page, setPage] = useState(1);
  const s = section ? SEC(section) : null;

  // rank = position by gross profit (desc) among all records of the section, kept while searching / sorting
  const ranked = useMemo(
    () => (section && view ? view[section].map((g, i) => ({ ...g, rank: i + 1 })) : []),
    [section, view],
  );
  const rows = useMemo(() => {
    const n = normalizeName(q);
    const f = n ? ranked.filter((g) => normalizeName(g.label).includes(n)) : ranked;
    return dir === "desc" ? f : [...f].reverse();
  }, [ranked, q, dir]);
  const pages = Math.max(1, Math.ceil(rows.length / size));
  const cur = Math.min(page, pages);
  const shown = rows.slice((cur - 1) * size, cur * size);

  const switchTo = (k: Section) => {
    onSection(k);
    setQ("");
    setPage(1);
  };
  const exportRows = async () => {
    if (!s) return;
    download(
      await workbook(
        [
          ["القسم", s.drawer],
          ["الفترة", period],
          ["البحث", q || "—"],
          ["الترتيب", dir === "desc" ? "الأعلى ربحًا أولاً" : "الأقل ربحًا أولاً"],
        ],
        [{ name: s.pill, first: s.pill, rows, ranked: true }],
      ),
      `${s.drawer} ${file}.xlsx`,
    );
  };

  return (
    <Sheet
      open={!!section}
      onOpenChange={(o) => {
        if (!o) {
          onSection(null);
          setQ("");
          setPage(1);
        }
      }}
    >
      <SheetContent
        side="right"
        dir="rtl"
        className="flex w-full flex-col gap-0 overflow-y-auto bg-slate-50 p-0 sm:max-w-none lg:w-[80vw]"
      >
        <SheetHeader
          className="sticky top-0 z-10 space-y-3 border-b bg-white p-4 pe-12 text-right sm:text-right"
          style={{ borderColor: VX.border }}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <SheetTitle className="text-xl font-black">{s?.drawer}</SheetTitle>
              <SheetDescription>
                <bdi>{period}</bdi> · مجمل الربح من الخدمات اللي بدأت في الفترة
              </SheetDescription>
            </div>
            <div
              role="tablist"
              aria-label="القسم"
              className="flex gap-1 rounded-full bg-slate-100 p-1"
            >
              {SECTIONS.map((x) => (
                <button
                  key={x.key}
                  type="button"
                  role="tab"
                  aria-selected={section === x.key}
                  onClick={() => switchTo(x.key)}
                  className={cn(
                    "cursor-pointer rounded-full px-4 py-1.5 text-sm font-bold",
                    section === x.key ? "text-white" : "text-slate-600 hover:bg-white",
                  )}
                  style={section === x.key ? { background: VX.orange } : undefined}
                >
                  {x.pill}
                </button>
              ))}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <label
              className="flex min-w-[220px] flex-1 items-center gap-2 rounded-xl border bg-white px-3 py-2"
              style={{ borderColor: VX.border }}
            >
              <Search className="size-4 text-slate-400" />
              <input
                value={q}
                onChange={(e) => {
                  setQ(e.target.value);
                  setPage(1);
                }}
                placeholder="بحث بالاسم"
                aria-label="بحث بالاسم"
                className="w-full bg-transparent text-sm outline-none"
              />
            </label>
            <button
              type="button"
              onClick={() => setDir((d) => (d === "desc" ? "asc" : "desc"))}
              className={chipClass}
              style={chipStyle}
            >
              {dir === "desc" ? (
                <ArrowDownWideNarrow className="size-4" />
              ) : (
                <ArrowUpNarrowWide className="size-4" />
              )}
              {dir === "desc" ? "الأعلى ربحًا" : "الأقل ربحًا"}
            </button>
            <button
              type="button"
              onClick={() => void exportRows()}
              disabled={!rows.length}
              className={chipClass}
              style={chipStyle}
            >
              <FileSpreadsheet className="size-4" style={{ color: VX.green }} />
              Excel
            </button>
          </div>
        </SheetHeader>

        <div className="flex-1 p-4">
          {!view ? (
            <div className="space-y-2" aria-busy="true">
              {[0, 1, 2, 3, 4].map((i) => (
                <div key={i} className="h-10 animate-pulse rounded-lg bg-slate-200" />
              ))}
            </div>
          ) : rows.length === 0 ? (
            <div
              className="rounded-[20px] border bg-white p-10 text-center"
              style={{ borderColor: VX.border }}
            >
              <p className="font-bold text-slate-700">لا توجد نتائج</p>
              {q && (
                <button
                  type="button"
                  onClick={() => setQ("")}
                  className="mt-3 cursor-pointer rounded-full border px-4 py-1.5 text-sm font-bold text-orange-600 hover:bg-orange-50"
                  style={{ borderColor: VX.border }}
                >
                  مسح البحث
                </button>
              )}
            </div>
          ) : (
            <div
              className="overflow-hidden rounded-[20px] border bg-white"
              style={{ borderColor: VX.border }}
            >
              <table className="w-full text-sm">
                <thead className="bg-slate-50 text-xs text-slate-500">
                  <tr>
                    <th className="w-16 px-4 py-3 text-right font-bold">#</th>
                    <th className="px-4 py-3 text-right font-bold">الاسم</th>
                    <th className="px-4 py-3 text-left font-bold">
                      <button
                        type="button"
                        onClick={() => setDir((d) => (d === "desc" ? "asc" : "desc"))}
                        className="inline-flex cursor-pointer items-center gap-1 hover:text-slate-800"
                      >
                        مجمل الربح {dir === "desc" ? "↓" : "↑"}
                      </button>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {shown.map((g) => (
                    <tr
                      key={g.key}
                      className={cn(
                        "border-t",
                        neg(g.gross) ? "bg-red-50/70 text-red-700" : "hover:bg-slate-50",
                      )}
                      style={{ borderColor: VX.line }}
                    >
                      <td className="px-4 py-2.5 font-bold text-slate-500">{g.rank}</td>
                      <td className="px-4 py-2.5 font-semibold">
                        {section !== "services" && g.key !== NONE ? (
                          <Link
                            to={section === "customers" ? "/customer" : "/suppliers"}
                            search={{ id: g.key } as never}
                            className="hover:text-orange-600 hover:underline"
                          >
                            {g.label}
                          </Link>
                        ) : (
                          g.label
                        )}
                      </td>
                      <td className="px-4 py-2.5 text-left">
                        <bdi
                          className={cn(
                            "rounded-full px-2.5 py-1 text-xs font-bold tabular-nums ring-1",
                            grossPill(g.gross),
                          )}
                        >
                          {money(g.gross)}
                        </bdi>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {view && rows.length > 0 && s && (
          <div
            className="sticky bottom-0 flex flex-wrap items-center justify-between gap-3 border-t bg-white px-4 py-3 text-sm"
            style={{ borderColor: VX.border }}
          >
            <span className="text-slate-600">
              عرض {(cur - 1) * size + 1} – {Math.min(cur * size, rows.length)} من {rows.length}{" "}
              {s.noun}
            </span>
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={size}
                onChange={(e) => {
                  setSize(Number(e.target.value));
                  setPage(1);
                }}
                aria-label="عدد السجلات في الصفحة"
                className="rounded-lg border bg-white px-2 py-1"
                style={{ borderColor: VX.border }}
              >
                {PAGE_SIZES.map((n) => (
                  <option key={n} value={n}>
                    {n} / صفحة
                  </option>
                ))}
              </select>
              <nav aria-label="الصفحات" className="flex items-center gap-1">
                <button
                  type="button"
                  disabled={cur <= 1}
                  onClick={() => setPage(cur - 1)}
                  aria-label="السابق"
                  className="grid size-8 cursor-pointer place-items-center rounded-lg border disabled:cursor-default disabled:opacity-40"
                  style={{ borderColor: VX.border }}
                >
                  <ChevronRight className="size-4" />
                </button>
                {pageList(cur, pages).map((p, i) =>
                  p === null ? (
                    <span key={`gap${i}`} className="px-1 text-slate-400">
                      …
                    </span>
                  ) : (
                    <button
                      key={p}
                      type="button"
                      aria-current={p === cur ? "page" : undefined}
                      onClick={() => setPage(p)}
                      className={cn(
                        "min-w-8 cursor-pointer rounded-lg border px-2 py-1 font-bold",
                        p === cur
                          ? "border-transparent text-white"
                          : "text-slate-600 hover:bg-orange-50",
                      )}
                      style={p === cur ? { background: VX.orange } : { borderColor: VX.border }}
                    >
                      {p}
                    </button>
                  ),
                )}
                <button
                  type="button"
                  disabled={cur >= pages}
                  onClick={() => setPage(cur + 1)}
                  aria-label="التالي"
                  className="grid size-8 cursor-pointer place-items-center rounded-lg border disabled:cursor-default disabled:opacity-40"
                  style={{ borderColor: VX.border }}
                >
                  <ChevronLeft className="size-4" />
                </button>
              </nav>
            </div>
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}

// ------------------------------------------------------------------ Excel

async function workbook(
  summary: [string, string | number | null][],
  sheets: { name: string; first: string; rows: (Group & { rank?: number })[]; ranked?: boolean }[],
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
      c.width = i === 1 ? 36 : 18;
    });
  };
  sheet(
    "الملخص",
    ["البند", "القيمة"],
    summary.map(([k, v]) => [k, v]),
  );
  for (const s of sheets)
    sheet(
      s.name,
      ["الترتيب", s.first, "مجمل الربح"],
      s.rows.map((g, i) => [s.ranked && g.rank ? g.rank : i + 1, g.label, g.gross]),
    );
  const buf = await wb.xlsx.writeBuffer();
  return new Blob([buf], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
}
