// «عرض كشف حساب» from anywhere (owner 2026-12-05, «متابعة التحصيل»: «يفتح تاب في نص الصفحة فيها كشف الحساب الجديد
// … زي PDF بالظبط ويكون فيه اختيار تنزيل PDF أو إرسال إيميل أو واتساب»): loads the party's whole statement (no
// period, like «الكل») and opens the same paper dialog the customer / supplier pages use (`StatementPdfDialog`:
// WhatsApp, e-mail, PDF, print). Nothing new on the server.
import { useQuery } from "@tanstack/react-query";
import { LoaderCircle } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { todayCairo } from "@/features/finance/model";
import { statementQuery, type PartyKind } from "@/features/finance/api";
import { statementDetailQuery } from "./api";
import { StatementPdfDialog } from "./StatementPdfDialog";

export function StatementDialog({
  party,
  side = "customer",
  currency,
  name,
  onClose,
  from = "",
  to = "",
}: {
  party: string;
  side?: PartyKind;
  currency: string;
  name: string;
  onClose: () => void;
  /** a period: the statement starts with the balance before it (owner 2026-12-08) */
  from?: string;
  to?: string;
}) {
  const s = { party, side, currency, from, to };
  const detail = useQuery(statementDetailQuery(s));
  const ledger = useQuery(statementQuery(s));
  const error = detail.error ?? ledger.error;
  if (detail.data && ledger.data)
    return (
      <StatementPdfDialog
        d={detail.data}
        rows={ledger.data}
        today={todayCairo()}
        onClose={onClose}
      />
    );
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-sm" dir="rtl">
        <DialogTitle>كشف حساب {name}</DialogTitle>
        <DialogDescription className={error ? "text-bad" : ""}>
          {error ? (
            error instanceof Error ? (
              error.message
            ) : (
              "تعذر تحميل كشف الحساب."
            )
          ) : (
            <span className="flex items-center gap-2">
              <LoaderCircle className="size-4 animate-spin" /> بنجهّز كشف الحساب…
            </span>
          )}
        </DialogDescription>
      </DialogContent>
    </Dialog>
  );
}
