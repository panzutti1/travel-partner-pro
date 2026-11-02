// «شيت الحجوزات»: every booking of a stage as one row of a sheet — sortable columns, filters for
// everything on the row, totals per currency and an Excel (CSV) download. A row opens the booking.
import { useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Briefcase,
  Clock,
  Download,
  FilterX,
  Hotel as HotelIcon,
  XCircle,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/app/ui";
import { dateAr, dateTimeAr } from "@/features/operations/model";
import type { BoardRow } from "./api";
import {
  ALERT_LABEL,
  PAY_LABEL,
  activeFilters,
  alertsOf,
  emptyFilters,
  payState,
  sheetCsv,
  sheetTotals,
  sortRows,
  typeLabel,
  typeOf,
  type AlertFilter,
  type PayFilter,
  type SheetFilters,
  type Sort,
  type SortKey,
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
  return (
    <div className="rounded-xl border bg-card p-3">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-8">
        <Filter label="النوع">
          <NativeSelect value={f.type} onChange={(e) => set({ type: e.target.value })}>
            <option value="">الكل</option>
            {types.map((t) => (
              <option key={t} value={t}>
                {typeLabel(t)}
              </option>
            ))}
          </NativeSelect>
        </Filter>
        <Filter label="التاريخ بتاع">
          <NativeSelect
            value={f.dateField}
            onChange={(e) => set({ dateField: e.target.value as SheetFilters["dateField"] })}
          >
            <option value="start">الوصول / الخدمة</option>
            <option value="created">إنشاء الحجز</option>
          </NativeSelect>
        </Filter>
        <Filter label="من يوم">
          <Input
            type="date"
            dir="ltr"
            className="h-9"
            value={f.from}
            onChange={(e) => set({ from: e.target.value })}
          />
        </Filter>
        <Filter label="لحد يوم">
          <Input
            type="date"
            dir="ltr"
            className="h-9"
            value={f.to}
            onChange={(e) => set({ to: e.target.value })}
          />
        </Filter>
        <Filter label="الدفع">
          <NativeSelect value={f.pay} onChange={(e) => set({ pay: e.target.value as PayFilter })}>
            <option value="">الكل</option>
            {Object.entries(PAY_LABEL).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </NativeSelect>
        </Filter>
        <Filter label="العميل">
          <NativeSelect
            value={f.mode}
            onChange={(e) => set({ mode: e.target.value as SheetFilters["mode"] })}
          >
            <option value="">كاش وكريديت</option>
            <option value="cash">كاش</option>
            <option value="credit">كريديت</option>
          </NativeSelect>
        </Filter>
        <Filter label="الموظف">
          <NativeSelect value={f.staff} onChange={(e) => set({ staff: e.target.value })}>
            <option value="">الكل</option>
            {staff.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </NativeSelect>
        </Filter>
        <Filter label="تنبيهات">
          <NativeSelect
            value={f.alert}
            onChange={(e) => set({ alert: e.target.value as AlertFilter })}
          >
            <option value="">الكل</option>
            {Object.entries(ALERT_LABEL).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </NativeSelect>
        </Filter>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-2 text-sm">
        {currencies.length > 1 && (
          <NativeSelect
            aria-label="العملة"
            className="w-auto"
            value={f.currency}
            onChange={(e) => set({ currency: e.target.value })}
          >
            <option value="">كل العملات</option>
            {currencies.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </NativeSelect>
        )}
        <span className="text-muted-foreground">
          <b className="tabular-nums text-foreground">{shown}</b> حجز
        </span>
        {n > 0 && (
          <Button type="button" size="sm" variant="ghost" onClick={() => onF(emptyFilters())}>
            <FilterX className="size-4" /> امسح الفلاتر ({n})
          </Button>
        )}
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="ms-auto"
          onClick={onDownload}
          disabled={shown === 0}
        >
          <Download className="size-4" /> تنزيل Excel
        </Button>
      </div>
    </div>
  );
}

export function downloadCsv(rows: readonly BoardRow[], name: string) {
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
  { key: "type", label: "النوع" },
  { key: null, label: "الفندق / الخدمة" },
  { key: "start", label: "التاريخ" },
  { key: null, label: "غرف / أفراد" },
  { key: "due", label: "الإجمالي", num: true },
  { key: "paid", label: "المدفوع", num: true },
  { key: "outstanding", label: "المتبقي", num: true },
  { key: null, label: "الحالة" },
  { key: "created", label: "أنشأه" },
];

export function BookingSheet({
  rows,
  onOpen,
}: {
  rows: readonly BoardRow[];
  onOpen: (id: string) => void;
}) {
  const [sort, setSort] = useState<Sort>({ key: "start", dir: 1 });
  const sorted = useMemo(() => sortRows(rows, sort), [rows, sort]);
  const totals = sheetTotals(rows);
  const head = (c: (typeof COLS)[number]) => {
    if (!c.key) return c.label;
    const on = sort.key === c.key;
    const Icon = !on ? ArrowUpDown : sort.dir === 1 ? ArrowUp : ArrowDown;
    return (
      <button
        type="button"
        className={cn(
          "inline-flex items-center gap-1 hover:text-foreground",
          on && "text-foreground",
        )}
        onClick={() =>
          setSort(on ? { key: c.key!, dir: sort.dir === 1 ? -1 : 1 } : { key: c.key!, dir: 1 })
        }
      >
        {c.label}
        <Icon className={cn("size-3", !on && "opacity-40")} />
      </button>
    );
  };
  return (
    <div className="overflow-x-auto rounded-xl border bg-card">
      <table className="w-full min-w-[1240px] border-collapse text-sm">
        <thead className="sticky top-0 z-10 bg-muted text-xs text-muted-foreground">
          <tr>
            <th className="w-10 border-b border-e px-2 py-2 text-center font-normal">#</th>
            {COLS.map((c) => (
              <th
                key={c.label}
                scope="col"
                aria-sort={
                  c.key && sort.key === c.key
                    ? sort.dir === 1
                      ? "ascending"
                      : "descending"
                    : undefined
                }
                className={cn(
                  "whitespace-nowrap border-b border-e px-3 py-2 text-start font-medium last:border-e-0",
                  c.num && "text-end",
                )}
              >
                {head(c)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {sorted.map((r, i) => {
            const t = typeOf(r);
            const pay = payState(r);
            const alerts = alertsOf(r);
            return (
              <tr
                key={r.reservation_id}
                tabIndex={0}
                onClick={() => onOpen(r.reservation_id)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    onOpen(r.reservation_id);
                  }
                }}
                className="cursor-pointer border-b even:bg-muted/25 hover:bg-primary/5 focus-visible:bg-primary/10 focus-visible:outline-none"
              >
                <td className="border-e px-2 py-2 text-center text-xs tabular-nums text-muted-foreground">
                  {i + 1}
                </td>
                <td className="whitespace-nowrap border-e px-3 py-2 font-semibold text-primary">
                  <span dir="ltr">{r.ref}</span>
                </td>
                <td className="max-w-48 border-e px-3 py-2">
                  <p className="truncate font-medium">
                    <bdi>{r.customer_name}</bdi>
                    {r.customer_mode === "credit" && (
                      <span className="ms-1 rounded bg-primary/10 px-1 text-[11px] text-primary">
                        كريديت
                      </span>
                    )}
                  </p>
                  {r.customer_phone && (
                    <p dir="ltr" className="text-end text-xs tabular-nums text-muted-foreground">
                      {r.customer_phone}
                    </p>
                  )}
                </td>
                <td className="whitespace-nowrap border-e px-3 py-2">
                  <span className="inline-flex items-center gap-1.5">
                    {t === "hotel" ? (
                      <HotelIcon className="size-3.5 text-muted-foreground" />
                    ) : (
                      <Briefcase className="size-3.5 text-muted-foreground" />
                    )}
                    {typeLabel(t)}
                  </span>
                </td>
                <td className="max-w-56 border-e px-3 py-2">
                  <p className="truncate">
                    <bdi>{r.title}</bdi>
                  </p>
                  {r.subtitle && (
                    <p className="truncate text-xs text-muted-foreground">
                      <bdi>{r.subtitle}</bdi>
                    </p>
                  )}
                </td>
                <td className="whitespace-nowrap border-e px-3 py-2 tabular-nums">
                  {dateAr(r.start_date)}
                  {r.kind === "hotel" && (
                    <span className="block text-xs text-muted-foreground">
                      ← {dateAr(r.end_date)} · {r.nights} ليالي
                    </span>
                  )}
                </td>
                <td className="whitespace-nowrap border-e px-3 py-2 text-xs">
                  {r.kind === "hotel"
                    ? ((r.rooms ?? []) as unknown as { name: string; qty: number }[])
                        .map((x) => `${x.qty} × ${x.name}`)
                        .join(" · ") || "—"
                    : `${r.rooms_count} فرد`}
                </td>
                <td className="whitespace-nowrap border-e px-3 py-2 text-end tabular-nums">
                  {num(r.due)} <span className="text-xs text-muted-foreground">{r.currency}</span>
                </td>
                <td className="whitespace-nowrap border-e px-3 py-2 text-end tabular-nums text-good">
                  {num(r.paid)}
                </td>
                <td
                  className={cn(
                    "whitespace-nowrap border-e px-3 py-2 text-end font-semibold tabular-nums",
                    r.outstanding > 0 ? "text-bad" : r.outstanding < 0 ? "text-warn" : "",
                  )}
                >
                  {r.outstanding < 0 ? `+${num(-r.outstanding)}` : num(r.outstanding)}
                </td>
                <td className="min-w-40 border-e px-3 py-2">
                  <div className="flex flex-wrap gap-1 text-[11px] whitespace-nowrap">
                    <span
                      className={cn(
                        "rounded px-1.5 py-0.5",
                        pay === "paid"
                          ? "bg-good/15 text-good"
                          : pay === "unpaid"
                            ? "bg-bad/10 text-bad"
                            : pay === "over"
                              ? "bg-warn/15"
                              : "bg-muted",
                      )}
                    >
                      {PAY_LABEL[pay]}
                    </span>
                    {alerts.map((a) => (
                      <span
                        key={a}
                        className={cn(
                          "inline-flex items-center gap-0.5 rounded px-1.5 py-0.5",
                          a === "rejected" || a === "credit"
                            ? "bg-bad/10 text-bad"
                            : "bg-warn/15 text-[oklch(0.45_0.12_65)]",
                        )}
                      >
                        {a === "pending" ? (
                          <Clock className="size-3" />
                        ) : a === "rejected" ? (
                          <XCircle className="size-3" />
                        ) : (
                          <AlertTriangle className="size-3" />
                        )}
                        {ALERT_LABEL[a]}
                      </span>
                    ))}
                    {r.confirmation_no && (
                      <span dir="ltr" className="rounded bg-muted px-1.5 py-0.5">
                        #{r.confirmation_no}
                      </span>
                    )}
                  </div>
                </td>
                <td className="whitespace-nowrap px-3 py-2 text-xs">
                  {r.created_by_name ?? "—"}
                  <span className="block text-muted-foreground">{dateTimeAr(r.created_at)}</span>
                </td>
              </tr>
            );
          })}
        </tbody>
        <tfoot className="bg-muted/60 text-sm font-semibold">
          {Object.entries(totals).map(([c, t]) => (
            <tr key={c} className="border-t">
              <td className="border-e px-2 py-2" />
              <td colSpan={6} className="border-e px-3 py-2">
                الإجمالي ({t.n} حجز · {c})
              </td>
              <td className="whitespace-nowrap border-e px-3 py-2 text-end tabular-nums">
                {num(t.due)}
              </td>
              <td className="border-e px-3 py-2 text-end tabular-nums text-good">{num(t.paid)}</td>
              <td className="border-e px-3 py-2 text-end tabular-nums text-bad">
                {num(t.outstanding)}
              </td>
              <td colSpan={2} />
            </tr>
          ))}
        </tfoot>
      </table>
    </div>
  );
}
