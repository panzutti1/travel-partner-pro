// «رصيد افتتاحي» on a customer's / supplier's page (owner 2026-11-28): the button at the top (general manager only)
// and the strip under the header with what was already open before the system, cancellable once with a reason.
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Landmark } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { FormError } from "@/features/master-data/components";
import { currenciesQuery } from "@/features/master-data/api";
import { dateAr, formatMoney } from "@/features/operations/model";
import { newKey, parseAmount, todayCairo } from "@/features/finance/model";
import { addOpening, cancelOpening, openingsQuery } from "./api";
import {
  KIND_WORDS,
  kindLabel,
  openingProblem,
  openingTotals,
  type OpeningKind,
  type OpeningSide,
  type PartyOpening,
} from "./model";

/** «رصيد افتتاحي» beside «خصم / إضافة» — the general manager only. */
export function OpeningButton({ party, side }: { party: string; side: OpeningSide }) {
  const q = useQuery(openingsQuery(party));
  const [open, setOpen] = useState(false);
  if (!q.data?.can_add) return null;
  return (
    <>
      <Button variant="outline" onClick={() => setOpen(true)}>
        <Landmark className="size-4" /> رصيد افتتاحي
      </Button>
      {open && <OpeningDialog party={party} side={side} onClose={() => setOpen(false)} />}
    </>
  );
}

