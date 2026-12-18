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
import { CollectionDueEditor } from "./CollectionDueEditor";
import type { PlannedExtra } from "./planned-rows";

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
  extras = [],
}: {
  anchor: string;
  /** the booking's services that still owe something (they all get the date) */
  ids: readonly string[];
  owed: number;
  /** the part of what is left with no date: the customer's debt (owner 2026-12-16) */
  debt?: number;
  /** amounts planned above what is left, kept apart on the plans (owner 2026-12-18) */
  extras?: readonly PlannedExtra[];
  currency: string;
  due: { date: string | null; way: string } | null | undefined;
  start?: string | undefined;
}) {
  return (
    <CollectionDueEditor
      anchor={anchor}
      owed={owed}
      currency={currency}
      due={due}
      debt={debt}
      extras={extras}
      start={start}
    />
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
