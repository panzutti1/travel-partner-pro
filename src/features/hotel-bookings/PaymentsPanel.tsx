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
import { supabase } from "@/integrations/supabase/client";
import { formatMoney } from "@/features/operations/model";
import { balanceQuery, payKeys, spendBalance } from "@/features/payments/api";
import { detailQuery } from "./api";
import { coverageQuery } from "./coverage";
import { PaymentForm } from "./Pipeline";
import { ourShare } from "@/features/payments/SupplierCollectStrip";

const r2 = (n: number) => Math.round(n * 100) / 100;

/** The most «خصم من الرصيد» may take on this line: what is left of our share, never above the balance. */
export function balanceCap(outstanding: number, atHotel: number, balance: number): number {
  return Math.max(0, r2(Math.min(balance, outstanding - atHotel)));
}

export function PaymentsPanel({ id, open }: { id: string; open?: boolean }) {
  const qc = useQueryClient();
  const { allows } = useAuth();
  const d = useQuery(detailQuery(id));
  const b = d.data;
  const bal = useQuery({ ...balanceQuery(b?.customer.id ?? ""), enabled: Boolean(b?.customer.id) });
  const cov = useQuery(coverageQuery(id));
  const [amount, setAmount] = useState("");
  const [busy, setBusy] = useState(false);
  const [payOpen, setPayOpen] = useState(Boolean(open));
  if (!b) return null;
  const canPay = allows("hotel_bookings.manage") || allows("receipts.create");
  // what WE still collect (the part the customer pays the hotel directly is not ours)
  const ours = ourShare(b).ours;
  async function paid() {
    await Promise.all([
      qc.invalidateQueries({ queryKey: ["hb"] }),
      qc.invalidateQueries({ queryKey: ["manifest"] }),
    ]);
  }
  const cur = b.currency;
  const balance = Number(bal.data?.[cur] ?? 0);
  const atHotel = Number(cov.data?.periods.find((p) => p.reservation_id === id)?.at_hotel ?? 0);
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
      {ours > 0.005 && canPay && b.stage !== "cancelled" && (
        <div className="space-y-2 rounded-md border border-amber-500/50 bg-amber-500/10 p-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-semibold">
              عليه لينا {formatMoney(ours, b.currency)} — سجّل الدفع دلوقتي
            </span>
            {!payOpen && (
              <Button size="sm" className="ms-auto h-7" onClick={() => setPayOpen(true)}>
                سجّل الدفع
              </Button>
            )}
          </div>
          {payOpen && <PaymentForm b={b} onDone={() => void paid()} />}
        </div>
      )}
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
      {Object.entries(bal.data ?? {})
        .filter(([c, v]) => c !== cur && Number(v) > 0.005)
        .map(([c, v]) => (
          <OtherCurrency key={c} id={id} from={c} balance={Number(v)} canUse={canUse} />
        ))}
    </section>
  );
}

type FxQuote = {
  from: string;
  to: string;
  rate: number | null;
  available: number;
  reason: string | null;
};

/** His confirmed balance in another currency: converted onto this booking at TODAY's rate (owner 2026-11-24). */
function OtherCurrency(p: { id: string; from: string; balance: number; canUse: boolean }) {
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ["hb", "fx-quote", p.id, p.from],
    retry: false,
    queryFn: async (): Promise<FxQuote> => {
      const r = await supabase.rpc(
        "booking_fx_quote" as never,
        { _reservation: p.id, _from: p.from } as never,
      );
      if (r.error) throw new Error(r.error.message);
      return r.data as unknown as FxQuote;
    },
  });
  const [busy, setBusy] = useState(false);
  if (q.isError || !q.data) return null;
  const x = q.data;
  async function convert() {
    setBusy(true);
    try {
      const r = await supabase.rpc(
        "booking_fx_cover" as never,
        { _reservation: p.id, _from: p.from, _need: null, _note: "" } as never,
      );
      if (r.error) throw new Error(r.error.message || "تعذر التحويل");
      const d = r.data as { from_amount: number; converted: number; currency: string };
      toast.success(
        `اتحوّل ${formatMoney(d.from_amount, p.from)} = ${formatMoney(d.converted, d.currency)} على الحجز`,
      );
      await qc.invalidateQueries({ queryKey: ["hb"] });
      await qc.invalidateQueries({ queryKey: ["pay"] });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "تعذر التحويل");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="flex flex-wrap items-center gap-2 rounded border border-dashed p-2 text-xs">
      <span>
        رصيده بالـ {p.from}: <b className="tabular-nums">{formatMoney(p.balance, p.from)}</b>
      </span>
      {x.rate ? (
        <span className="text-muted-foreground">
          سعر النهارده: 1 {p.from} = {x.rate} {x.to}
        </span>
      ) : (
        <span className="text-bad">{x.reason ?? "مفيش سعر صرف معتمد النهارده"}</span>
      )}
      {p.canUse && x.rate && x.available > 0.005 && (
        <Button
          size="sm"
          variant="outline"
          className="h-7"
          disabled={busy}
          onClick={() => void convert()}
        >
          حوّلها للحجز ده
        </Button>
      )}
    </div>
  );
}
