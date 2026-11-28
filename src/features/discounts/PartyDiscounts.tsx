// «خصومات المدير العام» on a customer's or supplier's page: the list (amount, reason, bookings it covered, who, when)
// and, for the general manager only, «خصم على الحساب».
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
import { addDiscount, discountsQuery } from "./api";
import { maxDiscount, type DiscountSide } from "./model";

const WORDS: Record<DiscountSide, { title: string; owed: string; none: string }> = {
  customer: {
    title: "خصومات المدير العام للعميل",
    owed: "عليه لينا",
    none: "العميل مش عليه فلوس دلوقتي، فمفيش حاجة تتخصم.",
  },
  supplier: {
    title: "خصومات المدير العام من المورد",
    owed: "علينا للمورد",
    none: "مفيش علينا فلوس للمورد ده دلوقتي، فمفيش حاجة تتخصم.",
  },
};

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
  const d = q.data;
  if (!d) return null;
  const mine = d.items.filter((x) => x.side === side);
  const owed = d.owed.filter((o) => o.side === side && o.owed > 0);
  if (!mine.length && !d.can_add) return null;
  const w = WORDS[side];
  return (
    <section className="vx-card space-y-3 rounded-xl border bg-card p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 font-semibold">
          <BadgePercent className="size-4 text-primary" /> {w.title}
        </h3>
        {d.can_add && (
          <Button size="sm" variant="outline" onClick={() => setOpen(true)} disabled={!owed.length}>
            خصم على الحساب
          </Button>
        )}
      </div>
      {d.can_add && !owed.length && <p className="text-xs text-muted-foreground">{w.none}</p>}
      {mine.length === 0 ? (
        <p className="text-sm text-muted-foreground">مفيش خصومات لسه.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-xs text-muted-foreground">
              <tr>
                <th className="px-2 py-1 text-start font-medium">التاريخ</th>
                <th className="px-2 py-1 text-start font-medium">المبلغ</th>
                <th className="px-2 py-1 text-start font-medium">السبب</th>
                <th className="px-2 py-1 text-start font-medium">اتخصم من</th>
                <th className="px-2 py-1 text-start font-medium">مين</th>
              </tr>
            </thead>
            <tbody>
              {mine.map((x) => (
                <tr key={x.id} className="border-t align-top">
                  <td className="px-2 py-1.5 text-xs">{dateTimeAr(x.created_at)}</td>
                  <td className="px-2 py-1.5 font-medium tabular-nums">
                    {formatMoney(x.amount, x.currency)}
                  </td>
                  <td className="px-2 py-1.5">{x.reason}</td>
                  <td className="px-2 py-1.5 text-xs">
                    {x.items.map((i, k) => (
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
          owed={owed}
          onClose={() => setOpen(false)}
          onDone={onDone}
        />
      )}
    </section>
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
  const [currency, setCurrency] = useState(owed[0]?.currency ?? "EGP");
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");
  const [key] = useState(newKey);
  const max = maxDiscount(d, side, currency);
  const amt = parseAmount(amount);
  const problem =
    amt == null
      ? "اكتب مبلغ الخصم"
      : amt > max
        ? `الخصم أكبر من المستحق (${formatMoney(max, currency)})`
        : !reason.trim()
          ? "اكتب سبب الخصم"
          : null;
  const save = useMutation({
    mutationFn: () =>
      addDiscount({ key, party, side, currency, amount: amt ?? 0, reason: reason.trim() }),
    onSuccess: () => {
      toast.success("اتسجل الخصم");
      void qc.invalidateQueries();
      onDone?.();
      onClose();
    },
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-md">
        <DialogTitle>خصم / إضافة على الحساب</DialogTitle>
        <div className="flex gap-2" role="tablist" aria-label="نوع الحركة">
          <Button size="sm" type="button" role="tab" aria-selected>
            خصم
          </Button>
          <Button
            size="sm"
            type="button"
            role="tab"
            aria-selected={false}
            variant="outline"
            disabled
            title="الإضافة على الحساب جاية في التحديث الجاي"
          >
            إضافة (قريب)
          </Button>
        </div>
        <DialogDescription>
          بيتخصم من {side === "customer" ? "اللي على العميل" : "اللي علينا للمورد"} على الحجوزات
          المفتوحة، الأقدم الأول، ويظهر سطر لوحده في كشف الحساب بالسبب. أسعار الحجوزات وعمولات
          الموظفين مابتتغيرش.
        </DialogDescription>
        <div className="space-y-3">
          {owed.length > 1 && (
            <div className="flex flex-wrap gap-2">
              {owed.map((o) => (
                <Button
                  key={o.currency}
                  size="sm"
                  type="button"
                  variant={o.currency === currency ? "default" : "outline"}
                  onClick={() => setCurrency(o.currency)}
                >
                  {o.currency}
                </Button>
              ))}
            </div>
          )}
          <p className="text-sm">
            {WORDS[side].owed}: <b className="tabular-nums">{formatMoney(max, currency)}</b>
          </p>
          <label className="block space-y-1 text-sm">
            <span>مبلغ الخصم ({currency})</span>
            <Input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
          </label>
          <label className="block space-y-1 text-sm">
            <span>سبب الخصم</span>
            <Input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={1000} />
          </label>
          {amt != null && amt <= max && (
            <p className="text-xs text-muted-foreground">
              بعد الخصم: {formatMoney(Math.round((max - amt) * 100) / 100, currency)}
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
              سجّل الخصم
            </Button>
          </div>
          {problem && amount !== "" && <p className="text-xs text-bad">{problem}</p>}
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** «خصم / إضافة» at the top of a customer's / supplier's page — the general manager only (owner 2026-11-27). */
export function PartyAdjustButton({ party, side }: { party: string; side: DiscountSide }) {
  const q = useQuery(discountsQuery(party));
  const [open, setOpen] = useState(false);
  const d = q.data;
  if (!d?.can_add) return null;
  const owed = d.owed.filter((o) => o.side === side && o.owed > 0);
  return (
    <>
      <Button
        variant="outline"
        onClick={() => setOpen(true)}
        disabled={!owed.length}
        title={owed.length ? undefined : WORDS[side].none}
      >
        <BadgePercent className="size-4" /> خصم / إضافة
      </Button>
      {open && (
        <DiscountDialog party={party} side={side} owed={owed} onClose={() => setOpen(false)} />
      )}
    </>
  );
}
