// «التوريد» tile on the supplier page (owner 2026-11-30): the 3% withheld from him, split into what was already paid to
// the tax authority for him and what is still to pay. It is his money held for the tax authority — never a company debt.
import { useQuery } from "@tanstack/react-query";
import { Landmark } from "lucide-react";
import { supplierWhtQuery } from "./api";
import { egp } from "./model";

export function WhtRemitTile({ party }: { party: string }) {
  const q = useQuery(supplierWhtQuery(party));
  const r = q.data?.remit;
  if (!r || Number(r.total) <= 0) return null;
  return (
    <div className="vx-card flex flex-col rounded-xl border bg-card px-3.5 py-3">
      <div className="flex items-center justify-between gap-2 text-muted-foreground">
        <p className="text-xs">التوريد للضرايب لصالحه (الخصم 3%)</p>
        <Landmark aria-hidden="true" className="size-4 shrink-0" />
      </div>
      <div className="mt-1 grid grid-cols-2 gap-2 text-sm">
        <div className="rounded-lg bg-good/10 px-2 py-1.5">
          <p className="text-[11px] text-muted-foreground">اتورد خلاص</p>
          <p className="font-bold" dir="ltr">{egp(Number(r.remitted))}</p>
        </div>
        <div className="rounded-lg bg-amber-500/10 px-2 py-1.5">
          <p className="text-[11px] text-muted-foreground">لسه هيتورد</p>
          <p className="font-bold" dir="ltr">{egp(Number(r.pending))}</p>
        </div>
      </div>
      <p className="mt-1 text-[11px] text-muted-foreground">أمانة لصالح المورد — مش مصروف ولا مديونية على الشركة</p>
    </div>
  );
}
