// «كشف الحجوزات» (was «اكتمال الحجوزات») — Strategy Command Center (owner 2026-11-29; look from the owner's
// reference screenshot 2026-11-30). Every live booking since the first: executed or not, money closed or not, and if
// not — why and how much. The three labels come from strat_private.booking_completion (H1 / K5), the same as
// «القيادة التنفيذية», each as its own share (never summed). GM only (public.strategy_completion). UI only.
import { Suspense, lazy, useMemo, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import {
  AlertTriangle,
  Calculator,
  CalendarDays,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  Coins,
  Download,
  ExternalLink,
  Info,
  Layers,
  RefreshCw,
  Users,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { completionQuery } from "./api";
import { EXEC_CSS } from "./ExecutivePage";
import { dayText, money } from "./CustomersPage";
import {
  AUDIT_TAB_LABEL,
  MONEY_LABEL,
  OPEN_REASON,
  STATUS_WORD,
  ageDays,
  auditCsv,
  auditFilter,
  costByCurrency,
  headline,
  moneyOf,
  reasonLabel,
  states,
  tabOf,
  type AuditTab,
  type CompletionRow,
  type MoneyState,
  type Tab,
} from "./completion";
import { SEGMENT_LABEL, cairoToday, fmtMoney, serviceLabel } from "./model";

const PAGE = 10;
// the booking itself, opened inside this page (owner 2026-11-30: «لما ادوس على رقم الحجز … اشوف الحجز نفسه»)
const BookingDialog = lazy(() =>
  import("@/features/hotel-bookings/Pipeline").then((m) => ({ default: m.BookingDialog })),
);
const ageText = (d: number) => (d === 0 ? "خلصت النهارده" : `خلصت من ${d} يوم`);

/* the owner's palette (dark, reference 2026-11-30); a light mapping by default */
export const AUDIT_CSS = `
.vxa{--a-bg:var(--vx-bg);--a-bg2:var(--vx-bg-2);--a-card:var(--vx-surface);--a-el:var(--vx-surface-2);--a-in:var(--vx-surface);--a-acc:var(--vx-teal);--a-acc2:var(--vx-teal-hover);--a-acc3:var(--vx-teal);
--a-tx:var(--vx-text);--a-tx2:var(--vx-text-2);--a-mu:var(--vx-muted);--a-line:var(--vx-line);--a-line2:#5FB5AF;--a-ok:var(--vx-success);--a-warn:var(--vx-warning);--a-bad:var(--vx-danger);--a-on:#FFFFFF}
.dark .vxa{--a-bg:#0F0F0F;--a-bg2:#141414;--a-card:#141414;--a-el:#1F1F1F;--a-in:#141414;--a-acc:#FF6A3D;--a-acc2:#E5582B;--a-acc3:#FF6A3D;
--a-tx:#F7F7F7;--a-tx2:#A9A9A9;--a-mu:#787878;--a-line:#2D2D2D;--a-line2:#484848;--a-ok:#00C987;--a-warn:#F2BC32;--a-bad:#F05252;--a-on:#0F0F0F}
.vxe.vxa{--e-bg:var(--a-bg);--e-card:var(--a-card);--e-sub:var(--a-el);--e-in:var(--a-in);--e-line:var(--a-line);--e-accent:var(--a-acc);
--e-tx:var(--a-tx);--e-tx2:var(--a-tx2);--e-muted:var(--a-mu);--e-good:var(--a-ok);--e-warn:var(--a-warn);--e-bad:var(--a-bad);
font-family:"Cairo",var(--font-sans);gap:16px;
background:radial-gradient(1200px 380px at 85% -10%,color-mix(in oklab,var(--a-acc) 9%,transparent),transparent 70%),
linear-gradient(180deg,var(--a-bg2),var(--a-bg) 340px)}
.vxa-num{font-family:"Inter",var(--font-sans);direction:ltr;unicode-bidi:isolate;font-variant-numeric:tabular-nums}
.vxa-h1{font-size:30px;font-weight:800;display:flex;align-items:center;gap:14px;line-height:1.3}
.vxa-h1 svg{color:var(--a-acc)}
.vxa-sub{font-size:14px;color:var(--a-tx2)}
.vxa-mu{color:var(--a-mu)}
.vxa-card{background:linear-gradient(180deg,color-mix(in oklab,var(--a-card) 92%,var(--a-acc)),var(--a-card));border:1px solid var(--a-line);
border-radius:16px;box-shadow:0 12px 30px -24px rgba(0,0,0,.55)}
.vxa-btn{height:40px;border-radius:11px;padding:0 16px;display:inline-flex;align-items:center;gap:8px;font-weight:700;font-size:14px;
border:1px solid var(--a-line2);color:var(--a-tx);background:color-mix(in oklab,var(--a-card) 80%,transparent)}
.vxa-btn svg{color:var(--a-acc)}
.vxa-btn:hover{border-color:var(--a-acc)}
.vxa-btn:disabled{opacity:.5}
.vxa-kpi{all:unset;box-sizing:border-box;cursor:pointer;display:grid;grid-template-columns:1fr auto;gap:2px 12px;padding:18px 22px;min-height:120px;
transition:border-color .15s}
.vxa-kpi:hover,.vxa-kpi.on{border-color:var(--a-line2)}
.vxa-kpi.on{box-shadow:0 0 0 1px var(--a-acc) inset}
.vxa-kpi .l{font-size:16px;font-weight:700}
.vxa-kpi .v{font-size:30px;font-weight:800}
.vxa-kpi .s{font-size:13px;color:var(--a-tx2);grid-column:1/-1}
.vxa-ic{grid-row:span 2;width:52px;height:52px;border-radius:12px;display:grid;place-items:center}
.vxa-ic.acc{background:color-mix(in oklab,var(--a-acc) 16%,var(--a-el));color:var(--a-acc)}
.vxa-ic.ok{background:color-mix(in oklab,var(--a-ok) 26%,var(--a-el));color:var(--a-ok)}
.vxa-ic.warn{background:color-mix(in oklab,var(--a-warn) 30%,var(--a-el));color:var(--a-warn)}
.vxa-note{display:flex;align-items:center;gap:12px;padding:14px 20px;border-radius:14px;font-size:14px;font-weight:600;
background:linear-gradient(90deg,color-mix(in oklab,var(--a-acc) 14%,var(--a-card)),color-mix(in oklab,var(--a-acc) 5%,var(--a-card)));
border:1px solid color-mix(in oklab,var(--a-acc) 26%,transparent)}
.vxa-note svg{color:var(--a-acc)}
.vxa-tab{height:40px;border-radius:10px;padding:0 18px;font-weight:700;font-size:14px;display:inline-flex;align-items:center;gap:8px;
border:1px solid var(--a-line);background:var(--a-in);color:var(--a-tx)}
.vxa-tab.on{background:linear-gradient(90deg,var(--a-acc),var(--a-acc2));color:var(--a-on);border-color:transparent}
.vxa-lbl{font-size:12px;font-weight:700;color:var(--a-tx2)}
.vxa-sel{position:relative;display:flex;width:100%;align-items:center;height:40px;border-radius:9px;border:1px solid var(--a-line);background:var(--a-in);
padding:0 12px;gap:8px;font-weight:700;font-size:14px;color:var(--a-tx)}
.vxa-sel select{all:unset;flex:1;min-width:0;cursor:pointer}
.vxa-sel:focus-within{border-color:var(--a-acc)}
.vxa-badge{display:inline-flex;align-items:center;gap:8px;height:36px;padding:0 16px;border-radius:999px;font-weight:800;font-size:14px;white-space:nowrap}
.vxa-badge.bad{color:#FFD9D9;background:color-mix(in oklab,var(--a-bad) 30%,var(--a-card));border:1px solid color-mix(in oklab,var(--a-bad) 60%,transparent)}
.vxa-badge.warn{color:var(--a-warn);background:color-mix(in oklab,var(--a-warn) 12%,var(--a-card));border:1px solid color-mix(in oklab,var(--a-warn) 70%,transparent)}
.vxa-badge.ok{color:var(--a-ok);background:color-mix(in oklab,var(--a-ok) 12%,var(--a-card));border:1px solid color-mix(in oklab,var(--a-ok) 60%,transparent)}
.vxa-badge.run{color:var(--a-acc);background:color-mix(in oklab,var(--a-acc) 10%,var(--a-card));border:1px solid color-mix(in oklab,var(--a-acc) 50%,transparent)}
.vxa-pill{display:inline-flex;align-items:center;height:30px;padding:0 14px;border-radius:999px;font-size:13px;font-weight:700;
color:var(--a-warn);border:1px solid color-mix(in oklab,var(--a-warn) 75%,transparent);background:color-mix(in oklab,var(--a-warn) 8%,transparent)}
.vxa-bk{display:grid;grid-template-columns:minmax(0,1.25fr) minmax(0,1fr) 260px 40px;gap:18px;align-items:center;padding:16px 22px}
.vxa-bk .det{border-radius:12px;padding:12px 14px;background:color-mix(in oklab,var(--a-el) 60%,var(--a-card));border-inline-start:1px solid var(--a-line)}
.vxa-dash{flex:1;height:2px;min-width:16px;background:linear-gradient(90deg,var(--a-acc),transparent);opacity:.6}
.vxa-pg{width:40px;height:40px;border-radius:10px;display:grid;place-items:center;border:1px solid var(--a-line);background:var(--a-in);font-weight:800}
.vxa-pg.on{background:linear-gradient(90deg,var(--a-acc3),var(--a-acc));color:var(--a-on);border-color:transparent}
.vxa-pg:disabled{opacity:.45}
.vxa button:focus-visible,.vxa select:focus-visible{outline:2px solid var(--a-acc);outline-offset:2px}
@media (max-width:1100px){.vxa-bk{grid-template-columns:minmax(0,1fr) 40px}.vxa-bk>.mid,.vxa-bk>.det{grid-column:1/2}}
@media (max-width:640px){.vxa-h1{font-size:24px}.vxa-kpi .v{font-size:26px}.vxa-bk{padding:14px}}
`;

export function CompletionPage() {
  const today = cairoToday();
  const q = useQuery(completionQuery());
  const [tab, setTab] = useState<AuditTab>("all");
  const [seller, setSeller] = useState("all");
  const [moneyF, setMoneyF] = useState<MoneyState>("all");
  const [reason, setReason] = useState("all");
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState<string | null>(null);
  const [booking, setBooking] = useState<string | null>(null);

  const all = useMemo(() => q.data?.bookings ?? [], [q.data]);
  const st = useMemo(() => states(all), [all]);
  const count = (t: Tab) => all.filter((r) => tabOf(r) === t).length;
  const pct = (n: number) => (all.length ? Math.round((1000 * n) / all.length) / 10 : 0);
  const rows = useMemo(
    () => auditFilter(all, { tab, seller, money: moneyF, reason }),
    [all, tab, seller, moneyF, reason],
  );
  const m = useMemo(() => moneyOf(rows), [rows]);
  const pages = Math.max(1, Math.ceil(rows.length / PAGE));
  const cur = Math.min(page, pages);
  const shown = rows.slice((cur - 1) * PAGE, cur * PAGE);
  const sellers = useMemo(() => {
    const mp = new Map<string, string>();
    for (const r of all) mp.set(r.seller_id ?? "-", r.seller ?? "مش معروف");
    return [...mp.entries()].sort((a, b) => a[1].localeCompare(b[1], "ar"));
  }, [all]);
  const reasons = useMemo(() => {
    const s = new Set<string>();
    for (const r of all) for (const x of r.reasons) s.add(x);
    return [...s].filter((x) => x !== "no_supplier_services" || !s.has("supplier_not_sent"));
  }, [all]);
  const pick = (t: AuditTab) => {
    setTab(t);
    setPage(1);
  };
  const exportCsv = () => {
    const blob = new Blob([auditCsv(rows)], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `كشف-الحجوزات-${today}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  return (
    <div className="vxe vxa" dir="rtl">
      <style>{EXEC_CSS}</style>
      <style>{AUDIT_CSS}</style>
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-2">
          <h1 className="vxa-h1">
            <CalendarDays className="size-10" aria-hidden /> كشف الحجوزات
          </h1>
          <p className="vxa-sub">
            مراجعة ومطابقة الحجوزات المالية مع القيود المحاسبية للتأكد من اكتمال التسجيل وسلامة
            البيانات.
          </p>
        </div>
        <button
          type="button"
          className="vxa-btn"
          disabled={q.isFetching}
          onClick={() => void q.refetch()}
        >
          <RefreshCw className={cn("size-4", q.isFetching && "animate-spin")} aria-hidden />
          تحديث البيانات
        </button>
      </header>

      {q.error ? (
        <div className="vxa-card p-5 text-[var(--a-bad)]">{(q.error as Error).message}</div>
      ) : !q.data ? (
        <div className="vxa-card p-5 vxa-mu">بيحمّل الحجوزات…</div>
      ) : (
        <>
          <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <Kpi
              on={tab === "all"}
              onClick={() => pick("all")}
              tone="acc"
              icon={<CalendarDays className="size-7" aria-hidden />}
              label="كل الحجوزات"
              value={st.bookings}
              sub={
                <>
                  حتى <bdi className="vxa-num">{q.data.as_of}</bdi>
                </>
              }
            />
            <Kpi
              on={tab === "closed"}
              onClick={() => pick("closed")}
              tone="ok"
              icon={<Check className="size-7" aria-hidden />}
              label="مكتمل بالكامل"
              value={st.both}
              sub={`${pct(st.both)}% من الحجوزات · اتنفذ وفلوسه مقفولة`}
            />
            <Kpi
              on={tab === "done_open"}
              onClick={() => pick("done_open")}
              tone="warn"
              icon={<Clock className="size-7" aria-hidden />}
              label="مكتمل جزئياً"
              value={count("done_open")}
              sub={`${pct(count("done_open"))}% من الحجوزات · اتنفذ وفلوسه مش مقفولة`}
            />
            <Kpi
              on={tab === "running"}
              onClick={() => pick("running")}
              tone="acc"
              icon={<Layers className="size-7" aria-hidden />}
              label="لسه شغالة"
              value={count("running")}
              sub={`${pct(count("running"))}% من الحجوزات · الخدمة لسه ماخلصتش`}
            />
          </section>

          <div className="vxa-note">
            <Info className="size-5 shrink-0" aria-hidden />
            <span>
              يتم هنا مطابقة كل حجز مع حسابه المالي، والتحقق من اكتمال التسجيل المالي (العميل /
              المورد / الإيراد / التكلفة). يمكنك تصفية النتائج حسب الحالة أو السبب، واتخاذ الإجراء
              المناسب لكل حجز. اتنفذ {st.opsPct ?? 0}% · فلوسه مقفولة {st.finPct ?? 0}% (كل نسبة
              لوحدها).
            </span>
          </div>

          <section className="vxa-card flex flex-wrap items-end gap-4 p-3 lg:px-4">
            <div className="flex flex-wrap gap-2" role="tablist" aria-label="الحالة">
              {(["all", "running", "done_open", "closed"] as AuditTab[]).map((t) => (
                <button
                  key={t}
                  type="button"
                  role="tab"
                  aria-selected={tab === t}
                  className={cn("vxa-tab", tab === t && "on")}
                  onClick={() => pick(t)}
                >
                  {t === "all" ? <CalendarDays className="size-4" aria-hidden /> : null}
                  {AUDIT_TAB_LABEL[t]}{" "}
                  <span className="vxa-num">({t === "all" ? all.length : count(t)})</span>
                </button>
              ))}
            </div>
            <div className="grid w-full flex-1 grid-cols-1 gap-3 sm:grid-cols-3 lg:w-auto lg:max-w-[700px]">
              <Select
                label="الموظف"
                value={seller}
                onChange={(v) => {
                  setSeller(v);
                  setPage(1);
                }}
                options={[["all", "الكل"], ...sellers]}
              />
              <Select
                label="الحالة"
                value={moneyF}
                onChange={(v) => {
                  setMoneyF(v as MoneyState);
                  setPage(1);
                }}
                options={(Object.keys(MONEY_LABEL) as MoneyState[]).map((k) => [k, MONEY_LABEL[k]])}
              />
              <Select
                label="سبب الاختلاف"
                value={reason}
                onChange={(v) => {
                  setReason(v);
                  setPage(1);
                }}
                options={[
                  ["all", "الكل"],
                  ...reasons.map((x): [string, string] => [x, OPEN_REASON[x] ?? x]),
                  ["none", "مفيش سبب — مقفولة"],
                ]}
              />
            </div>
            <button
              type="button"
              className="vxa-btn ms-auto"
              disabled={!rows.length}
              onClick={exportCsv}
            >
              <Download className="size-4" aria-hidden /> تصدير التقرير
            </button>
          </section>

          <section className="grid grid-cols-1 gap-4 md:grid-cols-3">
            <Money
              icon={<Users className="size-7" aria-hidden />}
              label="العملاء لسه عليهم (في القائمة)"
              value={m.customerOwed}
            />
            <Money
              icon={<Users className="size-7" aria-hidden />}
              label="علينا للموردين (في القائمة)"
              value={m.supplierPayable}
            />
            <Money
              icon={<Coins className="size-7" aria-hidden />}
              label="فلوس مستنية التأكيد"
              value={m.pending}
            />
          </section>

          {shown.length ? (
            <section className="space-y-3">
              {shown.map((r) => (
                <BookingCard
                  key={r.bk}
                  r={r}
                  today={today}
                  open={open === r.bk}
                  onToggle={() => setOpen(open === r.bk ? null : r.bk)}
                  onBooking={setBooking}
                />
              ))}
            </section>
          ) : (
            <div className="vxa-card p-6 text-center vxa-mu">مفيش حجوزات بالفلاتر دي.</div>
          )}

          <footer className="vxa-card flex flex-wrap items-center justify-between gap-3 px-4 py-3">
            <span className="font-bold">
              عرض <span className="vxa-num">{shown.length}</span> من{" "}
              <span className="vxa-num">{rows.length}</span> نتيجة
            </span>
            <nav className="flex items-center gap-2" aria-label="الصفحات">
              <button
                type="button"
                className="vxa-pg"
                disabled={cur <= 1}
                aria-label="الصفحة السابقة"
                onClick={() => setPage(cur - 1)}
              >
                <ChevronRight className="size-4" aria-hidden />
              </button>
              {pageList(cur, pages).map((p, i) =>
                p == null ? (
                  <span key={`e${i}`} className="vxa-mu">
                    …
                  </span>
                ) : (
                  <button
                    key={p}
                    type="button"
                    className={cn("vxa-pg vxa-num", p === cur && "on")}
                    aria-current={p === cur ? "page" : undefined}
                    onClick={() => setPage(p)}
                  >
                    {p}
                  </button>
                ),
              )}
              <button
                type="button"
                className="vxa-pg"
                disabled={cur >= pages}
                aria-label="الصفحة التالية"
                onClick={() => setPage(cur + 1)}
              >
                <ChevronLeft className="size-4" aria-hidden />
              </button>
            </nav>
          </footer>
        </>
      )}
      {booking ? (
        <Suspense fallback={null}>
          <BookingDialog id={booking} onClose={() => setBooking(null)} />
        </Suspense>
      ) : null}
    </div>
  );
}

function pageList(cur: number, pages: number): (number | null)[] {
  if (pages <= 7) return Array.from({ length: pages }, (_, i) => i + 1);
  const s = new Set([1, pages, cur - 1, cur, cur + 1].filter((p) => p >= 1 && p <= pages));
  const out: (number | null)[] = [];
  let last = 0;
  for (const p of [...s].sort((a, b) => a - b)) {
    if (p - last > 1) out.push(null);
    out.push(p);
    last = p;
  }
  return out;
}

function Kpi({
  on,
  onClick,
  tone,
  icon,
  label,
  value,
  sub,
}: {
  on: boolean;
  onClick: () => void;
  tone: "acc" | "ok" | "warn";
  icon: ReactNode;
  label: string;
  value: number;
  sub: ReactNode;
}) {
  return (
    <button
      type="button"
      className={cn("vxa-card vxa-kpi", on && "on")}
      aria-pressed={on}
      onClick={onClick}
    >
      <span className="l">{label}</span>
      <span className={cn("vxa-ic", tone)}>{icon}</span>
      <span className="v vxa-num text-start">{value}</span>
      <span className="s">{sub}</span>
    </button>
  );
}

function Select({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  options: [string, string][];
}) {
  return (
    <label className="grid gap-1">
      <span className="vxa-lbl">{label}</span>
      <span className="vxa-sel">
        <select value={value} onChange={(e) => onChange(e.target.value)}>
          {options.map(([k, l]) => (
            <option key={k} value={k}>
              {l}
            </option>
          ))}
        </select>
        <ChevronDown className="pointer-events-none size-4 opacity-70" aria-hidden />
      </span>
    </label>
  );
}

function Money({ icon, label, value }: { icon: ReactNode; label: string; value: number }) {
  return (
    <div className="vxa-card flex items-center gap-5 px-6 py-4">
      <span className="text-[var(--a-acc)]">{icon}</span>
      <div className="min-w-0">
        <div className="text-sm font-bold vxa-sub">{label}</div>
        <div className="vxa-num mt-1 text-2xl font-extrabold">{fmtMoney(value)}</div>
      </div>
    </div>
  );
}

function Badge({ r }: { r: CompletionRow }) {
  const t = tabOf(r);
  const owesLate = t === "done_open" && (r.customer_owed > 0.005 || r.supplier_payable > 0.005);
  if (t === "closed")
    return (
      <span className="vxa-badge ok">
        <Check className="size-4" aria-hidden /> {STATUS_WORD.closed}
      </span>
    );
  if (owesLate)
    return (
      <span className="vxa-badge bad" title="اتنفذ وفيه فلوس مفتوحة">
        <AlertTriangle className="size-4" aria-hidden /> فيه فلوس مفتوحة
      </span>
    );
  if (t === "done_open")
    return (
      <span className="vxa-badge warn">
        <Clock className="size-4" aria-hidden /> {STATUS_WORD.done_open}
      </span>
    );
  return (
    <span className="vxa-badge run">
      <Layers className="size-4" aria-hidden /> {STATUS_WORD.running}
    </span>
  );
}

function BookingCard({
  r,
  today,
  open,
  onToggle,
  onBooking,
}: {
  r: CompletionRow;
  today: string;
  open: boolean;
  onToggle: () => void;
  onBooking: (rid: string) => void;
}) {
  const age = ageDays(r, today);
  const costs = costByCurrency(r);
  const reasons = [...new Set(r.reasons)];
  return (
    <article className="vxa-card overflow-hidden">
      <div className="vxa-bk">
        {/* booking */}
        <div className="min-w-0 space-y-1.5">
          <div className="flex flex-wrap items-start gap-3">
            <Badge r={r} />
            <h3 className="flex min-w-0 items-center gap-2 text-lg font-extrabold">
              <Layers className="size-5 shrink-0 text-[var(--a-acc)]" aria-hidden />
              <span className="truncate">{headline(r)}</span>
            </h3>
          </div>
          <div className="text-base font-bold">
            رقم الحجز:{" "}
            {r.rid ? (
              <button
                type="button"
                className="vxa-num text-[var(--a-acc)] underline-offset-4 hover:underline"
                title="افتح الحجز هنا"
                onClick={() => onBooking(r.rid!)}
              >
                {r.ref ?? "—"}
              </button>
            ) : (
              <span className="vxa-num text-[var(--a-acc)]">{r.ref ?? "—"}</span>
            )}
            {r.refs.length > 1 ? (
              <span className="vxa-mu text-xs"> (+{r.refs.length - 1} خدمة)</span>
            ) : null}
          </div>
          <div className="text-sm vxa-sub">
            تاريخ الحجز: <bdi className="vxa-num">{dayText(r.created?.slice(0, 10))}</bdi> | العميل:{" "}
            {r.customer ?? "—"} | الموظف: {r.seller ?? "—"}
          </div>
          {reasons.length ? (
            <div className="flex flex-wrap gap-2 pt-1">
              {reasons.map((x) => (
                <span key={x} className="vxa-pill">
                  {reasonLabel(x)}
                </span>
              ))}
            </div>
          ) : null}
        </div>

        {/* summary */}
        <div className="mid min-w-0 space-y-1 text-sm font-bold">
          <div>
            {r.refs.length} خدمة – قيمة الحجز: <bdi className="vxa-num">{money(r.sales)}</bdi>
          </div>
          <div className="vxa-sub font-semibold">
            {r.services.map(serviceLabel).join(" · ")}
            {r.last_day ? (
              <>
                {" "}
                · آخر يوم <bdi className="vxa-num">{dayText(r.last_day)}</bdi>
                {age != null ? ` (${ageText(age)})` : ""}
              </>
            ) : null}
          </div>
          {r.customer_owed > 0.005 ? (
            <div className="text-[var(--a-bad)]">
              العميل لسه عليه <bdi className="vxa-num">{money(r.customer_owed)}</bdi>
            </div>
          ) : null}
          {r.supplier_payable > 0.005 ? (
            <div className="text-[var(--a-warn)]">
              علينا للمورد <bdi className="vxa-num">{money(r.supplier_payable)}</bdi>
            </div>
          ) : null}
        </div>

        {/* values */}
        <div className="det space-y-2 text-sm">
          <div className="flex items-center gap-2 font-bold">
            <Calculator className="size-4 text-[var(--a-acc)]" aria-hidden /> تفاصيل القيم
          </div>
          <div className="flex items-center gap-2">
            <span className="vxa-sub">العميل</span>
            <span className="vxa-dash" aria-hidden />
            <span className="vxa-num font-extrabold">{money(r.sales)}</span>
          </div>
          <div className="flex items-center gap-2">
            <span className="vxa-sub">المورد</span>
            <span className="vxa-dash" aria-hidden />
            <span className="vxa-num text-end font-extrabold">
              {costs.length ? costs.map((c) => fmtMoney(c.cost, c.currency)).join(" + ") : "—"}
            </span>
          </div>
        </div>

        <button
          type="button"
          className="grid size-10 place-items-center rounded-lg hover:bg-[var(--a-el)]"
          aria-expanded={open}
          aria-label={open ? "اقفل التفاصيل" : "افتح التفاصيل"}
          onClick={onToggle}
        >
          <ChevronDown
            className={cn("size-5 transition-transform", open && "rotate-180")}
            aria-hidden
          />
        </button>
      </div>

      {open ? <Details r={r} onBooking={onBooking} /> : null}
    </article>
  );
}

function Details({ r, onBooking }: { r: CompletionRow; onBooking: (rid: string) => void }) {
  return (
    <div className="grid gap-5 border-t border-[var(--a-line)] px-6 py-4 md:grid-cols-2">
      <section className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="font-extrabold">حساب العميل</h4>
          <span className="text-xs vxa-mu">
            {r.customer ?? "—"} · {SEGMENT_LABEL[r.segment] ?? ""}
          </span>
        </div>
        {r.customer_by_currency.length ? (
          <ul className="space-y-1 text-sm">
            {r.customer_by_currency.map((c) => (
              <li key={c.currency} className="flex justify-between gap-2">
                <span>{c.owed >= 0 ? "عليه" : "ليه عندنا"}</span>
                <bdi className="vxa-num font-bold">{fmtMoney(Math.abs(c.owed), c.currency)}</bdi>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm vxa-mu">مفيش حاجة عليه على الحجز ده.</p>
        )}
        {r.customer_due_date ? (
          <p className="text-xs vxa-mu">ميعاد السداد {dayText(r.customer_due_date)}</p>
        ) : null}
        {r.pending > 0.005 ? (
          <p className="text-xs text-[var(--a-warn)]">
            منه {money(r.pending)} اتدفع ومستني تأكيد الحسابات أو الخزنة.
          </p>
        ) : null}
        {r.planned_at_supplier > 0.005 ? (
          <p className="text-xs vxa-mu">
            هيدفع {money(r.planned_at_supplier)} عند المورد مباشرة (لسه ماتسجلش).
          </p>
        ) : null}
        {r.customer_credit > 0.005 ? (
          <p className="text-xs vxa-mu">
            ليه زيادة بعملة تانية {money(r.customer_credit)} (مش بتتخصم).
          </p>
        ) : null}
        <div className="flex flex-wrap gap-2 pt-1 text-xs">
          <span className={cn("vxe-chip", r.ops_done ? "vxe-good" : "")}>
            {r.ops_done ? "اتنفذ" : "لسه ماتنفذش"}
          </span>
          <span className={cn("vxe-chip", r.fin_settled ? "vxe-good" : "vxe-warn")}>
            {r.fin_settled ? "فلوسه مقفولة" : "فلوسه مش مقفولة"}
          </span>
        </div>
      </section>
      <section className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="font-extrabold">حساب الموردين</h4>
          {r.rid ? (
            <span className="flex items-center gap-3">
              <button
                type="button"
                className="text-sm font-bold text-[var(--a-acc)] hover:underline"
                onClick={() => onBooking(r.rid!)}
              >
                افتح الحجز
              </button>
              <Link
                to="/booking-stages"
                search={{ open: r.rid } as never}
                className="inline-flex items-center gap-1 text-xs vxa-mu hover:underline"
              >
                في صفحته <ExternalLink className="size-3" aria-hidden />
              </Link>
            </span>
          ) : null}
        </div>
        {r.suppliers.length ? (
          <ul className="space-y-2 text-sm">
            {r.suppliers.map((s) => (
              <li key={`${s.supplier_id}-${s.currency}`} className="flex justify-between gap-3">
                <span className="min-w-0">
                  <span className="font-bold">{s.supplier}</span>
                  <span className="vxa-num block text-xs vxa-mu">
                    التكلفة {fmtMoney(s.cost, s.currency)} · دفعنا {fmtMoney(s.paid, s.currency)}
                  </span>
                </span>
                <span className="vxa-num text-end text-xs">
                  {s.payable > 0.005 ? (
                    <span className="block">علينا {fmtMoney(s.payable, s.currency)}</span>
                  ) : null}
                  {s.our_credit > 0.005 ? (
                    <span className="block">لينا عنده {fmtMoney(s.our_credit, s.currency)}</span>
                  ) : null}
                  {s.planned > 0.005 ? (
                    <span className="block">
                      هيحصّل من العميل {fmtMoney(s.planned, s.currency)}
                    </span>
                  ) : null}
                  {s.status !== "ok" ? (
                    <span className="block text-[var(--a-warn)]">{reasonLabel(s.status)}</span>
                  ) : null}
                  {s.payable <= 0.005 &&
                  s.our_credit <= 0.005 &&
                  s.planned <= 0.005 &&
                  s.status === "ok" ? (
                    <span className="block text-[var(--a-ok)]">مقفول</span>
                  ) : null}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm vxa-mu">مفيش مورد على الحجز.</p>
        )}
        {r.missing_cost ? (
          <p className="text-xs text-[var(--a-warn)]">{r.missing_cost} خدمة من غير تكلفة.</p>
        ) : null}
      </section>
    </div>
  );
}
