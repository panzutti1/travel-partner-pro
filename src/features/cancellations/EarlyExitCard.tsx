// The general manager's side of «خروج مبكر»: he may change the two fees, then approve (executes at once on the
// same booking; a refund transfer request opens by itself when the customer is owed) or reject with a reason.
import { CustomerLink } from "@/features/customers/CustomerLink";
import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { LoaderCircle } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { dateAr, formatMoney } from "@/features/operations/model";
import { decideEarlyExit, manifestKeys, type EarlyExitRequest } from "@/features/manifest/api";
import { hbKeys } from "@/features/hotel-bookings/api";

export function EarlyExitCard({ c, onDone }: { c: EarlyExitRequest; onDone?: () => void }) {
  const qc = useQueryClient();
  const [hotelFee, setHotelFee] = useState(String(c.hotel_fee));
  const [customerFee, setCustomerFee] = useState(String(c.customer_fee));
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState<"" | "yes" | "no">("");
  const [error, setError] = useState("");

  async function go(approve: boolean) {
    if (!approve && note.trim().length < 3) return setError("اكتب سبب الرفض");
    setBusy(approve ? "yes" : "no");
    setError("");
    try {
      await decideEarlyExit({
        id: c.id,
        approve,
        hotelFee: Number(hotelFee) || 0,
        customerFee: Number(customerFee) || 0,
        note: note.trim(),
      });
      toast.success(approve ? "اتنفذ الخروج المبكر" : "اترفض الطلب");
      void qc.invalidateQueries({ queryKey: hbKeys.all });
      void qc.invalidateQueries({ queryKey: manifestKeys.all });
      void qc.invalidateQueries({ queryKey: ["gm", "inbox"] });
      onDone?.();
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
          خروج مبكر — {c.ref} —{" "}
          {c.customer ? <CustomerLink reservation={c.reservation_id} name={c.customer} /> : "—"}
        </h3>
        <span className="text-xs text-muted-foreground">
          {c.hotel} · {c.room} #{c.unit_idx + 1} · {c.by}
        </span>
      </header>
      <p className="rounded-lg bg-muted/50 px-3 py-2">
        <span className="text-muted-foreground">سبب الموظف: </span>
        {c.reason}
      </p>
      <p className="tabular-nums">
        اتسكن {c.nights_used} ليلة، واتخصم {c.nights_cut} ({dateAr(c.new_out)} ← {dateAr(c.old_out)}
        ) بسعر {formatMoney(c.cut_sell, c.currency)}. العميل دفع {formatMoney(c.paid, c.currency)}.
        {c.refund_amount > 0 && ` راجع للعميل حوالي ${formatMoney(c.refund_amount, c.currency)}.`}
      </p>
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
          <Input
            inputMode="decimal"
            value={customerFee}
            onChange={(e) => setCustomerFee(e.target.value)}
          />
        </label>
      </div>
      <label className="block space-y-1 font-medium">
        ملاحظة القرار
        <Input value={note} onChange={(e) => setNote(e.target.value)} />
      </label>
      {error && <p className="text-bad">{error}</p>}
      <div className="flex justify-end gap-2">
        <Button variant="outline" onClick={() => void go(false)} disabled={busy !== ""}>
          {busy === "no" && <LoaderCircle className="size-4 animate-spin" />} رفض
        </Button>
        <Button onClick={() => void go(true)} disabled={busy !== ""}>
          {busy === "yes" && <LoaderCircle className="size-4 animate-spin" />} موافقة وتنفيذ
        </Button>
      </div>
    </article>
  );
}
