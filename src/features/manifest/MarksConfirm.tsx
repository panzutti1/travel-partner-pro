// «تأكيد التسكين والخصم من المدفوع»: what each room marked «سكن» takes from the money the customer paid on the
// booking, and what is left (owner 2026-11-24). `useMarksConfirm()` → `ask(preview)` resolves true on «موافق».
import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { formatMoney } from "@/features/operations/model";
import type { MarksPreview } from "./api";

export function MarksConfirmBody({
  pv,
  busy,
  onBack,
  onOk,
}: {
  pv: MarksPreview;
  busy?: boolean;
  onBack: () => void;
  onOk: () => void;
}) {
  return (
    <>
      <DialogTitle>تأكيد التسكين والخصم من المدفوع</DialogTitle>
      <DialogDescription>العميل دافع على الحجز {formatMoney(pv.paid, pv.currency)}.</DialogDescription>
      <ul className="space-y-1 text-sm">
        {pv.rooms.map((x) => (
          <li key={`${x.room_type_id}:${x.unit_idx}`} className="flex justify-between gap-2">
            <span>
              {x.name}
              {x.guest ? ` (${x.guest})` : ""}
            </span>
            <span className="tabular-nums">هيتخصم {formatMoney(x.taken, pv.currency)}</span>
          </li>
        ))}
      </ul>
      <p className="rounded-md bg-muted p-2 text-sm">
        الباقي من المدفوع بعد التسكين:{" "}
        <b className="tabular-nums">{formatMoney(pv.left, pv.currency)}</b> — بيفضل في مدفوعات
        العميل على الحجز، وأي غرفة تانية مش هتتسكن إلا لما فلوسها تكمل.
      </p>
      <div className="flex justify-end gap-2">
        <Button variant="outline" onClick={onBack} disabled={busy}>
          رجوع
        </Button>
        <Button onClick={onOk} disabled={busy}>
          موافق — سكّن
        </Button>
      </div>
    </>
  );
}

export function useMarksConfirm() {
  const [pv, setPv] = useState<MarksPreview | null>(null);
  const done = useRef<((ok: boolean) => void) | null>(null);
  const close = (ok: boolean) => {
    done.current?.(ok);
    done.current = null;
    setPv(null);
  };
  const ask = (p: MarksPreview) =>
    new Promise<boolean>((resolve) => {
      done.current = resolve;
      setPv(p);
    });
  const node = pv ? (
    <Dialog open onOpenChange={(o) => !o && close(false)}>
      <DialogContent className="sm:max-w-md">
        <MarksConfirmBody pv={pv} onBack={() => close(false)} onOk={() => close(true)} />
      </DialogContent>
    </Dialog>
  ) : null;
  return { ask, node };
}
