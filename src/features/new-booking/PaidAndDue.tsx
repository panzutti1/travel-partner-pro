// «الدفع» on the booking's page, in two clear lists (owner 2026-12-05: «دفعات بطريقة أحسن مفهومة … لو دفعة اتدفعت
// مكتوب تاريخ دفع وطريقة ورقم تحويل أو مستلم في خزنة … يعدّل دفعة اللي لسه ما اتدفعتش منها بسهولة»; on screen: keep the
// card as it is, the unpaid ones always open with one save, the payment form stays under them, every paid one with
// its receipt, the services it paid and who recorded it when).
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CalendarClock, CheckCircle2, Clock, Save } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { dateTimeAr, formatMoney } from "@/features/operations/model";
import { todayCairo } from "@/features/finance/model";
import {
  hbKeys,
  installmentsQuery,
  setCustomerDue,
  setInstallments,
  setPlanDebt,
  setPlanExtra,
  type BookingDetail,
} from "@/features/hotel-bookings/api";
import { rowsToEdit } from "@/features/hotel-bookings/CustomerDue";
import { ReceiptButton } from "@/features/documents/DocumentsBar";
import { DocumentDialog, type DocRequest } from "@/features/documents/DocumentDialog";
import { InstallmentsEditor } from "./Installments";
import { shortDay } from "./facts";
import { installmentsProblem, planOf, type Installment } from "./payment";
import { PlanDebtNote, PlanExtraNote } from "./PaymentSection";
import { paidHow, paidRows, paidState } from "./paid-list";
import { memberTitle } from "./FollowServices";

/** «اللي اتدفع»: one line per payment, with how, its state, the services it paid, who recorded it and its receipt. */
export function PaidList({ members }: { members: readonly BookingDetail[] }) {
  const rows = paidRows(members);
  const [doc, setDoc] = useState<{ b: BookingDetail; d: DocRequest } | null>(null);
  if (!rows.length) return null;
  return (
    <div className="space-y-2" aria-label="اللي اتدفع">
      <p className="flex items-center gap-1.5 text-sm font-semibold">
        <CheckCircle2 className="size-4 text-good" /> اللي اتدفع
      </p>
      <ol className="divide-y rounded-lg border bg-background">
        {rows.map((r, i) => {
          const st = paidState(r);
          return (
            <li key={r.key} className="space-y-1 px-3 py-2.5 text-sm">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <span className="grid size-6 place-items-center rounded-full bg-good/15 text-xs font-semibold text-good">
                  {i + 1}
                </span>
                <span className="tabular-nums">{shortDay(r.date)}</span>
                <b className="tabular-nums">{formatMoney(r.amount, r.currency)}</b>
                <span className="min-w-0 text-muted-foreground">{paidHow(r)}</span>
                {st && (
                  <span
                    className={cn(
                      "rounded-full px-2 py-0.5 text-xs",
                      st.tone === "good" ? "bg-good/10 text-good" : "bg-warn/15 text-warn",
                    )}
                  >
                    {st.tone === "warn" && <Clock className="me-1 inline size-3" />}
                    {st.label}
                  </span>
                )}
                {r.discount && (
                  <span className="rounded-full bg-muted px-2 py-0.5 text-xs">خصم مش فلوس</span>
                )}
                {/* a receipt is per service: one button each when the payment was spread */}
                <span className="ms-auto flex flex-wrap gap-1">
                  {r.parts.map((x) => (
                    <span key={x.p.ref} className="inline-flex items-center gap-1">
                      {r.parts.length > 1 && (
                        <span className="text-[11px] text-muted-foreground">
                          {memberTitle(x.b)}
                        </span>
                      )}
                      <ReceiptButton p={x.p} onOpen={(d) => setDoc({ b: x.b, d })} />
                    </span>
                  ))}
                </span>
              </div>
              <p className="ps-9 text-xs text-muted-foreground">
                {r.parts.length > 1 || members.length > 1
                  ? `على ${r.parts.map((x) => `${memberTitle(x.b)} ${formatMoney(x.amount, r.currency)}`).join(" · ")}`
                  : ""}
                {r.by
                  ? `${r.parts.length > 1 || members.length > 1 ? " — " : ""}سجّلها ${r.by}`
                  : ""}
                {r.at ? ` ${dateTimeAr(r.at)}` : ""}
              </p>
            </li>
          );
        })}
      </ol>
      {doc && <DocumentDialog b={doc.b} doc={doc.d} onClose={() => setDoc(null)} />}
    </div>
  );
}

