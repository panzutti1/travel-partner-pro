// «التوريد» tile on the customer page (owner 2026-11-30: the total only): what this customer withheld from us and paid to
// the tax authority for us — it comes off our own tax, it is not a loss.
import { useQuery } from "@tanstack/react-query";
import { Landmark } from "lucide-react";
import { customerWhtQuery } from "./customer";
import { egp } from "./model";

export function CustomerWhtTile({ party }: { party: string }) {
  const q = useQuery(customerWhtQuery(party));
  const c = q.data;
  if (!c || Number(c.total) <= 0) return null;
  return (
    <div className="vx-card flex flex-col rounded-xl border bg-card px-3.5 py-3">
      <div className="flex items-center justify-between gap-2 text-muted-foreground">
        <p className="text-xs">التوريد — خصمه مننا لصالحنا عند الضرايب</p>
        <Landmark aria-hidden="true" className="size-4 shrink-0" />
      </div>
      <p className="mt-1 text-lg font-bold" dir="ltr">{egp(Number(c.total))} EGP</p>
      <p className="text-[11px] text-muted-foreground">
        على {c.bookings} حجز · من {egp(Number(c.gross))} — لينا عند الضرايب، مش خسارة
      </p>
      {Number(c.pending ?? 0) > 0 && (
        <p className="text-[11px] text-amber-600">إشعارات لسه ما وصلتش: {egp(Number(c.pending))}</p>
      )}
    </div>
  );
}
