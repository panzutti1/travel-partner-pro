// Preview of «إشعار خصم» with «واتساب», «تنزيل PDF» and «طباعة» (shared PaperPreviewDialog).
import { useState } from "react";
import { AlertTriangle, ReceiptText } from "lucide-react";
import { useCompany } from "@/features/company/api";
import { PaperPreviewDialog } from "@/features/documents/PaperPreviewDialog";
import { WhtNoticePaper } from "./WhtNoticePaper";
import { noticeFileName, noticeGaps, noticeMessage, type NoticePaperData } from "./model";

export function WhtNoticeDialog({
  d,
  phone = "",
  onClose,
}: {
  d: NoticePaperData;
  phone?: string;
  onClose: () => void;
}) {
  const company = useCompany();
  const [lines, setLines] = useState(d.entries.length > 1);
  const gaps = noticeGaps(company, d.supplierTaxId);
  return (
    <PaperPreviewDialog
      title={d.preliminary ? "إشعار خصم مبدئي" : "إشعار خصم"}
      icon={<ReceiptText className="size-5 text-primary" />}
      number={d.preliminary ? "مبدئي" : d.no}
      subtitle={
        <span className="inline-flex flex-wrap items-center gap-x-3 gap-y-1">
          <span>{d.supplier}</span>
          {d.entries.length > 0 && (
            <label className="inline-flex items-center gap-1 text-xs">
              <input type="checkbox" checked={lines} onChange={(e) => setLines(e.target.checked)} />
              اعرض الحجوزات في الإشعار
            </label>
          )}
          {gaps.length > 0 && (
            <span className="inline-flex items-center gap-1 text-xs text-amber-700 dark:text-amber-400">
              <AlertTriangle className="size-3.5" aria-hidden="true" />
              ناقص: {gaps.join(" · ")}
            </span>
          )}
        </span>
      }
      fileName={noticeFileName(d)}
      message={noticeMessage(d, company.legal_name?.trim() || company.name)}
      phone={phone}
      onClose={onClose}
    >
      <WhtNoticePaper d={d} company={company} showLines={lines} />
    </PaperPreviewDialog>
  );
}
