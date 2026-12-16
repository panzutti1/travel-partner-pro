// «العميل هيدفع إمتى» in the booking file: the date (and way) the customer pays what is still owed,
// set in «إنشاء حجز» and changed here by the booking team or finance (public.booking_set_customer_due).
// «على كذا دفعة» (owner 2026-11-18): when the booking has instalments they are listed here with what is
// paid and «فات ميعادها» (a warning only), edited with public.booking_set_customer_installments (logged).
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CalendarClock, CheckCircle2, Split } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/app/ui";
import { formatMoney } from "@/features/operations/model";
import { todayCairo } from "@/features/finance/model";
import {
  REST_WAYS,
  installmentsProblem,
  planOf,
  restWayLabel,
  splitEvenly,
  type Installment,
} from "@/features/new-booking/payment";
import { InstallmentsEditor } from "@/features/new-booking/Installments";
import { shortDay } from "@/features/new-booking/facts";
import { PlanDebtNote, PlanExtraNote } from "@/features/new-booking/PaymentSection";
import {
  installmentsQuery,
  setCustomerDue,
  setInstallments,
  setPlanDebt,
  setPlanExtra,
  type Installments,
} from "./api";

const STATUS: Record<string, { label: string; cls: string }> = {
  paid: { label: "اتدفعت", cls: "bg-good/10 text-good" },
  partial: { label: "اتدفع جزء", cls: "bg-warn/10 text-warn" },
  due: { label: "لسه", cls: "bg-muted text-muted-foreground" },
  late: { label: "فات ميعادها", cls: "bg-bad/10 text-bad font-semibold" },
};

/** The schedule as rows to edit: what is left of every unpaid instalment. */
export const rowsToEdit = (s: Installments): Installment[] =>
  s.items
    .filter((r) => r.left > 0)
    .map((r, i) => ({ key: i + 1, date: r.date, amount: String(r.left), way: r.way }));

