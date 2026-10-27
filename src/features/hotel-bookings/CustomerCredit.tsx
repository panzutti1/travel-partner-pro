// Small hint shown while booking: is the picked customer cash or credit, and how much can they book.
import { useQuery } from "@tanstack/react-query";
import { Wallet } from "lucide-react";
import { cn } from "@/lib/utils";
import { formatMoney } from "@/features/operations/model";
import { customerAccountsQuery } from "./api";

export function CustomerCreditHint({ party, amount }: { party: string | null; amount?: number }) {
  const q = useQuery({ ...customerAccountsQuery("", party), enabled: !!party });
  const a = q.data?.[0];
  if (!party || !a) return null;
  if (a.payment_mode !== "credit")
    return (
      <p className="rounded-md bg-muted/50 p-2 text-xs text-muted-foreground">
        عميل كاش — يُسجّل الدفع (مقدم أو كامل) قبل الإرسال.
        {a.balance > 0 && ` له رصيد ${formatMoney(a.balance, a.currency)} يُخصم تلقائيًا.`}
      </p>
    );
  const over = amount !== undefined && amount > a.headroom;
  return (
    <p
      className={cn(
        "flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md border p-2 text-xs",
        over ? "border-bad/40 bg-bad/5" : "border-primary/30 bg-primary/5",
      )}
    >
      <span className="inline-flex items-center gap-1 font-semibold">
        <Wallet className="size-3.5" /> عميل كريديت
      </span>
      <span>الرصيد {formatMoney(a.balance, a.currency)}</span>
      <span>الحد {formatMoney(a.credit_limit ?? 0, a.currency)}</span>
      <span>المستخدم {formatMoney(a.used, a.currency)}</span>
      <span className={cn("font-semibold", a.headroom > 0 ? "text-good" : "text-bad")}>
        المتاح {formatMoney(a.headroom, a.currency)}
      </span>
      <span className="w-full text-muted-foreground">
        {over
          ? "المبلغ أكبر من المتاح: الحجز سيُنشأ وينتظر موافقة الحسابات قبل الإرسال."
          : "يُخصم من الرصيد ثم الحد ويُرسل الحجز تلقائيًا بعد الحفظ."}
      </span>
    </p>
  );
}
