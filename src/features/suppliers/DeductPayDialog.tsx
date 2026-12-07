// «خصم ودفع» on the supplier page (owner 2026-12-07: «ده المفروض خصم وادفع»): pick the booking, the amount, see the
// 3% withheld and what goes to the supplier, send. It is the existing supplier-deposit transfer request
// (`transfer_request_create`) with the existing 3% tick (`transfer_request_wht_set`) — the server computes the tax
// (`supplier_wht_quote`), the GM approves and finance transfers the net, as from «طلبات التحويل».
import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Percent } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { formatMoney, dateAr } from "@/features/operations/model";
import { createRequest, trKeys } from "@/features/transfer-requests/api";
import { setRequestWht, whtQuoteQuery } from "@/features/wht/api";
import { supplierKeys } from "./api";
import type { SupplierPayable, SupplierProfile } from "./model";

const room = (x: SupplierPayable) => Number(x.request_room ?? x.remaining - x.requested);

export function DeductPayDialog({ p, onClose }: { p: SupplierProfile; onClose: () => void }) {
  const qc = useQueryClient();
  const open = useMemo(
    () =>
      (p.payables ?? [])
        .filter((x) => (x.status ?? "ok") === "ok" && room(x) > 0.005)
        .sort((a, b) => (a.due_date ?? "9999").localeCompare(b.due_date ?? "9999")),
    [p.payables],
  );
  const [rid, setRid] = useState(open[0]?.reservation_id ?? "");
  const pick = open.find((x) => x.reservation_id === rid) ?? null;
  const [amount, setAmount] = useState(pick ? String(room(pick)) : "");
  const [note, setNote] = useState("");
  const [payee, setPayee] = useState({ name: "", bank: "", account: "" });
  const [error, setError] = useState("");
  const gross = Number(amount) || 0;
  const cur = pick?.currency ?? "EGP";
  const quote = useQuery({
    ...whtQuoteQuery(p.party.id, cur, gross),
    enabled: Boolean(pick) && cur === "EGP" && gross > 0,
  });
  const q = quote.data;
  const saved =
    p.payout_accounts.find((a) => a.currency === cur && a.is_default) ??
    p.payout_accounts.find((a) => a.currency === cur);

  const send = useMutation({
    mutationFn: async () => {
      if (!pick) throw new Error("اختار الحجز");
      if (!(gross > 0)) throw new Error("اكتب المبلغ");
      if (gross > room(pick) + 0.005)
        throw new Error(
          `المبلغ أكبر من اللي ممكن يتطلب على الحجز ده (${formatMoney(room(pick), cur)})`,
        );
      if (cur !== "EGP") throw new Error("الخصم 3% على الجنيه المصري بس");
      if (!saved && !payee.account.trim()) throw new Error("اكتب رقم حساب أو محفظة المورد");
      const made = await createRequest({
        purpose: "supplier_deposit",
        amount: gross,
        description: note.trim(),
        sourceKind: "bank",
        sourceAccount: null,
        category: "",
        department: "",
        party: null,
        reservation: pick.reservation_id,
        currency: cur,
        payeeName: saved ? "" : payee.name.trim(),
        payeeBank: saved ? "" : payee.bank.trim(),
        payeeAccount: saved ? "" : payee.account.trim(),
      });
      try {
        await setRequestWht(made.id, true);
      } catch (e) {
        throw new Error(
          `الطلب ${made.ref} اتبعت، بس الخصم 3% ماتسجلش عليه: ${e instanceof Error ? e.message : ""} — علّمه من الطلب نفسه`,
        );
      }
      return made;
    },
    onSuccess: (r) => {
      toast.success(
        `اتبعت ${r.ref} — خصم 3% ${formatMoney(q?.amount ?? 0, cur)}، وهيتحول للمورد ${formatMoney(q?.net ?? gross, cur)} بعد موافقة المدير العام`,
      );
      void qc.invalidateQueries({ queryKey: trKeys.all });
      void qc.invalidateQueries({ queryKey: supplierKeys.one(p.party.id) });
      onClose();
    },
    onError: (e) => {
      setError(e instanceof Error ? e.message : "تعذر إرسال الطلب");
      void qc.invalidateQueries({ queryKey: trKeys.all });
    },
  });

  return (
    <Dialog open onOpenChange={(o) => !o && !send.isPending && onClose()}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-lg">
        <DialogTitle className="flex items-center gap-2">
          <Percent className="size-4 text-primary" /> خصم ودفع
        </DialogTitle>
        <DialogDescription>
          {p.party.name} · <span dir="ltr">{p.party.code}</span> — نخصم 3% تحت حساب الضريبة ونحوّل
          الباقي للمورد. الطلب بيروح للمدير العام وبعدها الحسابات بتحوّل.
        </DialogDescription>
        {open.length === 0 ? (
          <p className="rounded-lg bg-muted p-3 text-sm">
            مفيش حجز عليه فلوس للمورد ده يتطلب لها تحويل دلوقتي.
          </p>
        ) : (
          <div className="space-y-3 text-sm">
            <label className="grid gap-1">
              الحجز
              <select
                className="h-9 rounded-md border bg-background px-2"
                value={rid}
                onChange={(e) => {
                  setRid(e.target.value);
                  const x = open.find((o) => o.reservation_id === e.target.value);
                  setAmount(x ? String(room(x)) : "");
                }}
              >
                {open.map((x) => (
                  <option key={x.reservation_id} value={x.reservation_id}>
                    {x.ref} · {x.customer ?? ""} · باقي {formatMoney(room(x), x.currency)}
                    {x.due_date ? ` · آخر ميعاد ${dateAr(x.due_date)}` : ""}
                  </option>
                ))}
              </select>
            </label>
            <label className="grid gap-1">
              المبلغ قبل الخصم
              <Input
                dir="ltr"
                inputMode="decimal"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
              />
            </label>
            {cur !== "EGP" ? (
              <p className="rounded-lg bg-warn/15 p-2 text-xs">الخصم 3% على الجنيه المصري بس.</p>
            ) : (
              <div className="grid grid-cols-3 gap-2 rounded-xl border p-3 text-center">
                <div>
                  <p className="text-[11px] text-muted-foreground">المبلغ الأصلي</p>
                  <p className="font-semibold tabular-nums">{formatMoney(gross, cur)}</p>
                </div>
                <div>
                  <p className="text-[11px] text-muted-foreground">
                    الخصم {q ? `${q.rate}%` : "3%"}
                    {q?.vat_inclusive ? " (من غير الضريبة المضافة)" : ""}
                  </p>
                  <p className="font-semibold tabular-nums text-bad">
                    {quote.isFetching && !q ? "…" : formatMoney(q?.amount ?? 0, cur)}
                  </p>
                </div>
                <div>
                  <p className="text-[11px] text-muted-foreground">هيتحول للمورد</p>
                  <p className="font-semibold tabular-nums text-good">
                    {quote.isFetching && !q ? "…" : formatMoney(q?.net ?? gross, cur)}
                  </p>
                </div>
                {q && !q.allowed && (
                  <p className="col-span-3 text-xs text-bad">
                    المورد ده مش متسجل عليه خصم 3% — راجع إعداداته.
                  </p>
                )}
              </div>
            )}
            {saved ? (
              <p className="rounded-lg bg-muted p-2 text-xs">
                هيتحول على حسابه المحفوظ: <b>{saved.label}</b>
                {saved.bank ? ` · ${saved.bank}` : ""}
              </p>
            ) : (
              <div className="grid gap-2 rounded-lg border p-2">
                <p className="text-xs text-muted-foreground">
                  مفيش حساب محفوظ للمورد ده — اكتب هيتحول على إيه:
                </p>
                <Input
                  placeholder="اسم المستفيد"
                  value={payee.name}
                  onChange={(e) => setPayee({ ...payee, name: e.target.value })}
                />
                <Input
                  placeholder="البنك / المحفظة"
                  value={payee.bank}
                  onChange={(e) => setPayee({ ...payee, bank: e.target.value })}
                />
                <Input
                  dir="ltr"
                  placeholder="رقم الحساب / المحفظة"
                  value={payee.account}
                  onChange={(e) => setPayee({ ...payee, account: e.target.value })}
                />
              </div>
            )}
            <label className="grid gap-1">
              ملاحظة (اختياري)
              <Input value={note} onChange={(e) => setNote(e.target.value)} />
            </label>
            {error && <p className="rounded-md bg-bad/10 p-2 text-xs text-bad">{error}</p>}
          </div>
        )}
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose} disabled={send.isPending}>
            إلغاء
          </Button>
          <Button
            onClick={() => {
              setError("");
              send.mutate();
            }}
            disabled={
              send.isPending || !pick || cur !== "EGP" || !(gross > 0) || Boolean(q && !q.allowed)
            }
          >
            {send.isPending ? "بيبعت…" : "تطبيق الخصم والدفع"}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
