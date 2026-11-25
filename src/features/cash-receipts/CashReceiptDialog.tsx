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
      email={
        r.customer
          ? {
              kind: "cash_receipt",
              doc: "cash_receipt",
              partyId: r.customer.id,
              reservationId: r.bookings[0]?.reservation_id ?? null,
              docRef: r.ref,
              context: {
                party: r.customer.name,
                docNo: r.ref,
                amount: `${r.amount.toLocaleString("en-US")} ${r.currency}`,
                ref: r.bookings.map((x) => x.ref).join(" + ") || undefined,
              },
            }
          : undefined
      }
      onClose={onClose}
    >
      <CashReceiptPaper r={r} company={company} />
    </PaperPreviewDialog>
  );
}
