// «تحصيل الحجوزات»: finance's view of money customers still owe (hotels and services together),
// what is already late, and overpayments waiting to be returned.
import { CustomerLink } from "@/features/customers/CustomerLink";
import { useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Briefcase, Clock, Hotel, Phone, Search, XCircle } from "lucide-react";
import { cn } from "@/lib/utils";
import { useAuth } from "@/lib/auth";
import { Input } from "@/components/ui/input";
import { ErrorBox, Loading, PageHeader } from "@/components/app/ui";
import { NoAccess, useDebounced } from "@/features/master-data/components";
import { dateAr, formatMoney } from "@/features/operations/model";
import { todayCairo } from "@/features/finance/model";
import { BookingDialog } from "@/features/hotel-bookings/Pipeline";
import { lateInstallmentsQuery } from "@/features/hotel-bookings/api";
import { LateInstallmentsList } from "@/features/hotel-bookings/LateInstallments";
import { OpeningDues } from "@/features/finance-desk/OpeningDues";
import { allBookingsQuery } from "@/features/finance-desk/api";
import { MoneyLines } from "@/features/finance-desk/components";
import {
  COLLECT_TABS,
  byCurrency,
  collectRows,
  daysBetween,
  type CollectTab,
} from "@/features/finance-desk/model";

type Kind = "all" | "hotel" | "service";
type SearchParams = { tab?: CollectTab };

export const Route = createFileRoute("/_authenticated/collections")({
  validateSearch: (s: Record<string, unknown>): SearchParams =>
    s["tab"] === "late" || s["tab"] === "refund" || s["tab"] === "due" ? { tab: s["tab"] } : {},
  head: () => ({
    meta: [
      { title: "تحصيل الحجوزات — Valley X" },
      { name: "description", content: "المطلوب من العملاء على الحجوزات، المتأخر، والمطلوب رده." },
    ],
  }),
  component: CollectionsPage,
});

