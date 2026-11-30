// «اعمل للمورد» — the supplier's own action bar under the header (owner 2026-11-24: «زيها لكل مورد بس تكون فيت على
// المورد»), the counterpart of the customer page's bar: pay him (a transfer request for the nearest payable),
// ask him for money we are owed, WhatsApp, his statement, his payment days and the offset with our credit.
// Every button follows the same rights as the place it comes from; the server checks again.
import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { CalendarClock, FileText, HandCoins, MessageCircle, Scale } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { useAuth } from "@/lib/auth";
import { formatMoney } from "@/features/operations/model";
import { waNumber } from "@/features/documents/model";
import { setPaymentDays } from "@/features/finance-desk/api";
import { NewRequestDialog } from "@/features/transfer-requests/components";
import { CollectionRequestButton } from "@/features/collection-request/CollectionRequestButton";
import { SupplierChequeButton } from "@/features/cheques/SupplierCheques";
import { supplierKeys } from "./api";
import type { SupplierProfile, SupplierPayable } from "./model";

/** The payable to ask a transfer for first: the nearest due date with room for a request. */
export function nextPayable(
  rows: readonly SupplierPayable[] | null | undefined,
): SupplierPayable | null {
  const open = (rows ?? []).filter(
    (x) =>
      (x.status ?? "ok") === "ok" && Number(x.request_room ?? x.remaining - x.requested) > 0.005,
  );
  open.sort((a, b) => (a.due_date ?? "9999").localeCompare(b.due_date ?? "9999"));
  return open[0] ?? null;
}

export function SupplierActions({
  p,
  phone,
  onStatement,
}: {
  p: SupplierProfile;
  phone: string;
  onStatement: () => void;
}) {
  const qc = useQueryClient();
  const { allows } = useAuth();
  const [pay, setPay] = useState<SupplierPayable | null>(null);
  const [days, setDays] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const next = p.can.money ? nextPayable(p.payables) : null;
  const canOffset = allows("supplier_payments.create") && allows("supplier_costs.view");
  const canDays = p.can.edit || p.can.money;
  const currencies = Array.from(
    new Set([...p.stats.money.map((m) => m.currency), p.party.default_currency ?? "EGP"]),
  );
  const refresh = () => void qc.invalidateQueries({ queryKey: supplierKeys.one(p.party.id) });

  async function offset() {
    setBusy(true);
    try {
      let total = 0;
      for (const cur of currencies) {
        const r = await supabase.rpc(
          "supplier_offset_run" as never,
          { _supplier: p.party.id, _currency: cur } as never,
        );
        if (r.error) throw new Error(r.error.message || "تعذر عمل المقاصة");
        total += Number(r.data ?? 0);
      }
      if (total > 0) toast.success(`اتعملت مقاصة بـ ${total.toLocaleString("ar-EG")}`);
      else toast.info("مفيش رصيد حر لينا عنده، أو مفيش مستحقات تتخصم منه");
      refresh();
      void qc.invalidateQueries({ queryKey: ["supplier"] });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "تعذر عمل المقاصة");
    } finally {
      setBusy(false);
    }
  }

  async function saveDays() {
    const n = Number(days);
    if (!Number.isInteger(n) || n < 0 || n > 365) {
      toast.error("اكتب عدد أيام صحيح (0 – 365)");
      return;
    }
    setBusy(true);
    try {
      await setPaymentDays(p.party.id, n);
      toast.success("اتحفظت مدة الدفع");
      setDays(null);
      refresh();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "تعذر الحفظ");
    } finally {
      setBusy(false);
    }
  }

  const wa = waNumber(phone);
  const nothing =
    !next && !p.can.money && !wa && !(p.can.money || p.can.balances) && !canDays && !canOffset;
  if (nothing) return null;

  return (
    <div className="flex flex-wrap gap-2 print:hidden" aria-label="اعمل للمورد">
      {next && (
        <Button variant="outline" onClick={() => setPay(next)}>
          <HandCoins className="size-4" /> اطلب تحويل له
          <span className="text-xs text-muted-foreground tabular-nums">
            ({next.ref} · {formatMoney(Number(next.request_room ?? next.remaining), next.currency)})
          </span>
        </Button>
      )}
      {p.can.money && (
        <CollectionRequestButton scope={{ kind: "supplier", party: p.party.id }} size="default" />
      )}
      <SupplierChequeButton party={{ id: p.party.id, name: p.party.name }} />
      {wa && (
        <Button asChild variant="outline">
          <a href={`https://wa.me/${wa}`} target="_blank" rel="noreferrer">
            <MessageCircle className="size-4" /> كلّمه واتساب
          </a>
        </Button>
      )}
      {(p.can.money || p.can.balances) && (
        <Button variant="outline" onClick={onStatement}>
          <FileText className="size-4" /> كشف الحساب
        </Button>
      )}
      {canDays && (
        <Button variant="outline" onClick={() => setDays(String(p.party.payment_due_days ?? 3))}>
          <CalendarClock className="size-4" /> مدة الدفع ({p.party.payment_due_days ?? 3} يوم)
        </Button>
      )}
      {canOffset && (
        <Button variant="outline" disabled={busy} onClick={() => void offset()}>
          <Scale className="size-4" /> مقاصة من رصيدنا عنده
        </Button>
      )}

      {pay && (
        <NewRequestDialog
          payFor={pay.ref}
          payAmount={Number(pay.request_room ?? pay.remaining)}
          onClose={() => setPay(null)}
          onSent={refresh}
        />
      )}
      {days !== null && (
        <Dialog open onOpenChange={(o) => !o && !busy && setDays(null)}>
          <DialogContent className="sm:max-w-sm">
            <DialogTitle>مدة الدفع للمورد</DialogTitle>
            <DialogDescription>
              بندفعله قبل الوصول بكام يوم لو مفيش جدول دفع متسجل في شروط التعامل.
            </DialogDescription>
            <label className="grid gap-1 text-sm">
              عدد الأيام
              <Input
                inputMode="numeric"
                value={days}
                onChange={(e) => setDays(e.target.value)}
                dir="ltr"
              />
            </label>
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setDays(null)} disabled={busy}>
                رجوع
              </Button>
              <Button onClick={() => void saveDays()} disabled={busy}>
                احفظ
              </Button>
            </div>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}
