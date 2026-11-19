// Preview of «إيصال استلام نقدية» with «واتساب», «تنزيل PDF» and «طباعة».
import { Receipt } from "lucide-react";
import { useCompany } from "@/features/company/api";
import { PaperPreviewDialog } from "@/features/documents/PaperPreviewDialog";
import { CashReceiptPaper } from "./CashReceiptPaper";
import type { CashReceipt } from "./model";

export function CashReceiptDialog({ r, onClose }: { r: CashReceipt; onClose: () => void }) {
  const company = useCompany();
  const phone = r.customer?.phone ?? "";
  return (
    <PaperPreviewDialog
      title="إيصال استلام نقدية"
      icon={<Receipt className="size-5 text-primary" />}
      number={r.ref}
      subtitle={
        <>
          {r.payer || r.customer?.name}
          {phone ? (
            <>
              {" · "}
              <span dir="ltr">{phone}</span>
            </>
          ) : null}
        </>
      }
      fileName={`Cash-Receipt-${r.ref}.pdf`.replace(/[^A-Za-z0-9._-]+/g, "-")}
      message={`${company.name}\nإيصال استلام نقدية رقم ${r.ref}\nالمبلغ: ${r.amount.toLocaleString("en-US")} ${r.currency}`}
      phone={phone}
      onClose={onClose}
    >
      <CashReceiptPaper r={r} company={company} />
    </PaperPreviewDialog>
  );
}
