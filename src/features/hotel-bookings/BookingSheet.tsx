// «شيت الحجوزات»: every booking of a stage as one row of a sheet — sortable columns, filters for
// everything on the row, totals per currency and an Excel (CSV) download. A row opens the booking.
import { CustomerLink } from "@/features/customers/CustomerLink";
import { bookingNo } from "@/features/bookings/number";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useStackLabels } from "@/lib/stack-table";
import { useQuery } from "@tanstack/react-query";
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Briefcase,
  CheckCircle2,
  Columns3,
  ChevronLeft,
  Clock,
  Download,
  FilterX,
  CalendarDays,
  Hotel as HotelIcon,
  Send,
  XCircle,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { useAuth } from "@/lib/auth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/app/ui";
import { dateAr } from "@/features/operations/model";
import { todayCairo } from "@/features/finance/model";
import { sheetExtraQuery, type BoardRow, type SheetExtra } from "./api";
import { depositStatusQuery, type DepositStatus } from "@/features/transfer-requests/api";
import { QuickDepositDialog, depositButton } from "@/features/transfer-requests/QuickDeposit";
import { PROCESS, tabOf } from "./model";
import {
  ALERT_LABEL,
  PAY_LABEL,
  activeFilters,
  emptyFilters,
  groupAlerts,
  groupPay,
  leftWithExtra,
  sheetCsv,
  sheetTotals,
  staleUnconfirmed,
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
  // filtering by employee = seeing a colleague's work: the general manager only (owner 2026-11-30)
  const byStaff = useAuth().allows("kpis.view_all");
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
          {byStaff ? (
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
          ) : null}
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
  /** share of the row it takes (the table always fits the screen — no sideways scrolling) */
  w: number;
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
/** «٢٩ أكتوبر» — the year is in the tooltip, the column stays narrow */
const shortDay = (iso: string): string => {
  const d = new Date(`${iso.slice(0, 10)}T12:00:00`);
  return Number.isNaN(d.getTime())
    ? iso
    : d.toLocaleDateString("ar-EG", { day: "numeric", month: "short" });
};
const dayCell = (iso: string | null | undefined): Cell =>
  iso ? { text: dateAr(iso), sort: iso, node: <bdi>{shortDay(iso)}</bdi> } : plain("—", "");

/** The columns of the sheet: one line per booking, every fact in its own column (the picker shows/hides them). */
const GRID: Col[] = [
  {
    id: "ref",
    w: 11,
    label: "رقم الحجز",
    on: true,
    get: (g) => ({
      text: bookingNo(g.lead.ref),
      sort: bookingNo(g.lead.ref),
      node: (
        <span dir="ltr" className="font-bold text-primary">
          {bookingNo(g.lead.ref)}
          {g.members.length > 1 && (
            <span className="ms-1 font-normal text-muted-foreground">
              ({g.members.length} خدمات)
            </span>
          )}
        </span>
      ),
    }),
  },
  {
    id: "stage",
    w: 12,
    label: "المرحلة",
    on: true,
    get: (g, _x, showStage) => {
      const tab = tabOf(g.section);
      const label = tab === "cancelled" ? "ملغي" : PROCESS[tab].label;
      const stale = staleUnconfirmed(g.members, todayCairo());
      const base =
        showStage || tab === "cancelled" ? (
          <span
            className={cn(
              "inline-block rounded-full px-2 py-0.5 text-[11px] font-medium leading-tight",
              STAGE_TONE[tab] ?? "bg-muted",
            )}
          >
            {label}
          </span>
        ) : (
          <span className="text-muted-foreground">{label}</span>
        );
      return {
        text: stale ? `${label} — ميعاده فات ولسه مستني تأكيد` : label,
        sort: label,
        node: stale ? (
          <span className="flex flex-col items-start gap-0.5">
            {base}
            <span className="rounded bg-bad/10 px-1.5 text-[11px] font-medium text-bad">
              ميعاده فات ولسه مستني تأكيد{stale > 1 ? ` (${stale} خدمات)` : ""}
            </span>
          </span>
        ) : (
          base
        ),
      };
    },
  },
  {
    id: "customer",
    w: 15,
    label: "حجز تابع لـ",
    on: true,

    get: (g) => ({
      text: g.lead.customer_name,
      sort: g.lead.customer_name,
      node: (
        <>
          <bdi className="font-semibold">
            <CustomerLink id={g.lead.customer_id} name={g.lead.customer_name} />
          </bdi>
          {g.lead.customer_mode === "credit" && (
            <span className="ms-1 rounded bg-primary/10 px-1 text-[10px] text-primary">كريديت</span>
          )}
        </>
      ),
    }),
  },
  {
    id: "guest",
    w: 14,
    label: "اسم العميل",
    on: true,

    get: (_g, x) => plain(x?.lead_guest ?? "—", x?.lead_guest ?? ""),
  },
  {
    id: "phone",
    w: 9,
    label: "التليفون",
    on: false,
    get: (g) => ({
      text: g.lead.customer_phone ?? "",
      sort: g.lead.customer_phone ?? "",
      node: <span dir="ltr">{g.lead.customer_phone ?? "—"}</span>,
    }),
  },
  {
    id: "service",
    w: 17,
    label: "الفندق / الخدمة",
    on: true,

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
    w: 8,
    label: "النوع",
    on: false,
    get: (g) => plain([...new Set(g.members.map((m) => typeLabel(typeOf(m))))].join("، ")),
  },
  {
    id: "dest",
    w: 10,
    label: "الوجهة",
    on: false,

    get: (g) => plain(g.lead.subtitle ?? "—", g.lead.subtitle ?? ""),
  },
  {
    id: "rooms",
    w: 13,
    label: "الغرف",
    on: true,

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
    w: 5,
    label: "الأفراد",
    on: false,
    num: true,
    get: (_g, x) => {
      const n = (x?.adults ?? 0) + (x?.children ?? 0);
      return plain(x ? (x.children ? `${x.adults} + ${x.children}` : String(x.adults)) : "—", n);
    },
  },
  { id: "in", w: 11, label: "الدخول", on: true, get: (g) => dayCell(g.start) },
  {
    id: "out",
    w: 11,
    label: "الخروج",
    on: true,
    get: (g) => dayCell(g.end),
  },
  {
    id: "nights",
    w: 5,
    label: "الليالي",
    on: false,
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
    w: 11,
    label: "الإجمالي",
    on: true,
    num: true,
    get: (g) => plain(`${num(moneyOf(g, "due"))} ${cur(g)}`, moneyOf(g, "due")),
  },
  {
    id: "paid",
    w: 9,
    label: "المدفوع",
    on: false,
    num: true,
    get: (g) => ({ ...plain(num(moneyOf(g, "paid")), moneyOf(g, "paid")), cls: "text-good" }),
  },
  {
    id: "left",
    w: 10,
    label: "المتبقي",
    on: true,
    num: true,
    get: (g) => {
      // with the planned extra still expected (owner 2026-12-16)
      const o = g.money.reduce((a, m) => a + leftWithExtra(m), 0);
      return {
        ...plain(o > 0 ? num(o) : o < 0 ? `زيادة ${num(-o)}` : "—", o),
        cls: o > 0 ? "font-semibold text-bad" : o < 0 ? "text-warn" : "text-muted-foreground",
      };
    },
  },
  {
    id: "pay",
    w: 9,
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
    w: 10,
    label: "تنبيهات",
    on: false,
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
    w: 9,
    label: "موعد سداد العميل",
    on: false,
    get: (_g, x) =>
      plain(x?.customer_due_date ? dateAr(x.customer_due_date) : "—", x?.customer_due_date ?? ""),
  },
  {
    id: "conf",
    w: 8,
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
    w: 10,
    label: "الموظف",
    on: true,
    get: (g, x) => plain(x?.owner_name ?? g.lead.created_by_name ?? "—"),
  },
  {
    id: "created",
    w: 9,
    label: "تاريخ الإنشاء",
    on: false,
    get: (g) => plain(dateAr(g.lead.created_at.slice(0, 10)), g.lead.created_at),
  },
  {
    id: "note",
    w: 14,
    label: "ملاحظة",
    on: false,

    get: (_g, x) => plain(x?.notes || "—", x?.notes ?? ""),
  },
];

/** long free-text columns wrap onto a second line instead of being cut */
const WRAP = new Set(["service", "customer", "guest", "rooms", "stage"]);
const SHOWN_KEY = "bookings-grid-cols-v2";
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
  controls,
  panel,
}: {
  rows: readonly SheetRow[];
  priority?: BookingPriority;
  onOpen: (id: string) => void;
  showStage?: boolean;
  selected?: string | undefined;
  onConfirm?: ((m: BoardRow) => void) | undefined;
  /** extra buttons in the toolbar (quick views, filters, Excel) */
  controls?: ReactNode;
  /** a panel under the toolbar (the filters, when open) */
  panel?: ReactNode;
}) {
  const [sort, setSort] = useState<{ id: string; dir: 1 | -1 } | null>(null);
  const [q, setQ] = useState("");
  const [pick, setPick] = useState(false);
  const [page, setPage] = useState(0);
  const [size, setSize] = useState(25);
  useEffect(() => setPage(0), [q, sort, rows, size]);
  const [shown, setShown] = useState<Record<string, boolean>>(loadShown);
  const ids = useMemo(() => rows.flatMap((g) => g.members.map((m) => m.reservation_id)), [rows]);
  const extra = useQuery(sheetExtraQuery(ids)).data;
  const cols = GRID.filter((c) => shown[c.id] ?? c.on);
  // «طلب تحويل» per booking line (owner 2026-12-05)
  const weight = cols.reduce((a, c) => a + c.w, 0) + (onConfirm ? 8 : 0) + 9;
  const [deposit, setDeposit] = useState<{ s: DepositStatus; title: string } | null>(null);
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
  const totals = sheetTotals(sorted.map((x) => x.g));
  const pages = Math.max(1, Math.ceil(sorted.length / size));
  const at = Math.min(page, pages - 1);
  const visible = sorted.slice(at * size, at * size + size);
  const deposits = useQuery(
    depositStatusQuery(visible.flatMap(({ g }) => g.members.map((m) => m.reservation_id))),
  ).data;
  const toggle = (id: string, on: boolean) => {
    const next = { ...shown, [id]: on };
    setShown(next);
    try {
      localStorage.setItem(SHOWN_KEY, JSON.stringify(next));
    } catch {
      /* private mode: the choice just lasts for this visit */
    }
  };
  const stackRef = useRef<HTMLDivElement>(null);
  useStackLabels(stackRef);
  return (
    <section
      aria-label="جدول الحجوزات"
      className="overflow-hidden rounded-2xl border border-border/70 bg-card shadow-sm"
    >
      <div className="flex flex-wrap items-center gap-2 border-b border-border/60 bg-muted/15 px-3 py-2">
        <Input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="ابحث: اسم، رقم حجز، تليفون، فندق، تاريخ…"
          aria-label="بحث في الحجوزات"
          className="h-9 w-full max-w-xs"
        />
        <span className="rounded-full border border-primary/20 bg-primary/10 px-3 py-1 text-xs font-semibold tabular-nums text-primary">
          {sorted.length} حجز
        </span>
        {controls}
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
      {panel}
      {/* phones: one card per booking (vx-stack) */}
      <div className="vx-stack w-full" ref={stackRef}>
        <table className="w-full table-fixed border-collapse text-[13px]">
          <colgroup>
            <col style={{ width: "2.25rem" }} />
            {cols.map((c) => (
              <col key={c.id} style={{ width: `${(c.w / weight) * 100}%` }} />
            ))}
            {onConfirm && <col style={{ width: `${(8 / weight) * 100}%` }} />}
            <col style={{ width: `${(9 / weight) * 100}%` }} />
          </colgroup>
          <thead className="sticky top-14 z-10 bg-muted text-xs text-muted-foreground shadow-[0_1px_0_var(--border)]">
            <tr>
              <th scope="col" className="px-1 py-2 text-center font-normal">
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
                    className={cn("px-1.5 py-2 font-semibold", c.num ? "text-end" : "text-start")}
                  >
                    <button
                      type="button"
                      title={c.label}
                      className={cn(
                        "inline-flex max-w-full items-center gap-1 hover:text-primary",
                        on && "text-primary",
                      )}
                      onClick={() =>
                        setSort(
                          on ? { id: c.id, dir: sort!.dir === 1 ? -1 : 1 } : { id: c.id, dir: 1 },
                        )
                      }
                    >
                      <span className="truncate">{c.label}</span>
                      <Icon className={cn("size-3 shrink-0", !on && "opacity-40")} />
                    </button>
                  </th>
                );
              })}
              {onConfirm && <th scope="col" className="px-1" />}
              <th scope="col" className="px-1.5 py-2 text-start font-semibold">
                تحويل للمورد
              </th>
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
                    "min-h-9 cursor-pointer border-b border-border/40 transition-colors even:bg-muted/10 hover:bg-primary/[0.07] focus-visible:bg-primary/10 focus-visible:outline-2 focus-visible:outline-primary",
                    STAGE_BAR[tab],
                    isOpen && "!bg-primary/10",
                  )}
                >
                  <td className="px-1 text-center text-xs tabular-nums text-muted-foreground">
                    {at * size + i + 1}
                  </td>
                  {cols.map((col) => {
                    const cell = c[col.id]!;
                    return (
                      <td
                        key={col.id}
                        title={cell.text}
                        className={cn(
                          "overflow-hidden px-1.5 py-1",
                          WRAP.has(col.id)
                            ? "whitespace-normal leading-tight"
                            : "text-ellipsis whitespace-nowrap",
                          col.num && "text-end tabular-nums",
                          cell.cls,
                        )}
                      >
                        {WRAP.has(col.id) ? (
                          <div className="line-clamp-2 break-words">{cell.node ?? cell.text}</div>
                        ) : (
                          (cell.node ?? cell.text)
                        )}
                      </td>
                    );
                  })}
                  {onConfirm && (
                    <td className="px-1">
                      {waiting.map((m) => (
                        <button
                          key={m.reservation_id}
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onConfirm(m);
                          }}
                          className="inline-flex items-center gap-1 rounded-md border border-good/40 bg-good/10 px-1.5 py-1 text-xs font-semibold text-good hover:bg-good/20"
                        >
                          <CheckCircle2 className="size-3.5" />
                          {g.members.length > 1 ? `تأكيد ${m.title}` : "تأكيد"}
                        </button>
                      ))}
                    </td>
                  )}
                  <td className="px-1 py-1">
                    <div className="flex flex-col items-start gap-1">
                      {g.members.map((m) => {
                        const st = deposits?.get(m.reservation_id);
                        const b = depositButton(st);
                        if (!st || !b.label) return null;
                        const label = g.members.length > 1 ? `${b.label} · ${m.title}` : b.label;
                        return b.can ? (
                          <button
                            key={m.reservation_id}
                            type="button"
                            title={`${label} — ${st.supplier ?? ""}`}
                            onClick={(e) => {
                              e.stopPropagation();
                              setDeposit({ s: st, title: m.title });
                            }}
                            className="inline-flex max-w-full items-center gap-1 truncate rounded-md border border-primary/40 bg-primary/10 px-1.5 py-1 text-xs font-semibold text-primary hover:bg-primary/20"
                          >
                            <Send className="size-3.5 shrink-0" />
                            <span className="truncate">{label}</span>
                          </button>
                        ) : (
                          <span
                            key={m.reservation_id}
                            title={label}
                            className={cn(
                              "max-w-full truncate rounded-md px-1.5 py-0.5 text-[11px]",
                              b.tone === "wait" &&
                                "bg-amber-500/12 font-semibold text-amber-700 dark:text-amber-300",
                              b.tone === "done" && "text-good",
                              b.tone === "off" && "text-muted-foreground",
                            )}
                          >
                            {label}
                          </span>
                        );
                      })}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {sorted.length === 0 && (
          <p className="py-12 text-center text-muted-foreground">مفيش حجوزات مطابقة.</p>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-border/60 bg-muted/10 px-3 py-2 text-xs text-muted-foreground">
        {Object.entries(totals).map(([k, t]) => (
          <span key={k} className="tabular-nums">
            {k}: إجمالي <b className="text-foreground">{num(t.due)}</b> · مدفوع{" "}
            <b className="text-good">{num(t.paid)}</b> · متبقي{" "}
            <b className="text-bad">{num(t.outstanding)}</b>
          </span>
        ))}
      </div>
      {deposit && (
        <QuickDepositDialog s={deposit.s} title={deposit.title} onClose={() => setDeposit(null)} />
      )}
      {sorted.length > 0 && (
        <nav
          aria-label="صفحات الجدول"
          className="flex flex-wrap items-center gap-2 border-t border-border/60 px-3 py-2 text-xs"
        >
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={at === 0}
            onClick={() => setPage(at - 1)}
          >
            السابق
          </Button>
          <span className="tabular-nums text-muted-foreground">
            صفحة <b className="text-foreground">{at + 1}</b> من {pages}
          </span>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={at >= pages - 1}
            onClick={() => setPage(at + 1)}
          >
            التالي
          </Button>
          <label className="ms-auto flex items-center gap-1.5 text-muted-foreground">
            عدد الصفوف
            <select
              value={size}
              onChange={(e) => setSize(Number(e.target.value))}
              className="h-8 rounded-md border bg-background px-2 text-foreground"
            >
              {[25, 50, 100].map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </label>
        </nav>
      )}
    </section>
  );
}
