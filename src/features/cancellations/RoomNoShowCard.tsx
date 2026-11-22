// The general manager's side of «تسكين الغرف» (owner 2026-11-22): what the employee sent for the rooms that did not
// check in — the customer paid, the rooms that stayed, the cancelled and the postponed ones at their new price, the
// fees and what goes back or is still owed. He changes the two fees and approves (it executes at once: the rooms that
// stayed close, the postponed ones open on the same booking group, the money settles) or rejects with a reason.
import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { LoaderCircle } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { dateAr, formatMoney, todayIso } from "@/features/operations/model";
import { REST_WAYS } from "@/features/new-booking/payment";
import { decideRoomNoShow, manifestKeys, type RoomNoShowRequest } from "@/features/manifest/api";
import { hbKeys } from "@/features/hotel-bookings/api";

export function RoomNoShowCard({ c }: { c: RoomNoShowRequest }) {
  const qc = useQueryClient();
  const [hotelFee, setHotelFee] = useState(String(c.hotel_fee));
  const [customerFee, setCustomerFee] = useState(String(c.customer_fee));
  const [note, setNote] = useState("");
  const [payDate, setPayDate] = useState(c.pay_date ?? "");
  const [busy, setBusy] = useState<"" | "yes" | "no">("");
  const [error, setError] = useState("");

  const cf = Number(customerFee) || 0;
  const hf = Number(hotelFee) || 0;
  const net = c.paid - c.kept_sell - cf - c.new_total;
  const owes = Math.max(0, -net);
  const back = Math.max(0, net);

  async function go(approve: boolean) {
    if (!approve && note.trim().length < 3) {
      setError("اكتب سبب الرفض");
      return;
    }
    if (approve && owes > 0.005 && !payDate) {
      setError("حدد العميل هيدفع المتبقي إمتى");
      return;
    }
    if (approve && owes > 0.005 && payDate < todayIso()) {
      setError("ميعاد الدفع لازم يكون النهارده أو بعده");
      return;
    }
    setBusy(approve ? "yes" : "no");
    setError("");
    try {
      const r = await decideRoomNoShow({
        id: c.id,
        approve,
        hotelFee: hf,
        customerFee: cf,
        note: note.trim(),
        payDate: owes > 0.005 ? payDate : null,
      });
      toast.success(
        approve
          ? `اتنفذت التسوية${r.new_bookings?.length ? ` — حجز جديد ${r.new_bookings.join("، ")}` : ""}`
          : "اترفض الطلب",
        { duration: 8000 },
      );
      void qc.invalidateQueries({ queryKey: hbKeys.all });
      void qc.invalidateQueries({ queryKey: manifestKeys.all });
      void qc.invalidateQueries({ queryKey: ["gm", "inbox"] });
    } catch (e) {
      setError(e instanceof Error ? e.message : "تعذر حفظ القرار");
    } finally {
      setBusy("");
    }
  }

  return (
    <article className="space-y-3 rounded-2xl border bg-card p-4 text-sm">
      <header className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="font-display text-base font-semibold">
          {c.ref} — {c.customer ?? "—"}
        </h3>
        <span className="text-xs text-muted-foreground">
          {c.hotel} · {dateAr(c.check_in)} ← {dateAr(c.check_out)} · {c.by}
        </span>
      </header>
      <p className="text-muted-foreground">السبب: {c.reason}</p>
      <dl className="grid grid-cols-2 gap-x-6 gap-y-1 tabular-nums">
        <dt>العميل دفع</dt>
        <dd>{formatMoney(c.paid, c.currency)}</dd>
        <dt>الغرف اللي سكنت</dt>
        <dd>{formatMoney(c.kept_sell, c.currency)}</dd>
        {c.rooms.length > 0 && (
          <>
            <dt>لم تسكن ({c.rooms.length})</dt>
            <dd>{formatMoney(c.ns_sell, c.currency)}</dd>
          </>
        )}
        {c.postponed.length > 0 && (
          <>
            <dt>مؤجلة ({c.postponed.length}) بسعرها الجديد</dt>
            <dd>{formatMoney(c.new_total, c.currency)}</dd>
          </>
        )}
      </dl>
      {c.postponed.length > 0 && (
        <ul className="space-y-0.5 text-xs">
          {c.postponed.map((x) => (
            <li key={`${x.code}${x.unit_idx}`} className="flex justify-between gap-2 tabular-nums">
              <span>
                {x.name} #{x.unit_idx + 1}
                {x.guest ? ` — ${x.guest}` : ""} ← {dateAr(x.to)}
              </span>
              <span className={x.price_up ? "font-semibold text-bad" : ""}>
                {formatMoney(x.old_sell, c.currency)} ← {formatMoney(x.new_sell ?? 0, c.currency)}
                {x.price_up && " ⚠ السعر زاد"}
              </span>
            </li>
          ))}
        </ul>
      )}
      {c.rooms.length > 0 && (
        <ul className="space-y-0.5 text-xs text-muted-foreground">
          {c.rooms.map((x) => (
            <li key={`${x.name}${x.unit_idx}`}>
              {x.name} #{x.unit_idx + 1}: {x.note}
            </li>
          ))}
        </ul>
      )}
      <div className="grid gap-2 sm:grid-cols-2">
        <label>
          غرامة الفندق علينا
          <Input
            type="number"
            min={0}
            value={hotelFee}
            onChange={(e) => setHotelFee(e.target.value)}
          />
        </label>
        <label>
          غرامة العميل
          <Input
            type="number"
            min={0}
            value={customerFee}
            onChange={(e) => setCustomerFee(e.target.value)}
          />
        </label>
      </div>
      {owes > 0.005 ? (
        <div className="space-y-1">
          <p className="font-medium">
            المتبقي على العميل:{" "}
            <b className="tabular-nums text-bad">{formatMoney(owes, c.currency)}</b>{" "}
            <span className="text-muted-foreground">
              ({REST_WAYS.find((w) => w.key === c.pay_way)?.label ?? "طريقة الدفع مش محددة"})
            </span>
          </p>
          <label className="block">
            ميعاد الدفع
            <Input
              type="date"
              min={todayIso()}
              value={payDate}
              onChange={(e) => setPayDate(e.target.value)}
            />
          </label>
        </div>
      ) : (
        <p className="font-medium">
          اللي يرجع للعميل: <b className="tabular-nums">{formatMoney(back, c.currency)}</b>
          {back > 0.005 && c.refund && (
            <span className="font-normal text-muted-foreground">
              {" "}
              — {c.refund.holder ?? "حساب العميل المسجل"} {c.refund.bank ?? ""}{" "}
              {c.refund.number ?? ""} (والموظف متعهد بصحة الحساب)
            </span>
          )}
        </p>
      )}
      <label className="block">
        ملاحظة (لازم لو هترفض)
        <Input value={note} onChange={(e) => setNote(e.target.value)} />
      </label>
      {error && <p className="text-sm text-bad">{error}</p>}
      <div className="flex flex-wrap justify-end gap-2">
        <Button
          variant="outline"
          className="text-bad"
          disabled={!!busy}
          onClick={() => void go(false)}
        >
          {busy === "no" && <LoaderCircle className="size-4 animate-spin" />} ارفض
        </Button>
        <Button disabled={!!busy} onClick={() => void go(true)}>
          {busy === "yes" && <LoaderCircle className="size-4 animate-spin" />} وافق ونفّذ
        </Button>
      </div>
    </article>
  );
}