function Schedule({
  id,
  sched,
  outstanding,
  currency,
  canEdit,
  start,
  onDone,
  onOneDate,
  debt = 0,
}: {
  id: string;
  sched: Installments | null;
  outstanding: number;
  debt?: number;
  currency: string;
  canEdit: boolean;
  start?: string | undefined;
  onDone: () => void;
  onOneDate: () => void;
}) {
  const today = todayCairo();
  // a schedule covers what is left minus the debt with no date (owner 2026-12-16): the form works on the whole
  const left = sched
    ? Math.round((sched.left + Math.min(debt, outstanding)) * 100) / 100
    : outstanding;
  const [rows, setRows] = useState<Installment[]>(() =>
    sched ? rowsToEdit(sched) : splitEvenly(outstanding, 2, today, start ?? ""),
  );
  const [edit, setEdit] = useState(!sched);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const qc = useQueryClient();
  // more than what is left (owner 2026-12-16, like «إنشاء حجز»): the latest payments are cut to fit, the cut part is
  // the planned extra — it becomes the customer's balance once he pays it
  const err = installmentsProblem(rows, left, today, undefined, true, true);
  const plan = planOf(rows, left);
  const save = async () => {
    setBusy(true);
    try {
      await setPlanDebt(id, plan.debt);
      if (plan.rows.length >= 2) {
        // the server cuts the schedule the same way and keeps the planned extra
        await setInstallments(
          id,
          rows.map((r) => ({
            date: r.date,
            amount: Number(r.amount.replace(/,/g, "")),
            way: r.way,
          })),
          note,
        );
      } else {
        // cut down to one payment: one date + the planned extra
        const one = plan.rows[0] ?? rows[0]!;
        await setCustomerDue(id, one.date || null, one.way);
        await setPlanExtra(id, plan.extra, plan.way);
      }
      toast.success(
        "اتحفظ جدول الدفعات" +
          (plan.extra > 0
            ? ` — ومتوقع ${formatMoney(plan.extra, currency)} زيادة رصيد للعميل`
            : "") +
          (plan.debt > 0 ? ` — و${formatMoney(plan.debt, currency)} مديونية على العميل` : ""),
      );
      await qc.invalidateQueries({ queryKey: ["hb", "installments"] });
      setEdit(false);
      onDone();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "تعذر الحفظ");
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="space-y-2">
      {sched && (
        <ol className="divide-y rounded-lg border bg-background" aria-label="دفعات العميل">
          {sched.items.map((r, i) => (
            <li key={r.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2">
              <span className="grid size-6 place-items-center rounded-full bg-muted text-xs font-semibold">
                {i + 1}
              </span>
              <span className={cn("tabular-nums", r.status === "late" && "text-bad")}>
                {shortDay(r.date)}
              </span>
              <b className="tabular-nums">{formatMoney(r.amount, sched.currency)}</b>
              <span className="text-muted-foreground">{restWayLabel(r.way)}</span>
              {r.status === "partial" && (
                <span className="text-xs text-muted-foreground tabular-nums">
                  فاضل {formatMoney(r.left, sched.currency)}
                </span>
              )}
              <span
                className={cn("ms-auto rounded-full px-2 py-0.5 text-xs", STATUS[r.status]?.cls)}
              >
                {r.status === "paid" && <CheckCircle2 className="me-1 inline size-3" />}
                {STATUS[r.status]?.label}
              </span>
            </li>
          ))}
        </ol>
      )}
      {canEdit && !edit && sched && left > 0 && (
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="outline" className="h-8" onClick={() => setEdit(true)}>
            عدّل الدفعات
          </Button>
          <Button size="sm" variant="ghost" className="h-8" onClick={onOneDate}>
            رجّعها دفعة واحدة
          </Button>
        </div>
      )}
      {canEdit && edit && (
        <div className="space-y-2 rounded-lg border bg-background p-3">
          <p className="text-xs text-muted-foreground">
            {sched?.items.some((r) => r.status === "paid")
              ? "الدفعات اللي اتدفعت بتفضل زي ما هي — قسّم الباقي:"
              : "قسّم اللي على العميل:"}
          </p>
          <InstallmentsEditor
            rows={rows}
            onRows={setRows}
            total={left}
            currency={currency}
            today={today}
            start={start}
            allowExtra
            allowLess
          />
          <PlanExtraNote
            extra={plan.extra}
            money={(n) => formatMoney(n, currency)}
            customerName=""
          />
          <PlanDebtNote debt={plan.debt} money={(n) => formatMoney(n, currency)} customerName="" />
          <Input
            aria-label="سبب التعديل"
            placeholder="سبب التعديل (اختياري)"
            className="h-9"
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
          {err && <p className="text-xs text-warn">{err}</p>}
          <div className="flex gap-2">
            <Button
              size="sm"
              className="h-8"
              disabled={busy || Boolean(err)}
              onClick={() => void save()}
            >
              احفظ الدفعات
            </Button>
            <Button
              size="sm"
              variant="ghost"
              className="h-8"
              onClick={() => (sched ? setEdit(false) : onOneDate())}
            >
              إلغاء
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

export function CustomerDue({
  id,
  due,
  outstanding,
  currency,
  canEdit,
  onDone,
  ids,
  start,
  debt = 0,
}: {
  /** the part of what is left with no date: the customer's debt (owner 2026-12-16) */
  debt?: number;
  /** the trip's first day (spreading instalments) */
  start?: string | undefined;
  /** every service of the booking gets the same date (the booking page) */
  ids?: readonly string[];
  id: string;
  due: { date: string | null; way: string } | null | undefined;
  outstanding: number;
  currency: string;
  canEdit: boolean;
  onDone: () => void;
}) {
  const [edit, setEdit] = useState(false);
  const [date, setDate] = useState(due?.date ?? "");
  const [way, setWay] = useState(due?.way ?? "");
  // «هيدفع كام؟» (owner 2026-12-16): empty = as it is; more = the planned extra (his balance once paid); less = the
  // rest stays the customer's debt with no date
  const [amount, setAmount] = useState("");
  const [busy, setBusy] = useState(false);
  const [splitting, setSplitting] = useState(false);
  const qc = useQueryClient();
  const sched = useQuery(installmentsQuery(id)).data ?? null;
  if (outstanding <= 0 && !due?.date && !sched) return null;
  const today = todayCairo();
  const late = sched
    ? sched.late_count > 0
    : Boolean(due?.date && due.date < today && outstanding - debt > 0.005);
  const typed = amount.trim() === "" ? null : Number(amount.replace(/,/g, ""));
  const extra =
    typed !== null && Number.isFinite(typed) && typed > outstanding
      ? Math.round((typed - Math.max(0, outstanding)) * 100) / 100
      : 0;
  const lessDebt =
    typed !== null && Number.isFinite(typed) && typed >= 0 && typed < outstanding
      ? Math.round((outstanding - typed) * 100) / 100
      : 0;
  const save = async () => {
    if (typed !== null && (!Number.isFinite(typed) || typed < 0)) {
      toast.error("اكتب المبلغ رقم موجب — أو سيبه فاضي");
      return;
    }
    if (extra > 0 && !way) {
      toast.error("اختار الزيادة هتتدفع إزاي");
      return;
    }
    setBusy(true);
    try {
      const all = ids?.length ? ids : [id];
      if (typed !== null) await setPlanDebt(id, lessDebt);
      for (const x of all) await setCustomerDue(x, date || null, way);
      if (typed !== null) {
        // the planned extra sits on the last service; the others lose any older one
        const last = all[all.length - 1];
        for (const x of all) await setPlanExtra(x, x === last ? extra : 0, x === last ? way : null);
      }
      toast.success(
        "اتحفظ ميعاد الدفع" +
          (extra > 0 ? ` — ومتوقع ${formatMoney(extra, currency)} زيادة رصيد للعميل` : "") +
          (lessDebt > 0 ? ` — و${formatMoney(lessDebt, currency)} مديونية على العميل` : ""),
      );
      setAmount("");
      setEdit(false);
      await qc.invalidateQueries({ queryKey: ["hb", "installments"] });
      onDone();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "تعذر الحفظ");
    } finally {
      setBusy(false);
    }
  };
  return (
    <div
      className={cn(
        "space-y-2 rounded-lg border p-3 text-sm",
        late ? "border-bad/50 bg-bad/5" : "bg-muted/30",
      )}
    >
      <div className="flex flex-wrap items-center gap-2">
        <CalendarClock className={cn("size-4", late ? "text-bad" : "text-primary")} />
        <span className="font-medium">العميل هيدفع</span>
        {outstanding > 0 && <b className="tabular-nums">{formatMoney(outstanding, currency)}</b>}
        {debt > 0 && outstanding > 0 && (
          <span className="text-xs text-warn">
            (منها {formatMoney(Math.min(debt, outstanding), currency)} مديونية من غير ميعاد)
          </span>
        )}
        {sched ? (
          <span>
            على {sched.items.length} دفعات
            {sched.next ? ` · الجاية ${shortDay(sched.next.date)}` : " · كلها اتدفعت"}
          </span>
        ) : (
          <span>
            {due?.date ? `يوم ${shortDay(due.date)}` : "— مفيش ميعاد متحدد"}
            {due?.way ? ` · ${restWayLabel(due.way)}` : ""}
          </span>
        )}
        {late && (
          <span className="font-semibold text-bad">
            {sched
              ? `${sched.late_count === 1 ? "دفعة" : `${sched.late_count} دفعات`} فات ميعادها (${formatMoney(sched.late_amount, sched.currency)})`
              : "فات ميعاده"}
          </span>
        )}
        {canEdit && !edit && !sched && !splitting && (
          <div className="ms-auto flex gap-1.5">
            {outstanding > 0 && (
              <Button
                size="sm"
                variant="outline"
                className="h-7"
                onClick={() => setSplitting(true)}
              >
                <Split className="size-3.5" /> قسّمها على دفعات
              </Button>
            )}
            <Button size="sm" variant="outline" className="h-7" onClick={() => setEdit(true)}>
              غيّر
            </Button>
          </div>
        )}
      </div>
      {(sched || splitting) && !edit && (
        <Schedule
          key={sched ? sched.items.map((r) => `${r.id}:${r.left}`).join("|") : "new"}
          id={id}
          sched={sched}
          outstanding={outstanding}
          currency={currency}
          debt={debt}
          canEdit={canEdit && (sched?.can_edit ?? true)}
          start={start}
          onDone={() => {
            setSplitting(false);
            onDone();
          }}
          onOneDate={() => {
            setSplitting(false);
            setEdit(Boolean(sched));
          }}
        />
      )}
      {edit && (
        <div className="flex flex-wrap items-end gap-2">
          <Input
            aria-label="تاريخ الدفع"
            type="date"
            dir="ltr"
            min={today}
            className="h-9 w-44"
            value={date}
            onChange={(e) => setDate(e.target.value)}
          />
          <NativeSelect
            aria-label="هيدفع إزاي"
            className="h-9 w-40"
            value={way}
            onChange={(e) => setWay(e.target.value)}
          >
            <option value="">من غير تحديد</option>
            {REST_WAYS.map((w) => (
              <option key={w.key} value={w.key}>
                {w.label}
              </option>
            ))}
          </NativeSelect>
          {outstanding > 0 && (
            <Input
              aria-label="هيدفع كام؟"
              inputMode="decimal"
              dir="ltr"
              className="h-9 w-36"
              placeholder={`هيدفع كام؟ (${outstanding})`}
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
            />
          )}
          <Button size="sm" className="h-9" disabled={busy} onClick={() => void save()}>
            {sched ? "احفظ دفعة واحدة" : "احفظ"}
          </Button>
          <Button size="sm" variant="ghost" className="h-9" onClick={() => setEdit(false)}>
            إلغاء
          </Button>
          {outstanding > 0 && (
            <p className="w-full text-xs text-muted-foreground">
              فاضي = زي ما هو. لو كتبت أكتر، الزيادة هتتحط رصيد للعميل لما يدفعها. لو كتبت أقل،
              الفرق بيفضل مديونية على العميل من غير ميعاد.
            </p>
          )}
          <div className="w-full">
            <PlanExtraNote extra={extra} money={(n) => formatMoney(n, currency)} customerName="" />
            <PlanDebtNote debt={lessDebt} money={(n) => formatMoney(n, currency)} customerName="" />
          </div>
        </div>
      )}
    </div>
  );
}
