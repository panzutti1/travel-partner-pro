// The GM's «خصم» / «إضافة» on a customer's or supplier's page: the list (amount, reason, bookings a discount covered,
// who, when, cancelled or not) and, for the general manager only, adding one and cancelling a wrong one.
import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { BadgePercent } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { FormError } from "@/features/master-data/components";
import { dateTimeAr, formatMoney } from "@/features/operations/model";
import { newKey, parseAmount } from "@/features/finance/model";
import { addAddition, addDiscount, cancelAdjustment, discountsQuery } from "./api";
import { maxDiscount, type DiscountSide, type PartyDiscount, type PartyDiscounts } from "./model";

const WORDS: Record<
  DiscountSide,
  { title: string; owed: string; none: string; add: string }
> = {
  customer: {
    title: "خصم وإضافة على حساب العميل",
    owed: "عليه لينا",
    none: "العميل مش عليه فلوس دلوقتي، فمفيش حاجة تتخصم.",
    add: "بيزوّد اللي على العميل لينا، ويتحسب في المكسب (إيراد إضافات على العملاء).",
  },
  supplier: {
    title: "خصم وإضافة على حساب المورد",
    owed: "علينا للمورد",
    none: "مفيش علينا فلوس للمورد ده دلوقتي، فمفيش حاجة تتخصم.",
    add: "بيزوّد اللي علينا للمورد، ويتخصم من المكسب (مصروفات إضافية للموردين).",
  },
};

type Row = (PartyDiscount | (PartyDiscounts["additions"][number] & { items?: undefined })) & {
  kind: "discount" | "addition";
};

/** Currencies to offer: the ones this party deals in, EGP first. */
function currenciesOf(d: PartyDiscounts | undefined, side: DiscountSide) {
  const s = new Set<string>(["EGP"]);
  for (const o of d?.owed ?? []) if (o.side === side) s.add(o.currency);
  for (const x of [...(d?.items ?? []), ...(d?.additions ?? [])]) if (x.side === side) s.add(x.currency);
  return [...s];
}

