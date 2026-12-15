// «التحصيل عند المورد» (owner 2026-11-22): on any booking the agent may let the hotel / supplier collect
// all or part of the price from the customer directly. It is planned here (or straight in the
// check-in dialog) and recorded with «تم التسكين / التنفيذ» at the amount actually collected. The
// server posts it as a direct payment (lowers what the customer owes us and what we owe the supplier);
// anything above the supplier's cost is our money with him and is deducted from what we owe him on
// his other bookings, oldest first — the rest stays as «رصيدنا عنده».
import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { toast } from "sonner";
import { Building2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { FormError } from "@/features/master-data/components";
import { formatMoney } from "@/features/operations/model";
import { setSupplierCollect } from "./api";

const r2 = (n: number) => Math.round(n * 100) / 100;

/** The typed amount as a number (null when empty); throws the message to show when it is wrong. */
export function readCollected(
  v: string,
  outstanding: number,
  currency: string,
  /** what the supplier actually collected may be more (owner 2026-12-07): the extra is the customer's balance */
  allowExtra = false,
): number | null {
  if (v.trim() === "") return null;
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0) throw new Error("مبلغ التحصيل عند المورد لازم يكون رقم موجب");
  if (!allowExtra && r2(n) > r2(outstanding))
    throw new Error(
      `التحصيل عند المورد أكبر من الباقي على العميل (${formatMoney(outstanding, currency)})`,
    );
  return r2(n);
}

/** Amount field for the check-in / «تم التنفيذ» dialog. */
export function SupplierCollectField({
  value,
  onChange,
  outstanding,
  currency,
  word,
  planned,
  paid,
  customer,
  already,
}: {
  value: string;
  onChange: (v: string) => void;
  outstanding: number;
  currency: string;
  word: string;
  planned: number;
  /** what the customer already paid on the booking (to us and recorded at the supplier) */
  paid?: number;
  customer?: string;
  /** the supplier's part was recorded before: the field is for another payment there */
  already?: boolean;
}) {
  const n = Number(value || 0);
  const ok = Number.isFinite(n) && n >= 0 && n <= outstanding + 0.005;
  const extra = Number.isFinite(n) ? r2(n - Math.max(outstanding, 0)) : 0;
  const total = paid !== undefined ? r2(paid + outstanding) : null;
  return (
    <div className="space-y-1.5 rounded-md border p-3">
      <label className="block">
        <span className="mb-1 flex items-center gap-1.5 text-sm font-medium">
          <Building2 className="size-3.5" />{" "}
          {already ? `دفع حاجة زيادة عند ${word}؟` : `دفع كام عند ${word}؟`}
        </span>
        <Input
          aria-label="المبلغ اللي حصّله المورد من العميل"
          type="number"
          dir="ltr"
          min={0}
          step="0.01"
          className="h-9 tabular-nums"
          placeholder="0"
          value={value}
          onChange={(e) => onChange(e.target.value)}
        />
      </label>
      <p className="text-xs text-muted-foreground">
        {already
          ? "اللي اتفق عليه عند المورد اتسجل قبل كده — لو العميل دفع له مبلغ تاني اكتبه هنا، وإلا سيبه فاضي."
          : planned > 0
            ? `المتفق عليه ${formatMoney(planned, currency)} — اكتب المبلغ اللي العميل دفعه فعلًا (لو دفع أكتر اكتبه زي ما هو)، أو 0 لو مدفعش.`
            : "لو العميل دفع جزء أو الكل للمورد مباشرة اكتبه هنا، وإلا سيبه فاضي."}
      </p>
      {total !== null && paid !== undefined && Number.isFinite(n) && n > 0 && (
        <div className="grid grid-cols-2 gap-x-3 gap-y-0.5 rounded-md bg-muted/50 p-2 text-xs tabular-nums">
          <span>سعر الحجز</span>
          <b>{formatMoney(total, currency)}</b>
          <span>اتدفع قبل كده (عندنا{already ? " وعند المورد" : ""})</span>
          <b>{formatMoney(paid, currency)}</b>
          <span>دفع دلوقتي عند {word}</span>
          <b>{formatMoney(r2(n), currency)}</b>
          <span>المجموع</span>
          <b>{formatMoney(r2(paid + n), currency)}</b>
        </div>
      )}
      {ok && n > 0 && (
        <p className="text-xs">
          يفضل على العميل لينا{" "}
          <b className="tabular-nums">{formatMoney(r2(outstanding - n), currency)}</b>. لو المورد
          حصّل أكتر من حقه في الحجز، الفرق بيتخصم تلقائي من اللي علينا له، والباقي يفضل رصيدنا عنده.
        </p>
      )}
      {extra > 0.005 && (
        <p className="rounded-md bg-warn/15 p-2 text-xs">
          فيه <b className="tabular-nums">{formatMoney(extra, currency)}</b> زيادة — هتتحط رصيد لـ
          {customer || "العميل"} عندنا (يتصرف له في أي وقت)، و{word} يبقى عليه المبلغ ده لينا.
        </p>
      )}
      <button
        type="button"
        className="text-xs text-primary hover:underline"
        onClick={() => onChange(String(r2(outstanding)))}
      >
        الباقي كله اتحصّل عند المورد ({formatMoney(outstanding, currency)})
      </button>
    </div>
  );
}

