// «اخصم من رصيده» (owner 2026-11-22): a customer with money on his account and bookings still owing — choose to
// spend the balance on them (all or the bookings picked, oldest service first) or leave it as it is.
import { useMemo, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { LoaderCircle } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { dateAr, formatMoney } from "@/features/operations/model";
import { parseAmount } from "@/features/finance/model";
import type { CustomerBooking } from "./model";
import { spreadBalance } from "./summary";

export function ApplyBalanceDialog({
  party,
  name,
  currency,
  balance,
  bookings,
  onClose,
}: {
  party: string;
  name: string;
  currency: string;
  balance: number;
  bookings: readonly CustomerBooking[];
  onClose: () => void;
}) {
  const qc = useQueryClient();
  // the same order the server uses: earliest service first
  const open = useMemo(
    () =>
      bookings
        .filter((b) => !b.cancelled && b.currency === currency && Number(b.owes) > 0)
        .sort(
          (a, b) =>
            (a.start ?? "9999").localeCompare(b.start ?? "9999") ||
            a.created_at.localeCompare(b.created_at),
        ),
    [bookings, currency],
  );
  const [picked, setPicked] = useState<Set<string>>(
    () => new Set(open.map((b) => b.reservation_id)),
  );
  const chosen = open.filter((b) => picked.has(b.reservation_id));
  const owesPicked = chosen.reduce((s, b) => s + Number(b.owes), 0);
  const [amount, setAmount] = useState(String(Math.min(balance, owesPicked)));
  const [error, setError] = useState("");
  const v = parseAmount(amount) ?? 0;
  const spread = spreadBalance(
    Math.min(v, balance),
    chosen.map((b) => ({ reservation_id: b.reservation_id, owes: Number(b.owes) })),
  );
  const toggle = (id: string) => {
    const next = new Set(picked);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setPicked(next);
    const sum = open
      .filter((b) => next.has(b.reservation_id))
      .reduce((s, b) => s + Number(b.owes), 0);
    setAmount(String(Math.round(Math.min(balance, sum) * 100) / 100));
  };
  const run = useMutation({
    mutationFn: async () => {
      if (!(v > 0)) throw new Error("اكتب المبلغ");
      if (v > balance + 0.005)
        throw new Error(`المبلغ أكبر من رصيده (${formatMoney(balance, currency)})`);
      if (chosen.length === 0) throw new Error("اختار حجز واحد على الأقل");
      const r = await supabase.rpc("customer_balance_apply", {
        _party: party,
        _currency: currency,
        _amount: v,
        _reservations: chosen.map((b) => b.reservation_id),
      });
      if (r.error) throw new Error(r.error.message.replace(/^.*?:\s*/, "") || "تعذر الخصم");
      return r.data as unknown as { used: number; items: { ref: string; amount: number }[] };
    },
    onSuccess: (r) => {
      toast.success(
        `اتخصم ${formatMoney(Number(r.used), currency)} من رصيده على ${r.items.length} حجز`,
      );
      void qc.invalidateQueries({ queryKey: ["hb"] });
      void qc.invalidateQueries({ queryKey: ["party-net"] });
      void qc.invalidateQueries({ queryKey: ["st"] });
      onClose();
    },
    onError: (e) => setError(e instanceof Error ? e.message : "تعذر الخصم"),
  });
  return (
    <Dialog open onOpenChange={(o) => !o && !run.isPending && onClose()}>
      <DialogContent className="max-h-[90vh] max-w-xl overflow-y-auto">
        <DialogTitle>اخصم من رصيد {name}</DialogTitle>
        <DialogDescription>
          عنده رصيد {formatMoney(balance, currency)} دفعه ولسه ما اتحطش على حجوزات. اختار الحجوزات
          اللي يتخصم عليها والمبلغ — بيتوزع من أقرب حجز للأبعد. لو مش عايز تخصم دلوقتي سيبه، الرصيد
          هيفضل عنده.
        </DialogDescription>
        <ul className="divide-y rounded-lg border">
          {open.map((b) => (
            <li key={b.reservation_id} className="flex flex-wrap items-center gap-2 p-2 text-sm">
              <input
                type="checkbox"
                className="size-4"
                checked={picked.has(b.reservation_id)}
                onChange={() => toggle(b.reservation_id)}
                aria-label={`اخصم على ${b.ref}`}
              />
              <span className="font-mono text-xs" dir="ltr">
                {b.ref}
              </span>
              <span className="min-w-0 flex-1 truncate">
                {b.title ?? "—"}
                {b.start ? ` · ${dateAr(b.start)}` : ""}
              </span>
              <span className="tabular-nums text-bad">{formatMoney(Number(b.owes), currency)}</span>
              {spread[b.reservation_id] !== undefined && (
                <span className="w-full ps-6 text-xs text-good">
                  هيتخصم عليه {formatMoney(spread[b.reservation_id]!, currency)}
                  {spread[b.reservation_id]! >= Number(b.owes) - 0.005
                    ? " — يبقى خالص"
                    : ` — يفضل عليه ${formatMoney(Number(b.owes) - spread[b.reservation_id]!, currency)}`}
                </span>
              )}
            </li>
          ))}
        </ul>
        <label className="block space-y-1 text-sm">
          <span className="font-medium">المبلغ اللي يتخصم ({currency})</span>
          <Input
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            inputMode="decimal"
            dir="ltr"
          />
        </label>
        <p className="text-sm text-muted-foreground">
          بعد الخصم: يفضل عليه{" "}
          <b className="text-foreground">
            {formatMoney(Math.max(0, owesPicked - Math.min(v, balance)), currency)}
          </b>{" "}
          على الحجوزات دي، ويفضل رصيده{" "}
          <b className="text-foreground">{formatMoney(Math.max(0, balance - v), currency)}</b>.
        </p>
        {error && <p className="text-sm text-bad">{error}</p>}
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose} disabled={run.isPending}>
            سيبه رصيد
          </Button>
          <Button onClick={() => run.mutate()} disabled={run.isPending}>
            {run.isPending && <LoaderCircle className="size-4 animate-spin" />}
            اخصم من رصيده
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
