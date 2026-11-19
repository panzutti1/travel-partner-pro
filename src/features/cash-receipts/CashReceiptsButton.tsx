// «إيصال استلام نقدية» beside the voucher / quote / invoice: the cash this booking (or the whole booking) received.
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Receipt } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { dateAr, formatMoney } from "@/features/operations/model";
import { cashReceiptsQuery } from "./api";
import { CashReceiptDialog } from "./CashReceiptDialog";
import type { CashReceipt } from "./model";

export function CashReceiptsButton({
  ids,
  className,
}: {
  ids: readonly string[];
  className?: string | undefined;
}) {
  const q = useQuery({
    ...cashReceiptsQuery({ reservations: ids }),
    enabled: ids.length > 0,
    retry: false,
  });
  const [open, setOpen] = useState<CashReceipt | null>(null);
  const list = (q.data ?? []).filter((r) => r.status === "posted");
  const label = "إيصال استلام نقدية";
  const button = (onClick?: () => void) => (
    <Button
      type="button"
      size="sm"
      variant="outline"
      className={className}
      disabled={!list.length}
      title={list.length ? "" : "مفيش فلوس نقدي اتدفعت في الحجز ده"}
      onClick={onClick}
    >
      <Receipt className="size-4" /> {label}
      {list.length > 1 && <span className="tabular-nums">({list.length})</span>}
    </Button>
  );
  return (
    <>
      {list.length <= 1 ? (
        button(() => list[0] && setOpen(list[0]))
      ) : (
        <Popover>
          <PopoverTrigger asChild>{button()}</PopoverTrigger>
          <PopoverContent className="w-72 p-1" align="start">
            {list.map((r) => (
              <button
                key={r.id}
                type="button"
                onClick={() => setOpen(r)}
                className="flex w-full items-center justify-between gap-2 rounded-md px-3 py-2 text-start text-sm hover:bg-muted"
              >
                <span>
                  <span dir="ltr" className="font-mono text-xs">
                    {r.ref}
                  </span>{" "}
                  <span className="text-xs text-muted-foreground">{dateAr(r.date)}</span>
                </span>
                <b className="tabular-nums">{formatMoney(r.amount, r.currency)}</b>
              </button>
            ))}
          </PopoverContent>
        </Popover>
      )}
      {open && <CashReceiptDialog r={open} onClose={() => setOpen(null)} />}
    </>
  );
}