/** For a booking with no payment plan yet: plan a part the supplier collects. */
export function SupplierCollectPlan({
  id,
  outstanding,
  currency,
  word,
  onDone,
}: {
  id: string;
  outstanding: number;
  currency: string;
  word: string;
  onDone: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState("");
  const [error, setError] = useState("");
  const save = useMutation({
    mutationFn: async () => {
      // more than what is left (owner 2026-12-15): the extra is planned as the customer's balance
      const n = readCollected(value, outstanding, currency, true);
      if (!n) throw new Error("اكتب المبلغ");
      await setSupplierCollect(id, n);
    },
    onSuccess: () => {
      toast.success("اتحفظ التحصيل عند المورد — بيتسجل مع التسكين / التنفيذ");
      setOpen(false);
      onDone();
    },
    onError: (e) => setError(e instanceof Error ? e.message : "تعذر الحفظ"),
  });
  if (!open)
    return (
      <button
        type="button"
        className="flex items-center gap-1.5 text-sm text-primary hover:underline"
        onClick={() => setOpen(true)}
      >
        <Building2 className="size-4" /> العميل هيدفع جزء أو الكل عند المورد ({word})
      </button>
    );
  return (
    <form
      className="space-y-2 rounded-lg border p-3"
      onSubmit={(e) => {
        e.preventDefault();
        setError("");
        save.mutate();
      }}
    >
      <label className="block">
        <span className="mb-1 block text-sm font-medium">يتحصّل عند المورد ({word})</span>
        <Input
          aria-label="المبلغ اللي هيتحصّل عند المورد"
          type="number"
          dir="ltr"
          min={0}
          step="0.01"
          className="h-9 max-w-48 tabular-nums"
          value={value}
          onChange={(e) => setValue(e.target.value)}
        />
      </label>
      <p className="text-xs text-muted-foreground">
        الباقي على العميل {formatMoney(outstanding, currency)}. بيتسجل فعليًا مع «تم التسكين /
        التنفيذ» بالمبلغ اللي اتحصّل، والزيادة عن حق المورد بتتخصم من اللي علينا له.
      </p>
      {Number(value) > outstanding + 0.005 && (
        <p role="status" className="rounded-md border border-good/40 bg-good/5 p-2 text-xs">
          فيه{" "}
          <b className="tabular-nums">
            {formatMoney(Math.round((Number(value) - outstanding) * 100) / 100, currency)}
          </b>{" "}
          زيادة عن الباقي — لما العميل يدفعها هتتحط رصيد ليه عندنا.
        </p>
      )}
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={save.isPending}>
          حفظ
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={() => setOpen(false)}>
          إلغاء
        </Button>
      </div>
      <FormError message={error} />
    </form>
  );
}
