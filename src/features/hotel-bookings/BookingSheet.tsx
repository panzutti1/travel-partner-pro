// «شيت الحجوزات»: every booking of a stage as one row of a sheet — sortable columns, filters for
// everything on the row, totals per currency and an Excel (CSV) download. A row opens the booking.
import { useMemo, useState } from "react";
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
      <div className="grid gap-2 lg:grid-cols-[3fr_4fr_3fr]">
        <fieldset className="min-w-0 rounded-lg border border-border/60 bg-muted/20 px-2.5 pb-2.5 pt-1">
          <legend className="px-1.5 text-[11px] font-semibold text-primary">الحجز</legend>
          <div className="grid gap-2 grid-cols-1 sm:grid-cols-3 lg:grid-cols-1 xl:grid-cols-3">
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
            <Filter label="الدفع">
              <NativeSelect
                value={f.pay}
                onChange={(e) => set({ pay: e.target.value as PayFilter })}
              >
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
          </div>
        </fieldset>
        <fieldset className="min-w-0 rounded-lg border border-border/60 bg-muted/20 px-2.5 pb-2.5 pt-1">
          <legend className="px-1.5 text-[11px] font-semibold text-primary">التاريخ</legend>
          <div className="grid gap-2 grid-cols-1 sm:grid-cols-3">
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
          </div>
        </fieldset>
        <fieldset className="min-w-0 rounded-lg border border-border/60 bg-muted/20 px-2.5 pb-2.5 pt-1">
          <legend className="px-1.5 text-[11px] font-semibold text-primary">المتابعة</legend>
          <div className="grid gap-2 grid-cols-1 sm:grid-cols-2">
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
        </fieldset>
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
  { key: "type", label: "الخدمات" },
  { key: "start", label: "التاريخ" },
  // one money column (total, paid, left) so the whole sheet fits without scrolling sideways
  { key: "outstanding", label: "الفلوس", num: true },
  { key: null, label: "الحالة" },
  { key: "created", label: "المسؤول" },
];

