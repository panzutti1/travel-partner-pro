import { Fragment, useMemo, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  CalendarCheck,
  CalendarRange,
  ChevronDown,
  HandCoins,
  Download,
  MessageCircle,
  Search,
  StickyNote,
} from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { useAuth } from "@/lib/auth";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { ErrorBox, Loading, PageHeader, TextField } from "@/components/app/ui";
import { FormDialog } from "@/components/app/FormDialog";
import { FormError, NoAccess } from "@/features/master-data/components";
import { dateAr, dateTimeAr, formatMoney } from "@/features/operations/model";
import { todayCairo } from "@/features/finance/model";
import { useCompany } from "@/features/company/api";
import { waLink, waNumber } from "@/features/documents/model";
import { Amount } from "@/features/ledger/components";
import { downloadText, toCsv } from "@/features/ledger/model";
import {
  debtPlansQuery,
  logCollection,
  notesQuery,
  rcvKeys,
  receivablesQuery,
} from "@/features/receivables/api";
import { PayDebtDialog, PlanDialog, PlanRows } from "@/features/receivables/DebtPlan";
import {
  BUCKETS,
  agingTotals,
  bucketOf,
  groupCustomers,
  overdueUnconfirmed,
  reminderText,
  type BucketKey,
  type CustomerDebt,
} from "@/features/receivables/model";
import { CustomerLink } from "@/features/customers/CustomerLink";
import { chequesQuery } from "@/features/cheques/api";
import { coverByParty } from "@/features/cheques/model";

// «متابعة التحصيل»: who owes us, how late (aging), reminders on WhatsApp and promises to pay.
export const Route = createFileRoute("/_authenticated/receivables")({
  head: () => ({
    meta: [
      { title: "متابعة التحصيل — Valley X" },
      { name: "description", content: "أعمار ديون العملاء والتذكير بالواتساب." },
    ],
  }),
  component: ReceivablesPage,
});

