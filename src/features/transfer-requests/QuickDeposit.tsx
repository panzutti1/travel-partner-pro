// «طلب تحويل» straight from the bookings sheet (owner 2026-12-05): one click on a booking line opens a short form —
// the whole amount still owed to its supplier or a part of it, an optional last day for the transfer, a note —
// and sends it to the general manager. The server keeps one open request per booking and supplier and never
// lets a request pass what is still owed (`tr_create`); the sheet asks `booking_deposit_status` for its state.
import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CalendarClock, Loader2, Send } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { TextField } from "@/components/app/ui";
import { FormError, TextAreaField } from "@/features/master-data/components";
import { dateAr, formatMoney, todayIso } from "@/features/operations/model";
import {
  createRequest,
  depositPreviewQuery,
  payByQuery,
  setPayBy,
  type DepositStatus,
} from "./api";
import { defaultPayBy, quickAmount } from "./quick-deposit";
export { depositButton } from "./quick-deposit";

export function QuickDepositDialog({
  s,
  title,
  onClose,
}: {
  s: DepositStatus;
  /** the service, as the sheet names it */
  title?: string;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const today = todayIso();
  const [mode, setMode] = useState<"full" | "part">("full");
  const [typed, setTyped] = useState("");
  const [payBy, setPayByDate] = useState(defaultPayBy(s.due, today));
  const [note, setNote] = useState("");
  const [payeeName, setPayeeName] = useState("");
  const [payeeBank, setPayeeBank] = useState("");
  const [payeeAccount, setPayeeAccount] = useState("");
  const [error, setError] = useState("");
  const amount = quickAmount(mode, s.room, typed);
  const preview = useQuery(
    depositPreviewQuery(s.reservation_id, typeof amount === "number" ? amount : s.room),
  );
  const account = preview.data?.account ?? null;
  const late = s.due && s.due < today;
  const send = useMutation({
    mutationFn: async () => {
      if (typeof amount === "string") throw new Error(amount);
      if (payBy && payBy < today) throw new Error("آخر ميعاد للتحويل لازم يكون النهارده أو بعده");
      if (!account && payeeAccount.trim() === "")
        throw new Error("مفيش حساب تحويل محفوظ للمورد ده — اكتب رقم الحساب");
      const q = await createRequest({
        purpose: "supplier_deposit",
        amount,
        description: note.trim(),
        sourceKind: "bank",
        sourceAccount: null,
        category: "",
        department: "",
        party: null,
        reservation: s.reservation_id,
        currency: s.currency,
        payeeName: account ? "" : payeeName.trim(),
        payeeBank: account ? "" : payeeBank.trim(),
        payeeAccount: account ? "" : payeeAccount.trim(),
      });
      if (payBy) {
        try {
          await setPayBy(q.id, payBy);
        } catch {
          toast.warning(`الطلب ${q.ref} اتبعت، بس الميعاد ما اتحفظش — حطه من طلبات التحويل`);
        }
      }
      return q;
    },
    onSuccess: (q) => {
      toast.success(`اتبعت طلب التحويل ${q.ref} للمدير العام`);
      void qc.invalidateQueries({ queryKey: ["tr"] });
      onClose();
    },
    onError: (e) => {
      setError(e instanceof Error ? e.message : "تعذر إرسال الطلب");
      void qc.invalidateQueries({ queryKey: ["tr", "deposit-status"] });
    },
  });
  return (
    <Dialog open onOpenChange={(o) => !o && !send.isPending && onClose()}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-lg">
        <DialogTitle>طلب تحويل للمورد — {s.ref}</DialogTitle>
        <DialogDescription>
          {s.supplier ?? "المورد"}
          {title ? ` · ${title}` : ""}. الطلب بيروح للمدير العام يوافق، وبعدها الحسابات تحوّل.
        </DialogDescription>

        <div className="rounded-xl border bg-muted/30 p-3 text-sm">
          <p className="text-muted-foreground">المستحق للمورد على الحجز ده</p>
          <p className="font-display text-2xl font-semibold tabular-nums">
            {formatMoney(s.room, s.currency)}
          </p>
          {s.due && (
            <p className={cn("text-xs", late ? "font-semibold text-bad" : "text-muted-foreground")}>
              ميعاد المورد {dateAr(s.due)}
              {late ? " — عدّى" : ""}
            </p>
          )}
        </div>

        <fieldset className="grid gap-2">
          <legend className="mb-1 text-sm font-medium">هتحوّل كام؟</legend>
          <div className="grid grid-cols-2 gap-2">
            {(
              [
                ["full", `المبلغ كامل (${formatMoney(s.room, s.currency)})`],
                ["part", "جزء منه"],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                aria-pressed={mode === k}
                onClick={() => setMode(k)}
                className={cn(
                  "rounded-lg border px-3 py-2 text-sm font-semibold transition-colors",
                  mode === k
                    ? "border-primary bg-primary-solid text-primary-foreground"
                    : "bg-background hover:border-primary/50 hover:bg-primary/10",
                )}
              >
                {label}
              </button>
            ))}
          </div>
          {mode === "part" && (
            <TextField
              label={`المبلغ (${s.currency})`}
              inputMode="decimal"
              dir="ltr"
              autoFocus
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              hint={`لحد ${formatMoney(s.room, s.currency)}`}
            />
          )}
        </fieldset>

        <TextField
          label="آخر ميعاد للتحويل (اختياري)"
          type="date"
          dir="ltr"
          min={today}
          value={payBy}
          onChange={(e) => setPayByDate(e.target.value)}
          hint="الحسابات بتشوفه، واللي ميعاده عدّى بيبان بالأحمر"
        />

        {preview.isLoading ? (
          <p className="text-xs text-muted-foreground">بيجهّز بيانات الحساب…</p>
        ) : account ? (
          <p className="rounded-lg border p-2 text-xs">
            هيتحوّل على: <b>{account.holder}</b>
            {account.bank ? ` · ${account.bank}` : ""} ·{" "}
            <span dir="ltr">{account.number}</span>
          </p>
        ) : (
          <div className="grid gap-2 rounded-lg border border-amber-500/40 bg-amber-500/5 p-2">
            <p className="text-xs font-medium">مفيش حساب تحويل محفوظ للمورد ده — اكتبه:</p>
            <TextField
              label="اسم صاحب الحساب"
              value={payeeName}
              onChange={(e) => setPayeeName(e.target.value)}
            />
            <TextField label="البنك" value={payeeBank} onChange={(e) => setPayeeBank(e.target.value)} />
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
          placeholder="مثلًا: الفندق طالب التحويل قبل الوصول"
        />

        <div className="flex flex-wrap items-center gap-2">
          <Button onClick={() => send.mutate()} disabled={send.isPending}>
            {send.isPending ? <Loader2 className="size-4 animate-spin" /> : <Send className="size-4" />}
            ابعت للمدير العام
            {typeof amount === "number" ? ` (${formatMoney(amount, s.currency)})` : ""}
          </Button>
          <Button variant="ghost" onClick={onClose} disabled={send.isPending}>
            إلغاء
          </Button>
          <FormError message={error} />
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** «آخر ميعاد للتحويل» on a request (card, GM panel), red once it has passed and nothing was paid */
export function PayByLine({ t }: { t: { id: string; status: string } }) {
  const open = t.status === "pending" || t.status === "approved";
  const q = useQuery({ ...payByQuery(open ? [t.id] : []) });
  const d = q.data?.get(t.id);
  const late = useMemo(() => !!d && d < todayIso(), [d]);
  if (!open || !d) return null;
  return (
    <p
      className={cn(
        "flex items-center gap-1.5 text-sm",
        late ? "font-semibold text-bad" : "text-muted-foreground",
      )}
    >
      <CalendarClock className="size-4" aria-hidden="true" />
      آخر ميعاد للتحويل {dateAr(d)}
      {late ? " — عدّى" : ""}
    </p>
  );
}
