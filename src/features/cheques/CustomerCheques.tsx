// The customer page's side of «الشيكات»: «استلام شيكات» with the other actions, and a strip showing what his
// cheques cover (the debt itself goes down only when a cheque clears — owner 2026-11-30).
import { useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { ScrollText } from "lucide-react";
import { Button } from "@/components/ui/button";
import { dateAr, formatMoney } from "@/features/operations/model";
import { todayCairo } from "@/features/finance/model";
import { receivablesQuery } from "@/features/receivables/api";
import { groupCustomers } from "@/features/receivables/model";
import type { CustomerBooking } from "@/features/customers/model";
import { chequesQuery } from "./api";
import { useChequeRights } from "./ChequeActions";
import { ReceiveChequesDialog, type ChequeTarget } from "./ReceiveCheques";
import { ALERT_LABEL, covered } from "./model";

/** The bookings still owing, then (finance / GM) the whole debt per currency. */
function useTargets(
  party: string,
  bookings: readonly CustomerBooking[],
  debt: boolean,
): ChequeTarget[] {
  const today = todayCairo();
  const rcv = useQuery({ ...receivablesQuery, enabled: debt });
  return useMemo(() => {
    const out: ChequeTarget[] = bookings
      .filter((b) => !b.cancelled && Number(b.owes) > 0.009)
      .map((b) => ({
        reservation: b.reservation_id,
        label: `الحجز ${b.ref}${b.title ? ` — ${b.title}` : ""}`,
        currency: b.currency,
        owed: Number(b.owes),
      }));
    if (debt)
      for (const d of groupCustomers(
        (rcv.data ?? []).filter((r) => r.customer_id === party),
        [],
        today,
      ))
        if (d.total > 0.009)
          out.push({
            reservation: null,
            label: `المديونية كلها (${d.currency})`,
            currency: d.currency,
            owed: d.total,
          });
    return out;
  }, [bookings, debt, rcv.data, party, today]);
}

export function ChequesButton({
  party,
  name,
  bookings,
}: {
  party: string;
  name: string;
  bookings: readonly CustomerBooking[];
}) {
  const r = useChequeRights();
  const [open, setOpen] = useState(false);
  const targets = useTargets(party, bookings, r.debt);
  if (!r.register) return null;
  return (
    <>
      <Button
        variant="outline"
        onClick={() => setOpen(true)}
        disabled={targets.length === 0}
        title={targets.length === 0 ? "مفيش على العميل فلوس تتغطي بشيكات" : undefined}
      >
        <ScrollText className="size-4" /> استلام شيكات
      </Button>
      {open && (
        <ReceiveChequesDialog
          party={party}
          name={name}
          targets={targets}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}

export function ChequesStrip({ party }: { party: string }) {
  const r = useChequeRights();
  const can = r.register || r.manage || r.gm || r.debt;
  const list = useQuery({ ...chequesQuery("", party, ""), enabled: can && Boolean(party) });
  const rows = useMemo(() => covered(list.data ?? []), [list.data]);
  if (!can || rows.length === 0) return null;
  const urgent = (list.data ?? []).filter((c) => c.alert && c.alert !== "deposit_soon");
  return (
    <div className="rounded-xl border border-sky-500/30 bg-sky-500/5 p-3 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="flex items-center gap-1.5 font-semibold">
          <ScrollText className="size-4 text-sky-600" /> مغطاة بشيكات
        </p>
        <Link
          to={"/cheques" as never}
          className="text-xs text-primary underline-offset-2 hover:underline"
        >
          كل الشيكات
        </Link>
      </div>
      <ul className="mt-1 space-y-1">
        {rows.map((x) => (
          <li key={x.currency}>
            <b className="num">{formatMoney(x.amount, x.currency)}</b> في {x.count} شيك
            {x.next && (
              <span className="text-muted-foreground">
                {" "}
                · أقرب شيك {dateAr(x.next.due_date)} ({formatMoney(x.next.amount, x.currency)})
              </span>
            )}
            {x.bounced > 0 && (
              <span className="text-red-600">
                {" "}
                · وشيكات مرتدة (مش محسوبة) {formatMoney(x.bounced, x.currency)}
              </span>
            )}
          </li>
        ))}
      </ul>
      <p className="mt-1 text-xs text-muted-foreground">
        المديونية فوق لسه شاملاهم — بتقل لما كل شيك يتصرف. الشيك المرتد مش بيتحسب تغطية.
      </p>
      {urgent.length > 0 && (
        <ul className="mt-1 text-xs text-amber-700 dark:text-amber-300">
          {urgent.slice(0, 4).map((c) => (
            <li key={c.id}>
              {c.cheque_no} ({c.bank}) — {ALERT_LABEL[c.alert!]}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
