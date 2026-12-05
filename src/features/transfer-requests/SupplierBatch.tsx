// «طلب تحويل للمورد» on «مستحقات الدفع» (owner 2026-12-05): from the supplier's name, ONE request for all or some of
// his bookings — the whole amount or a part — without leaving the page. Each booking keeps its own request on the
// server (one open request per booking, never above what is owed), tied together as a batch: the GM approves it
// once and finance pays it as one transfer. A single booking is a plain request.
import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Layers, Loader2, Send } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { TextField } from "@/components/app/ui";
import { FormError, TextAreaField } from "@/features/master-data/components";
import { dateAr, formatMoney, todayIso } from "@/features/operations/model";
import { batchesQuery, createBatch, rejectOne, trSupplierPreviewQuery } from "./api";
import { batchItems, pickable, spreadTotal, type BatchRow } from "./batch";
import { defaultPayBy, num } from "./quick-deposit";

export function SupplierBatchDialog({
  supplier,
  currency,
  rows,
  only,
  amount,
  onClose,
  onDone,
}: {
  supplier: { id: string; name: string };
  currency: string;
  rows: BatchRow[];
  /** opened from one booking's row: that booking picked, the others there to add */
  only?: string;
  /** that booking's amount to start with (its next instalment) */
  amount?: number | null;
  onClose: () => void;
  onDone?: () => void;
}) {
  const qc = useQueryClient();
  const today = todayIso();
  const free = rows.filter(pickable);
  const [picked, setPicked] = useState<Set<string>>(
    () => new Set(only ? [only] : free.map((r) => r.reservation_id)),
  );
  const [amounts, setAmounts] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      free.map((r) => [
        r.reservation_id,
        String(
          r.reservation_id === only && amount && amount > 0 ? Math.min(amount, r.room) : r.room,
        ),
      ]),
    ),
  );
  const [total, setTotal] = useState("");
  const firstLate = useMemo(
    () =>
      rows
        .filter((r) => picked.has(r.reservation_id))
        .map((r) => r.late_on)
        .sort()[0] ?? null,
    [rows, picked],
  );
  // follows the ticked bookings until it is typed
  const [typedPayBy, setPayBy] = useState<string | null>(null);
  const payBy = typedPayBy ?? defaultPayBy(firstLate, today);
  const [note, setNote] = useState("");
  const [payeeName, setPayeeName] = useState("");
  const [payeeBank, setPayeeBank] = useState("");
  const [payeeAccount, setPayeeAccount] = useState("");
  const [error, setError] = useState("");
  const preview = useQuery(trSupplierPreviewQuery(supplier.id, currency));
  const account = preview.data?.account ?? null;
  const plan = batchItems(rows, picked, amounts, currency);
  const owedPicked = rows
    .filter((r) => picked.has(r.reservation_id) && pickable(r))
    .reduce((s, r) => s + r.room, 0);
  const allPicked = free.length > 0 && free.every((r) => picked.has(r.reservation_id));

  const toggle = (id: string) =>
    setPicked((p) => {
      const n = new Set(p);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  const [over, setOver] = useState(0);
  const fillTotal = (v: string) => {
    setTotal(v);
    const t = num(v);
    if (!(t > 0)) return setOver(0);
    const s = spreadTotal(rows, picked, t);
    setAmounts((a) => ({ ...a, ...s.amounts }));
    setOver(s.left);
  };

  const send = useMutation({
    mutationFn: async () => {
      if (typeof plan === "string") throw new Error(plan);
      if (payBy && payBy < today) throw new Error("آخر ميعاد للتحويل لازم يكون النهارده أو بعده");
      if (!account && payeeAccount.trim() === "")
        throw new Error("مفيش حساب تحويل محفوظ للمورد ده — اكتب رقم الحساب");
      return createBatch({
        party: supplier.id,
        currency,
        items: plan.items,
        payeeName: account ? "" : payeeName.trim(),
        payeeBank: account ? "" : payeeBank.trim(),
        payeeAccount: account ? "" : payeeAccount.trim(),
        description: note.trim(),
        payBy: payBy || null,
      });
    },
    onSuccess: (r) => {
      toast.success(
        r.batch_ref
          ? `اتبعت طلب التحويل ${r.batch_ref} (${r.requests.length} حجوزات) للمدير العام`
          : `اتبعت طلب التحويل ${r.ref} للمدير العام`,
      );
      void qc.invalidateQueries({ queryKey: ["tr"] });
      void qc.invalidateQueries({ queryKey: ["fd"] });
      onDone?.();
      onClose();
    },
    onError: (e) => {
      setError(e instanceof Error ? e.message : "تعذر إرسال الطلب");
      void qc.invalidateQueries({ queryKey: ["tr", "payables-open"] });
    },
  });

  return (
    <Dialog open onOpenChange={(o) => !o && !send.isPending && onClose()}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-3xl">
        <DialogTitle>طلب تحويل لـ {supplier.name}</DialogTitle>
        <DialogDescription>
          علّم الحجوزات اللي هتحوّل عليها واكتب مبلغ كل حجز (كله أو جزء). ده طلب واحد: المدير العام
          يوافق عليه مرة، والحسابات تحوّله مرة، والفلوس تتوزع على الحجوزات.
        </DialogDescription>

        <div className="flex flex-wrap items-end gap-3 rounded-xl border bg-muted/30 p-3 text-sm">
          <div className="me-auto">
            <p className="text-muted-foreground">المستحق على الحجوزات المختارة</p>
            <p className="font-display text-2xl font-semibold tabular-nums">
              {formatMoney(owedPicked, currency)}
            </p>
          </div>
          <TextField
            label="هتحوّل إجمالي كام؟ (اختياري)"
            inputMode="decimal"
            dir="ltr"
            value={total}
            onChange={(e) => fillTotal(e.target.value)}
            hint="بيتوزع على الحجوزات المعلّمة — الأقدم الأول"
            className="w-56"
          />
          {over > 0.005 && (
            <p className="w-full text-xs font-medium text-bad">
              {formatMoney(over, currency)} زيادة عن المستحق على الحجوزات المعلّمة — ما اتحطتش على
              حاجة
            </p>
          )}
        </div>

        <div className="overflow-x-auto rounded-xl border">
          <table className="w-full min-w-[620px] text-sm">
            <thead className="text-xs text-muted-foreground">
              <tr className="border-b bg-muted/30">
                <th className="w-10 px-3 py-2">
                  <input
                    type="checkbox"
                    aria-label="علّم كل الحجوزات"
                    checked={allPicked}
                    disabled={free.length === 0}
                    onChange={() =>
                      setPicked(allPicked ? new Set() : new Set(free.map((r) => r.reservation_id)))
                    }
                  />
                </th>
                <th className="px-2 py-2 text-start font-medium">الحجز</th>
                <th className="px-2 py-2 text-start font-medium">يتأخر من</th>
                <th className="px-2 py-2 text-end font-medium">المستحق</th>
                <th className="px-3 py-2 text-end font-medium">هتحوّل</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const can = pickable(r);
                const on = picked.has(r.reservation_id);
                return (
                  <tr
                    key={r.reservation_id}
                    className={cn("border-b last:border-0", !can && "text-muted-foreground")}
                  >
                    <td className="px-3 py-2 text-center">
                      <input
                        type="checkbox"
                        aria-label={`علّم الحجز ${r.ref}`}
                        checked={can && on}
                        disabled={!can}
                        onChange={() => toggle(r.reservation_id)}
                      />
                    </td>
                    <td className="px-2 py-2">
                      <p className="font-semibold">{r.ref}</p>
                      <p className="text-xs text-muted-foreground">
                        {r.title}
                        {r.customer ? ` · ${r.customer}` : ""}
                      </p>
                      {r.open && (
                        <p className="text-xs text-amber-700 dark:text-amber-300">
                          عليه طلب {r.open.ref}
                          {r.open.by ? ` من ${r.open.by}` : ""}
                        </p>
                      )}
                    </td>
                    <td
                      className={cn(
                        "whitespace-nowrap px-2 py-2 text-xs",
                        r.late_on < today && "font-semibold text-bad",
                      )}
                    >
                      {dateAr(r.late_on)}
                    </td>
                    <td className="px-2 py-2 text-end tabular-nums">
                      {formatMoney(r.room, currency)}
                    </td>
                    <td className="px-3 py-2 text-end">
                      {can ? (
                        <input
                          aria-label={`مبلغ الحجز ${r.ref}`}
                          inputMode="decimal"
                          dir="ltr"
                          disabled={!on}
                          value={amounts[r.reservation_id] ?? ""}
                          onChange={(e) =>
                            setAmounts((a) => ({ ...a, [r.reservation_id]: e.target.value }))
                          }
                          className="h-9 w-32 rounded-md border bg-background px-2 text-end tabular-nums disabled:opacity-50"
                        />
                      ) : (
                        "—"
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <TextField
          label="آخر ميعاد للتحويل (اختياري)"
          type="date"
          dir="ltr"
          min={today}
          value={payBy}
          onChange={(e) => setPayBy(e.target.value)}
          hint="بعد الميعاد ده الطلب بيبان متأخر في «مستحقات الدفع»؛ من غيره بيتأخر من يوم الخدمة"
        />

        {preview.isLoading ? (
          <p className="text-xs text-muted-foreground">بيجهّز بيانات الحساب…</p>
        ) : account ? (
          <p className="rounded-lg border p-2 text-xs">
            هيتحوّل على: <b>{account.holder}</b>
            {account.bank ? ` · ${account.bank}` : ""} · <span dir="ltr">{account.number}</span>
          </p>
        ) : (
          <div className="grid gap-2 rounded-lg border border-amber-500/40 bg-amber-500/5 p-2">
            <p className="text-xs font-medium">مفيش حساب تحويل محفوظ للمورد ده — اكتبه:</p>
            <TextField
              label="اسم صاحب الحساب"
              value={payeeName}
              onChange={(e) => setPayeeName(e.target.value)}
            />
            <TextField
              label="البنك"
              value={payeeBank}
              onChange={(e) => setPayeeBank(e.target.value)}
            />
            <TextField
              label="رقم الحساب / IBAN / المحفظة"
              dir="ltr"
              value={payeeAccount}
              onChange={(e) => setPayeeAccount(e.target.value)}
            />
          </div>
        )}

        <TextAreaField
          label="ملاحظة (اختياري)"
          rows={2}
          value={note}
          onChange={(e) => setNote(e.target.value)}
        />

        <div className="flex flex-wrap items-center gap-2">
          <Button
            onClick={() => send.mutate()}
            disabled={send.isPending || typeof plan === "string"}
          >
            {send.isPending ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              <Send className="size-4" />
            )}
            ابعت للمدير العام
            {typeof plan !== "string"
              ? ` (${plan.items.length} ${plan.items.length === 1 ? "حجز" : "حجوزات"} · ${formatMoney(plan.total, currency)})`
              : ""}
          </Button>
          <Button variant="ghost" onClick={onClose} disabled={send.isPending}>
            إلغاء
          </Button>
          {typeof plan === "string" && picked.size > 0 && (
            <span className="text-xs text-muted-foreground">{plan}</span>
          )}
          <FormError message={error} />
        </div>
      </DialogContent>
    </Dialog>
  );
}

const MEMBER_STATE: Record<string, string> = {
  pending: "مستني المدير",
  approved: "مستني التحويل",
  executed: "اتحوّل",
  rejected: "اترفض",
  cancelled: "اتلغى",
};

/**
 * «طلب مجمّع» on a request (cards, the GM's panel and dialogs, the pay dialog): its bookings and total, and
 * that a decision / payment covers all of them. Renders nothing for a request outside a batch.
 */
export function BatchNote({
  id,
  currency,
  what = "decide",
  canReject = false,
  className,
}: {
  id: string;
  currency: string;
  /** decide = the GM's approval / refusal; pay = finance's transfer; info = just the list */
  what?: "decide" | "pay" | "info";
  /** the GM may refuse one booking alone (e.g. it was cancelled), the rest of the request staying */
  canReject?: boolean;
  className?: string;
}) {
  const qc = useQueryClient();
  const q = useQuery(batchesQuery([id]));
  const [rejecting, setRejecting] = useState<string | null>(null);
  const [why, setWhy] = useState("");
  const reject = useMutation({
    mutationFn: (m: string) => rejectOne(m, why.trim()),
    onSuccess: () => {
      toast.success("اترفض الحجز ده لوحده — باقي الطلب زي ما هو");
      setRejecting(null);
      setWhy("");
      void qc.invalidateQueries({ queryKey: ["tr"] });
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "تعذر الرفض"),
  });
  const b = q.data?.get(id);
  if (!b) return null;
  const live = b.members.filter((m) => m.status !== "rejected" && m.status !== "cancelled");
  return (
    <div className={cn("rounded-lg border border-primary/30 bg-primary/5 p-2 text-xs", className)}>
      <p className="flex items-center gap-1.5 font-semibold">
        <Layers className="size-3.5" aria-hidden="true" />
        طلب مجمّع {b.batch_ref}: {live.length} حجوزات بإجمالي {formatMoney(b.total, currency)}
      </p>
      {what !== "info" && (
        <p className="mt-0.5 text-muted-foreground">
          {what === "pay"
            ? "تحويل واحد بالإجمالي — بيتسجل على كل حجز بمبلغه، ورسوم البنك مرة واحدة."
            : "القرار بيمشي على كل الحجوزات اللي في الطلب مرة واحدة."}
        </p>
      )}
      <ul className="mt-1 space-y-0.5">
        {b.members.map((m) => (
          <li key={m.id} className="flex flex-wrap justify-between gap-x-3">
            <span>
              {m.booking_ref ?? "—"} · {m.ref}
              <span className="text-muted-foreground"> · {MEMBER_STATE[m.status] ?? m.status}</span>
            </span>
            <span className="flex items-center gap-2">
              <span className="tabular-nums">{formatMoney(m.amount, currency)}</span>
              {canReject &&
                (m.status === "pending" || m.status === "approved") &&
                live.length > 1 &&
                rejecting !== m.id && (
                  <button
                    type="button"
                    className="text-bad underline-offset-2 hover:underline"
                    onClick={() => {
                      setRejecting(m.id);
                      setWhy("");
                    }}
                  >
                    ارفض ده لوحده
                  </button>
                )}
            </span>
            {rejecting === m.id && (
              <span className="flex w-full flex-wrap items-center gap-2 pt-1">
                <input
                  aria-label={`سبب رفض ${m.ref}`}
                  value={why}
                  onChange={(e) => setWhy(e.target.value)}
                  placeholder="سبب الرفض"
                  className="h-8 min-w-40 flex-1 rounded-md border bg-background px-2"
                />
                <Button
                  type="button"
                  size="sm"
                  variant="destructive"
                  disabled={reject.isPending || why.trim() === ""}
                  onClick={() => reject.mutate(m.id)}
                >
                  ارفضه
                </Button>
                <Button type="button" size="sm" variant="ghost" onClick={() => setRejecting(null)}>
                  رجوع
                </Button>
              </span>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
