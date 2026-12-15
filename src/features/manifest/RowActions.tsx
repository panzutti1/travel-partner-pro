// Quick actions on a row of «كشف الوصول» (owner 2026-11-21): «تم التسكين» (with what the customer still owes and
// when it will be collected), «إلغاء» (the booking's usual cancel dialog: reason, fees, what goes back) and
// «تعديل الحجز كله» (the booking page in a window, owner 2026-11-27). Every action needs a written reason or note.
import { useEffect, useState } from "react";
import { readCollected, SupplierCollectField } from "@/features/payments/SupplierCollect";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, CheckCircle2, LoaderCircle } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { ErrorBox, Loading, NativeSelect } from "@/components/app/ui";
import { dateAr, formatMoney } from "@/features/operations/model";
import { todayCairo } from "@/features/finance/model";
import { checkIn, detailQuery, hbKeys, setCustomerDue } from "@/features/hotel-bookings/api";
import { CancelDialog } from "@/features/hotel-bookings/Pipeline";
import {
  CheckInGuardPanel,
  restNote,
  useCheckInGuard,
} from "@/features/hotel-bookings/CheckInGuard";
import { REST_WAYS, restWayLabel } from "@/features/new-booking/payment";
import { manifestKeys } from "./api";
import { checkInProblem, type ManifestRow } from "./model";

