// «التقويم» and «الأعمار» of the cheques page (owner 2026-11-30, phase 1 completed): when the money of the cheques
// still to cash is due — a month grid with each day's total, and the amounts by period (7 / 30 / 60 / 90 days).
// Since 2026-12-01 the same views for OUR cheques to suppliers (what will leave the bank, and when).
import { Fragment, useMemo, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { dateAr, formatMoney } from "@/features/operations/model";
import { todayCairo } from "@/features/finance/model";
import type { Cheque } from "./api";
import type { SupplierCheque } from "./supplier-api";
import { ChequeActions } from "./ChequeActions";
import { SupplierChequeActions } from "./SupplierCheques";
import {
  AGING,
  agingKey,
  agingOf,
  coming,
  customerDue,
  dueByDay,
  monthGrid,
  SCQ_STATUS_LABEL,
  shiftMonth,
  STATUS_LABEL,
  supplierDue,
  type DueItem,
} from "./model";

const DAYS = ["السبت", "الأحد", "الاتنين", "التلات", "الأربع", "الخميس", "الجمعة"];
const MONTHS = [
  "يناير",
  "فبراير",
  "مارس",
  "أبريل",
  "مايو",
  "يونيو",
  "يوليو",
  "أغسطس",
  "سبتمبر",
  "أكتوبر",
  "نوفمبر",
  "ديسمبر",
];

type Row<T> = { item: T; due: DueItem };

function sums(list: readonly DueItem[]) {
  const m = new Map<string, number>();
  for (const c of list) m.set(c.currency, (m.get(c.currency) ?? 0) + c.amount);
  return [...m.entries()];
}

function DueCalendar<T>({
  rows,
  line,
  empty,
}: {
  rows: readonly Row<T>[];
  line: (item: T) => React.ReactNode;
  empty: string;
}) {
  const today = todayCairo();
  const [month, setMonth] = useState(today.slice(0, 7));
  const [day, setDay] = useState<string | null>(null);
  const days = useMemo(
    () => dueByDay(rows.map((r) => ({ ...r, due_date: r.due.due_date }))),
    [rows],
  );
  const weeks = monthGrid(month);
  const inMonth = [...days.entries()]
    .filter(([d]) => d.startsWith(month))
    .flatMap(([, cs]) => cs.map((c) => c.due));
  const [y, m] = month.split("-").map(Number) as [number, number];
  const picked = day ? (days.get(day) ?? []) : [];
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <Button
          size="icon"
          variant="outline"
          aria-label="الشهر اللي فات"
          onClick={() => setMonth(shiftMonth(month, -1))}
        >
          <ChevronRight className="size-4" />
        </Button>
        <b className="min-w-32 text-center">
          {MONTHS[m - 1]} {y}
        </b>
        <Button
          size="icon"
          variant="outline"
          aria-label="الشهر الجاي"
          onClick={() => setMonth(shiftMonth(month, 1))}
        >
          <ChevronLeft className="size-4" />
        </Button>
        <Button size="sm" variant="ghost" onClick={() => setMonth(today.slice(0, 7))}>
          الشهر ده
        </Button>
        <span className="ms-auto text-sm text-muted-foreground">
          {inMonth.length} شيك ·{" "}
          {sums(inMonth)
            .map(([c, v]) => formatMoney(v, c))
            .join(" · ") || "0"}
        </span>
      </div>
      <div className="overflow-hidden rounded-xl border bg-card">
        <div className="grid grid-cols-7 bg-muted/50 text-center text-xs text-muted-foreground">
          {DAYS.map((d) => (
            <div key={d} className="p-1.5">
              <span className="hidden sm:inline">{d}</span>
              <span className="sm:hidden">{d.slice(0, 2)}</span>
            </div>
          ))}
        </div>
        {weeks.map((w, i) => (
          <div key={i} className="grid grid-cols-7 border-t">
            {w.map((d, j) => {
              const cs = d ? (days.get(d) ?? []).map((r) => r.due) : [];
              const late = d !== null && cs.some((c) => c.late);
              return (
                <button
                  key={j}
                  type="button"
                  disabled={!d}
                  onClick={() => d && setDay(d === day ? null : d)}
                  className={cn(
                    "min-h-16 border-s p-1 text-start align-top text-xs first:border-s-0 sm:min-h-20",
                    !d && "bg-muted/30",
                    d === today && "bg-primary/5",
                    d === day && "ring-2 ring-inset ring-primary",
                    cs.length > 0 && "hover:bg-muted/50",
                  )}
                >
                  {d && (
                    <span className={cn("num block", d === today && "font-bold text-primary")}>
                      {Number(d.slice(8))}
                    </span>
                  )}
                  {cs.length > 0 && (
                    <span
                      className={cn(
                        "mt-1 block rounded px-1 py-0.5 font-medium",
                        late
                          ? "bg-red-500/12 text-red-700 dark:text-red-300"
                          : "bg-sky-500/12 text-sky-800 dark:text-sky-300",
                      )}
                    >
                      <span className="num">{cs.length}</span> شيك
                      <span className="num hidden truncate sm:block">
                        {sums(cs)
                          .map(([c, v]) => formatMoney(v, c))
                          .join(" · ")}
                      </span>
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        ))}
      </div>
      {day && (
        <div className="rounded-xl border bg-card p-3">
          <p className="mb-2 font-semibold">
            شيكات {dateAr(day)} ({picked.length})
          </p>
          {picked.length === 0 ? (
            <p className="text-sm text-muted-foreground">{empty}</p>
          ) : (
            <ul className="space-y-2">
              {picked.map((r) => (
                <Fragment key={r.due.id}>{line(r.item)}</Fragment>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

function DueAging<T>({
  rows,
  line,
  note,
  empty,
}: {
  rows: readonly Row<T>[];
  line: (item: T) => React.ReactNode;
  note: string;
  empty: string;
}) {
  const buckets = useMemo(() => agingOf(rows.map((r) => r.due)), [rows]);
  const [open, setOpen] = useState<string | null>(null);
  if (buckets.length === 0)
    return (
      <p className="rounded-xl border border-dashed p-8 text-center text-sm text-muted-foreground">
        {empty}
      </p>
    );
  return (
    <div className="space-y-3">
      <p className="text-sm text-muted-foreground">{note}</p>
      {buckets.map((r) => {
        const total = AGING.reduce((s, a) => s + r.buckets[a.key].amount, 0);
        return (
          <div key={r.currency} className="rounded-xl border bg-card p-3">
            <p className="mb-2 font-semibold">
              {r.currency} — الإجمالي <span className="num">{formatMoney(total, r.currency)}</span>
            </p>
            <div className="grid gap-2 sm:grid-cols-3 lg:grid-cols-6">
              {AGING.map((a) => {
                const b = r.buckets[a.key];
                const k = `${r.currency}|${a.key}`;
                return (
                  <button
                    key={a.key}
                    type="button"
                    disabled={b.count === 0}
                    onClick={() => setOpen(open === k ? null : k)}
                    className={cn(
                      "rounded-lg border p-2 text-start",
                      open === k && "border-primary ring-1 ring-primary",
                      a.key === "late" && b.count > 0 && "border-amber-500/50",
                    )}
                  >
                    <span className="block text-xs text-muted-foreground">{a.label}</span>
                    <span className="num block text-lg font-semibold">
                      {formatMoney(b.amount, r.currency)}
                    </span>
                    <span className="block text-xs text-muted-foreground">
                      {b.count} شيك{total > 0 ? ` · ${Math.round((b.amount / total) * 100)}%` : ""}
                    </span>
                  </button>
                );
              })}
            </div>
            {open?.startsWith(`${r.currency}|`) && (
              <ul className="mt-3 space-y-2">
                {rows
                  .filter(
                    (x) =>
                      x.due.currency === r.currency &&
                      x.due.coming &&
                      agingKey(x.due.days) === open.split("|")[1],
                  )
                  .sort((a, b) => a.due.due_date.localeCompare(b.due.due_date))
                  .map((x) => (
                    <Fragment key={x.due.id}>{line(x.item)}</Fragment>
                  ))}
              </ul>
            )}
          </div>
        );
      })}
    </div>
  );
}

// ------------------------------------------------------------------ customers' cheques
const custRows = (list: readonly Cheque[]) => list.map((c) => ({ item: c, due: customerDue(c) }));

export function ChequesCalendar({ list }: { list: readonly Cheque[] }) {
  // in hand / deposited / registered — what the calendar always showed
  const rows = useMemo(
    () => custRows(list.filter((c) => coming(c) || c.status === "registered")),
    [list],
  );
  return (
    <DueCalendar rows={rows} line={(c) => <ChequeLine c={c} />} empty="مفيش شيكات اليوم ده." />
  );
}

function ChequeLine({ c }: { c: Cheque }) {
  return (
    <li className="flex flex-wrap items-center gap-2 rounded-lg border p-2 text-sm">
      <span className="min-w-40 flex-1">
        <b className="num">{c.cheque_no}</b> · {c.bank} — {c.party}
        <span className="num block text-xs text-muted-foreground">
          {c.ref} · {c.booking ?? "المديونية كلها"} · {STATUS_LABEL[c.status]}
        </span>
      </span>
      <b className="num">{formatMoney(c.amount, c.currency)}</b>
      <ChequeActions c={c} />
    </li>
  );
}

export function ChequesAging({ list }: { list: readonly Cheque[] }) {
  const rows = useMemo(() => custRows(list), [list]);
  return (
    <DueAging
      rows={rows}
      line={(c) => <ChequeLine c={c} />}
      empty="مفيش شيكات في الحافظة أو في البنك."
      note="فلوس الشيكات اللي لسه هتتصرف (في الحافظة أو اتودعت)، حسب ميعادها. اللي اتودع محسوب في «ميعادها جه»."
    />
  );
}

// ------------------------------------------------------------------ our cheques to suppliers (2026-12-01)
const supRows = (list: readonly SupplierCheque[]) =>
  list.map((s) => ({ item: s, due: supplierDue(s) }));

function SupplierChequeLine({ s }: { s: SupplierCheque }) {
  return (
    <li className="flex flex-wrap items-center gap-2 rounded-lg border p-2 text-sm">
      <span className="min-w-40 flex-1">
        <b className="num">{s.cheque_no}</b> ·{" "}
        {s.kind === "endorsed" ? `شيك عميل مظهّر (${s.customer ?? ""})` : s.account} — {s.party}
        <span className="num block text-xs text-muted-foreground">
          {s.ref} · {s.booking ?? "حساب المورد"} · {SCQ_STATUS_LABEL[s.status]}
        </span>
      </span>
      <b className="num">{formatMoney(s.amount, s.currency)}</b>
      <SupplierChequeActions s={s} />
    </li>
  );
}

export function SupplierChequesCalendar({ list }: { list: readonly SupplierCheque[] }) {
  const rows = useMemo(() => supRows(list), [list]);
  return (
    <DueCalendar
      rows={rows}
      line={(s) => <SupplierChequeLine s={s} />}
      empty="مفيش شيكات اليوم ده."
    />
  );
}

export function SupplierChequesAging({ list }: { list: readonly SupplierCheque[] }) {
  // only OUR own cheques take money out of the bank; an endorsed one is the customer's money
  const rows = useMemo(() => supRows(list.filter((s) => s.kind === "own")), [list]);
  return (
    <DueAging
      rows={rows}
      line={(s) => <SupplierChequeLine s={s} />}
      empty="مفيش شيكات لينا هتخرج من البنك."
      note="فلوس شيكاتنا للموردين اللي لسه هتخرج من البنك (مع المورد أو مستنية المدير)، حسب تاريخ الشيك. اللي تاريخه جه أو فات في «ميعادها جه» — جهّز فلوسه."
    />
  );
}
