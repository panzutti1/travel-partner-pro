// «دفعات فات ميعادها»: customer instalments past their date and not fully paid — a warning only
// (owner 2026-11-18), shown in «تحصيل الحجوزات» and the GM desk. Data: public.installments_late().
import { CustomerLink } from "@/features/customers/CustomerLink";
import { AlarmClock } from "lucide-react";
import { formatMoney } from "@/features/operations/model";
import { restWayLabel } from "@/features/new-booking/payment";
import { shortDay } from "@/features/new-booking/facts";
import type { LateInstallment } from "./api";

export const lateDays = (n: number) => (n === 1 ? "من يوم" : n === 2 ? "من يومين" : `من ${n} يوم`);

export function LateInstallmentsList({
  rows,
  onOpen,
  title = "دفعات فات ميعادها",
}: {
  rows: readonly LateInstallment[];
  onOpen: (reservationId: string) => void;
  title?: string;
}) {
  if (!rows.length) return null;
  return (
    <section className="mb-4 rounded-2xl border border-bad/40 bg-bad/5 p-3" aria-label={title}>
      <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold text-bad">
        <AlarmClock className="size-4" /> {title} ({rows.length})
      </h3>
      <ul className="divide-y divide-bad/15">
        {rows.map((r) => (
          <li key={r.reservation_id}>
            <button
              type="button"
              onClick={() => onOpen(r.reservation_id)}
              className="flex w-full flex-wrap items-center gap-x-3 gap-y-1 rounded-lg px-2 py-2 text-start text-sm hover:bg-bad/10"
            >
              <span className="font-mono text-xs">{r.ref}</span>
              <span className="font-medium">
                {r.customer ? (
                  <CustomerLink reservation={r.reservation_id} name={r.customer} />
                ) : (
                  "—"
                )}
              </span>
              <span className="text-muted-foreground">
                {r.late_count === 1 ? "دفعة" : `${r.late_count} دفعات`} · ميعادها{" "}
                {shortDay(r.first_date)} ({lateDays(r.days)}) · {restWayLabel(r.way)}
              </span>
              <b className="ms-auto tabular-nums text-bad">
                {formatMoney(r.late_amount, r.currency)}
              </b>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
