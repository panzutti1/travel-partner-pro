// A cancelled booking says where its money stands (owner 2026-12-06: «تتأكد في توصيلها للمدير وردها كمان»): waiting
// for finance / the GM in «الإلغاء» with what the employee proposed, or closed with their way and note.
import { useQuery } from "@tanstack/react-query";
import { CircleCheck, Hourglass } from "lucide-react";
import { cn } from "@/lib/utils";
import { dateTimeAr, formatMoney } from "@/features/operations/model";
import { cancelStateQuery } from "./api";

export function CancelStateBanner({
  reservation,
  className,
}: {
  reservation: string;
  className?: string;
}) {
  const c = useQuery(cancelStateQuery(reservation)).data;
  if (!c) return null;
  const pending = c.status === "pending";
  return (
    <div
      className={cn(
        "space-y-1 rounded-xl border p-3 text-sm",
        pending ? "border-warn/50 bg-warn/10" : "border-good/40 bg-good/10",
        className,
      )}
      aria-label="حالة الإلغاء"
    >
      <p
        className={cn(
          "flex items-center gap-1.5 font-semibold",
          pending ? "text-warn" : "text-good",
        )}
      >
        {pending ? <Hourglass className="size-4" /> : <CircleCheck className="size-4" />}
        {pending
          ? "اتلغى — فلوس العميل مستنية قرار الحسابات / المدير العام في «الإلغاء»"
          : c.way === "refund"
            ? `اتقفلت التسوية — ${formatMoney(c.refund_amount ?? 0, c.currency)} هترجع للعميل`
            : "اتقفلت التسوية — الفلوس فضلت رصيد للعميل"}
      </p>
      <p className="text-xs text-muted-foreground">
        العميل دفع {formatMoney(c.paid, c.currency)} · غرامة العميل المقترحة{" "}
        {formatMoney(c.customer_fee, c.currency)} · المورد {formatMoney(c.supplier_fee, c.currency)}
      </p>
      {c.reason && (
        <p className="text-xs">
          <span className="text-muted-foreground">سبب الإلغاء:</span> {c.reason}
          {c.by ? ` — ${c.by} · ${dateTimeAr(c.created_at)}` : ""}
        </p>
      )}
      {!pending && (c.note || c.decided_by) && (
        <p className="text-xs">
          <span className="text-muted-foreground">قرار {c.decided_by ?? "الحسابات"}:</span>{" "}
          {c.note || "—"}
          {c.decided_at ? ` · ${dateTimeAr(c.decided_at)}` : ""}
        </p>
      )}
    </div>
  );
}