/** What was open before the system, at the top of the page (only when there is something). */
export function OpeningsStrip({ party, side }: { party: string; side: OpeningSide }) {
  const q = useQuery({ ...openingsQuery(party), retry: false });
  const [list, setList] = useState(false);
  const [cancel, setCancel] = useState<PartyOpening | null>(null);
  const d = q.data;
  const totals = openingTotals(d, side);
  const mine = (d?.items ?? []).filter((x) => x.side === side);
  if (!d || !mine.length) return null;
  return (
    <section className="vx-card rounded-xl border border-primary/30 bg-primary/5 p-3 print:hidden">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <span className="flex items-center gap-2 text-sm font-semibold">
          <Landmark className="size-4 text-primary" /> رصيد افتتاحي
        </span>
        {totals.length === 0 ? (
          <span className="text-sm text-muted-foreground">كله اتلغى</span>
        ) : (
          totals.map((t) => (
            <span key={`${t.kind}-${t.currency}`} className="text-sm">
              {kindLabel(side, t.kind)}:{" "}
              <b className="tabular-nums">{formatMoney(t.amount, t.currency)}</b>
            </span>
          ))
        )}
        <Button size="sm" variant="ghost" className="ms-auto" onClick={() => setList((v) => !v)}>
          {list ? "اخفي التفاصيل" : "التفاصيل"}
        </Button>
      </div>
      {list && (
        <div className="mt-2 overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-xs text-muted-foreground">
              <tr>
                <th className="px-2 py-1 text-start font-medium">التاريخ</th>
                <th className="px-2 py-1 text-start font-medium">النوع</th>
                <th className="px-2 py-1 text-start font-medium">المبلغ</th>
                <th className="px-2 py-1 text-start font-medium">ملاحظة</th>
                <th className="px-2 py-1 text-start font-medium">مين</th>
                {d.can_add && <th className="px-2 py-1" />}
              </tr>
            </thead>
            <tbody>
              {mine.map((x) => (
                <tr
                  key={x.id}
                  className={`border-t align-top ${x.cancelled_at ? "text-muted-foreground" : ""}`}
                >
                  <td className="px-2 py-1.5 text-xs">{dateAr(x.date)}</td>
                  <td className="px-2 py-1.5 text-xs font-medium">{kindLabel(side, x.kind)}</td>
                  <td
                    className={`px-2 py-1.5 font-medium tabular-nums ${x.cancelled_at ? "line-through" : ""}`}
                  >
                    {formatMoney(x.amount, x.currency)}
                    {x.used != null && x.used > 0 && (
                      <p className="text-xs font-normal text-muted-foreground">
                        اتخصم منه على الحجوزات {formatMoney(x.used, x.currency)}
                      </p>
                    )}
                  </td>
                  <td className="px-2 py-1.5">
                    {x.note || "—"}
                    {x.cancelled_at && (
                      <p className="text-xs text-bad">
                        اتلغى {dateAr(x.cancelled_at.slice(0, 10))}
                        {x.cancelled_by ? ` — ${x.cancelled_by}` : ""}
                        {x.cancel_reason ? ` — ${x.cancel_reason}` : ""}
                      </p>
                    )}
                  </td>
                  <td className="px-2 py-1.5 text-xs text-muted-foreground">{x.by ?? "—"}</td>
                  {d.can_add && (
                    <td className="px-2 py-1.5 text-end">
                      {!x.cancelled_at && (
                        <Button size="sm" variant="ghost" onClick={() => setCancel(x)}>
                          إلغاء
                        </Button>
                      )}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {cancel && <CancelOpeningDialog row={cancel} onClose={() => setCancel(null)} />}
    </section>
  );
}

function OpeningDialog({
  party,
  side,
  onClose,
}: {
  party: string;
  side: OpeningSide;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const curs = useQuery(currenciesQuery).data ?? [];
  const kinds = KIND_WORDS[side];
  const today = todayCairo();
  const [kind, setKind] = useState<OpeningKind>(kinds[0]!.kind);
  const [currency, setCurrency] = useState("EGP");
  const [amount, setAmount] = useState("");
  const [date, setDate] = useState(today);
  const [note, setNote] = useState("");
  const [key, setKey] = useState(newKey);
  const amt = parseAmount(amount);
  const problem = openingProblem({ amount: amt, date, today });
  const save = useMutation({
    mutationFn: () =>
      addOpening({ key, party, side, kind, currency, amount: amt ?? 0, date, note: note.trim() }),
    onSuccess: () => {
      toast.success("اتسجل الرصيد الافتتاحي");
      void qc.invalidateQueries();
      onClose();
    },
  });
  const pick = (k: OpeningKind) => {
    if (k === kind) return;
    setKind(k);
    setKey(newKey());
    save.reset();
  };
  const hint = kinds.find((k) => k.kind === kind)?.hint;
  const codes = curs.length ? curs.map((c) => c.code) : ["EGP", "USD", "EUR"];
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-md">
        <DialogTitle>رصيد افتتاحي</DialogTitle>
        <DialogDescription>
          اللي كان مفتوح مع {side === "customer" ? "العميل" : "المورد"} قبل ما الشركة تبدأ على
          السيستم. مش إيراد ولا مصروف، والمكسب مابيتغيرش.
        </DialogDescription>
        <div className="space-y-3">
          <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="النوع">
            {kinds.map((k) => (
              <Button
                key={k.kind}
                size="sm"
                type="button"
                role="radio"
                aria-checked={k.kind === kind}
                variant={k.kind === kind ? "default" : "outline"}
                onClick={() => pick(k.kind)}
              >
                {k.label}
              </Button>
            ))}
          </div>
          {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
          <label className="block space-y-1 text-sm">
            <span>العملة</span>
            <select
              className="h-9 w-full rounded-md border bg-background px-2"
              value={currency}
              onChange={(e) => setCurrency(e.target.value)}
            >
              {codes.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </label>
          <label className="block space-y-1 text-sm">
            <span>المبلغ ({currency})</span>
            <Input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
          </label>
          <label className="block space-y-1 text-sm">
            <span>التاريخ</span>
            <Input type="date" max={today} value={date} onChange={(e) => setDate(e.target.value)} />
          </label>
          <label className="block space-y-1 text-sm">
            <span>ملاحظة (اختياري)</span>
            <Input value={note} onChange={(e) => setNote(e.target.value)} maxLength={1000} />
          </label>
          {save.error && <FormError message={save.error.message} />}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={onClose}>
              إلغاء
            </Button>
            <Button
              type="button"
              disabled={Boolean(problem) || save.isPending}
              title={problem ?? undefined}
              onClick={() => save.mutate()}
            >
              سجّل الرصيد
            </Button>
          </div>
          {problem && amount !== "" && <p className="text-xs text-bad">{problem}</p>}
        </div>
      </DialogContent>
    </Dialog>
  );
}

function CancelOpeningDialog({ row, onClose }: { row: PartyOpening; onClose: () => void }) {
  const qc = useQueryClient();
  const [reason, setReason] = useState("");
  const save = useMutation({
    mutationFn: () => cancelOpening(row.id, reason.trim()),
    onSuccess: () => {
      toast.success("اتلغى الرصيد الافتتاحي");
      void qc.invalidateQueries();
      onClose();
    },
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-md">
        <DialogTitle>إلغاء الرصيد الافتتاحي</DialogTitle>
        <DialogDescription>
          {kindLabel(row.side, row.kind)}{" "}
          <b className="tabular-nums">{formatMoney(row.amount, row.currency)}</b> بتاريخ{" "}
          {dateAr(row.date)}. الحساب بيرجع زي ما كان قبله، ويفضل ظاهر إنه اتلغى.
          {row.used != null && row.used > 0 && (
            <> اتخصم منه على الحجوزات {formatMoney(row.used, row.currency)} — الحجوزات دي هترجع عليها فلوس تاني.</>
          )}
        </DialogDescription>
        <label className="block space-y-1 text-sm">
          <span>سبب الإلغاء</span>
          <Input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={1000} />
        </label>
        {save.error && <FormError message={save.error.message} />}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>
            رجوع
          </Button>
          <Button
            type="button"
            variant="destructive"
            disabled={!reason.trim() || save.isPending}
            onClick={() => save.mutate()}
          >
            ألغِ الرصيد
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
