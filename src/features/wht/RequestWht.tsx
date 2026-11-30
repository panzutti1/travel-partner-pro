// The withholding tax on a supplier transfer request, wherever the request shows (card, GM panel, execute dialog).
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Percent } from "lucide-react";
import { toast } from "sonner";
import { requestsWhtQuery, setRequestWht, whtKeys, whtQuoteQuery } from "./api";
import { egp } from "./model";

type Req = { id: string; purpose: string; currency: string; amount: number | string; status: string; party_id: string | null };

export function useRequestWht(t: Req) {
  const on = t.purpose === "supplier_deposit" && t.currency === "EGP";
  const q = useQuery({ ...requestsWhtQuery(on ? [t.id] : []) });
  return on ? (q.data?.get(t.id) ?? null) : null;
}

/** for paying: null = nothing to wait for; `ready` false while the tax on the request is not known yet */
export function useRequestNet(t: Req): { ready: boolean; net: number; tax: number } {
  const on = t.purpose === "supplier_deposit" && t.currency === "EGP";
  const q = useQuery({ ...requestsWhtQuery(on ? [t.id] : []) });
  const w = q.data?.get(t.id);
  if (!on) return { ready: true, net: Number(t.amount), tax: 0 };
  if (!w) return { ready: false, net: Number(t.amount), tax: 0 };
  return { ready: true, net: w.net, tax: w.amount };
}

/** «حوّل للمورد X بس» for finance — null when nothing is withheld */
export function WhtNetNote({ t }: { t: Req }) {
  const w = useRequestWht(t);
  if (!w || w.amount <= 0) return null;
  return (
    <p className="rounded-lg border border-sky-500/40 bg-sky-500/10 p-2 text-sm font-semibold">
      <Percent className="me-1 inline size-4" aria-hidden="true" />
      حوّل للمورد <span dir="ltr">{egp(w.net)} EGP</span> بس — الباقي <span dir="ltr">{egp(w.amount)}</span> خصم{" "}
      {w.rate}% تحت حساب الضريبة بيتسجل لوحده
    </p>
  );
}

/** the line on a request: tick / untick while it is open, what was withheld once paid */
export function RequestWhtLine({ t }: { t: Req }) {
  const qc = useQueryClient();
  const w = useRequestWht(t);
  const quote = useQuery({
    ...whtQuoteQuery(w?.can_set && w.amount <= 0 ? t.party_id : null, t.currency, Number(t.amount)),
  });
  const set = useMutation({
    mutationFn: (apply: boolean) => setRequestWht(t.id, apply),
    onSuccess: () => void qc.invalidateQueries({ queryKey: whtKeys.all }),
    onError: (e: Error) => toast.error(e.message),
  });
  if (!w) return null;
  if (t.status === "executed")
    return w.amount > 0 ? (
      <p className="text-sm text-muted-foreground">
        اتخصم <b dir="ltr">{egp(w.amount)}</b> ({w.rate}%) تحت حساب الضريبة — اتحوّل للمورد{" "}
        <b dir="ltr">{egp(w.net)}</b>
        {w.document ? <span dir="ltr"> · {w.document}</span> : null}
      </p>
    ) : null;
  if (!w.can_set)
    return w.amount > 0 ? (
      <WhtNetNote t={t} />
    ) : t.status === "pending" ? null : (
      <p className="text-xs text-muted-foreground">من غير خصم تحت حساب الضريبة — المورد ياخد المبلغ كامل</p>
    );
  const rate = w.amount > 0 ? w.rate : quote.data?.rate;
  return (
    <label className="flex flex-wrap items-center gap-2 rounded-lg border border-sky-500/30 p-2 text-sm">
      <input type="checkbox" checked={w.amount > 0} disabled={set.isPending} onChange={(e) => set.mutate(e.target.checked)} />
      <span>اخصم {rate ?? 3}% تحت حساب الضريبة</span>
      {w.amount > 0 ? (
        <span className="text-muted-foreground">
          — خصم <b dir="ltr">{egp(w.amount)}</b> · يتحوّل <b dir="ltr">{egp(w.net)}</b>
        </span>
      ) : quote.data ? (
        <span className="text-muted-foreground">
          — هيبقى خصم <b dir="ltr">{egp(Number(quote.data.amount))}</b>
        </span>
      ) : null}
    </label>
  );
}
