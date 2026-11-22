// «شيت الحجوزات»: every booking of a stage as one row of a sheet — sortable columns, filters for
// everything on the row, totals per currency and an Excel (CSV) download. A row opens the booking.
import { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Briefcase,
  CheckCircle2,
  Clock,
  Download,
  FilterX,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Hotel as HotelIcon,
  XCircle,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/app/ui";
import { dateAr } from "@/features/operations/model";
import type { BoardRow } from "./api";
import { PROCESS, tabOf } from "./model";
import {
  ALERT_LABEL,
  PAY_LABEL,
  activeFilters,
  emptyFilters,
  groupAlerts,
  groupPay,
  sheetCsv,
  sheetTotals,
  sortRows,
  type BookingPriority,
  typeLabel,
  typeOf,
  type SheetRow,
  type AlertFilter,
  type PayFilter,
  type SheetFilters,
  type Sort,
  type SortKey,
} from "./sheet";

const num = (v: number) =>
  v.toLocaleString("en-US", { minimumFractionDigits: 0, maximumFractionDigits: 2 });

const nightsAr = (n: number) => n === 1 ? "ليلة واحدة" : n === 2 ? "ليلتان" : `${n} ليالي`;

function Filter({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block min-w-0">
      <span className="mb-1 block text-xs text-muted-foreground">{label}</span>
      {children}
    </label>
  );
}

/** The filter bar; `all` = every row of the board (any stage), for the choices. */
export function SheetFilterBar({
  all,
  f,
  onF,
  shown,
  onDownload,
}: {
  all: readonly BoardRow[];
  f: SheetFilters;
  onF: (f: SheetFilters) => void;
  shown: number;
  onDownload: () => void;
}) {
  const types = useMemo(() => [...new Set(all.map(typeOf))], [all]);
  const staff = useMemo(
    () => [...new Set(all.map((r) => r.created_by_name ?? "").filter(Boolean))].sort(),
    [all],
  );
  const currencies = useMemo(() => [...new Set(all.map((r) => r.currency))], [all]);
  const set = (p: Partial<SheetFilters>) => onF({ ...f, ...p });
  const n = activeFilters(f);
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const advancedCount = [f.mode, f.from, f.to, f.staff, f.alert, f.currency].filter(Boolean).length;
  return (

    <section aria-label="تصفية الحجوزات" className="rounded-xl border border-border/70 bg-card/95 p-3 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="rounded-lg bg-primary/10 p-1.5 text-primary"><FilterX className="size-4" /></span>
          <h2 className="text-sm font-bold">تصفية الحجوزات</h2>
          <span className="rounded-full border border-primary/20 bg-primary/10 px-2.5 py-0.5 text-xs font-semibold text-primary tabular-nums">{shown} حجز</span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {n > 0 && <Button type="button" size="sm" variant="ghost" onClick={() => onF(emptyFilters())}>
            <FilterX className="size-4" /> مسح ({n})
          </Button>}
          <Button type="button" size="sm" variant="outline" onClick={onDownload} disabled={shown === 0}>
            <Download className="size-4" /> Excel ({shown})
          </Button>
        </div>
      </div>
      <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)_auto] xl:items-end">
        <Filter label="نوع الخدمة">
          <NativeSelect value={f.type} onChange={(e) => set({ type: e.target.value })}>
            <option value="">كل الخدمات</option>
            {types.map((t) => <option key={t} value={t}>{typeLabel(t)}</option>)}
          </NativeSelect>
        </Filter>
        <Filter label="حالة الدفع">
          <NativeSelect value={f.pay} onChange={(e) => set({ pay: e.target.value as PayFilter })}>
            <option value="">كل حالات الدفع</option>
            {Object.entries(PAY_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </NativeSelect>
        </Filter>
        <Filter label="التاريخ حسب">
          <NativeSelect value={f.dateField} onChange={(e) => set({ dateField: e.target.value as SheetFilters["dateField"] })}>
            <option value="start">تاريخ بداية الخدمة</option>
            <option value="created">تاريخ إنشاء الحجز</option>
          </NativeSelect>
        </Filter>
        <Button type="button" size="sm" variant={advancedOpen ? "secondary" : "outline"}
          aria-expanded={advancedOpen} aria-controls="bookings-advanced-filters"
          className="h-9 w-full justify-center xl:w-auto"
          onClick={() => setAdvancedOpen((v) => !v)}>
          <CalendarDays className="size-4" /> فلاتر متقدمة{advancedCount > 0 ? ` (${advancedCount})` : ""}
          <ChevronLeft className={cn("size-4 transition-transform", advancedOpen ? "-rotate-90" : "rotate-0")} />
        </Button>
      </div>
      {advancedOpen && (
        <div id="bookings-advanced-filters" className="mt-3 grid grid-cols-1 gap-3 rounded-lg border border-border/60 bg-muted/15 p-3 sm:grid-cols-2 lg:grid-cols-3">
          <Filter label="من تاريخ"><Input type="date" dir="ltr" className="h-9" value={f.from} onChange={(e) => set({ from: e.target.value })} /></Filter>
          <Filter label="إلى تاريخ"><Input type="date" dir="ltr" className="h-9" value={f.to} onChange={(e) => set({ to: e.target.value })} /></Filter>
          <Filter label="نوع العميل">
            <NativeSelect value={f.mode} onChange={(e) => set({ mode: e.target.value as SheetFilters["mode"] })}>
              <option value="">كاش وكريديت</option><option value="cash">كاش</option><option value="credit">كريديت</option>
            </NativeSelect>
          </Filter>
          <Filter label="الموظف المسؤول">
            <NativeSelect value={f.staff} onChange={(e) => set({ staff: e.target.value })}>
              <option value="">كل الموظفين</option>{staff.map((x) => <option key={x} value={x}>{x}</option>)}
            </NativeSelect>
          </Filter>
          <Filter label="التنبيهات">
            <NativeSelect value={f.alert} onChange={(e) => set({ alert: e.target.value as AlertFilter })}>
              <option value="">كل التنبيهات</option>{Object.entries(ALERT_LABEL).map(([k,v]) => <option key={k} value={k}>{v}</option>)}
            </NativeSelect>
          </Filter>
          <Filter label="العملة">
            <NativeSelect value={f.currency} onChange={(e) => set({ currency: e.target.value })}>
              <option value="">كل العملات</option>{currencies.map((c) => <option key={c} value={c}>{c}</option>)}
            </NativeSelect>
          </Filter>
          <p className="col-span-full text-xs text-muted-foreground">الفلاتر تغيّر الحجوزات المعروضة فقط، ولا تعدّل أي بيانات.</p>
        </div>
      )}
      {!advancedOpen && advancedCount > 0 && (
        <p className="mt-2 text-xs text-primary">يوجد {advancedCount} فلتر متقدم نشط. افتح «فلاتر متقدمة» لتعديله.</p>
      )}
    </section>
  );
}

export function downloadCsv(rows: readonly SheetRow[], name: string) {
  const blob = new Blob([sheetCsv(rows)], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const COLS: { key: SortKey | null; label: string; num?: boolean }[] = [
  { key: "ref", label: "رقم الحجز" },
  { key: "customer", label: "العميل" },
  { key: "type", label: "الخدمات والفندق" },
  { key: "start", label: "تاريخ الخدمة" },
  { key: null, label: "المدة" },
  { key: "created", label: "تاريخ إنشاء الحجز" },
  { key: "outstanding", label: "القيمة والمدفوعات", num: true },
  { key: null, label: "الحالة والتنبيهات" },
  { key: null, label: "المسؤول" },
];

/** «2 × دبل · 3 ليالي» / «4 أفراد» */
function memberDetail(m: BoardRow): string {
  if (m.kind === "hotel") {
    const rooms = ((m.rooms ?? []) as unknown as { name: string; qty: number }[])
      .map((x) => `${x.qty} × ${x.name}`)
      .join(" · ");
    return [rooms, nightsAr(m.nights ?? 0)].filter(Boolean).join(" · ");
  }
  return `${m.rooms_count} فرد`;
}

/** A colour per stage, so a mixed sheet reads at a glance. */
export const STAGE_TONE: Record<string, string> = {
  awaiting: "bg-muted text-foreground",
  hotel: "bg-amber-500/15 text-amber-800 dark:text-amber-200",
  collect: "bg-bad/12 text-bad",
  confirmed: "bg-good/15 text-good",
  checkin: "bg-sky-500/15 text-sky-800 dark:text-sky-200",
  refund: "bg-warn/20 text-warn",
  done: "bg-primary/10 text-primary",
};

/** a thin colour edge on each row, matching its stage (decoration only: the stage is still written in the row) */
const STAGE_BAR: Record<string, string> = {
  awaiting: "shadow-[inset_3px_0_0_var(--muted-foreground)]",
  hotel: "shadow-[inset_3px_0_0_var(--color-amber-500)]",
  collect: "shadow-[inset_3px_0_0_var(--bad)]",
  confirmed: "shadow-[inset_3px_0_0_var(--good)]",
  checkin: "shadow-[inset_3px_0_0_var(--color-sky-500)]",
  refund: "shadow-[inset_3px_0_0_var(--warn)]",
  done: "shadow-[inset_3px_0_0_var(--primary)]",
};

export function BookingSheet({
  rows,
  onOpen,
  showStage = false,
  selected,
  onConfirm,
  priority = "all",
}: {
  rows: readonly SheetRow[];
  priority?: BookingPriority;
  onOpen: (id: string) => void;
  showStage?: boolean;
  selected?: string | undefined;
  onConfirm?: ((m: BoardRow) => void) | undefined;
}) {
  const [sort, setSort] = useState<Sort | null>(null);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  useEffect(() => { setSort(null); setPage(1); }, [priority]);
  const sorted = useMemo(() => sort ? sortRows(rows, sort) : [...rows], [rows, sort]);
  const totalPages = Math.max(1, Math.ceil(sorted.length / pageSize));
  const currentPage = Math.min(page, totalPages);
  const visible = sorted.slice((currentPage - 1) * pageSize, currentPage * pageSize);
  const totals = sheetTotals(rows);
  const head = (c: (typeof COLS)[number]) => {
    if (!c.key) return c.label;
    const on = sort?.key === c.key;
    const Icon = !on ? ArrowUpDown : sort!.dir === 1 ? ArrowUp : ArrowDown;
    return <button type="button" className={cn("inline-flex items-center gap-1.5 transition-colors hover:text-primary", on && "text-primary")}
      onClick={() => { setSort(on ? { key: c.key!, dir: sort!.dir === 1 ? -1 : 1 } : { key: c.key!, dir: 1 }); setPage(1); }}>
      {c.label}<Icon className={cn("size-3.5", !on && "opacity-40")} />
    </button>;
  };
  return (
    <section aria-label="جدول الحجوزات" className="overflow-hidden rounded-2xl border border-border/70 bg-card shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/60 bg-muted/15 px-4 py-3">
        <div>
          <h2 className="text-sm font-bold">الحجوزات المطابقة</h2>
          <p className="mt-0.5 text-xs text-muted-foreground">اضغط على أي حجز لعرض تفاصيله · يمكنك ترتيب الأعمدة بالضغط على عنوانها</p>
        </div>
        <span className="rounded-full border border-primary/20 bg-primary/10 px-3 py-1 text-xs font-semibold text-primary">{sorted.length} حجز</span>
      </div>
      <div className="w-full overflow-x-auto">
        <table className="w-full min-w-[980px] border-collapse text-sm">
          <thead className="bg-muted/45 text-xs text-muted-foreground">
            <tr>
              <th scope="col" className="w-8 border-b px-1.5 py-2.5 text-center font-normal">#</th>
              {COLS.map((c) => <th key={c.label} scope="col" aria-sort={c.key && sort?.key === c.key ? (sort.dir === 1 ? "ascending" : "descending") : undefined}
                className={cn("whitespace-nowrap border-b border-border/40 px-2 py-2.5 text-start font-semibold", c.num && "text-end")}>
                {head(c)}
              </th>)}
            </tr>
          </thead>
          <tbody>
            {visible.map((g, i) => {
              const r = g.lead;
              const pay = groupPay(g);
              const alerts = groupAlerts(g);
              const many = g.members.length > 1;
              const confs = g.members.map((m) => m.confirmation_no).filter(Boolean);
              const tab = tabOf(g.section);
              const isOpen = g.members.some((m) => m.reservation_id === selected);
              const hotels = g.members.filter((m) => typeOf(m) === "hotel");
              const nights = hotels.reduce((total, m) => total + (m.nights ?? 0) * (m.rooms_count || 1), 0);
              return <tr key={g.key} tabIndex={0}
                onClick={() => onOpen(r.reservation_id)}
                onKeyDown={(e) => { if (e.target !== e.currentTarget) return; if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onOpen(r.reservation_id); } }}
                aria-selected={isOpen || undefined}
                className={cn("group cursor-pointer border-b border-border/50 align-top transition-colors even:bg-muted/10 hover:bg-primary/[0.07] focus-visible:bg-primary/10 focus-visible:outline-2 focus-visible:outline-primary", STAGE_BAR[tab], isOpen && "!bg-primary/10")}>
                <td className="px-1.5 py-2.5 text-center text-xs tabular-nums text-muted-foreground">{(currentPage - 1) * pageSize + i + 1}</td>
                <td className="px-2 py-2.5">
                  <span dir="ltr" className="font-bold text-primary">{r.ref}</span>
                  {showStage && tab !== "cancelled" && <span className={cn("mt-1.5 block w-fit rounded-full px-2 py-0.5 text-[11px] font-medium", STAGE_TONE[tab])}>{PROCESS[tab].label}</span>}
                  {many && <span className="mt-1 block text-[11px] text-muted-foreground">{g.members.length} خدمات</span>}
                </td>
                <td className="max-w-44 px-2 py-2.5">
                  <p className="font-semibold leading-5"><bdi>{r.customer_name}</bdi></p>
                  {r.customer_mode === "credit" && <span className="rounded bg-primary/10 px-1.5 py-0.5 text-[10px] text-primary">كريديت</span>}
                  {r.customer_phone && <p dir="ltr" className="mt-1 text-end text-xs text-muted-foreground">{r.customer_phone}</p>}
                </td>
                <td className="min-w-[160px] max-w-[260px] px-2 py-2.5">
                  <ul className="space-y-1.5">
                    {g.members.map((m) => {
                      const t = typeOf(m);
                      const mTab = tabOf(m.section);
                      return <li key={m.reservation_id}>
                        <button type="button" title={`افتح ${m.ref}`} onClick={(e) => { e.stopPropagation(); onOpen(m.reservation_id); }}
                          className={cn("flex w-full items-start gap-2 rounded-lg px-1 py-0.5 text-start hover:bg-primary/10", m.stage === "cancelled" && "opacity-50 line-through")}>
                          {t === "hotel" ? <HotelIcon className="mt-0.5 size-4 shrink-0 text-primary" /> : <Briefcase className="mt-0.5 size-4 shrink-0 text-muted-foreground" />}
                          <span className="min-w-0 flex-1">
                            <span className="block font-semibold leading-5"><bdi>{m.title}</bdi></span>
                            <span className="block text-[11px] text-muted-foreground">{typeLabel(t)} · {memberDetail(m)}{m.subtitle ? ` · ${m.subtitle}` : ""}</span>
                          </span>
                          {many && mTab !== "cancelled" && <span className="shrink-0 rounded bg-muted px-1 py-0.5 text-[10px] text-muted-foreground">{PROCESS[mTab].label}</span>}
                        </button>
                      </li>;
                    })}
                  </ul>
                </td>
                <td className="min-w-[130px] px-2 py-2.5 text-xs tabular-nums">
                  <span className="block font-semibold">{dateAr(g.start)}</span>
                  {g.end && g.end !== g.start && <span className="mt-1 block text-muted-foreground">المغادرة: {dateAr(g.end)}</span>}
                  {many && <span className="mt-1 block text-[10px] text-muted-foreground">تواريخ الخدمات التفصيلية في ملف الحجز</span>}
                </td>
                <td className="px-2 py-2.5 text-xs">
                  {hotels.length > 0 ? <span className="inline-flex whitespace-nowrap rounded-lg border border-primary/25 bg-primary/10 px-2 py-1 font-semibold text-primary">{hotels.length === 1 ? nightsAr(hotels[0]!.nights ?? 0) : `${hotels.length} إقامات`}</span> : <span className="text-muted-foreground">—</span>}
                  {hotels.length > 1 && <span className="mt-1 block text-[11px] text-muted-foreground">{nights} ليلة غرفة إجمالًا</span>}
                </td>
                <td className="min-w-[110px] px-2 py-2.5 text-xs tabular-nums">
                  <CalendarDays className="mb-1 inline size-3.5 text-muted-foreground" /> <span className="font-medium">{dateAr(r.created_at.slice(0, 10))}</span>
                  <span className="mt-1 block text-[11px] text-muted-foreground">إنشاء</span>
                </td>
                <td className="min-w-[135px] px-2 py-2.5 text-end tabular-nums">
                  {g.money.map((m) => <div key={m.currency} className="mb-1 last:mb-0">
                    <p className="whitespace-nowrap font-bold">{num(m.due)} <span className="text-[10px] font-normal text-muted-foreground">{m.currency}</span></p>
                    <p className="mt-1 text-[11px] text-good">مدفوع {num(m.paid)}</p>
                    <p className={cn("text-[11px] font-semibold", m.outstanding > 0 ? "text-bad" : m.outstanding < 0 ? "text-warn" : "text-good")}>
                      {m.outstanding > 0 ? `متبقي ${num(m.outstanding)}` : m.outstanding < 0 ? `زيادة ${num(-m.outstanding)}` : "مسدد بالكامل"}
                    </p>
                  </div>)}
                </td>
                <td className="max-w-44 px-2 py-2.5">
                  <div className="flex flex-wrap gap-1">
                    <span className={cn("rounded-full px-2 py-1 text-[11px] font-semibold", pay === "paid" ? "bg-good/15 text-good" : pay === "unpaid" ? "bg-bad/10 text-bad" : pay === "over" ? "bg-warn/15 text-warn" : "bg-muted")}>{PAY_LABEL[pay]}</span>
                    {alerts.map((a) => <span key={a} className={cn("inline-flex items-center gap-1 rounded-full px-2 py-1 text-[10px]", a === "rejected" || a === "credit" ? "bg-bad/10 text-bad" : "bg-warn/15 text-warn")}>
                      {a === "pending" ? <Clock className="size-3" /> : a === "rejected" ? <XCircle className="size-3" /> : <AlertTriangle className="size-3" />}{ALERT_LABEL[a]}
                    </span>)}
                    {confs.map((c) => <span key={c} dir="ltr" className="rounded bg-muted px-1.5 py-0.5 text-[10px]">#{c}</span>)}
                  </div>
                  {onConfirm && g.members.filter((m) => m.stage === "hotel_confirmation").map((m) => <button key={m.reservation_id} type="button"
                    onClick={(e) => { e.stopPropagation(); onConfirm(m); }}
                    className="mt-2 flex w-full items-center justify-center gap-1 rounded-md border border-good/40 bg-good/10 px-2 py-1.5 text-xs font-semibold text-good hover:bg-good/20">
                    <CheckCircle2 className="size-3.5" />{many ? `تم تأكيد ${m.title}` : "تم التأكيد من المورد"}
                  </button>)}
                </td>
                <td className="min-w-[95px] px-2 py-2.5 text-xs">
                  <span className="font-semibold">{r.created_by_name ?? "—"}</span>
                  <p className="mt-1 text-[11px] text-muted-foreground">أنشأ الحجز</p>
                </td>
              </tr>;
            })}
          </tbody>
          <tfoot className="bg-muted/40 text-xs font-semibold">
            {Object.entries(totals).map(([c,t]) => <tr key={c} className="border-t">
              <td className="px-3 py-3" colSpan={7}>إجمالي الحجوزات المعروضة بعد التصفية · {c} · {sorted.length} حجز</td>
              <td className="px-3 py-3 text-end tabular-nums">{num(t.due)}<span className="block text-good">مدفوع {num(t.paid)}</span><span className="block text-bad">متبقي {num(t.outstanding)}</span></td>
              <td colSpan={2} />
            </tr>)}
          </tfoot>
        </table>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border/60 bg-muted/10 px-4 py-3">
        <p className="text-xs text-muted-foreground">عرض <b className="text-foreground">{sorted.length ? (currentPage-1)*pageSize+1 : 0}–{Math.min(currentPage*pageSize, sorted.length)}</b> من <b className="text-foreground">{sorted.length}</b> حجز</p>
        <div className="flex items-center gap-2">
          <label htmlFor="bookings-page-size" className="text-xs text-muted-foreground">حجز في الصفحة</label>
          <select id="bookings-page-size" className="h-9 rounded-lg border border-input bg-background px-2 text-xs" value={pageSize}
            onChange={(e) => { setPageSize(Number(e.target.value)); setPage(1); }}>
            <option value={10}>10</option><option value={20}>20</option><option value={50}>50</option>
          </select>
          <Button type="button" size="sm" variant="outline" aria-label="الصفحة السابقة" disabled={currentPage <= 1} onClick={() => setPage(currentPage-1)}><ChevronRight className="size-4" /></Button>
          <span className="min-w-14 text-center text-xs tabular-nums">{currentPage} / {totalPages}</span>
          <Button type="button" size="sm" variant="outline" aria-label="الصفحة التالية" disabled={currentPage >= totalPages} onClick={() => setPage(currentPage+1)}><ChevronLeft className="size-4" /></Button>
        </div>
      </div>
    </section>
  );
}
