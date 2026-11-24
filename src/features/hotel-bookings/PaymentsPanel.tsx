// «المدفوعات» inside the arrival / check-in screens (owner 2026-11-24, batch 2 — Decision 5): what was paid on
// this booking line, the customer's confirmed balance not used yet, and — for whoever holds
// `customer_credit.apply` — «اخصم من رصيده على الحجز ده». Always an explicit click: nothing moves a balance by
// itself, and only onto THIS booking (the server's `booking_use_balance`: party lock, confirmed receipts only,
// never above what is owed). The amount offered stops at our share (the part paid at the hotel is not ours).
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useAuth } from "@/lib/auth";
import { formatMoney } from "@/features/operations/model";
import { balanceQuery, payKeys, spendBalance } from "@/features/payments/api";
import { detailQuery } from "./api";
import { coverageQuery } from "./coverage";

const r2 = (n: number) => Math.round(n * 100) / 100;

/** The most «خصم من الرصيد» may take on this line: what is left of our share, never above the balance. */
export function balanceCap(outstanding: number, atHotel: number, balance: number): number {
  return Math.max(0, r2(Math.min(balance, outstanding - atHotel)));
}

export function PaymentsPanel({ id }: { id: string }) {
  const qc = useQueryClient();
  const { allows } = useAuth();
  const d = useQuery(detailQuery(id));
  const b = d.data;
  const bal = useQuery({ ...balanceQuery(b?.customer.id ?? ""), enabled: Boolean(b?.customer.id) });
  const cov = useQuery(coverageQuery(id));
  const [amount, setAmount] = useState("");
  const [busy, setBusy] = useState(false);
  if (!b) return null;
  const cur = b.currency;
  const balance = Number(bal.data?.[cur] ?? 0);
  const atHotel = Number(
    cov.data?.periods.find((p) => p.reservation_id === id)?.at_hotel ?? 0,
  );
  const cap = balanceCap(Math.max(b.outstanding, 0), atHotel, balance);
  const canUse = allows("customer_credit.apply");
  const typed = amount === "" ? cap : Number(amount);
  const bad = !(typed > 0) || typed > cap + 0.005;

  async function use() {
    setBusy(true);
    try {
      const used = await spendBalance(id, r2(typed));
      toast.success(`اتخصم ${formatMoney(used, cur)} من رصيد العميل على الحجز ده`);
      setAmount("");
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["hb"] }),
        qc.invalidateQueries({ queryKey: payKeys.balance(b!.customer.id) }),
        qc.invalidateQueries({ queryKey: ["manifest"] }),
      ]);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "تعذر الخصم من الرصيد");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="space-y-2 rounded-md border p-3 text-sm" data-testid="payments-panel">
      <h3 className="font-medium">المدفوعات</h3>
      {b.payments.length === 0 ? (
        <p className="text-xs text-muted-foreground">مفيش دفعات على الحجز ده لسه.</p>
      ) : (
        <ul className="divide-y rounded border text-xs">
          {b.payments.map((p) => (
            <li key={p.ref} className="flex flex-wrap items-center gap-2 px-2 py-1">
              <span dir="ltr" className="font-medium">
                {p.ref}
              </span>
              <span className="text-muted-foreground">{p.date}</span>
              <span className="min-w-0 flex-1 truncate text-muted-foreground">
                {p.from_balance ? "من رصيد العميل" : (p.method ?? "")}
                {p.account ? ` · ${p.account}` : ""}
              </span>
              <span className="tabular-nums">{formatMoney(p.amount, p.currency)}</span>
              {p.check === "pending" && (
                <span className="rounded-full bg-warn/20 px-1.5">مستني تأكيد الحسابات</span>
              )}
            </li>
          ))}
        </ul>
      )}
      <p className="text-xs">
        رصيد العميل المتاح (مؤكد ومش مستخدم):{" "}
        <b className="tabular-nums">{formatMoney(balance, cur)}</b>
      </p>
      {balance > 0.005 && cap > 0.005 && canUse && (
        <div className="flex flex-wrap items-end gap-2">
          <label className="grid gap-1 text-xs">
            المبلغ (لحد {formatMoney(cap, cur)})
            <Input
              inputMode="decimal"
              className="h-8 w-36"
              value={amount}
              placeholder={String(cap)}
              onChange={(e) => setAmount(e.target.value)}
            />
          </label>
          <Button size="sm" disabled={busy || bad} onClick={() => void use()}>
            اخصم من رصيده على الحجز ده
          </Button>
        </div>
      )}
      {balance > 0.005 && cap > 0.005 && !canUse && (
        <p className="text-xs text-muted-foreground">
          الخصم من رصيد العميل لمين عنده صلاحية «استخدام رصيد العميل» (الحسابات / المدير العام).
        </p>
      )}
    </section>
  );
}
