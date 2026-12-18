// Preview of «إشعار خصم» with «واتساب», «تنزيل PDF» and «طباعة» (shared PaperPreviewDialog).
// A supplier with no tax number: the employee may type it here (owner 2026-12-18) — it is saved on the supplier and on
// his notices issued without one (public.wht_supplier_tax_id_fill); a supplier who has one keeps it.
import { useState } from "react";
import { AlertTriangle, Check, ReceiptText } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { useCompany } from "@/features/company/api";
import { PaperPreviewDialog } from "@/features/documents/PaperPreviewDialog";
import { WhtNoticePaper } from "./WhtNoticePaper";
import {
  fillSupplierTaxId,
  letterhead,
  letterheadGaps,
  useLetterheadImages,
  useQrData,
} from "./letterhead";
import { noticeFileName, noticeMessage, type NoticePaperData } from "./model";

export function WhtNoticeDialog({
  d: initial,
  phone = "",
  onClose,
}: {
  d: NoticePaperData;
  phone?: string;
  onClose: () => void;
}) {
  const company = useCompany();
  const qc = useQueryClient();
  const head = letterhead(company);
  const images = useLetterheadImages(head);
  const qr = useQrData(head.qr);
  const [d, setD] = useState(initial);
  const [lines, setLines] = useState(d.entries.length > 1);
  const [tax, setTax] = useState("");
  const [saving, setSaving] = useState(false);
  const gaps = letterheadGaps(head, d.supplierTaxId);
  const canType = !d.supplierTaxId.trim() && !!d.partyId && !d.void;

  async function saveTax() {
    if (!d.partyId || tax.trim().length < 3) return;
    setSaving(true);
    try {
      const r = await fillSupplierTaxId(d.partyId, tax.trim());
      setD((x) => ({ ...x, supplierTaxId: r.tax_id }));
      toast.success(
        r.saved_on_supplier
          ? "الرقم الضريبي اتسجل على المورد وطلع في الإشعار"
          : "الرقم طلع في الإشعار",
      );
      void qc.invalidateQueries({ queryKey: ["wht"] });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "تعذر حفظ الرقم");
    } finally {
      setSaving(false);
    }
  }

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
          {canType && (
            <span className="inline-flex items-center gap-1 text-xs">
              <span className="text-amber-700 dark:text-amber-400">
                رقم التسجيل الضريبي للمورد:
              </span>
              <input
                dir="ltr"
                value={tax}
                maxLength={40}
                placeholder="204/942/373"
                onChange={(e) => setTax(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && void saveTax()}
                className="h-7 w-36 rounded border bg-background px-2 text-xs"
                aria-label="رقم التسجيل الضريبي للمورد"
              />
              <button
                type="button"
                disabled={saving || tax.trim().length < 3}
                onClick={() => void saveTax()}
                className="inline-flex h-7 items-center gap-1 rounded bg-primary-solid px-2 text-primary-foreground disabled:opacity-50"
              >
                <Check className="size-3.5" /> {saving ? "…" : "سجّله"}
              </button>
            </span>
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
      message={noticeMessage(d, head.name)}
      phone={phone}
      onClose={onClose}
    >
      <WhtNoticePaper
        d={d}
        head={head}
        images={images.data}
        qr={qr.data ?? null}
        showLines={lines}
      />
    </PaperPreviewDialog>
  );
}
