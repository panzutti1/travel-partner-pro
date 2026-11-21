// Preview of «إيصال صرف نقدية» with «واتساب», «تنزيل PDF» and «طباعة».
import { Banknote } from "lucide-react";
import { useCompany } from "@/features/company/api";
import { PaperPreviewDialog } from "@/features/documents/PaperPreviewDialog";
import { CashPaymentPaper } from "./CashPaymentPaper";
import type { CashPayment } from "./model";

export function CashPaymentDialog({ r, onClose }: { r: CashPayment; onClose: () => void }) {
  const company = useCompany();
  const phone = r.party?.phone ?? "";
  return (
    <PaperPreviewDialog
      title="إيصال صرف نقدية"
      icon={<Banknote className="size-5 text-primary" />}
      number={r.ref}
      subtitle={
        <>
          {r.payee}
          {phone ? (
            <>
              {" · "}
              <span dir="ltr">{phone}</span>
            </>
          ) : null}
        </>
      }
      fileName={`Cash-Payment-${r.ref}.pdf`.replace(/[^A-Za-z0-9._-]+/g, "-")}
      message={`${company.name}\nإيصال صرف نقدية رقم ${r.ref}\nالمبلغ: ${r.amount.toLocaleString("en-US")} ${r.currency}`}
      phone={phone}
      onClose={onClose}
    >
      <CashPaymentPaper r={r} company={company} />
    </PaperPreviewDialog>
  );
}
