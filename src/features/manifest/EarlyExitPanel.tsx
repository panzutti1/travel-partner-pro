// «خروج مبكر» لغرفة سكنت (owner 2026-11-22): الموظف يحدد يوم الخروج الفعلي، والنظام يحسب الليالي اللي اتخصمت
// وسعرها، والموظف يكتب السبب وغرامة الفندق وغرامة العميل. الطلب بيروح للمدير العام وبيتنفذ أول ما يوافق.
import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { LoaderCircle } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { dateAr, formatMoney } from "@/features/operations/model";
import {
  RefundPanel,
  emptyRefund,
  refundPayload,
  refundProblem,
} from "@/features/new-booking/RefundPanel";
import type { RefundInput } from "@/features/new-booking/RefundPanel";
import {
  earlyExitQuote,
  manifestKeys,
  requestEarlyExit,
  type EarlyExitQuote,
  type RoomArrival,
} from "./api";

function addDays(iso: string, n: number) {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export function EarlyExitPanel({
  id,
  room,
  checkIn,
  checkOut,
  currency,
  customerId,
  onDone,
}: {
  id: string;
  room: RoomArrival;
  checkIn: string;
  checkOut: string;
  currency: string;
  customerId: string;
  onDone: () => void;
}) {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [newOut, setNewOut] = useState(addDays(checkOut, -1));
  const [hotelFee, setHotelFee] = useState("");
  const [custFee, setCustFee] = useState("");
  const [reason, setReason] = useState("");
  const [refund, setRefund] = useState<RefundInput>(emptyRefund);
  const [quote, setQuote] = useState<EarlyExitQuote | null>(null);
  const [qErr, setQErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!open || newOut <= checkIn || newOut >= checkOut) {
      setQuote(null);
      return;
    }
    let live = true;
    setQErr("");
    earlyExitQuote(id, room.room_type_id, room.unit_idx, newOut)
      .then((q) => live && setQuote(q))
      .catch((e: unknown) => {
        if (live) {
          setQuote(null);
          setQErr(e instanceof Error ? e.message : "تعذر الحساب");
        }
      });
    return () => {
      live = false;
    };
  }, [open, newOut, id, room.room_type_id, room.unit_idx, checkIn, checkOut]);

  const cf = Number(custFee) || 0;
  const back = quote ? Math.max(0, quote.paid - (quote.due - quote.cut_sell + cf)) : 0;

  async function send() {
    setError("");
    if (!quote) return setError("اختار يوم خروج صحيح");
    if (reason.trim().length < 3) return setError("اكتب سبب الخروج المبكر");
    if (cf > quote.cut_sell) return setError("غرامة العميل أكبر من سعر الليالي اللي اتخصمت");
    if (back > 0.005) {
      const p = refundProblem(refund);
      if (p) return setError(p);
    }
    setBusy(true);
    try {
      await requestEarlyExit({
        id,
        roomType: room.room_type_id,
        unit: room.unit_idx,
        newOut,
        hotelFee: Number(hotelFee) || 0,
        customerFee: cf,
        reason: reason.trim(),
        refund: back > 0.005 ? refundPayload(refund) : null,
      });
      toast.success("اتبعت طلب الخروج المبكر للمدير العام");
      void qc.invalidateQueries({ queryKey: manifestKeys.all });
      onDone();
    } catch (e) {
      setError(e instanceof Error ? e.message : "تعذر الإرسال");
    } finally {
      setBusy(false);
    }
  }

  if (!open)
    return (
      <Button variant="outline" onClick={() => setOpen(true)}>
        خروج مبكر للغرفة دي
      </Button>
    );
  return (
    <div className="space-y-3 rounded-xl border p-3 text-sm">
      <h4 className="font-semibold">خروج مبكر — {room.name}</h4>
      <label className="block space-y-1 font-medium">
        يوم الخروج الفعلي
        <Input
          type="date"
          min={addDays(checkIn, 1)}
          max={addDays(checkOut, -1)}
          value={newOut}
          onChange={(e) => setNewOut(e.target.value)}
        />
      </label>
      {qErr && <p className="text-bad">{qErr}</p>}
      {quote && (
        <p className="rounded-lg bg-muted/50 px-3 py-2 tabular-nums">
          اتسكن {quote.nights_used} ليلة من {quote.nights} · الليالي اللي اتخصمت {quote.nights_cut}{" "}
          ({dateAr(newOut)} ← {dateAr(quote.old_out)}) بسعر {formatMoney(quote.cut_sell, currency)}
        </p>
      )}
      <div className="grid gap-2 sm:grid-cols-2">
        <label className="block space-y-1 font-medium">
          غرامة الفندق
          <Input
            inputMode="decimal"
            value={hotelFee}
            onChange={(e) => setHotelFee(e.target.value)}
          />
        </label>
        <label className="block space-y-1 font-medium">
          غرامة العميل
          <Input inputMode="decimal" value={custFee} onChange={(e) => setCustFee(e.target.value)} />
        </label>
      </div>
      {back > 0.005 && quote && (
        <RefundPanel
          customerId={customerId}
          amount={back}
          currency={currency}
          value={refund}
          onChange={setRefund}
        />
      )}
      <label className="block space-y-1 font-medium">
        السبب
        <Input
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          placeholder="مثلًا: ظروف طارئة للعميل"
        />
      </label>
      <p className="text-xs text-muted-foreground">
        الطلب بيروح للمدير العام، ولما يوافق بيتنفذ على نفس الحجز، ولو العميل له فلوس بيتفتح طلب
        تحويل لوحده.
      </p>
      {error && <p className="text-bad">{error}</p>}
      <Button onClick={() => void send()} disabled={busy}>
        {busy && <LoaderCircle className="size-4 animate-spin" />} ابعت للمدير العام
      </Button>
    </div>
  );
}
