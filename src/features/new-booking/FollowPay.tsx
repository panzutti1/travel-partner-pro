// «الدفع» on the booking's page: while anything is still owed the form is always there, so the team
// records what the customer pays at any time — before or after the payment date — for the whole booking
// (public.booking_group_pay spreads it over the services, earliest first). The payment date sits beside it.
import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Banknote, CheckCircle2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { FormError } from "@/features/master-data/components";
import { formatMoney } from "@/features/operations/model";
import { newKey } from "@/features/finance/model";
import { hbKeys, type BookingDetail } from "@/features/hotel-bookings/api";
import { readPlan } from "@/features/payments/api";
import { ourShare } from "@/features/payments/SupplierCollectStrip";
import { extrasOf } from "./planned-rows";
import { CustomerDue } from "@/features/hotel-bookings/CustomerDue";
import { useAuth } from "@/lib/auth";
import { groupPay } from "./api";
import { PayNowFields, usePayment } from "./PaymentSection";
import { DueRows, PaidList } from "./PaidAndDue";
import {
  collectProblem,
  emptyPay,
  overpaid,
  payPayload,
  paySummary,
  type PayState,
} from "./payment";

export function FollowPay({
  anchor,
  members,
  only,
  onPaid,
}: {
  anchor: BookingDetail;
  members: readonly BookingDetail[];
  /** «كل الحجوزات» quick panel: just the dates of what is left, or just the payment form (in a dialog) */
  only?: "due" | "form";
  /** after a payment is recorded */
  onPaid?: () => void;
}) {
  const { allows } = useAuth();
  const qc = useQueryClient();
  const canPay = allows("hotel_bookings.manage") || allows("receipts.create");
  const live = members.filter((m) => m.stage !== "cancelled");
  const owedBy: Record<string, number> = {};
  for (const m of live) owedBy[m.currency] = (owedBy[m.currency] ?? 0) + Math.max(0, m.outstanding);
  // the currency still owed first (a booking is almost always one currency)
  const currency = Object.entries(owedBy).sort((a, b) => b[1] - a[1])[0]?.[0] ?? anchor.currency;
  const owed = Math.round((owedBy[currency] ?? 0) * 100) / 100;
  // the part of what is left that the hotel / supplier is planned to collect (owner 2026-12-18: paid to us
  // instead, it goes on the booking and comes off the supplier's part — like «المدفوعات»)
  // what was planned above what is left (kept apart on the plans): shown back as typed (owner 2026-12-18)
  const extras = extrasOf(
    live
      .filter((m) => m.currency === currency)
      .map((m) => ({ reservation_id: m.reservation_id, plan: readPlan(m.payment_plan) })),
  );
  const atSupplier =
    Math.round(
      live.filter((m) => m.currency === currency).reduce((n, m) => n + ourShare(m).atSupplier, 0) *
        100,
    ) / 100;
  const [pay, setPay] = useState<PayState>(() => ({ ...emptyPay(), now: true }));
  const [key, setKey] = useState(newKey);
  const [error, setError] = useState("");
  const state = usePayment([], [], pay, anchor.customer.id, currency);
  const s = paySummary([], pay, currency, state.available, state.fx);
  const problem = collectProblem(pay, owed, currency, state.available, state.fx);
  const save = useMutation({
    mutationFn: () => {
      if (problem) throw new Error(problem);
      const { group } = payPayload([], pay, currency, state.available, state.fx, state.cashMethod);
      return groupPay(key, anchor.reservation_id, group);
    },
    onSuccess: (r) => {
      const rec =
        (r as { receipts?: { extra?: number; supplier_part?: number }[] } | null)?.receipts ?? [];
      const extra = rec.reduce((n, x) => n + Number(x.extra ?? 0), 0);
      const fromSupplier = rec.reduce((n, x) => n + Number(x.supplier_part ?? 0), 0);
      const parts = [
        fromSupplier > 0.005
          ? `${formatMoney(fromSupplier, currency)} اتشالت من اللي كان هيتدفع عند المورد`
          : "",
        extra > 0.005
          ? `${formatMoney(extra, currency)} زيادة اتحطت رصيد لـ${anchor.customer.name}`
          : "",
      ].filter(Boolean);
      toast.success(
        parts.length ? `اتسجلت الدفعة — ${parts.join(" · ")}` : "اتسجلت الدفعة على الحجز",
      );
      setPay({ ...emptyPay(), now: true });
      setKey(newKey());
      setError("");
      void qc.invalidateQueries({ queryKey: hbKeys.all });
      onPaid?.();
    },
    onError: (e) => setError(e instanceof Error ? e.message : "تعذر تسجيل الدفعة"),
  });
  const ids = live.filter((m) => m.outstanding > 0).map((m) => m.reservation_id);

  const paidMsg = (
    <p className="flex items-center gap-2 rounded-lg border border-good/30 bg-good/5 px-4 py-3 text-sm">
      <CheckCircle2 className="size-4 text-good" />
      العميل دفع كل اللي عليه.
    </p>
  );
  const dueBlock = (
    <>
      {canPay ? (
        <DueRows
          anchor={anchor.reservation_id}
          ids={ids}
          owed={owed}
          debt={Math.max(0, ...live.map((m) => readPlan(m.payment_plan)?.debt_left ?? 0))}
          extras={extras}
          currency={currency}
          due={
            live.find((m) => m.outstanding > 0 && m.customer_due?.date)?.customer_due ??
            anchor.customer_due
          }
          start={
            live
              .map((m) => m.check_in)
              .filter(Boolean)
              .sort()[0]
          }
        />
      ) : (
        <CustomerDue
          id={anchor.reservation_id}
          ids={ids}
          due={
            live.find((m) => m.outstanding > 0 && m.customer_due?.date)?.customer_due ??
            anchor.customer_due
          }
          outstanding={owed}
          extras={extras}
          currency={currency}
          canEdit={canPay}
          onDone={() => void qc.invalidateQueries({ queryKey: hbKeys.all })}
        />
      )}
    </>
  );
  const formBlock = (
    <>
      {canPay && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm font-medium">سجّل دفعة — العميل دفع؟ حتى لو قبل ميعادها</p>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() =>
                setPay({
                  ...pay,
                  cash: { ...pay.cash, amount: "" },
                  balance: "",
                  transfer: { ...pay.transfer, amount: String(owed) },
                })
              }
            >
              الباقي كله ({formatMoney(owed, currency)})
            </Button>
          </div>
          <PayNowFields
            pay={pay}
            onPay={setPay}
            state={state}
            currency={currency}
            customerName={anchor.customer.name}
            total={owed}
            balanceAllowed={allows("customer_credit.apply")}
          />
          <div className="flex flex-wrap items-center gap-3">
            <Button
              type="button"
              disabled={save.isPending || Boolean(problem)}
              onClick={() => {
                setError("");
                save.mutate();
              }}
            >
              <Banknote className="size-4" />
              {save.isPending
                ? "جارٍ التسجيل…"
                : `سجّل الدفعة${s.now > 0 ? ` ${formatMoney(s.now, currency)}` : ""}`}
            </Button>
            {s.now > 0 && s.now < owed && (
              <span className="text-xs text-muted-foreground tabular-nums">
                هيفضل {formatMoney(owed - s.now, currency)}
              </span>
            )}
            {problem && s.now > 0 && (
              <span className="text-xs text-muted-foreground">⟵ {problem}</span>
            )}
          </div>
          {atSupplier > 0 && Math.min(s.now, owed) - (owed - atSupplier) > 0.05 && (
            <p className="rounded-lg border border-warn/50 bg-warn/15 p-3 text-sm">
              المبلغ ده أكتر من اللي علينا نحصّله ({formatMoney(owed - atSupplier, currency)}) بـ{" "}
              <b className="tabular-nums">
                {formatMoney(Math.min(s.now, owed) - (owed - atSupplier), currency)}
              </b>{" "}
              — هيتسجل إنه اتدفع لينا ويتشال من اللي متفق يتدفع عند المورد.
            </p>
          )}
          {overpaid(s.now, owed) > 0 && (
            <p className="rounded-lg border border-warn/50 bg-warn/15 p-3 text-sm font-medium">
              ⚠ المبلغ ده أكبر من الباقي على الحجز ({formatMoney(owed, currency)}) — فيه{" "}
              <b className="tabular-nums">{formatMoney(overpaid(s.now, owed), currency)}</b> زيادة
              هتتحط رصيد لـ{anchor.customer.name} عندنا (يتصرف له في أي وقت).
            </p>
          )}
          <FormError message={error} />
          <p className="text-xs text-muted-foreground">
            الدفعة بتتوزع على خدمات الحجز (الأقرب ميعادًا الأول) وبتنزل من أقرب دفعة فوق. التحويل
            بيستنى تأكيد الحسابات، وإيصاله بيظهر جنبه في «اللي اتدفع».
          </p>
        </div>
      )}
    </>
  );
  if (only) return owed <= 0 ? paidMsg : only === "due" ? dueBlock : formBlock;

  return (
    <section
      aria-label="الدفع"
      className="vx-card scroll-mt-24 space-y-4 rounded-2xl border bg-card p-5 shadow-sm"
    >
      <div className="flex flex-wrap items-center gap-2">
        <span className="grid size-8 place-items-center rounded-lg bg-primary/10 text-primary">
          <Banknote className="size-4" />
        </span>
        <h2 className="font-semibold">الدفع</h2>
        {owed > 0 ? (
          <span className="rounded-full bg-bad/10 px-2 py-0.5 text-xs font-semibold text-bad tabular-nums">
            باقي {formatMoney(owed, currency)}
          </span>
        ) : (
          <span className="rounded-full bg-good/15 px-2 py-0.5 text-xs font-semibold text-good">
            الحجز خالص
          </span>
        )}
        {Object.entries(owedBy)
          .filter(([c, v]) => c !== currency && v > 0)
          .map(([c, v]) => (
            <span key={c} className="text-xs text-muted-foreground tabular-nums">
              + {formatMoney(v, c)}
            </span>
          ))}
      </div>

      {/* every payment made, then what is left (owner 2026-12-05) */}
      <PaidList members={members} />
      {owed <= 0 ? (
        paidMsg
      ) : (
        <>
          {dueBlock}
          {formBlock}
        </>
      )}
    </section>
  );
}
