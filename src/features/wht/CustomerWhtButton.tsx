// «العميل خصم 3%» beside the booking's documents (owner 2026-11-30): the customer paid the net and keeps the 3% for the
// tax authority — recording it closes that part of the booking at once. Payments recorded before? Use this button.
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { BadgePercent, LoaderCircle } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { newKey } from "@/features/finance/model";
import { egp } from "./model";
import {
  applyCustWht,
  bookingCustWhtQuery,
  CUST_RATES,
  custTax,
  customerWhtDetailQuery,
  setCustNotice,
  type CustRate,
} from "./customer";

export function CustomerWhtButton({ reservation }: { reservation: string }) {
  const qc = useQueryClient();
  const q = useQuery(bookingCustWhtQuery(reservation));
  const [open, setOpen] = useState(false);
  // the customer's own rate from his page (owner 2026-12-05)
  const own = useQuery({
    ...customerWhtDetailQuery(q.data?.customer_id ?? ""),
    enabled: open,
  }).data;
  const [picked, setRate] = useState<CustRate | null>(null);
  const rate: CustRate =
    picked ??
    ((CUST_RATES as number[]).includes(Number(own?.settings.rate))
      ? (Number(own?.settings.rate) as CustRate)
      : 3);
  const [key, setKey] = useState(newKey);
  const w = q.data;
  const tax = custTax(w, rate);
  const owed = Number(w?.due ?? 0) - Number(w?.paid ?? 0);
  const go = useMutation({
    mutationFn: () => applyCustWht(key, reservation, rate),
    onSuccess: async (r) => {
      toast.success(`اتسجل إن العميل خصم ${egp(Number(r.amount))} ج — لينا عند الضرايب`);
      setKey(newKey());
      setOpen(false);
      await qc.invalidateQueries();
    },
    onError: (e: Error) => toast.error(e.message),
  });
  const notice = useMutation({
    mutationFn: (a: { id: string; on: boolean }) => setCustNotice(a.id, a.on),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["wht"] }),
    onError: (e: Error) => toast.error(e.message),
  });
  if (!w || (Number(w.due) <= 0 && w.entries.length === 0)) return null;
  const done = w.entries.reduce((s, e) => s + Number(e.amount), 0);
  return (
    <>
      <Button size="sm" variant="outline" onClick={() => setOpen(true)}>
        <BadgePercent className="size-4" /> {done > 0 ? `العميل خصم ${egp(done)}` : "العميل خصم 3%"}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>العميل خصم ضريبة من المنبع — حجز {w.ref}</DialogTitle>
            <DialogDescription>
              العميل بيحوّل الصافي وبيورّد الخصم للضرايب لحسابنا. الخصم بيقفل الجزء ده من الحجز
              فورًا ويتسجل «لينا عند الضرايب» — مش مصروف ولا خسارة.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 text-sm">
            {w.entries.map((e) => (
              <div key={e.document} className="space-y-1 rounded-lg border p-2">
                <p>
                  {e.date} — {Number(e.rate)}% من {egp(Number(e.gross))} ={" "}
                  <b>{egp(Number(e.amount))} ج</b> ({e.document})
                </p>
                <label className="flex items-center gap-2 text-xs">
                  <input
                    type="checkbox"
                    checked={!!e.notice_received}
                    disabled={!w.can_notice || notice.isPending}
                    onChange={(ev) => notice.mutate({ id: e.id, on: ev.target.checked })}
                  />
                  إشعار الخصم وصلنا من العميل
                  {!e.notice_received && <span className="text-amber-600">(لسه)</span>}
                </label>
              </div>
            ))}
            {Number(w.gross) > 0 && w.can_apply ? (
              <>
                <div className="flex gap-2">
                  {CUST_RATES.map((r) => (
                    <Button
                      key={r}
                      size="sm"
                      variant={r === rate ? "default" : "outline"}
                      onClick={() => setRate(r)}
                    >
                      {r}%
                    </Button>
                  ))}
                </div>
                <p>
                  قيمة الحجز {egp(Number(w.gross))} ج (شامل 14%) → الخصم <b>{egp(tax)} ج</b> —
                  العميل يدفع {egp(Number(w.gross) - tax)} ج
                </p>
                {owed < tax ? (
                  <p className="rounded-lg bg-bad/10 p-2 text-bad">
                    الباقي على الحجز ({egp(owed)} ج) أقل من الخصم — العميل دافع أكتر من الصافي.
                  </p>
                ) : (
                  <Button
                    className="w-full"
                    disabled={go.isPending || tax <= 0}
                    onClick={() => go.mutate()}
                  >
                    {go.isPending && <LoaderCircle className="size-4 animate-spin" />} سجّل إن
                    العميل خصم {egp(tax)} ج
                  </Button>
                )}
              </>
            ) : (
              Number(w.gross) <= 0 && (
                <p className="text-muted-foreground">الخصم اتسجل على قيمة الحجز كلها.</p>
              )
            )}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
