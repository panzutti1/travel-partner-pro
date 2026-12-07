// «تأكيد التسكين والخصم من المدفوع»: what each room marked «سكن» takes from the money the customer paid on the
// booking, and what is left (owner 2026-11-24). While part of the booking is agreed to be paid at the hotel /
// supplier and not recorded yet, it also asks «العميل دفع عند الفندق؟» with these rooms' share filled in; every
// amount is recorded on its own day. `useMarksConfirm()` → `ask(preview)` resolves the amount paid at the hotel
// (0 = nothing) on «موافق», or null.
import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { formatMoney } from "@/features/operations/model";
import type { MarksPreview } from "./api";
import { hotelExtra, hotelToAsk, readHotelPaid } from "./marks";

export function MarksConfirmBody({
  pv,
  busy,
  onBack,
  onOk,
}: {
  pv: MarksPreview;
  busy?: boolean;
  onBack: () => void;
  onOk: (paidAtHotel: number) => void;
}) {
  const ask = hotelToAsk(pv);
  const planned = pv.hotel_left ?? 0;
  const [paid, setPaid] = useState<boolean | null>(ask > 0 ? null : false);
  const [amount, setAmount] = useState(String(pv.hotel_share || pv.hotel_left || ""));
  const value = paid ? readHotelPaid(amount) : 0;
  const wrong = paid === true && value === null;
  const extra = paid ? hotelExtra(pv, value) : 0;
  const taken = pv.rooms.some((x) => x.taken > 0.005);
  return (
    <>
      <DialogTitle>تأكيد التسكين{taken ? " والخصم من المدفوع" : ""}</DialogTitle>
      <DialogDescription>
        العميل دافع لينا على الحجز {formatMoney(pv.paid, pv.currency)}.
      </DialogDescription>
      <ul className="space-y-1 text-sm">
        {pv.rooms.map((x) => (
          <li key={`${x.room_type_id}:${x.unit_idx}`} className="flex justify-between gap-2">
            <span>
              {x.name}
              {x.guest ? ` (${x.guest})` : ""}
            </span>
            <span className="tabular-nums">
              {x.taken > 0.005
                ? `هيتخصم ${formatMoney(x.taken, pv.currency)}`
                : "مفيش خصم من المدفوع"}
            </span>
          </li>
        ))}
      </ul>
      {taken && (
        <p className="rounded-md bg-muted p-2 text-sm">
          الباقي من المدفوع بعد التسكين:{" "}
          <b className="tabular-nums">{formatMoney(pv.left, pv.currency)}</b> — بيفضل في مدفوعات
          العميل على الحجز، وأي غرفة تانية مش هتتسكن إلا لما فلوسها تكمل.
        </p>
      )}
      {planned > 0.005 &&
        (ask > 0 ? (
          <div className="space-y-2 rounded-md border border-amber-500/50 bg-amber-500/10 p-3 text-sm">
            <p className="font-semibold">العميل دفع عند الفندق / المورد؟</p>
            <p className="text-muted-foreground">
              المتفق يتدفع هناك ولسه ماتسجلش: {formatMoney(planned, pv.currency)}
              {pv.last ? " — دي آخر غرف، فده الباقي كله." : ""}
            </p>
            <div className="flex gap-2">
              <Button
                type="button"
                size="sm"
                variant={paid === true ? "default" : "outline"}
                onClick={() => setPaid(true)}
              >
                آه دفع
              </Button>
              <Button
                type="button"
                size="sm"
                variant={paid === false ? "default" : "outline"}
                onClick={() => setPaid(false)}
              >
                لأ لسه
              </Button>
            </div>
            {paid && (
              <label className="block space-y-1">
                <span>دفع كام هناك؟</span>
                <Input
                  inputMode="decimal"
                  dir="ltr"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  className={cn("tabular-nums", wrong && "border-destructive")}
                />
                <span className="block text-xs text-muted-foreground">
                  مكتوب نصيب الغرف دي — غيّره لو دفع أكتر أو أقل. بيتسجل لوحده بتاريخ النهارده.
                </span>
              </label>
            )}
            {extra > 0.005 && (
              <p className="rounded-md border border-warn/50 bg-warn/15 p-2 text-sm font-medium">
                ⚠ ده أكبر من الباقي على الحجز ({formatMoney(Math.max(pv.owed ?? 0, 0), pv.currency)}
                ) — فيه <b className="tabular-nums">{formatMoney(extra, pv.currency)}</b> زيادة
                هتتحط رصيد للعميل عندنا، والفندق يبقى عليه المبلغ ده لينا.
              </p>
            )}
            {paid === false && (
              <p className="text-xs text-muted-foreground">
                الغرفة بتتسكن عادي، والمبلغ بيفضل متخطط عند الفندق ويتسأل عنه مع الغرفة الجاية.
              </p>
            )}
          </div>
        ) : (
          <p className="rounded-md bg-muted p-2 text-xs text-muted-foreground">
            فيه {formatMoney(planned, pv.currency)} متفق يتدفع عند الفندق ولسه ماتسجلش — تسجيله
            محتاج صلاحية «تأكيد تحصيل الكاش عند المورد».
          </p>
        ))}
      <div className="flex justify-end gap-2">
        <Button variant="outline" onClick={onBack} disabled={busy}>
          رجوع
        </Button>
        <Button onClick={() => onOk(value ?? 0)} disabled={busy || paid === null || wrong}>
          موافق — سكّن
        </Button>
      </div>
    </>
  );
}

export function useMarksConfirm() {
  const [pv, setPv] = useState<MarksPreview | null>(null);
  const done = useRef<((v: number | null) => void) | null>(null);
  const close = (v: number | null) => {
    done.current?.(v);
    done.current = null;
    setPv(null);
  };
  const ask = (p: MarksPreview) =>
    new Promise<number | null>((resolve) => {
      done.current = resolve;
      setPv(p);
    });
  const node = pv ? (
    <Dialog open onOpenChange={(o) => !o && close(null)}>
      <DialogContent className="sm:max-w-md">
        <MarksConfirmBody pv={pv} onBack={() => close(null)} onOk={(v) => close(v)} />
      </DialogContent>
    </Dialog>
  ) : null;
  return { ask, node };
}
