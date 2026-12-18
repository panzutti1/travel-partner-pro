// One payment-plan editor for the booking file, quick panel and check-in payment section.
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { CalendarClock, CheckCircle2, Split } from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatMoney } from "@/features/operations/model";
import { cn } from "@/lib/utils";
import { CollectionDueEditor } from "@/features/new-booking/CollectionDueEditor";
import type { PlannedExtra } from "@/features/new-booking/planned-rows";
import { restWayLabel, type Installment } from "@/features/new-booking/payment";
import { shortDay } from "@/features/new-booking/facts";
import { installmentsQuery, type Installments } from "./api";

export const rowsToEdit = (s: Installments): Installment[] =>
  s.items
    .filter((r) => r.left > 0)
    .map((r, i) => ({
      key: i + 1,
      date: r.date,
      amount: String(r.left),
      way: r.way,
      ...(r.targets?.length
        ? {
            targets: r.targets
              .filter((t) => t.left > 0)
              .map((t) => ({
                key: t.reservation_id,
                amount: String(t.left),
                supplierId: t.supplier_id,
              })),
          }
        : {}),
    }));

export function CustomerDue({
  id,
  due,
  outstanding,
  currency,
  canEdit,
  onDone,
  start,
  debt = 0,
  extras = [],
}: {
  id: string;
  due: { date: string | null; way: string } | null | undefined;
  outstanding: number;
  currency: string;
  canEdit: boolean;
  onDone: () => void;
  ids?: readonly string[];
  start?: string | undefined;
  debt?: number;
  /** amounts planned above what is left (they become his balance when paid) */
  extras?: readonly PlannedExtra[];
}) {
  const [edit, setEdit] = useState(false);
  const q = useQuery(installmentsQuery(id));
  const sched = q.data;
  if (outstanding <= 0 && !due?.date && !sched) return null;
  return (
    <section className="min-w-0 space-y-2 rounded-lg border bg-muted/30 p-3 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <CalendarClock className="size-4 text-primary" />
        <span className="font-medium">العميل هيدفع</span>
        {outstanding > 0 && <b className="tabular-nums">{formatMoney(outstanding, currency)}</b>}
        {debt > 0 && (
          <span className="text-xs text-warn">
            منها {formatMoney(debt, currency)} مديونية من غير ميعاد
          </span>
        )}
        {extras.reduce((n, x) => n + x.amount, 0) > 0.005 && (
          <span className="text-xs text-good">
            +{" "}
            {formatMoney(
              extras.reduce((n, x) => n + x.amount, 0),
              currency,
            )}{" "}
            زيادة هتبقى رصيد ليه لما يدفعها
          </span>
        )}
        {sched ? (
          <span>على {sched.items.length} دفعات</span>
        ) : (
          <span>
            {due?.date ? shortDay(due.date) : "مفيش ميعاد محدد"}
            {due?.way ? ` · ${restWayLabel(due.way)}` : ""}
          </span>
        )}
        {canEdit && !edit && outstanding > 0 && (
          <Button size="sm" variant="outline" className="ms-auto" onClick={() => setEdit(true)}>
            <Split className="size-3.5" />
            {sched ? "عدّل الدفعات" : "غيّر مواعيد وتوزيع الدفع"}
          </Button>
        )}
      </div>
      {q.isError && <p className="text-bad">تعذر تحميل جدول الدفعات</p>}
      {sched && !edit && (
        <ol aria-label="دفعات العميل" className="divide-y rounded-lg border bg-background">
          {sched.items.map((r, i) => (
            <li key={r.id} className="flex flex-wrap items-center gap-2 px-3 py-2">
              <span className="text-muted-foreground">{i + 1}</span>
              <span>{shortDay(r.date)}</span>
              <b className="tabular-nums">{formatMoney(r.amount, sched.currency)}</b>
              <span>
                {restWayLabel(r.way)}
                {r.targets?.length
                  ? ` · ${[...new Set(r.targets.map((t) => t.supplier_name))].join("، ")}`
                  : ""}
              </span>
              <span
                className={cn(
                  "ms-auto text-xs",
                  r.status === "paid"
                    ? "text-good"
                    : r.status === "late"
                      ? "text-bad"
                      : "text-muted-foreground",
                )}
              >
                {r.status === "paid" ? (
                  <>
                    <CheckCircle2 className="me-1 inline size-3" />
                    اتدفعت
                  </>
                ) : (
                  `${r.status === "late" ? "فات ميعادها — " : ""}فاضل ${formatMoney(r.left, sched.currency)}`
                )}
              </span>
            </li>
          ))}
        </ol>
      )}
      {edit && (
        <>
          <CollectionDueEditor
            anchor={id}
            owed={outstanding}
            currency={currency}
            due={due}
            debt={debt}
            extras={extras}
            start={start}
            onDone={() => {
              setEdit(false);
              onDone();
            }}
          />
          <Button size="sm" variant="ghost" onClick={() => setEdit(false)}>
            إلغاء
          </Button>
        </>
      )}
    </section>
  );
}