/**
 * «اللي لسه»: what the customer still owes, always open — one payment (a date and a way) or several (each a date,
 * an amount and a way). Saved with ONE button: one row = «تاريخ الدفع» on every service still owing (a schedule,
 * if any, is cleared); two or more = the booking's schedule (payments already made stay as they are).
 */
export function DueRows({
  anchor,
  ids,
  owed,
  currency,
  due,
  start,
  debt = 0,
}: {
  anchor: string;
  /** the booking's services that still owe something (they all get the date) */
  ids: readonly string[];
  owed: number;
  /** the part of what is left with no date: the customer's debt (owner 2026-12-16) */
  debt?: number;
  currency: string;
  due: { date: string | null; way: string } | null | undefined;
  start?: string | undefined;
}) {
  const q = useQuery(installmentsQuery(anchor));
  if (q.isLoading) return null;
  if (q.isError)
    return (
      <p className="rounded-lg border border-bad/40 bg-bad/5 p-3 text-sm text-bad">
        تعذر تحميل مواعيد الدفع — حدّث الصفحة
      </p>
    );
  const sched = q.data ?? null;
  const open = sched ? rowsToEdit(sched) : [];
  const initial: Installment[] = open.length
    ? open
    : [
        {
          key: 1,
          date: due?.date ?? "",
          amount: String(Math.round((owed - Math.min(debt, owed)) * 100) / 100),
          way: (due?.way || "transfer") as Installment["way"],
        },
      ];
  return (
    <DueForm
      key={JSON.stringify([initial, owed])}
      anchor={anchor}
      ids={ids}
      // a schedule covers what is left minus the debt with no date: the form works on the whole
      owed={
        sched && open.length ? Math.round((sched.left + Math.min(debt, owed)) * 100) / 100 : owed
      }
      currency={currency}
      start={start}
      initial={initial}
    />
  );
}