export function CheckInDialog({ row, onClose }: { row: ManifestRow; onClose: () => void }) {
  const qc = useQueryClient();
  const today = todayCairo();
  const guardEarly = useCheckInGuard(row.reservation_id);
  // the booking as it is now (a payment recorded in this dialog shows at once); the part the customer pays
  // the hotel directly is NOT owed to us (owner 2026-11-24)
  const outstanding = guardEarly.b?.outstanding ?? row.outstanding;
  const toHotel = row.at_hotel_recorded ? 0 : Math.min(row.at_hotel, Math.max(outstanding, 0));
  const oursLeft = Math.max(0, Math.round((outstanding - toHotel) * 100) / 100);
  const owes = outstanding > 0.005;
  const [note, setNote] = useState("");
  const [date, setDate] = useState("");
  const [way, setWay] = useState(row.pay_way ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const guard = guardEarly;
  const service = row.kind !== "hotel";
  const canCollect = owes && !row.at_hotel_recorded;
  // how much he paid at the supplier: always asked (owner 2026-12-07) — more than what is left = his balance
  // «العميل دفع الناقص عند الفندق» ticked: the same field, starting at what is missing, and he may have paid more
  const askCollect = guard.pool.shortfall <= 0 || guard.atMorad;
  const [collected, setCollected] = useState(
    canCollect && row.at_hotel > 0 ? String(Math.min(row.at_hotel, row.outstanding)) : "",
  );
  useEffect(() => {
    if (guard.atMorad && guard.atMoradAmount > 0) setCollected(String(guard.atMoradAmount));
  }, [guard.atMorad, guard.atMoradAmount]);
  // the extra planned at the supplier (owner 2026-12-15) starts in the field too — it becomes his balance
  useEffect(() => {
    if (!(guard.hotelExtra > 0) || guard.atMorad) return;
    const base = canCollect && row.at_hotel > 0 ? Math.min(row.at_hotel, row.outstanding) : 0;
    setCollected((v) =>
      v === "" || Number(v) === base
        ? String(Math.round((base + guard.hotelExtra) * 100) / 100)
        : v,
    );
  }, [guard.hotelExtra, guard.atMorad, canCollect, row.at_hotel, row.outstanding]);

  async function go() {
    if (!guard.gate.ok) {
      setError(guard.gate.reason);
      return;
    }
    const p = checkInProblem(row, note, date, today);
    if (p) {
      setError(p);
      return;
    }
    let got: number | null = null;
    try {
      got = askCollect ? readCollected(collected, outstanding, row.currency, true) : null;
      if (guard.atMoradAmount > 0 && (got ?? 0) < guard.atMoradAmount - 0.005)
        throw new Error(
          `العميل لازم يكون دفع عند ${service ? "المورد" : "الفندق"} على الأقل ${formatMoney(guard.atMoradAmount, row.currency)} (الناقص)`,
        );
    } catch (e) {
      setError(e instanceof Error ? e.message : "مبلغ غلط");
      return;
    }
    const left = Math.round((outstanding - (got ?? 0)) * 100) / 100;
    const extra = Math.round(((got ?? 0) - Math.max(outstanding, 0)) * 100) / 100;
    setBusy(true);
    setError("");
    try {
      await checkIn(
        row.reservation_id,
        [note.trim(), restNote(guard)].filter(Boolean).join(" — "),
        got,
      );
      if (left > 0.005 && date) await setCustomerDue(row.reservation_id, date, way);
      if (left > 0.005)
        toast.warning(
          `${service ? "اتنفذت الخدمة" : "اتأكد التسكين"} — لو سمحت حصّل الباقي ${formatMoney(left, row.currency)} من العميل` +
            (date ? ` يوم ${dateAr(date)}` : ""),
          { duration: 10000 },
        );
      else
        toast.success(
          (service ? "اتنفذت الخدمة والحجز اتقفل" : "اتأكد التسكين والحجز اتقفل") +
            (extra > 0.005
              ? ` — العميل دفع ${formatMoney(extra, row.currency)} زيادة، اتحطت رصيد لـ${row.customer}`
              : ""),
          extra > 0.005 ? { duration: 10000 } : {},
        );
      await qc.invalidateQueries({ queryKey: manifestKeys.all });
      void qc.invalidateQueries({ queryKey: hbKeys.all });
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : "تعذر تأكيد التسكين");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogTitle>
          {service ? "تم تنفيذ الخدمة" : "تم التسكين"} — {row.ref}
        </DialogTitle>
        <DialogDescription>
          {row.provider ?? ""} · بعد التأكيد مش هينفع تعديل الحجز.
          {row.at_hotel > 0 && !row.at_hotel_recorded
            ? ` المتفق إنه يتحصّل عند المورد ${formatMoney(row.at_hotel, row.currency)} — اكتب اللي اتحصّل فعلًا.`
            : ""}
        </DialogDescription>
        <div className="space-y-3">
          <CheckInGuardPanel g={guard} word={service ? "المورد" : "الفندق"} />
          {owes ? (
            <div className="space-y-3 rounded-xl border border-amber-500/50 bg-amber-500/10 p-3">
              <p className="flex items-start gap-2 text-sm font-semibold text-amber-900 dark:text-amber-200">
                <AlertTriangle className="mt-0.5 size-4 shrink-0" />
                {oursLeft > 0.005
                  ? `العميل لسه عليه لينا ${formatMoney(oursLeft, row.currency)} — سجّل الدفع من «المدفوعات» فوق قبل التسكين، أو حدّد هيدفعه إمتى وإزاي.`
                  : `مفيش علينا نحصّل حاجة من نصيبنا. العميل هيدفع ${formatMoney(toHotel, row.currency)} لـ${service ? "المورد" : "الفندق"} مباشرة — اكتب تحت اللي اتحصّل فعلًا.`}
              </p>
              <div className="grid gap-2 sm:grid-cols-2">
                <label className="space-y-1 text-sm">
                  <span>هيتحصّل إمتى؟ (اختياري)</span>
                  <Input
                    type="date"
                    min={today}
                    value={date}
                    onChange={(e) => setDate(e.target.value)}
                    dir="ltr"
                  />
                  {row.pay_date && !date && (
                    <span className="block text-xs text-muted-foreground">
                      الميعاد الحالي: {dateAr(row.pay_date)}
                      {row.pay_way ? ` · ${restWayLabel(row.pay_way)}` : ""}
                    </span>
                  )}
                </label>
                <label className="space-y-1 text-sm">
                  <span>هيدفعه إزاي؟</span>
                  <NativeSelect value={way} onChange={(e) => setWay(e.target.value)}>
                    <option value="">— مش محدد —</option>
                    {REST_WAYS.map((w) => (
                      <option key={w.key} value={w.key}>
                        {w.label}
                      </option>
                    ))}
                  </NativeSelect>
                </label>
              </div>
            </div>
          ) : (
            <p className="flex items-center gap-2 rounded-xl bg-good/10 p-3 text-sm text-good">
              <CheckCircle2 className="size-4" />
              العميل دافع كل حاجة — الحجز هيتقفل بعد التسكين.
            </p>
          )}
          {askCollect && (
            <SupplierCollectField
              value={collected}
              onChange={setCollected}
              outstanding={outstanding}
              currency={row.currency}
              word={service ? "المورد" : "الفندق"}
              planned={row.at_hotel_recorded ? 0 : row.at_hotel}
              paid={Math.round((row.due - Math.max(outstanding, 0)) * 100) / 100}
              customer={row.customer}
              already={row.at_hotel_recorded}
            />
          )}
          <label className="block space-y-1 text-sm">
            <span className="font-medium">ملاحظة التسكين</span>
            <Textarea
              value={note}
              onChange={(e) => setNote(e.target.value)}
              rows={2}
              maxLength={500}
              placeholder={owes ? "مثلًا: سكن، والباقي هيحوّله بكرة" : "مثلًا: سكن الساعة 3 العصر"}
            />
          </label>
          {error && <p className="text-sm text-bad">{error}</p>}
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={onClose} disabled={busy}>
              رجوع
            </Button>
            <Button onClick={() => void go()} disabled={busy || !guard.gate.ok}>
              {busy ? (
                <LoaderCircle className="size-4 animate-spin" />
              ) : (
                <CheckCircle2 className="size-4" />
              )}
              {service ? "تم التنفيذ" : "تم التسكين"}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** The booking's own cancel dialog (reason, fees, what goes back), loaded from the row. */
export function CancelById({
  reservationId,
  onClose,
}: {
  reservationId: string;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const q = useQuery(detailQuery(reservationId));
  if (!q.data)
    return (
      <Dialog open onOpenChange={(o) => !o && onClose()}>
        <DialogContent className="max-w-md">
          <DialogTitle>إلغاء الحجز</DialogTitle>
          <DialogDescription className="sr-only">بنحمّل الحجز</DialogDescription>
          {q.error ? <ErrorBox error={q.error} /> : <Loading label="بنحمّل الحجز" />}
        </DialogContent>
      </Dialog>
    );
  return (
    <CancelDialog
      b={q.data}
      onDone={() => {
        void qc.invalidateQueries({ queryKey: manifestKeys.all });
        void qc.invalidateQueries({ queryKey: hbKeys.all });
      }}
      onClose={onClose}
    />
  );
}