/** «2 × دبل · 3 ليالي» / «4 أفراد» */
function memberDetail(m: BoardRow): string {
  if (m.kind === "hotel") {
    const rooms = ((m.rooms ?? []) as unknown as { name: string; qty: number }[])
      .map((x) => `${x.qty} × ${x.name}`)
      .join(" · ");
    return [rooms, `${m.nights} ليالي`].filter(Boolean).join(" · ");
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
}: {
  rows: readonly SheetRow[];
  onOpen: (id: string) => void;
  /** a «المرحلة» column (the sheet mixes stages) */
  showStage?: boolean;
  /** the booking open in the side panel */
  selected?: string | undefined;
  /** «تم التأكيد» straight from the sheet, for a service waiting for its supplier */
  onConfirm?: ((m: BoardRow) => void) | undefined;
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
      <table className="w-full border-collapse text-sm">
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
                  "whitespace-nowrap border-b border-e px-2 py-2 text-start font-medium last:border-e-0",
                  c.num && "text-end",
                )}
              >
                {head(c)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {sorted.map((g, i) => {
            const r = g.lead;
            const pay = groupPay(g);
            const alerts = groupAlerts(g);
            const many = g.members.length > 1;
            const out = g.money.reduce((a, m) => a + m.outstanding, 0);
            const confs = g.members.map((m) => m.confirmation_no).filter(Boolean);
            const tab = tabOf(g.section);
            const isOpen = g.members.some((m) => m.reservation_id === selected);
            return (
              <tr
                key={g.key}
                tabIndex={0}
                onClick={() => onOpen(r.reservation_id)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    onOpen(r.reservation_id);
                  }
                }}
                aria-selected={isOpen || undefined}
                className={cn(
                  "cursor-pointer border-b align-top even:bg-muted/25 hover:bg-primary/5 focus-visible:bg-primary/10 focus-visible:outline-none",
                  STAGE_BAR[tab],
                  isOpen && "!bg-primary/10 shadow-[inset_-3px_0_0_var(--primary)]",
                )}
              >
                <td className="border-e px-2 py-2 text-center text-xs tabular-nums text-muted-foreground">
                  {i + 1}
                </td>
                <td className="whitespace-nowrap border-e px-2 py-2">
                  <span dir="ltr" className="font-semibold text-primary">
                    {r.ref}
                  </span>
                  {showStage && tab !== "cancelled" && (
                    <span
                      className={cn(
                        "mt-1 block w-fit rounded-full px-2 py-0.5 text-[11px] font-medium",
                        STAGE_TONE[tab],
                      )}
                    >
                      {PROCESS[tab].label}
                    </span>
                  )}
                  {many && (
                    <span className="block text-xs text-muted-foreground">
                      {g.members.length} خدمات
                    </span>
                  )}
                </td>
                <td className="max-w-40 border-e px-2 py-2">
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
                <td className="min-w-40 border-e px-1 py-1">
                  <ul className="space-y-0.5">
                    {g.members.map((m) => {
                      const t = typeOf(m);
                      const mTab = tabOf(m.section);
                      return (
                        <li key={m.reservation_id}>
                          <button
                            type="button"
                            title={`افتح ${m.ref}`}
                            onClick={(e) => {
                              e.stopPropagation();
                              onOpen(m.reservation_id);
                            }}
                            className={cn(
                              "flex w-full items-start gap-2 rounded px-1.5 py-1 text-start hover:bg-primary/10",
                              m.stage === "cancelled" && "opacity-50 line-through",
                            )}
                          >
                            {t === "hotel" ? (
                              <HotelIcon className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />
                            ) : (
                              <Briefcase className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />
                            )}
                            <span className="min-w-0 flex-1">
                              <span className="block truncate">
                                <span className="text-muted-foreground">{typeLabel(t)}: </span>
                                <bdi className="font-medium">{m.title}</bdi>
                              </span>
                              <span className="block truncate text-xs text-muted-foreground">
                                {memberDetail(m)}
                                {m.subtitle ? ` · ${m.subtitle}` : ""}
                              </span>
                            </span>
                            {many && mTab !== "cancelled" && (
                              <span
                                className={cn(
                                  "shrink-0 rounded px-1.5 py-0.5 text-[11px]",
                                  m.reservation_id === r.reservation_id
                                    ? "bg-primary/10 text-primary"
                                    : "bg-muted text-muted-foreground",
                                )}
                              >
                                {PROCESS[mTab].label}
                              </span>
                            )}
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </td>
                <td className="whitespace-nowrap border-e px-2 py-2 tabular-nums">
                  {dateAr(g.start)}
                  {g.end && g.end !== g.start && (
                    <span className="block text-xs text-muted-foreground">← {dateAr(g.end)}</span>
                  )}
                </td>
                <td className="whitespace-nowrap border-e px-2 py-2 text-end tabular-nums">
                  {g.money.map((m) => (
                    <span key={m.currency} className="block">
                      <span className="font-semibold">{num(m.due)}</span>
                      <span className="ms-1 text-[11px] text-muted-foreground">{m.currency}</span>
                      <span className="block text-[11px] text-good">مدفوع {num(m.paid)}</span>
                      {m.outstanding !== 0 && (
                        <span
                          className={cn(
                            "block text-[11px] font-semibold",
                            m.outstanding > 0 ? "text-bad" : "text-warn",
                          )}
                        >
                          {m.outstanding > 0
                            ? `باقي ${num(m.outstanding)}`
                            : `زيادة ${num(-m.outstanding)}`}
                        </span>
                      )}
                    </span>
                  ))}
                </td>
                <td className="w-32 border-e px-2 py-2">
                  <div className="flex flex-wrap gap-1 text-[11px]">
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
                    {confs.map((c) => (
                      <span key={c} dir="ltr" className="rounded bg-muted px-1.5 py-0.5">
                        #{c}
                      </span>
                    ))}
                  </div>
                  {onConfirm &&
                    g.members
                      .filter((m) => m.stage === "hotel_confirmation")
                      .map((m) => (
                        <button
                          key={m.reservation_id}
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onConfirm(m);
                          }}
                          className="mt-1.5 flex w-full items-center justify-center gap-1 rounded-md border border-good/40 bg-good/10 px-2 py-1 text-xs font-medium text-good hover:bg-good/20"
                        >
                          <CheckCircle2 className="size-3.5" />
                          {many ? `تم تأكيد ${m.title}` : "تم التأكيد من المورد"}
                        </button>
                      ))}
                </td>
                <td className="whitespace-nowrap px-2 py-2 text-xs">
                  {(r.created_by_name ?? "—").split(" ")[0]}
                  <span className="block text-[11px] text-muted-foreground">
                    {dateAr(r.created_at.slice(0, 10))}
                  </span>
                </td>
              </tr>
            );
          })}
        </tbody>
        <tfoot className="bg-muted/60 text-sm font-semibold">
          {Object.entries(totals).map(([c, t]) => (
            <tr key={c} className="border-t">
              <td className="border-e px-2 py-2" />
              <td colSpan={4} className="border-e px-2 py-2">
                الإجمالي ({t.n} حجز · {c})
              </td>
              <td className="whitespace-nowrap border-e px-2 py-2 text-end tabular-nums">
                {num(t.due)}
                <span className="block text-[11px] text-good">مدفوع {num(t.paid)}</span>
                <span className="block text-[11px] text-bad">باقي {num(t.outstanding)}</span>
              </td>
              <td colSpan={2} />
            </tr>
          ))}
        </tfoot>
      </table>
    </div>
  );
}