export function PartyDiscounts({
  party,
  side,
  onDone,
}: {
  party: string;
  side: DiscountSide;
  onDone?: () => void;
}) {
  const q = useQuery(discountsQuery(party));
  const [open, setOpen] = useState(false);
  const [cancel, setCancel] = useState<Row | null>(null);
  const d = q.data;
  if (!d) return null;
  const rows: Row[] = [
    ...d.items.map((x) => ({ ...x, kind: "discount" as const })),
    ...d.additions.map((x) => ({ ...x, kind: "addition" as const })),
  ]
    .filter((x) => x.side === side)
    .sort((a, b) => b.created_at.localeCompare(a.created_at));
  if (!rows.length && !d.can_add) return null;
  const w = WORDS[side];
  return (
    <section className="vx-card space-y-3 rounded-xl border bg-card p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 font-semibold">
          <BadgePercent className="size-4 text-primary" /> {w.title}
        </h3>
        {d.can_add && (
          <Button size="sm" variant="outline" onClick={() => setOpen(true)}>
            خصم / إضافة
          </Button>
        )}
      </div>
      {rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">مفيش خصم ولا إضافة لسه.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-xs text-muted-foreground">
              <tr>
                <th className="px-2 py-1 text-start font-medium">التاريخ</th>
                <th className="px-2 py-1 text-start font-medium">النوع</th>
                <th className="px-2 py-1 text-start font-medium">المبلغ</th>
                <th className="px-2 py-1 text-start font-medium">السبب</th>
                <th className="px-2 py-1 text-start font-medium">على</th>
                <th className="px-2 py-1 text-start font-medium">مين</th>
                {d.can_add && <th className="px-2 py-1" />}
              </tr>
            </thead>
            <tbody>
              {rows.map((x) => (
                <tr
                  key={`${x.kind}-${x.id}`}
                  className={`border-t align-top ${x.cancelled_at ? "text-muted-foreground" : ""}`}
                >
                  <td className="px-2 py-1.5 text-xs">{dateTimeAr(x.created_at)}</td>
                  <td className="px-2 py-1.5 text-xs font-medium">
                    {x.kind === "discount" ? "خصم" : "إضافة"}
                  </td>
                  <td
                    className={`px-2 py-1.5 font-medium tabular-nums ${x.cancelled_at ? "line-through" : ""}`}
                  >
                    {x.kind === "discount" ? "−" : "+"}
                    {formatMoney(x.amount, x.currency)}
                  </td>
                  <td className="px-2 py-1.5">
                    {x.reason}
                    {x.cancelled_at && (
                      <p className="text-xs text-bad">
                        اتلغى {dateTimeAr(x.cancelled_at)}
                        {x.cancelled_by ? ` — ${x.cancelled_by}` : ""}
                        {x.cancel_reason ? ` — ${x.cancel_reason}` : ""}
                      </p>
                    )}
                  </td>
                  <td className="px-2 py-1.5 text-xs">
                    {x.kind === "addition"
                      ? "الحساب كله"
                      : (x.items ?? []).map((i, k) => (
                          <span key={i.reservation_id || k} className="me-2 inline-block">
                            <Link
                              to="/booking-stages"
                              search={{ open: i.reservation_id } as never}
                              className="font-mono text-primary hover:underline"
                            >
                              {i.ref}
                            </Link>{" "}
                            {formatMoney(i.amount, x.currency)}
                          </span>
                        ))}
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
      {open && (
        <DiscountDialog
          party={party}
          side={side}
          owed={d.owed.filter((o) => o.side === side && o.owed > 0)}
          onClose={() => setOpen(false)}
          onDone={onDone}
        />
      )}
      {cancel && (
        <CancelDialog row={cancel} onClose={() => setCancel(null)} onDone={onDone} />
      )}
    </section>
  );
}

function CancelDialog({
  row,
  onClose,
  onDone,
}: {
  row: Row;
  onClose: () => void;
  onDone?: (() => void) | undefined;
}) {
  const qc = useQueryClient();
  const [reason, setReason] = useState("");
  const word = row.kind === "discount" ? "الخصم" : "الإضافة";
  const save = useMutation({
    mutationFn: () => cancelAdjustment({ kind: row.kind, id: row.id, reason: reason.trim() }),
    onSuccess: () => {
      toast.success(`اتلغت ${word}`);
      void qc.invalidateQueries();
      onDone?.();
      onClose();
    },
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-md">
        <DialogTitle>إلغاء {word}</DialogTitle>
        <DialogDescription>
          {word} بـ <b className="tabular-nums">{formatMoney(row.amount, row.currency)}</b> — {row.reason}.
          الحساب بيرجع زي ما كان قبلها، وتفضل ظاهرة في السجل إنها اتلغت.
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
            ألغِ {word}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function DiscountDialog({
  party,
  side,
  owed,
  onClose,
  onDone,
}: {
  party: string;
  side: DiscountSide;
  owed: { currency: string; owed: number }[];
  onClose: () => void;
  onDone?: (() => void) | undefined;
}) {
  const qc = useQueryClient();
  const d = useQuery(discountsQuery(party)).data;
  const [mode, setMode] = useState<"discount" | "addition">(owed.length ? "discount" : "addition");
  const add = mode === "addition";
  const curs = add ? currenciesOf(d, side) : owed.map((o) => o.currency);
  const [picked, setCurrency] = useState(owed[0]?.currency ?? "EGP");
  const currency = curs.includes(picked) ? picked : (curs[0] ?? "EGP");
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");
  const [key, setKey] = useState(newKey);
  const max = maxDiscount(d, side, currency);
  const amt = parseAmount(amount);
  const word = add ? "الإضافة" : "الخصم";
  const problem =
    amt == null || amt <= 0
      ? `اكتب مبلغ ${word}`
      : !add && amt > max
        ? `الخصم أكبر من المستحق (${formatMoney(max, currency)})`
        : !reason.trim()
          ? `اكتب سبب ${word}`
          : null;
  const save = useMutation({
    mutationFn: () => {
      const p = { key, party, side, currency, amount: amt ?? 0, reason: reason.trim() };
      return add ? addAddition(p) : addDiscount(p);
    },
    onSuccess: () => {
      toast.success(add ? "اتسجلت الإضافة" : "اتسجل الخصم");
      void qc.invalidateQueries();
      onDone?.();
      onClose();
    },
  });
  const switchTo = (m: "discount" | "addition") => {
    if (m === mode) return;
    setMode(m);
    setKey(newKey());
    save.reset();
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-md">
        <DialogTitle>خصم / إضافة على الحساب</DialogTitle>
        <div className="flex gap-2" role="tablist" aria-label="نوع الحركة">
          <Button
            size="sm"
            type="button"
            role="tab"
            aria-selected={!add}
            variant={add ? "outline" : "default"}
            disabled={!owed.length}
            title={owed.length ? undefined : WORDS[side].none}
            onClick={() => switchTo("discount")}
          >
            خصم
          </Button>
          <Button
            size="sm"
            type="button"
            role="tab"
            aria-selected={add}
            variant={add ? "default" : "outline"}
            onClick={() => switchTo("addition")}
          >
            إضافة
          </Button>
        </div>
        <DialogDescription>
          {add ? (
            <>
              {WORDS[side].add} بتظهر سطر لوحده في كشف الحساب بالسبب. أسعار الحجوزات وعمولات
              الموظفين مابتتغيرش.
            </>
          ) : (
            <>
              بيتخصم من {side === "customer" ? "اللي على العميل" : "اللي علينا للمورد"} على
              الحجوزات المفتوحة، الأقدم الأول، ويظهر سطر لوحده في كشف الحساب بالسبب. أسعار الحجوزات
              وعمولات الموظفين مابتتغيرش.
            </>
          )}
        </DialogDescription>
        <div className="space-y-3">
          {curs.length > 1 && (
            <div className="flex flex-wrap gap-2">
              {curs.map((c) => (
                <Button
                  key={c}
                  size="sm"
                  type="button"
                  variant={c === currency ? "default" : "outline"}
                  onClick={() => setCurrency(c)}
                >
                  {c}
                </Button>
              ))}
            </div>
          )}
          <p className="text-sm">
            {WORDS[side].owed}: <b className="tabular-nums">{formatMoney(max, currency)}</b>
          </p>
          <label className="block space-y-1 text-sm">
            <span>
              مبلغ {word} ({currency})
            </span>
            <Input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
          </label>
          <label className="block space-y-1 text-sm">
            <span>سبب {word}</span>
            <Input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={1000} />
          </label>
          {amt != null && amt > 0 && (add || amt <= max) && (
            <p className="text-xs text-muted-foreground">
              بعد {word}:{" "}
              {formatMoney(Math.round((add ? max + amt : max - amt) * 100) / 100, currency)}
            </p>
          )}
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
              سجّل {word}
            </Button>
          </div>
          {problem && amount !== "" && <p className="text-xs text-bad">{problem}</p>}
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** «خصم / إضافة» at the top of a customer's / supplier's page — the general manager only (owner 2026-11-27). */
export function PartyAdjustButton({
  party,
  side,
  label = "خصم / إضافة",
  solid = false,
}: {
  party: string;
  side: DiscountSide;
  /** the supplier page's quick action reads «خصم وإضافة» (owner 2026-12-07) */
  label?: string;
  solid?: boolean;
}) {
  const q = useQuery(discountsQuery(party));
  const [open, setOpen] = useState(false);
  const d = q.data;
  if (!d?.can_add) return null;
  const owed = d.owed.filter((o) => o.side === side && o.owed > 0);
  return (
    <>
      <Button variant={solid ? "default" : "outline"} onClick={() => setOpen(true)}>
        <BadgePercent className="size-4" /> {label}
      </Button>
      {open && (
        <DiscountDialog party={party} side={side} owed={owed} onClose={() => setOpen(false)} />
      )}
    </>
  );
}
