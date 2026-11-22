// «فكّرني بالمقاصة» (owner 2026-11-22): before money goes out to a supplier who is also a customer still owing us,
// say so — settle it by netting instead of transferring. Finance and the GM only (the same rule as the net).
import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeftRight } from "lucide-react";
import { formatMoney } from "@/features/operations/model";
import { partyNetQuery } from "./api";
import { useCanSeeNet } from "./PartyNetBar";
import { nettingAdvice } from "./model";

export function NettingHint({
  party,
  currency,
  amount,
}: {
  party: string | null | undefined;
  currency: string;
  /** the transfer being asked for, when known */
  amount?: number | undefined;
}) {
  const can = useCanSeeNet();
  const q = useQuery({ ...partyNetQuery(party ?? ""), enabled: can && Boolean(party) });
  if (!can || !party || !q.data) return null;
  const c = q.data.currencies.find((x) => x.currency === currency);
  const a = c ? nettingAdvice(c, amount) : null;
  if (!c || !a) return null;
  return (
    <div
      role="note"
      className="flex flex-wrap items-start gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 p-2.5 text-sm text-amber-900 dark:text-amber-100"
    >
      <ArrowLeftRight aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
      <p className="min-w-0 flex-1">
        {q.data.party.name} عميل كمان وعليه لينا {formatMoney(c.cust_owes, currency)}.{" "}
        {a.covers
          ? "المبلغ ده كله ينفع يتسوّى بمقاصة من غير ما نحوّل فلوس."
          : `ينفع تعمل مقاصة بـ ${formatMoney(a.net, currency)} بدل ما تحوّلهم${
              a.rest > 0.005 ? ` وتحوّل الباقي ${formatMoney(a.rest, currency)} بس` : ""
            }.`}
      </p>
      <Link
        to={"/party" as never}
        search={{ id: party } as never}
        className="shrink-0 font-medium text-primary hover:underline"
      >
        اعمل مقاصة
      </Link>
    </div>
  );
}
