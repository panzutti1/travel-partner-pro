// «تحليل العملاء» — Strategy Command Center (owner 2026-11-29, on screen: ranking + concentration and risk + who
// grows / shrinks + segments × services; a side panel per customer; GM only; compared with the period just before,
// same length, measured to the same day). Figures follow «القيادة التنفيذية» exactly (public.strategy_customers):
// the customers' profit + supplier-side additions = the executive realized profit.
import { useMemo, useRef, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import {
  ArrowDown,
  ArrowDownRight,
  ArrowUp,
  ArrowUpRight,
  CalendarDays,
  ChevronDown,
  Crown,
  ExternalLink,
  Layers,
  PieChart as PieIcon,
  Search,
  ShieldAlert,
  TrendingUp,
  Users,
} from "lucide-react";
import {
  Bar,
  CartesianGrid,
  ComposedChart,
  Line,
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
  bySegment,
  change,
  concentration,
  filterRows,
  margin,
  mixGrid,
  moveOf,
  movers,
  pct,
  sortRows,
  totals,
  type CustomerRow,
  type CustomersData,
  type Move,
  type Movers,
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

const MOVE_TONE: Record<Move, string> = {
  new: "vxe-good",
  returned: "vxe-good",
  growing: "vxe-good",
  declining: "vxe-warn",
  stopped: "vxe-bad",
  steady: "",
  idle: "",
};

export function CustomersPage() {
  const today = cairoToday();
  const [kind, setKind] = useState<PeriodKind>("month");
  const [custom, setCustom] = useState({ from: today.slice(0, 8) + "01", to: today });
  const [open, setOpen] = useState<string | null>(null);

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
    <div className="vxe" dir="rtl">
      <style>{EXEC_CSS}</style>
      <header className="space-y-1">
        <div className="flex items-center gap-2 text-sm font-semibold text-[var(--e-accent)]">
          <Crown className="size-4" aria-hidden /> مركز القيادة الاستراتيجية
        </div>
        <h1 className="vxe-h1">تحليل العملاء</h1>
        <p className="text-sm text-[var(--e-tx2)]">
          مين بيشتري، مين بيكسّبنا، مين بيكبر ومين بيقل، والشركة معتمدة على مين. نفس أرقام «القيادة
          التنفيذية».
        </p>
      </header>

      <div className="vxe-card sticky top-14 z-10 flex flex-wrap items-end gap-3 shadow-sm">
        <label className="grid gap-1 text-xs font-semibold text-[var(--e-tx2)]">
          الفترة
          <span className="relative">
            <select
              className="vxe-field appearance-none pe-8"
              value={kind}
              onChange={(e) => setKind(e.target.value as PeriodKind)}
            >
              <option value="month">الشهر الحالي</option>
              <option value="quarter">الربع الحالي</option>
              <option value="year">السنة الحالية</option>
              <option value="custom">فترة مخصصة / موسم</option>
            </select>
            <ChevronDown
              className="pointer-events-none absolute end-2 top-3.5 size-4"
              aria-hidden
            />
          </span>
        </label>
        {kind === "custom" ? (
          <>
            <label className="grid gap-1 text-xs font-semibold text-[var(--e-tx2)]">
              من
              <input
                type="date"
                className="vxe-field vxe-num"
                value={custom.from}
                onChange={(e) => setCustom({ ...custom, from: e.target.value })}
              />
            </label>
            <label className="grid gap-1 text-xs font-semibold text-[var(--e-tx2)]">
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
        <div className="grid gap-1 text-xs font-semibold text-[var(--e-tx2)]">
          حتى تاريخ
          <span className="vxe-field vxe-num inline-flex items-center gap-2">
            <CalendarDays className="size-4" aria-hidden />
            {asOf}
          </span>
        </div>
        {q.data ? (
          <div className="grid gap-1 text-xs font-semibold text-[var(--e-tx2)]">
            مقارنة بـ
            <span className="vxe-field inline-flex items-center">
              <bdi className="vxe-num">
                {dayText(q.data.previous.from)} – {dayText(q.data.previous.to)}
              </bdi>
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
        <Body d={q.data} onOpen={setOpen} />
      )}

      <CustomerPanel id={open} row={openRow} period={period} onClose={() => setOpen(null)} />
    </div>
  );
}

function Body({ d, onOpen }: { d: CustomersData; onOpen: (id: string) => void }) {
  const t = useMemo(() => totals(d), [d]);
  const conc = useMemo(() => concentration(d.customers), [d]);
  const mv = useMemo(() => movers(d.customers, d.from), [d]);
  const thin = d.data_since != null && d.data_since > d.previous.from;
  return (
    <>
      {thin ? (
        <div className="vxe-card vxe-sub text-sm text-[var(--e-tx2)]">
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

      <section className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <Kpi
          icon={<Users className="size-4" aria-hidden />}
          label="عملاء اشتروا"
          value={String(t.buyers)}
          sub={<Delta now={t.buyers} prev={t.buyers_prev} count />}
        />
        <Kpi
          label="المبيعات"
          value={money(t.sales)}
          sub={<Delta now={t.sales} prev={t.sales_prev} />}
        />
        <Kpi
          label="مجمل الربح المحقق"
          value={money(t.profit)}
          sub={<Delta now={t.profit} prev={t.profit_prev} />}
        />
        <Kpi
          label="هامش الربح"
          value={t.margin == null ? "—" : `${t.margin}%`}
          sub="على الإيراد المحقق"
        />
        <Kpi label="التحصيل المؤكد" value={money(t.collections)} sub="في الفترة" />
        <Kpi
          label="عليهم دلوقتي"
          value={money(t.owed)}
          sub={`حتى ${dayText(d.owed_as_of)} — شامل الافتتاحي`}
        />
      </section>

      <section className="grid gap-4 lg:grid-cols-2">
        <ConcentrationCard c={conc} onOpen={onOpen} />
        <MoversCard key={`${d.from}|${d.to}`} m={mv} onOpen={onOpen} />
      </section>

      <SegmentsCard d={d} />
      <RankingCard d={d} onOpen={onOpen} />
    </>
  );
}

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

const LEVEL: Record<string, [string, string]> = {
  high: ["تركّز عالي", "vxe-bad"],
  medium: ["تركّز متوسط", "vxe-warn"],
  low: ["موزّعة كويس", "vxe-good"],
  none: ["مفيش مبيعات", ""],
};

function ConcentrationCard({
  c,
  onOpen,
}: {
  c: ReturnType<typeof concentration>;
  onOpen: (id: string) => void;
}) {
  const [word, tone] = LEVEL[c.level] ?? ["", ""];
  return (
    <div className="vxe-card space-y-4">
      <div className="flex items-center justify-between gap-2">
        <h2 className="vxe-h2 flex items-center gap-2">
          <ShieldAlert className="size-5 text-[var(--e-accent)]" aria-hidden /> التركّز والخطر
        </h2>
        <span className={cn("vxe-chip", tone)}>{word}</span>
      </div>
      <div className="grid grid-cols-2 gap-3 text-sm">
        <Fact label="أكبر عميل من المبيعات" value={c.top1 == null ? "—" : `${c.top1}%`} />
        <Fact label="أكبر 5 عملاء من المبيعات" value={c.top5 == null ? "—" : `${c.top5}%`} />
        <Fact label="أكبر عميل من الربح" value={c.top1Profit == null ? "—" : `${c.top1Profit}%`} />
        <Fact
          label="أكبر 5 عملاء من الربح"
          value={c.top5Profit == null ? "—" : `${c.top5Profit}%`}
        />
      </div>
      <p className="text-xs text-[var(--e-muted)]">
        نسب الربح من ربح العملاء اللي كسّبونا بس (العميل اللي ربحه بالسالب مش داخل فيها).
      </p>
      {c.customers ? (
        <p className="text-sm text-[var(--e-tx2)]">
          <bdi className="vxe-num font-semibold">{c.to80}</bdi> من{" "}
          <bdi className="vxe-num">{c.customers}</bdi> عميل بيعملوا 80% من المبيعات.
          {c.level === "high" ? " لو واحد منهم وقف، المبيعات هتقع بشكل واضح." : ""}
        </p>
      ) : null}
      <ul className="space-y-2">
        {c.top.map((r) => (
          <li key={r.id}>
            <button
              type="button"
              className="w-full space-y-1 text-start"
              onClick={() => onOpen(r.id)}
            >
              <div className="flex items-center justify-between gap-2 text-sm">
                <span className="truncate font-semibold hover:underline">{r.name}</span>
                <bdi className="vxe-num text-[var(--e-tx2)]">
                  {money(r.sales)} · {r.share ?? 0}%
                </bdi>
              </div>
              <div className="h-2 overflow-hidden rounded-full bg-[var(--e-sub)]">
                <div
                  className="h-full rounded-full bg-[var(--e-accent)]"
                  style={{ width: `${Math.min(100, r.share ?? 0)}%` }}
                />
              </div>
            </button>
          </li>
        ))}
      </ul>
    </div>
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
    <div className="vxe-card space-y-4">
      <h2 className="vxe-h2 flex items-center gap-2">
        <TrendingUp className="size-5 text-[var(--e-accent)]" aria-hidden /> مين بيكبر ومين بيقل
      </h2>
      <div className="flex flex-wrap gap-2" role="tablist">
        {MOVER_TABS.map(([k, l]) => (
          <button
            key={k}
            type="button"
            role="tab"
            aria-selected={tab === k}
            className={cn("vxe-chip cursor-pointer", tab === k && "vxe-good")}
            onClick={() => setTab(k)}
          >
            {l} <bdi className="vxe-num">{m[k].length}</bdi>
          </button>
        ))}
      </div>
      <p className="text-xs text-[var(--e-muted)]">
        بالمبيعات مقارنة بالفترة اللي قبلها بنفس الطول لنفس اليوم؛ «بيكبر / بيقل» = تغيير 10% أو
        أكتر.
      </p>
      {rows.length ? (
        <ul>
          {rows.slice(0, 8).map((r) => {
            const c = change(r.sales, r.sales_prev);
            return (
              <li key={r.id}>
                <button type="button" className="vxe-row w-full" onClick={() => onOpen(r.id)}>
                  <span className="min-w-0 truncate font-semibold">{r.name}</span>
                  <span className="vxe-num text-[var(--e-tx2)]">
                    {fmtCompact(r.sales_prev)} ← {fmtCompact(r.sales)}
                    {c != null ? ` (${c > 0 ? "+" : ""}${c}%)` : ""}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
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
      <h2 className="vxe-h2 flex items-center gap-2">
        <Layers className="size-5 text-[var(--e-accent)]" aria-hidden /> أنواع العملاء والخدمات
      </h2>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="text-xs text-[var(--e-tx2)]">
            <tr className="border-b border-[var(--e-line)] text-start">
              <th className="p-2 text-start">النوع</th>
              <th className="p-2 text-start">عملاء اشتروا</th>
              <th className="p-2 text-start">المبيعات</th>
              <th className="p-2 text-start">من الإجمالي</th>
              <th className="p-2 text-start">عن قبلها</th>
              <th className="p-2 text-start">الربح</th>
              <th className="p-2 text-start">الهامش</th>
              <th className="p-2 text-start">التحصيل</th>
              <th className="p-2 text-start">عليهم</th>
            </tr>
          </thead>
          <tbody>
            {segs.map((s) => {
              const c = change(s.sales, s.sales_prev);
              const m = margin(s.profit, s.revenue);
              return (
                <tr key={s.segment} className="border-b border-[var(--e-line)] last:border-0">
                  <td className="p-2 font-semibold">{SEGMENT_LABEL[s.segment]}</td>
                  <td className="vxe-num p-2">{s.customers}</td>
                  <td className="vxe-num p-2">{money(s.sales)}</td>
                  <td className="vxe-num p-2">
                    {pct(s.sales, all) == null ? "—" : `${pct(s.sales, all)}%`}
                  </td>
                  <td className="vxe-num p-2">{c == null ? "—" : `${c > 0 ? "+" : ""}${c}%`}</td>
                  <td className="vxe-num p-2">{money(s.profit)}</td>
                  <td className="vxe-num p-2">{m == null ? "—" : `${m}%`}</td>
                  <td className="vxe-num p-2">{money(s.collections)}</td>
                  <td className="vxe-num p-2">{money(s.owed)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {grid.services.length ? (
        <div className="space-y-2">
          <h3 className="flex items-center gap-2 font-semibold">
            <PieIcon className="size-4" aria-hidden /> كل نوع بيشتري إيه
          </h3>
          <p className="text-xs text-[var(--e-muted)]">
            في كل خانة: المبيعات، وتحتها هامش ربح الحجوزات (من غير الإضافات على الحساب، لأنها مش تبع
            خدمة).
          </p>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-xs text-[var(--e-tx2)]">
                <tr className="border-b border-[var(--e-line)]">
                  <th className="p-2 text-start">النوع</th>
                  {grid.services.map((s) => (
                    <th key={s} className="p-2 text-start">
                      {serviceLabel(s)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {grid.segments.map((seg) => (
                  <tr key={seg} className="border-b border-[var(--e-line)] last:border-0">
                    <td className="p-2 font-semibold">{SEGMENT_LABEL[seg]}</td>
                    {grid.services.map((s) => {
                      const cell = grid.cell(seg, s);
                      const m = cell ? margin(cell.profit_booking, cell.revenue) : null;
                      return (
                        <td key={s} className="p-2 align-top">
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
}: {
  d: { customers: CustomerRow[]; from: string };
  onOpen: (id: string) => void;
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
      <h2 className="vxe-h2 flex items-center gap-2">
        <Users className="size-5 text-[var(--e-accent)]" aria-hidden /> ترتيب العملاء
      </h2>
      <div className="flex flex-wrap items-end gap-3">
        <label className="relative grid gap-1 text-xs font-semibold text-[var(--e-tx2)]">
          دوّر
          <Search
            className="pointer-events-none absolute start-3 top-[2.1rem] size-4"
            aria-hidden
          />
          <input
            className="vxe-field ps-9"
            value={f.q}
            placeholder="اسم العميل"
            onChange={(e) => setF({ ...f, q: e.target.value })}
          />
        </label>
        <label className="grid gap-1 text-xs font-semibold text-[var(--e-tx2)]">
          النوع
          <select
            className="vxe-field"
            value={f.segment}
            onChange={(e) => setF({ ...f, segment: e.target.value as Segment | "" })}
          >
            <option value="">الكل</option>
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
            <option value="">الكل</option>
            {(Object.keys(MOVE_LABEL) as Move[]).map((m) => (
              <option key={m} value={m}>
                {MOVE_LABEL[m]}
              </option>
            ))}
          </select>
        </label>
        <label className="grid gap-1 text-xs font-semibold text-[var(--e-tx2)] md:hidden">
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
        <span className="text-xs text-[var(--e-muted)]">
          <bdi className="vxe-num">{rows.length}</bdi> عميل — دوس على أي عنوان عمود للترتيب
        </span>
      </div>
      <div className="vx-stack overflow-x-auto" ref={ref}>
        <table className="w-full text-sm">
          <thead className="text-xs text-[var(--e-tx2)]">
            <tr className="border-b border-[var(--e-line)]">
              <th className="p-2 text-start">#</th>
              <th className="p-2 text-start">العميل</th>
              {COLS.map(([k, l]) => (
                <th
                  key={k}
                  className="p-2 text-start"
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
              <th className="p-2 text-start">الحالة</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => {
              const c = change(r.sales, r.sales_prev);
              const m = margin(r.profit, r.revenue);
              const mv = moveOf(r, d.from);
              const over =
                r.mode === "credit" && (r.credit_limit ?? 0) > 0 && r.owed > (r.credit_limit ?? 0);
              return (
                <tr
                  key={r.id}
                  className="cursor-pointer border-b border-[var(--e-line)] last:border-0 hover:bg-[var(--e-sub)]"
                  onClick={() => onOpen(r.id)}
                >
                  <td className="vxe-num p-2 text-[var(--e-muted)]">{i + 1}</td>
                  <td className="p-2">
                    <div className="font-semibold">{r.name}</div>
                    <div className="text-xs text-[var(--e-muted)]">
                      {SEGMENT_LABEL[r.segment]} · {r.mode === "credit" ? "كريديت" : "كاش"}
                    </div>
                  </td>
                  <td className="vxe-num p-2">{money(r.sales)}</td>
                  <td
                    className={cn(
                      "vxe-num p-2",
                      c != null && (c >= 0 ? "text-[var(--e-good)]" : "text-[var(--e-bad)]"),
                    )}
                  >
                    {c == null ? "—" : `${c > 0 ? "+" : ""}${c}%`}
                  </td>
                  <td className="vxe-num p-2">{r.bookings}</td>
                  <td className="vxe-num p-2">
                    {money(r.profit)}
                    {r.missing_cost ? (
                      <div className="text-xs text-[var(--e-warn)]">
                        {r.missing_cost} خدمة من غير تكلفة
                      </div>
                    ) : null}
                  </td>
                  <td className="vxe-num p-2">{m == null ? "—" : `${m}%`}</td>
                  <td className="vxe-num p-2">{money(r.collections)}</td>
                  <td className={cn("vxe-num p-2", over && "text-[var(--e-bad)]")}>
                    {money(r.owed)}
                    {over ? <div className="text-xs">فوق حد الكريديت</div> : null}
                  </td>
                  <td className="vxe-num p-2">{dayText(r.last_booking)}</td>
                  <td className="p-2">
                    <span className={cn("vxe-chip", MOVE_TONE[mv])}>{MOVE_LABEL[mv]}</span>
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
