// «شيت الحجوزات»: every booking of a stage as one row of a sheet — sortable columns, filters for
// everything on the row, totals per currency and an Excel (CSV) download. A row opens the booking.
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Briefcase,
  CheckCircle2,
  Columns3,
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
import { sheetExtraQuery, type BoardRow, type SheetExtra } from "./api";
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
  type BookingPriority,
  typeLabel,
  typeOf,
  type SheetRow,
  type AlertFilter,
  type PayFilter,
  type SheetFilters,
} from "./sheet";

const num = (v: number) =>
  v.toLocaleString("en-US", { minimumFractionDigits: 0, maximumFractionDigits: 2 });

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
    <section
      aria-label="تصفية الحجوزات"
      className="rounded-xl border border-border/70 bg-card/95 p-3 shadow-sm"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="rounded-lg bg-primary/10 p-1.5 text-primary">
            <FilterX className="size-4" />
          </span>
          <h2 className="text-sm font-bold">تصفية الحجوزات</h2>
          <span className="rounded-full border border-primary/20 bg-primary/10 px-2.5 py-0.5 text-xs font-semibold text-primary tabular-nums">
            {shown} حجز
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {n > 0 && (
            <Button type="button" size="sm" variant="ghost" onClick={() => onF(emptyFilters())}>
              <FilterX className="size-4" /> مسح ({n})
            </Button>
          )}
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={onDownload}
            disabled={shown === 0}
          >
            <Download className="size-4" /> Excel ({shown})
          </Button>
        </div>
      </div>
      <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)_auto] xl:items-end">
        <Filter label="نوع الخدمة">
          <NativeSelect value={f.type} onChange={(e) => set({ type: e.target.value })}>
            <option value="">كل الخدمات</option>
            {types.map((t) => (
              <option key={t} value={t}>
                {typeLabel(t)}
              </option>
            ))}
          </NativeSelect>
        </Filter>
        <Filter label="حالة الدفع">
          <NativeSelect value={f.pay} onChange={(e) => set({ pay: e.target.value as PayFilter })}>
            <option value="">كل حالات الدفع</option>
            {Object.entries(PAY_LABEL).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </NativeSelect>
        </Filter>
        <Filter label="التاريخ حسب">
          <NativeSelect
            value={f.dateField}
            onChange={(e) => set({ dateField: e.target.value as SheetFilters["dateField"] })}
          >
            <option value="start">تاريخ بداية الخدمة</option>
            <option value="created">تاريخ إنشاء الحجز</option>
          </NativeSelect>
        </Filter>
        <Button
          type="button"
          size="sm"
          variant={advancedOpen ? "secondary" : "outline"}
          aria-expanded={advancedOpen}
          aria-controls="bookings-advanced-filters"
          className="h-9 w-full justify-center xl:w-auto"
          onClick={() => setAdvancedOpen((v) => !v)}
        >
          <CalendarDays className="size-4" /> فلاتر متقدمة
          {advancedCount > 0 ? ` (${advancedCount})` : ""}
          <ChevronLeft
            className={cn("size-4 transition-transform", advancedOpen ? "-rotate-90" : "rotate-0")}
          />
        </Button>
      </div>
      {advancedOpen && (
        <div
          id="bookings-advanced-filters"
          className="mt-3 grid grid-cols-1 gap-3 rounded-lg border border-border/60 bg-muted/15 p-3 sm:grid-cols-2 lg:grid-cols-3"
        >
          <Filter label="من تاريخ">
            <Input
              type="date"
              dir="ltr"
              className="h-9"
              value={f.from}
              onChange={(e) => set({ from: e.target.value })}
            />
          </Filter>
          <Filter label="إلى تاريخ">
            <Input
              type="date"
              dir="ltr"
              className="h-9"
              value={f.to}
              onChange={(e) => set({ to: e.target.value })}
            />
          </Filter>
          <Filter label="نوع العميل">
            <NativeSelect
              value={f.mode}
              onChange={(e) => set({ mode: e.target.value as SheetFilters["mode"] })}
            >
              <option value="">كاش وكريديت</option>
              <option value="cash">كاش</option>
              <option value="credit">كريديت</option>
            </NativeSelect>
          </Filter>
          <Filter label="الموظف المسؤول">
            <NativeSelect value={f.staff} onChange={(e) => set({ staff: e.target.value })}>
              <option value="">كل الموظفين</option>
              {staff.map((x) => (
                <option key={x} value={x}>
                  {x}
                </option>
              ))}
            </NativeSelect>
          </Filter>
          <Filter label="التنبيهات">
            <NativeSelect
              value={f.alert}
              onChange={(e) => set({ alert: e.target.value as AlertFilter })}
            >
              <option value="">كل التنبيهات</option>
              {Object.entries(ALERT_LABEL).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </NativeSelect>
          </Filter>
          <Filter label="العملة">
            <NativeSelect value={f.currency} onChange={(e) => set({ currency: e.target.value })}>
              <option value="">كل العملات</option>
              {currencies.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </NativeSelect>
          </Filter>
          <p className="col-span-full text-xs text-muted-foreground">
            الفلاتر تغيّر الحجوزات المعروضة فقط، ولا تعدّل أي بيانات.
          </p>
        </div>
      )}
      {!advancedOpen && advancedCount > 0 && (
        <p className="mt-2 text-xs text-primary">
          يوجد {advancedCount} فلتر متقدم نشط. افتح «فلاتر متقدمة» لتعديله.
        </p>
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

type Cell = { text: string; sort: string | number; node?: ReactNode; cls?: string };
type Col = {
  id: string;
  label: string;
  /** shown unless the user hides it */
  on: boolean;
  num?: boolean;
  width?: string;
  get: (g: SheetRow, x: SheetExtra | undefined, showStage: boolean) => Cell;
};

const rooms = (m: BoardRow) =>
  ((m.rooms ?? []) as unknown as { name: string; qty: number }[])
    .map((x) => `${x.qty} × ${x.name}`)
    .join(" · ");
const moneyOf = (g: SheetRow, k: "due" | "paid" | "outstanding") =>
  g.money.reduce((a, m) => a + m[k], 0);
const cur = (g: SheetRow) => g.money.map((m) => m.currency).join("/");
const plain = (text: string, sort: string | number = text): Cell => ({ text, sort });

/** The columns of the sheet: one line per booking, every fact in its own column (the picker shows/hides them). */
const GRID: Col[] = [
  {
    id: "ref",
    label: "رقم الحجز",
    on: true,
    get: (g) => ({
      text: g.lead.ref,
      sort: g.lead.ref,
      node: (
        <span dir="ltr" className="font-bold text-primary">
          {g.lead.ref}
          {g.members.length > 1 && (
            <span className="ms-1 font-normal text-muted-foreground">+{g.members.length - 1}</span>
          )}
        </span>
      ),
    }),
  },
  {
    id: "stage",
    label: "المرحلة",
    on: true,
    get: (g, _x, showStage) => {
      const tab = tabOf(g.section);
      const label = tab === "cancelled" ? "ملغي" : PROCESS[tab].label;
      return {
        text: label,
        sort: label,
        node:
          showStage || tab === "cancelled" ? (
            <span
              className={cn(
                "rounded-full px-2 py-0.5 text-[11px] font-medium",
                STAGE_TONE[tab] ?? "bg-muted",
              )}
            >
              {label}
            </span>
          ) : (
            <span className="text-muted-foreground">{label}</span>
          ),
      };
    },
  },
  {
    id: "customer",
    label: "حجز تابع لـ",
    on: true,
    width: "max-w-[14rem]",
    get: (g) => ({
      text: g.lead.customer_name,
      sort: g.lead.customer_name,
      node: (
        <>
          <bdi className="font-semibold">{g.lead.customer_name}</bdi>
          {g.lead.customer_mode === "credit" && (
            <span className="ms-1 rounded bg-primary/10 px-1 text-[10px] text-primary">كريديت</span>
          )}
        </>
      ),
    }),
  },
  {
    id: "guest",
    label: "اسم العميل",
    on: true,
    width: "max-w-[14rem]",
    get: (_g, x) => plain(x?.lead_guest ?? "—", x?.lead_guest ?? ""),
  },
  {
    id: "phone",
    label: "التليفون",
    on: true,
    get: (g) => ({
      text: g.lead.customer_phone ?? "",
      sort: g.lead.customer_phone ?? "",
      node: <span dir="ltr">{g.lead.customer_phone ?? "—"}</span>,
    }),
  },
  {
    id: "service",
    label: "الفندق / الخدمة",
    on: true,
    width: "max-w-[16rem]",
    get: (g) => {
      const t = g.lead.title;
      const more = g.members.length > 1 ? ` +${g.members.length - 1}` : "";
      return {
        text: t + more,
        sort: t,
        node: (
          <span className="inline-flex items-center gap-1">
            {typeOf(g.lead) === "hotel" ? (
              <HotelIcon className="size-3.5 shrink-0 text-primary" />
            ) : (
              <Briefcase className="size-3.5 shrink-0 text-muted-foreground" />
            )}
            <bdi>{t}</bdi>
            {more && <span className="text-muted-foreground">{more}</span>}
          </span>
        ),
      };
    },
  },
  {
    id: "type",
    label: "النوع",
    on: false,
    get: (g) => plain([...new Set(g.members.map((m) => typeLabel(typeOf(m))))].join("، ")),
  },
  {
    id: "dest",
    label: "الوجهة",
    on: false,
    width: "max-w-[12rem]",
    get: (g) => plain(g.lead.subtitle ?? "—", g.lead.subtitle ?? ""),
  },
  {
    id: "rooms",
    label: "الغرف",
    on: true,
    width: "max-w-[14rem]",
    get: (g) => {
      const hotels = g.members.filter((m) => typeOf(m) === "hotel");
      const t = hotels.length
        ? hotels.map(rooms).filter(Boolean).join(" | ")
        : `${g.lead.rooms_count} فرد`;
      return plain(
        t || "—",
        hotels.reduce((a, m) => a + (m.rooms_count || 0), 0),
      );
    },
  },
  {
    id: "people",
    label: "الأفراد",
    on: true,
    num: true,
    get: (_g, x) => {
      const n = (x?.adults ?? 0) + (x?.children ?? 0);
      return plain(x ? (x.children ? `${x.adults} + ${x.children}` : String(x.adults)) : "—", n);
    },
  },
  { id: "in", label: "الدخول", on: true, get: (g) => plain(dateAr(g.start), g.start) },
  {
    id: "out",
    label: "الخروج",
    on: true,
    get: (g) => plain(g.end ? dateAr(g.end) : "—", g.end ?? ""),
  },
  {
    id: "nights",
    label: "الليالي",
    on: true,
    num: true,
    get: (g) => {
      const n = g.members
        .filter((m) => typeOf(m) === "hotel")
        .reduce((a, m) => a + (m.nights ?? 0), 0);
      return plain(n ? String(n) : "—", n);
    },
  },
  {
    id: "due",
    label: "الإجمالي",
    on: true,
    num: true,
    get: (g) => plain(`${num(moneyOf(g, "due"))} ${cur(g)}`, moneyOf(g, "due")),
  },
  {
    id: "paid",
    label: "المدفوع",
    on: true,
    num: true,
    get: (g) => ({ ...plain(num(moneyOf(g, "paid")), moneyOf(g, "paid")), cls: "text-good" }),
  },
  {
    id: "left",
    label: "المتبقي",
    on: true,
    num: true,
    get: (g) => {
      const o = moneyOf(g, "outstanding");
      return {
        ...plain(o > 0 ? num(o) : o < 0 ? `زيادة ${num(-o)}` : "—", o),
        cls: o > 0 ? "font-semibold text-bad" : o < 0 ? "text-warn" : "text-muted-foreground",
      };
    },
  },
  {
    id: "pay",
    label: "حالة الدفع",
    on: true,
    get: (g) => {
      const pay = groupPay(g);
      return {
        text: PAY_LABEL[pay],
        sort: PAY_LABEL[pay],
        node: (
          <span
            className={cn(
              "rounded-full px-2 py-0.5 text-[11px] font-semibold",
              pay === "paid"
                ? "bg-good/15 text-good"
                : pay === "unpaid"
                  ? "bg-bad/10 text-bad"
                  : pay === "over"
                    ? "bg-warn/15 text-warn"
                    : "bg-muted",
            )}
          >
            {PAY_LABEL[pay]}
          </span>
        ),
      };
    },
  },
  {
    id: "alerts",
    label: "تنبيهات",
    on: true,
    get: (g) => {
      const a = groupAlerts(g);
      return {
        text: a.map((k) => ALERT_LABEL[k]).join("، ") || "—",
        sort: a.length,
        node: a.length ? (
          <span className="inline-flex items-center gap-1 text-warn">
            {a.some((k) => k === "rejected") ? (
              <XCircle className="size-3.5" />
            ) : a.some((k) => k === "pending") ? (
              <Clock className="size-3.5" />
            ) : (
              <AlertTriangle className="size-3.5" />
            )}
            {a.map((k) => ALERT_LABEL[k]).join("، ")}
          </span>
        ) : (
          <span className="text-muted-foreground">—</span>
        ),
      };
    },
  },
  {
    id: "due_date",
    label: "موعد سداد العميل",
    on: false,
    get: (_g, x) =>
      plain(x?.customer_due_date ? dateAr(x.customer_due_date) : "—", x?.customer_due_date ?? ""),
  },
  {
    id: "conf",
    label: "رقم التأكيد",
    on: false,
    get: (g) => {
      const c = g.members
        .map((m) => m.confirmation_no)
        .filter(Boolean)
        .join("، ");
      return { text: c || "—", sort: c, node: <span dir="ltr">{c || "—"}</span> };
    },
  },
  {
    id: "owner",
    label: "الموظف",
    on: true,
    get: (g, x) => plain(x?.owner_name ?? g.lead.created_by_name ?? "—"),
  },
  {
    id: "created",
    label: "تاريخ الإنشاء",
    on: false,
    get: (g) => plain(dateAr(g.lead.created_at.slice(0, 10)), g.lead.created_at),
  },
  {
    id: "note",
    label: "ملاحظة",
    on: false,
    width: "max-w-[16rem]",
    get: (_g, x) => plain(x?.notes || "—", x?.notes ?? ""),
  },
];

const SHOWN_KEY = "bookings-grid-cols-v1";
function loadShown(): Record<string, boolean> {
  try {
    const raw = localStorage.getItem(SHOWN_KEY);
    return raw ? (JSON.parse(raw) as Record<string, boolean>) : {};
  } catch {
    return {};
  }
}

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
  const [sort, setSort] = useState<{ id: string; dir: 1 | -1 } | null>(null);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);
  const [q, setQ] = useState("");
  const [pick, setPick] = useState(false);
  const [shown, setShown] = useState<Record<string, boolean>>(loadShown);
  useEffect(() => {
    setSort(null);
    setPage(1);
  }, [priority]);
  const ids = useMemo(() => rows.flatMap((g) => g.members.map((m) => m.reservation_id)), [rows]);
  const extra = useQuery(sheetExtraQuery(ids)).data;
  const cols = GRID.filter((c) => shown[c.id] ?? c.on);
  const cells = useMemo(
    () =>
      rows.map((g) => {
        const x = extra?.get(g.lead.reservation_id);
        return {
          g,
          c: Object.fromEntries(GRID.map((col) => [col.id, col.get(g, x, showStage)])) as Record<
            string,
            Cell
          >,
        };
      }),
    [rows, extra, showStage],
  );
  const needle = q.trim().toLowerCase();
  const found = needle
    ? cells.filter(({ c }) => Object.values(c).some((v) => v.text.toLowerCase().includes(needle)))
    : cells;
  const sorted = useMemo(() => {
    if (!sort) return found;
    return [...found].sort((a, b) => {
      const x = a.c[sort.id]?.sort ?? "";
      const y = b.c[sort.id]?.sort ?? "";
      const c =
        typeof x === "number" && typeof y === "number"
          ? x - y
          : String(x).localeCompare(String(y), "ar");
      return c * sort.dir || a.g.lead.ref.localeCompare(b.g.lead.ref);
    });
  }, [found, sort]);
  const totalPages = Math.max(1, Math.ceil(sorted.length / pageSize));
  const currentPage = Math.min(page, totalPages);
  const visible = sorted.slice((currentPage - 1) * pageSize, currentPage * pageSize);
  const totals = sheetTotals(sorted.map((x) => x.g));
  const toggle = (id: string, on: boolean) => {
    const next = { ...shown, [id]: on };
    setShown(next);
    try {
      localStorage.setItem(SHOWN_KEY, JSON.stringify(next));
    } catch {
      /* private mode: the choice just lasts for this visit */
    }
  };
  return (
    <section
      aria-label="جدول الحجوزات"
      className="overflow-hidden rounded-2xl border border-border/70 bg-card shadow-sm"
    >
      <div className="flex flex-wrap items-center gap-2 border-b border-border/60 bg-muted/15 px-3 py-2">
        <Input
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setPage(1);
          }}
          placeholder="ابحث في الشيت: أي اسم أو رقم أو تاريخ…"
          aria-label="بحث في الشيت"
          className="h-9 max-w-xs"
        />
        <span className="rounded-full border border-primary/20 bg-primary/10 px-3 py-1 text-xs font-semibold text-primary tabular-nums">
          {sorted.length} حجز
        </span>
        <p className="hidden text-xs text-muted-foreground lg:block">
          اضغط على صف لفتح الحجز · اضغط على عنوان عمود للترتيب
        </p>
        <div className="relative ms-auto">
          <Button
            type="button"
            size="sm"
            variant={pick ? "secondary" : "outline"}
            aria-expanded={pick}
            onClick={() => setPick((v) => !v)}
          >
            <Columns3 className="size-4" /> الأعمدة
          </Button>
          {pick && (
            <div className="absolute end-0 top-full z-30 mt-1 grid w-64 gap-1 rounded-xl border bg-popover p-2 shadow-lg">
              {GRID.map((c) => (
                <label
                  key={c.id}
                  className="flex cursor-pointer items-center gap-2 rounded px-2 py-1 text-sm hover:bg-muted"
                >
                  <input
                    type="checkbox"
                    checked={shown[c.id] ?? c.on}
                    onChange={(e) => toggle(c.id, e.target.checked)}
                  />
                  {c.label}
                </label>
              ))}
            </div>
          )}
        </div>
      </div>
      <div className="max-h-[calc(100vh-17rem)] min-h-64 w-full overflow-auto">
        <table className="w-full border-collapse text-[13px]">
          <thead className="sticky top-0 z-10 bg-muted text-xs text-muted-foreground shadow-[0_1px_0_var(--border)]">
            <tr>
              <th scope="col" className="w-8 px-1.5 py-2 text-center font-normal">
                #
              </th>
              {cols.map((c) => {
                const on = sort?.id === c.id;
                const Icon = !on ? ArrowUpDown : sort!.dir === 1 ? ArrowUp : ArrowDown;
                return (
                  <th
                    key={c.id}
                    scope="col"
                    aria-sort={on ? (sort!.dir === 1 ? "ascending" : "descending") : undefined}
                    className={cn(
                      "whitespace-nowrap px-2 py-2 font-semibold",
                      c.num ? "text-end" : "text-start",
                    )}
                  >
                    <button
                      type="button"
                      className={cn(
                        "inline-flex items-center gap-1 hover:text-primary",
                        on && "text-primary",
                      )}
                      onClick={() => {
                        setSort(
                          on ? { id: c.id, dir: sort!.dir === 1 ? -1 : 1 } : { id: c.id, dir: 1 },
                        );
                        setPage(1);
                      }}
                    >
                      {c.label}
                      <Icon className={cn("size-3", !on && "opacity-40")} />
                    </button>
                  </th>
                );
              })}
              {onConfirm && <th scope="col" className="px-2 py-2" />}
            </tr>
          </thead>
          <tbody>
            {visible.map(({ g, c }, i) => {
              const tab = tabOf(g.section);
              const isOpen = g.members.some((m) => m.reservation_id === selected);
              const waiting = onConfirm
                ? g.members.filter((m) => m.stage === "hotel_confirmation")
                : [];
              return (
                <tr
                  key={g.key}
                  tabIndex={0}
                  onClick={() => onOpen(g.lead.reservation_id)}
                  onKeyDown={(e) => {
                    if (e.target !== e.currentTarget) return;
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      onOpen(g.lead.reservation_id);
                    }
                  }}
                  aria-selected={isOpen || undefined}
                  className={cn(
                    "h-9 cursor-pointer border-b border-border/40 transition-colors even:bg-muted/10 hover:bg-primary/[0.07] focus-visible:bg-primary/10 focus-visible:outline-2 focus-visible:outline-primary",
                    STAGE_BAR[tab],
                    isOpen && "!bg-primary/10",
                  )}
                >
                  <td className="px-1.5 text-center text-xs tabular-nums text-muted-foreground">
                    {(currentPage - 1) * pageSize + i + 1}
                  </td>
                  {cols.map((col) => {
                    const cell = c[col.id]!;
                    return (
                      <td
                        key={col.id}
                        title={cell.text}
                        className={cn(
                          "whitespace-nowrap px-2 py-1",
                          col.num && "text-end tabular-nums",
                          col.width && cn("truncate", col.width),
                          cell.cls,
                        )}
                      >
                        {cell.node ?? cell.text}
                      </td>
                    );
                  })}
                  {onConfirm && (
                    <td className="px-2">
                      {waiting.map((m) => (
                        <button
                          key={m.reservation_id}
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onConfirm(m);
                          }}
                          className="inline-flex items-center gap-1 rounded-md border border-good/40 bg-good/10 px-2 py-1 text-xs font-semibold text-good hover:bg-good/20"
                        >
                          <CheckCircle2 className="size-3.5" />
                          {g.members.length > 1 ? `تأكيد ${m.title}` : "تم التأكيد"}
                        </button>
                      ))}
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border/60 bg-muted/10 px-3 py-2">
        <p className="text-xs text-muted-foreground">
          {Object.entries(totals).map(([k, t]) => (
            <span key={k} className="me-4 tabular-nums">
              {k}: إجمالي <b className="text-foreground">{num(t.due)}</b> · مدفوع{" "}
              <b className="text-good">{num(t.paid)}</b> · متبقي{" "}
              <b className="text-bad">{num(t.outstanding)}</b>
            </span>
          ))}
        </p>
        <div className="flex items-center gap-2">
          <span className="text-xs text-muted-foreground">
            {sorted.length ? (currentPage - 1) * pageSize + 1 : 0}–
            {Math.min(currentPage * pageSize, sorted.length)} من {sorted.length}
          </span>
          <select
            aria-label="حجز في الصفحة"
            className="h-8 rounded-lg border border-input bg-background px-2 text-xs"
            value={pageSize}
            onChange={(e) => {
              setPageSize(Number(e.target.value));
              setPage(1);
            }}
          >
            {[25, 50, 100, 200].map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
          <Button
            type="button"
            size="sm"
            variant="outline"
            aria-label="الصفحة السابقة"
            disabled={currentPage <= 1}
            onClick={() => setPage(currentPage - 1)}
          >
            <ChevronRight className="size-4" />
          </Button>
          <span className="min-w-12 text-center text-xs tabular-nums">
            {currentPage} / {totalPages}
          </span>
          <Button
            type="button"
            size="sm"
            variant="outline"
            aria-label="الصفحة التالية"
            disabled={currentPage >= totalPages}
            onClick={() => setPage(currentPage + 1)}
          >
            <ChevronLeft className="size-4" />
          </Button>
        </div>
      </div>
    </section>
  );
}