function ReceivablesPage() {
  const { allows } = useAuth();
  const can = allows("finance.view") || allows("receipts.create");
  const company = useCompany();
  const qc = useQueryClient();
  const today = todayCairo();
  const rows = useQuery({ ...receivablesQuery, enabled: can });
  const notes = useQuery({ ...notesQuery(""), enabled: can });
  const [cur, setCur] = useState("EGP");
  const [search, setSearch] = useState("");
  const [bucket, setBucket] = useState<BucketKey | "late" | "">("");
  const [noTentative, setNoTentative] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const [dialog, setDialog] = useState<{ c: CustomerDebt; kind: "promise" | "note" } | null>(null);
  // instalments of the whole debt + «تسجيل الدفع» (owner 2026-11-29)
  const plans = useQuery({ ...debtPlansQuery, enabled: can });
  // what his cheques cover (the debt itself goes down only when one clears — owner 2026-11-30)
  const cheques = useQuery({ ...chequesQuery(""), enabled: can });
  const cover = useMemo(() => coverByParty(cheques.data ?? []), [cheques.data]);
  const planOf = (c: CustomerDebt) =>
    plans.data?.find((p) => p.party_id === c.customer_id && p.currency === c.currency);
  const [action, setAction] = useState<{ c: CustomerDebt; kind: "plan" | "pay" } | null>(null);
  const list = useMemo(() => {
    const q = search.trim().toLowerCase();
    const filtered = (rows.data ?? []).filter(
      (r) =>
        r.currency === cur &&
        (!noTentative || r.status !== "pending_confirmation") &&
        (!q ||
          [r.ref, r.customer_name, r.phone, r.title].some((v) =>
            (v ?? "").toLowerCase().includes(q),
          )),
    );
    let g = groupCustomers(filtered, notes.data ?? [], today);
    if (bucket === "late") g = g.filter((c) => c.late > 0);
    else if (bucket) g = g.filter((c) => c.buckets[bucket] > 0);
    return g;
  }, [rows.data, notes.data, cur, search, bucket, noTentative, today]);
  const all = useMemo(
    () =>
      agingTotals(
        groupCustomers(
          (rows.data ?? []).filter(
            (r) => r.currency === cur && (!noTentative || r.status !== "pending_confirmation"),
          ),
          [],
          today,
        ),
      ),
    [rows.data, cur, noTentative, today],
  );
  const remind = useMutation({
    mutationFn: (c: CustomerDebt) =>
      logCollection({
        party: c.customer_id ?? "",
        kind: "reminder",
        note: "واتساب",
        amount: c.total,
        currency: c.currency,
        refs: c.bookings.map((b) => b.ref),
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: rcvKeys.all }),
  });
  if (!can) return <NoAccess what="متابعة التحصيل" />;
  const currencies = [...new Set((rows.data ?? []).map((r) => r.currency))];

  const sendReminder = (c: CustomerDebt) => {
    if (!waNumber(c.phone)) {
      toast.error("مفيش رقم موبايل صالح للعميل ده — زوّده من «العملاء والموردون»");
      return;
    }
    const text = reminderText(c, company.name, company.bank_details, dateAr);
    window.open(waLink(c.phone, text), "_blank", "noopener");
    remind.mutate(c);
  };

  const exportCsv = () =>
    downloadText(
      toCsv(
        [
          "العميل",
          "التليفون",
          "الحجز",
          "الخدمة",
          "تاريخ الخدمة",
          "أيام التأخير",
          "الإجمالي",
          "المدفوع",
          "المتبقي",
          "العملة",
        ],
        list.flatMap((c) =>
          c.bookings.map((b) => [
            c.name,
            c.phone ?? "",
            b.ref,
            b.title ?? "",
            b.start_date ?? "",
            Math.max(b.days_late ?? 0, 0),
            b.due,
            b.paid,
            b.outstanding,
            b.currency,
          ]),
        ),
      ),
      `أعمار ديون العملاء ${today}.csv`,
    );

  return (
    <>
      <PageHeader
        title="متابعة التحصيل"
        description="كل عميل عليه فلوس، ومتأخر قد إيه من يوم الخدمة. ابعت تذكير على الواتساب بدوسة (الرسالة بتتكتب لوحدها بالحجوزات والمبالغ وحساب البنك)، وسجّل لو العميل وعد يدفع يوم معين."
        actions={
          <Button variant="outline" onClick={exportCsv} disabled={!list.length}>
            <Download className="size-4" /> Excel
          </Button>
        }
      />
      <div className="mb-4 grid gap-2 sm:grid-cols-3 lg:grid-cols-6">
        {BUCKETS.map((b) => (
          <button
            key={b.key}
            type="button"
            onClick={() => setBucket(bucket === b.key ? "" : b.key)}
            className={cn(
              "vx-card p-3 text-start transition-colors hover:border-primary/40",
              bucket === b.key && "border-primary ring-1 ring-primary",
              b.key !== "upcoming" && all[b.key] > 0 && "bg-bad/[0.03]",
            )}
          >
            <div className="text-xs text-muted-foreground">{b.label}</div>
            <div
              className={cn(
                "mt-1 text-lg font-semibold",
                b.key === "d90p" && all[b.key] > 0 && "text-bad",
              )}
            >
              <Amount v={all[b.key]} zero="0" />
            </div>
          </button>
        ))}
        <button
          type="button"
          onClick={() => setBucket(bucket === "late" ? "" : "late")}
          className={cn(
            "vx-card border-bad/30 p-3 text-start",
            bucket === "late" && "border-primary ring-1 ring-primary",
          )}
        >
          <div className="text-xs text-muted-foreground">
            إجمالي المتأخر · من {all.total.toLocaleString("en-EG")}
          </div>
          <div className="mt-1 text-lg font-semibold text-bad">
            <Amount v={all.late} zero="0" />
          </div>
        </button>
      </div>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <label className="relative min-w-56 flex-1">
          <span className="sr-only">بحث</span>
          <Search className="pointer-events-none absolute end-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="العميل، التليفون أو رقم الحجز"
            className="h-10 pe-9"
            aria-label="بحث"
          />
        </label>
        {currencies.length > 1 && (
          <div className="flex gap-1 rounded-xl border bg-card p-1">
            {currencies.map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => setCur(c)}
                className={cn(
                  "rounded-lg px-3 py-1.5 text-sm",
                  c === cur ? "bg-primary text-primary-foreground" : "text-muted-foreground",
                )}
              >
                {c}
              </button>
            ))}
          </div>
        )}
        <label className="flex h-10 items-center gap-2 rounded-xl border px-3 text-sm">
          <input
            type="checkbox"
            checked={noTentative}
            onChange={(e) => setNoTentative(e.target.checked)}
          />
          من غير الحجوزات اللي لسه ماتأكدتش
        </label>
      </div>
      {rows.error ? (
        <ErrorBox error={rows.error} />
      ) : !rows.data ? (
        <Loading label="جارٍ التحميل" />
      ) : list.length === 0 ? (
        <p className="rounded-xl border border-dashed py-14 text-center text-muted-foreground">
          مفيش فلوس على حد. 🎉
        </p>
      ) : (
        <div className="vx-card overflow-x-auto">
          <table className="w-full min-w-[980px] text-sm">
            <thead className="bg-muted/50 text-xs text-muted-foreground">
              <tr>
                <th className="w-8 px-2 py-2" />
                <th className="px-3 py-2 text-start font-medium">العميل</th>
                {BUCKETS.map((b) => (
                  <th key={b.key} className="px-2 py-2 text-end font-medium">
                    {b.label}
                  </th>
                ))}
                <th className="px-3 py-2 text-end font-medium">الإجمالي</th>
                <th className="px-3 py-2 text-start font-medium">آخر متابعة</th>
                <th className="px-3 py-2" />
              </tr>
            </thead>
            <tbody>
              {list.map((c) => {
                const isOpen = open === c.key;
                return (
                  <Fragment key={c.key}>
                    <tr className={cn("border-t align-top", c.maxLate > 30 && "bg-bad/[0.03]")}>
                      <td className="px-2 py-2">
                        <button
                          type="button"
                          aria-label="التفاصيل"
                          onClick={() => setOpen(isOpen ? null : c.key)}
                        >
                          <ChevronDown
                            className={cn(
                              "size-4 transition-transform",
                              !isOpen && "ltr:-rotate-90 rtl:rotate-90",
                            )}
                          />
                        </button>
                      </td>
                      <td className="px-3 py-2">
                        <CustomerLink id={c.customer_id} name={c.name} className="font-medium" />
                        <span className="block text-xs text-muted-foreground" dir="ltr">
                          {c.phone ?? "—"}
                        </span>
                        <span className="text-xs text-muted-foreground">
                          {c.bookings.length} حجز{c.payment_mode === "credit" ? " · كريديت" : ""}
                          {c.tentative > 0
                            ? ` · منهم تحت التأكيد ${c.tentative.toLocaleString("en-EG")}`
                            : ""}
                        </span>
                      </td>
                      {BUCKETS.map((b) => (
                        <td
                          key={b.key}
                          className={cn(
                            "px-2 py-2 text-end",
                            b.key !== "upcoming" && c.buckets[b.key] > 0 && "text-bad",
                          )}
                        >
                          <Amount v={c.buckets[b.key]} zero="" />
                        </td>
                      ))}
                      <td className="px-3 py-2 text-end font-semibold">
                        <Amount v={c.total} />
                        {(() => {
                          const x = cover.get(`${c.customer_id}|${c.currency}`);
                          if (!x) return null;
                          return (
                            <span className="block text-xs font-normal">
                              {x.amount > 0 && (
                                <span className="block text-sky-700 dark:text-sky-300">
                                  مغطاة بشيكات {x.amount.toLocaleString("en-EG")} ({x.count})
                                </span>
                              )}
                              {x.bounced > 0 && (
                                <span className="block text-bad">
                                  شيكات مرتدة {x.bounced.toLocaleString("en-EG")}
                                </span>
                              )}
                            </span>
                          );
                        })()}
                      </td>
                      <td className="px-3 py-2 text-xs">
                        {c.promise ? (
                          <span className="block rounded bg-sky-500/12 px-1.5 py-0.5 text-sky-800 dark:text-sky-300">
                            وعد يدفع {dateAr(c.promise.promised_date)}
                          </span>
                        ) : null}
                        {c.lastReminder ? (
                          <span className="block text-muted-foreground">
                            اتفكّر {dateTimeAr(c.lastReminder.created_at)}
                          </span>
                        ) : (
                          !c.promise && <span className="text-muted-foreground">لسه</span>
                        )}
                      </td>
                      <td className="px-3 py-2">
                        <div className="flex flex-wrap justify-end gap-1">
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => setAction({ c, kind: "pay" })}
                            disabled={!c.customer_id}
                          >
                            <HandCoins className="size-4" /> تسجيل الدفع
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => setAction({ c, kind: "plan" })}
                            disabled={!c.customer_id}
                          >
                            <CalendarRange className="size-4" /> {planOf(c) ? "عدّل الأقساط" : "قسّط"}
                          </Button>
                          <Button
                            size="sm"
                            onClick={() => sendReminder(c)}
                            disabled={!c.customer_id}
                          >
                            <MessageCircle className="size-4" /> واتساب
                          </Button>
                          <Button
                            size="icon"
                            variant="outline"
                            className="size-8"
                            title="وعد بالدفع"
                            aria-label="وعد بالدفع"
                            onClick={() => setDialog({ c, kind: "promise" })}
                            disabled={!c.customer_id}
                          >
                            <CalendarCheck className="size-4" />
                          </Button>
                          <Button
                            size="icon"
                            variant="ghost"
                            className="size-8"
                            title="ملاحظة"
                            aria-label="ملاحظة"
                            onClick={() => setDialog({ c, kind: "note" })}
                            disabled={!c.customer_id}
                          >
                            <StickyNote className="size-4" />
                          </Button>
                        </div>
                      </td>
                    </tr>
                    {planOf(c) && <PlanRows plan={planOf(c)!} colSpan={BUCKETS.length + 5} />}
                    {isOpen && <Detail c={c} />}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {dialog && <NoteDialog c={dialog.c} kind={dialog.kind} onClose={() => setDialog(null)} />}
      {action?.kind === "plan" && action.c.customer_id && (
        <PlanDialog
          party={action.c.customer_id}
          name={action.c.name}
          currency={action.c.currency}
          total={action.c.total}
          plan={planOf(action.c)}
          onClose={() => setAction(null)}
        />
      )}
      {action?.kind === "pay" && action.c.customer_id && (
        <PayDebtDialog
          party={action.c.customer_id}
          name={action.c.name}
          currency={action.c.currency}
          onClose={() => setAction(null)}
        />
      )}
    </>
  );
}

function Detail({ c }: { c: CustomerDebt }) {
  const notes = useQuery(notesQuery(c.customer_id ?? ""));
  return (
    <tr className="bg-muted/20">
      <td />
      <td colSpan={9} className="px-3 pb-3 pt-1">
        <div className="grid gap-4 lg:grid-cols-[3fr_2fr]">
          <table className="w-full text-sm">
            <thead className="text-xs text-muted-foreground">
              <tr>
                <th className="py-1 text-start font-medium">الحجز</th>
                <th className="py-1 text-start font-medium">يوم الخدمة</th>
                <th className="py-1 text-end font-medium">الإجمالي</th>
                <th className="py-1 text-end font-medium">اتدفع</th>
                <th className="py-1 text-end font-medium">الباقي</th>
              </tr>
            </thead>
            <tbody>
              {c.bookings.map((b) => (
                <tr
                  key={b.reservation_id ?? `opening-${b.currency}`}
                  className="border-t border-dashed"
                >
                  <td className="py-1.5">
                    {b.reservation_id ? (
                      <Link
                        to="/booking-stages"
                        search={{ open: b.reservation_id } as never}
                        dir="ltr"
                        className="font-medium hover:text-primary"
                      >
                        {b.ref}
                      </Link>
                    ) : (
                      // the opening balance / additions (no booking): paid as a deposit on the customer
                      <span className="font-medium text-bad">{b.ref}</span>
                    )}{" "}
                    · {b.title}
                    {!b.reservation_id && (
                      <span className="ms-1 text-xs text-muted-foreground">
                        (بيتحصل كإيداع من صفحة العميل)
                      </span>
                    )}
                    {b.status === "pending_confirmation" &&
                      (overdueUnconfirmed(b.status, b.start_date, todayCairo()) ? (
                        <span className="ms-1 rounded bg-bad/10 px-1 text-xs font-medium text-bad">
                          ميعاده فات ولسه مستني تأكيد الفندق
                        </span>
                      ) : (
                        <span className="ms-1 text-xs text-amber-700">تحت التأكيد</span>
                      ))}
                    {(b.at_supplier ?? 0) > 0 && (
                      <span className="ms-1 text-xs text-muted-foreground">
                        (+ {formatMoney(b.at_supplier ?? 0, b.currency)} هيدفعها في الفندق / للمورد — مش
                        محسوبة هنا)
                      </span>
                    )}
                  </td>
                  <td
                    className={cn(
                      "py-1.5 text-xs",
                      bucketOf(b.days_late) !== "upcoming" && "text-bad",
                    )}
                  >
                    {dateAr(b.start_date)}
                    {(b.days_late ?? 0) > 0 ? ` · متأخر ${b.days_late} يوم` : ""}
                  </td>
                  <td className="py-1.5 text-end">
                    <Amount v={b.due} />
                  </td>
                  <td className="py-1.5 text-end">
                    <Amount v={b.paid} zero="0" />
                  </td>
                  <td className="py-1.5 text-end font-semibold">
                    <Amount v={b.outstanding} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <div>
            <p className="mb-1 text-xs font-medium text-muted-foreground">سجل المتابعة</p>
            {!notes.data ? (
              <Loading label="" />
            ) : notes.data.length === 0 ? (
              <p className="text-xs text-muted-foreground">لسه مفيش.</p>
            ) : (
              <ul className="space-y-1.5 text-xs">
                {notes.data.slice(0, 8).map((n) => (
                  <li key={n.id} className="rounded-lg bg-card px-2 py-1.5">
                    <b>
                      {n.kind === "reminder"
                        ? "تذكير واتساب"
                        : n.kind === "promise"
                          ? `وعد يدفع ${dateAr(n.promised_date)}`
                          : "ملاحظة"}
                    </b>
                    {n.note && n.kind !== "reminder" ? ` — ${n.note}` : ""}
                    <span className="block text-muted-foreground">
                      {dateTimeAr(n.created_at)} · {n.created_by_name ?? ""}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </td>
    </tr>
  );
}

function NoteDialog({
  c,
  kind,
  onClose,
}: {
  c: CustomerDebt;
  kind: "promise" | "note";
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const [date, setDate] = useState("");
  const [amount, setAmount] = useState(String(c.total));
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const save = useMutation({
    mutationFn: () =>
      logCollection({
        party: c.customer_id ?? "",
        kind,
        note,
        ...(kind === "promise"
          ? { promised: date, amount: Number(amount) || c.total, currency: c.currency }
          : {}),
        refs: c.bookings.map((b) => b.ref),
      }),
    onSuccess: async () => {
      toast.success("اتسجل");
      await qc.invalidateQueries({ queryKey: rcvKeys.all });
      onClose();
    },
    onError: (e) => setError(e instanceof Error ? e.message : "تعذر الحفظ"),
  });
  return (
    <FormDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={kind === "promise" ? `${c.name} وعد يدفع` : `ملاحظة على ${c.name}`}
      {...(kind === "promise"
        ? { description: "التاريخ ده بيستخدم في «توقع الكاش» بدل يوم الخدمة." }
        : {})}
      submitLabel="سجّل"
      busy={save.isPending}
      onSubmit={() => {
        setError("");
        save.mutate();
      }}
    >
      {kind === "promise" && (
        <div className="grid gap-3 sm:grid-cols-2">
          <TextField
            label="هيدفع يوم"
            type="date"
            min={todayCairo()}
            value={date}
            onChange={(e) => setDate(e.target.value)}
          />
          <TextField
            label={`المبلغ (${c.currency})`}
            inputMode="decimal"
            dir="ltr"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
          />
        </div>
      )}
      <TextField
        label={kind === "promise" ? "ملاحظة (اختياري)" : "الملاحظة"}
        value={note}
        onChange={(e) => setNote(e.target.value)}
        maxLength={1000}
      />
      <FormError message={error} />
    </FormDialog>
  );
}