function DueForm({
  anchor,
  ids,
  owed,
  currency,
  start,
  initial,
}: {
  anchor: string;
  ids: readonly string[];
  owed: number;
  currency: string;
  start?: string | undefined;
  initial: Installment[];
}) {
  const qc = useQueryClient();
  const today = todayCairo();
  const [rows, setRows] = useState<Installment[]>(initial);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const dirty = JSON.stringify(rows) !== JSON.stringify(initial);
  const late = initial.filter((r) => r.date && r.date < today);
  const problem = dueProblem(rows, owed, today);
  // more than what is left (owner 2026-12-15): the latest payments are cut to fit, the rest is the planned extra
  const plan = planOf(rows, owed);
  const save = async () => {
    if (problem) {
      toast.error(problem);
      return;
    }
    setBusy(true);
    try {
      // the part with no date first: the schedule below covers only the rest (owner 2026-12-16)
      await setPlanDebt(anchor, plan.debt);
      if (plan.rows.length >= 2) {
        // the server cuts the schedule the same way and keeps the planned extra
        await setInstallments(
          anchor,
          rows.map((r) => ({
            date: r.date,
            amount: Number(r.amount.replace(/,/g, "")),
            way: r.way,
          })),
          note,
        );
      } else {
        // setting one date ends a schedule by itself (and dates every service in it)
        const one = plan.rows[0] ?? rows[0]!;
        for (const x of ids) await setCustomerDue(x, one.date || null, one.way);
        // the planned extra sits on the last service; the others lose any older one
        const last = ids[ids.length - 1];
        for (const x of ids)
          await setPlanExtra(x, x === last ? plan.extra : 0, x === last ? plan.way : null);
      }
      toast.success(
        (plan.rows.length >= 2 ? `اتحفظت ${plan.rows.length} دفعات` : "اتحفظ ميعاد الدفع") +
          (plan.extra > 0
            ? ` — ومتوقع ${formatMoney(plan.extra, currency)} زيادة رصيد للعميل`
            : "") +
          (plan.debt > 0 ? ` — و${formatMoney(plan.debt, currency)} مديونية على العميل` : ""),
      );
      setNote("");
      await qc.invalidateQueries({ queryKey: ["hb", "installments"] });
      void qc.invalidateQueries({ queryKey: hbKeys.all });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "تعذر الحفظ");
    } finally {
      setBusy(false);
    }
  };
  return (
    <div
      className={cn(
        "space-y-2 rounded-lg border p-3",
        late.length ? "border-bad/50 bg-bad/5" : "bg-muted/30",
      )}
      aria-label="اللي لسه"
    >
      <p className="flex flex-wrap items-center gap-1.5 text-sm font-semibold">
        <CalendarClock className={cn("size-4", late.length ? "text-bad" : "text-primary")} />
        اللي لسه — العميل هيدفع {formatMoney(owed, currency)}
        {rows.length > 1 ? ` على ${rows.length} دفعات` : ""}
        {late.length > 0 && (
          <span className="text-xs font-semibold text-bad">
            {late.length === 1
              ? `ميعاد ${shortDay(late[0]!.date)} فات`
              : `${late.length} دفعات فات ميعادها`}{" "}
            — اختار ميعاد جديد أو سجّل الدفع تحت
          </span>
        )}
      </p>
      <InstallmentsEditor
        rows={rows}
        onRows={(r) =>
          // going down to one payment: the whole rest (more may be typed — the extra is planned as his balance)
          setRows(r.length === 1 && rows.length !== 1 ? [{ ...r[0]!, amount: String(owed) }] : r)
        }
        total={owed}
        currency={currency}
        today={today}
        start={start}
        allowExtra
        allowLess
      />
      <PlanExtraNote extra={plan.extra} money={(n) => formatMoney(n, currency)} customerName="" />
      <PlanDebtNote debt={plan.debt} money={(n) => formatMoney(n, currency)} customerName="" />
      {dirty && (
        <div className="flex flex-wrap items-center gap-2">
          <Input
            aria-label="سبب التعديل"
            placeholder="سبب التعديل (اختياري)"
            className="h-9 max-w-xs"
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
          <Button size="sm" className="h-9" disabled={busy} onClick={() => void save()}>
            <Save className="size-4" /> {busy ? "جارٍ الحفظ…" : "احفظ مواعيد الدفع"}
          </Button>
          <Button size="sm" variant="ghost" className="h-9" onClick={() => setRows(initial)}>
            رجّعها زي ما كانت
          </Button>
          {problem && <span className="text-xs text-warn">{problem}</span>}
        </div>
      )}
    </div>
  );
}

/** What stops saving the unpaid ones, or null. */
export function dueProblem(
  rows: readonly Installment[],
  owed: number,
  today: string,
): string | null {
  if (!rows.length) return "لازم دفعة واحدة على الأقل";
  if (rows.length === 1) {
    const d = rows[0]!.date;
    if (!d) return "حدد العميل هيدفع إمتى";
    if (d < today) return "الميعاد ده فات — اختار النهارده أو بعده";
    const a = Number((rows[0]!.amount ?? "").replace(/,/g, ""));
    // less is fine (owner 2026-12-16): the rest stays the customer's debt
    if (rows[0]!.amount.trim() !== "" && (!Number.isFinite(a) || a < 0))
      return "اكتب المبلغ رقم موجب";
    return null;
  }
  return installmentsProblem(rows, owed, today, undefined, true, true);
}

export { planOf } from "./payment";