function CollectionsPage() {
  const { allows } = useAuth();
  const params = Route.useSearch();
  const navigate = Route.useNavigate();
  const can = allows("receipts.create") || allows("finance.view");
  const [search, setSearch] = useState("");
  const q = useDebounced(search, 300).trim();
  const [kind, setKind] = useState<Kind>("all");
  const [open, setOpen] = useState<string | null>(null);
  const list = useQuery({ ...allBookingsQuery(q), enabled: can });
  const lateInst = useQuery({ ...lateInstallmentsQuery(), enabled: can });
  const tab = params.tab ?? "due";
  const today = todayCairo();
  const base = useMemo(
    () => (list.data ?? []).filter((r) => kind === "all" || r.kind === kind),
    [list.data, kind],
  );
  const rows = useMemo(() => collectRows(base, tab, today), [base, tab, today]);
  if (!can) return <NoAccess what="تحصيل الحجوزات" />;
  const counts = Object.fromEntries(
    COLLECT_TABS.map((t) => [t.key, collectRows(base, t.key, today).length]),
  ) as Record<CollectTab, number>;
  const totals = byCurrency(
    rows,
    (r) => r.currency,
    (r) => Math.abs(r.outstanding),
  );

  return (
    <>
      <PageHeader
        title="تحصيل الحجوزات"
        description="كل حجز اتبعت للفندق أو المورد ولسه فيه فلوس على العميل — الفنادق والخدمات مع بعض. «متأخر» يعني العميل وصل أو الخدمة بدأت ولسه ما دفعش. افتح الحجز لتسجيل الدفعة أو رد الزيادة."
      />
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <nav className="flex flex-wrap gap-1 rounded-xl border bg-card p-1" aria-label="التحصيل">
          {COLLECT_TABS.map((t) => (
            <button
              key={t.key}
              type="button"
              onClick={() => void navigate({ search: t.key === "due" ? {} : { tab: t.key } })}
              className={cn(
                "inline-flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium transition-colors",
                t.key === tab
                  ? "bg-primary-solid text-primary-foreground shadow-sm"
                  : "text-muted-foreground hover:bg-muted hover:text-foreground",
              )}
            >
              {t.label}
              <span
                className={cn(
                  "min-w-5 rounded-full px-1.5 text-xs tabular-nums",
                  t.key === tab
                    ? "bg-primary-foreground/20"
                    : t.key === "late" && counts.late
                      ? "bg-bad/15 text-bad"
                      : "bg-muted",
                )}
              >
                {counts[t.key]}
              </span>
            </button>
          ))}
        </nav>
        <div
          className="flex gap-1 rounded-xl border bg-card p-1 text-sm"
          role="group"
          aria-label="نوع الحجز"
        >
          {(
            [
              ["all", "الكل"],
              ["hotel", "فنادق"],
              ["service", "خدمات"],
            ] as const
          ).map(([k, l]) => (
            <button
              key={k}
              type="button"
              aria-pressed={kind === k}
              onClick={() => setKind(k)}
              className={cn(
                "rounded-lg px-3 py-1.5",
                kind === k
                  ? "bg-lime/50 font-semibold text-primary"
                  : "text-muted-foreground hover:bg-muted",
              )}
            >
              {l}
            </button>
          ))}
        </div>
        <label className="relative min-w-60 flex-1">
          <span className="sr-only">بحث</span>
          <Search className="pointer-events-none absolute end-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="رقم الحجز، العميل أو التليفون"
            className="h-10 pe-9"
          />
        </label>
      </div>

      <div className="mb-4 flex flex-wrap items-center gap-x-6 gap-y-2 rounded-2xl border border-lime/70 bg-lime/20 px-4 py-3">
        <span className="text-sm text-muted-foreground">
          {tab === "refund" ? "إجمالي المطلوب رده" : "إجمالي المطلوب تحصيله"} ({rows.length} حجز)
        </span>
        <MoneyLines totals={totals} className="text-xl font-bold" empty="مفيش" />
      </div>

      {tab === "due" && <OpeningDues q={q} />}
      {tab !== "refund" && <LateInstallmentsList rows={lateInst.data ?? []} onOpen={setOpen} />}

      {list.error ? (
        <ErrorBox error={list.error} />
      ) : !list.data ? (
        <Loading label="جارٍ تحميل الحجوزات" />
      ) : rows.length === 0 ? (
        <p className="rounded-xl border border-dashed py-14 text-center text-muted-foreground">
          {tab === "late"
            ? "مفيش تحصيل متأخر."
            : tab === "refund"
              ? "مفيش مبالغ مطلوب ردها."
              : "مفيش مبالغ مطلوب تحصيلها."}
        </p>
      ) : (
        <div className="vx-card overflow-x-auto">
          <table className="w-full min-w-[820px] text-sm">
            <thead className="text-xs text-muted-foreground">
              <tr className="border-b">
                <th className="px-4 py-2.5 text-start font-medium">الحجز</th>
                <th className="px-3 py-2.5 text-start font-medium">العميل</th>
                <th className="px-3 py-2.5 text-start font-medium">الوصول / الخدمة</th>
                <th className="px-3 py-2.5 text-end font-medium">الإجمالي</th>
                <th className="px-3 py-2.5 text-end font-medium">المدفوع</th>
                <th className="px-4 py-2.5 text-end font-medium">
                  {tab === "refund" ? "مطلوب رده" : "المتبقي"}
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const d = daysBetween(r.start_date, today);
                return (
                  <tr
                    key={r.reservation_id}
                    className="cursor-pointer border-b transition-colors last:border-0 hover:bg-muted/40"
                    onClick={() => setOpen(r.reservation_id)}
                  >
                    <td className="px-4 py-2.5">
                      <p className="flex items-center gap-1.5 font-semibold text-primary">
                        {r.kind === "service" ? (
                          <Briefcase className="size-3.5" />
                        ) : (
                          <Hotel className="size-3.5" />
                        )}
                        {r.ref}
                      </p>
                      <p className="text-xs text-muted-foreground">{r.title}</p>
                    </td>
                    <td className="px-3 py-2.5">
                      <p className="font-medium">
                        <CustomerLink id={r.customer_id} name={r.customer_name} />
                      </p>
                      {r.customer_phone && (
                        <a
                          href={`tel:${r.customer_phone}`}
                          dir="ltr"
                          onClick={(e) => e.stopPropagation()}
                          className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:underline"
                        >
                          <Phone className="size-3" />
                          {r.customer_phone}
                        </a>
                      )}
                      {r.customer_mode === "credit" && (
                        <span className="ms-1 rounded bg-primary/10 px-1.5 text-xs text-primary">
                          كريديت
                        </span>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5">
                      {dateAr(r.start_date)}
                      {tab !== "refund" && d >= 0 && (
                        <p className="flex items-center gap-1 text-xs font-medium text-bad">
                          <Clock className="size-3" />
                          {d === 0 ? "وصل النهارده" : `وصل من ${d} يوم`}
                        </p>
                      )}
                      {(r.pending_transfers ?? 0) > 0 && (
                        <p className="text-xs text-[oklch(0.45_0.12_65)]">تحويل مستني تأكيد</p>
                      )}
                      {(r.rejected_transfers ?? 0) > 0 && (
                        <p className="flex items-center gap-1 text-xs text-bad">
                          <XCircle className="size-3" /> تحويل مرفوض
                        </p>
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-end tabular-nums">
                      {formatMoney(r.due, r.currency)}
                    </td>
                    <td className="px-3 py-2.5 text-end tabular-nums text-muted-foreground">
                      {formatMoney(r.paid, r.currency)}
                    </td>
                    <td
                      className={cn(
                        "px-4 py-2.5 text-end font-bold tabular-nums",
                        tab === "refund" ? "text-primary" : "text-bad",
                      )}
                    >
                      {formatMoney(Math.abs(r.outstanding), r.currency)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {open && <BookingDialog id={open} onClose={() => setOpen(null)} />}
    </>
  );
}
