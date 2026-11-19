// Preview of «إيصال استلام نقدية» with «واتساب», «تنزيل PDF» and «طباعة» (same tools as the other documents).
import { useEffect, useLayoutEffect, useState } from "react";
import { Download, LoaderCircle, MessageCircle, Printer, Receipt } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { useCompany } from "@/features/company/api";
import { downloadBlob, nodeToPdf, openBlob, shareOnWhatsApp } from "@/features/documents/pdf";
import { waNumber } from "@/features/documents/model";
import { CashReceiptPaper } from "./CashReceiptPaper";
import type { CashReceipt } from "./model";

const W = 794;

export function CashReceiptDialog({ r, onClose }: { r: CashReceipt; onClose: () => void }) {
  const company = useCompany();
  const [sheet, setSheet] = useState<HTMLDivElement | null>(null);
  const [frame, setFrame] = useState<HTMLDivElement | null>(null);
  const [scale, setScale] = useState(1);
  const [height, setHeight] = useState(560);
  const [busy, setBusy] = useState<"" | "wa" | "pdf" | "print">("");
  useLayoutEffect(() => {
    if (!frame) return;
    const fit = () => setScale(Math.min(1, (frame.clientWidth - 24) / W));
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(frame);
    return () => ro.disconnect();
  }, [frame]);
  useEffect(() => {
    if (!sheet) return;
    setHeight(sheet.offsetHeight);
    const ro = new ResizeObserver(() => setHeight(sheet.offsetHeight));
    ro.observe(sheet);
    return () => ro.disconnect();
  }, [sheet]);
  const phone = r.customer?.phone ?? "";
  const fileName = `Cash-Receipt-${r.ref}.pdf`.replace(/[^A-Za-z0-9._-]+/g, "-");
  const message = `${company.name}\nإيصال استلام نقدية رقم ${r.ref}\nالمبلغ: ${r.amount.toLocaleString("en-US")} ${r.currency}`;
  async function run(kind: "wa" | "pdf" | "print") {
    if (!sheet) return;
    setBusy(kind);
    try {
      const blob = await nodeToPdf(sheet);
      if (kind === "pdf") downloadBlob(blob, fileName);
      else if (kind === "print") openBlob(blob);
      else {
        const res = await shareOnWhatsApp(blob, fileName, message, phone);
        if (res === "downloaded")
          toast.success("الملف اتنزل — اسحبه في محادثة الواتساب اللي اتفتحت", { duration: 7000 });
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "تعذر تجهيز الملف");
    } finally {
      setBusy("");
    }
  }
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="flex max-h-[94vh] w-[min(96vw,880px)] max-w-none flex-col gap-0 overflow-hidden p-0 sm:max-w-none">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b px-5 py-3">
          <div className="min-w-0">
            <DialogTitle className="flex items-center gap-2 text-lg">
              <Receipt className="size-5 text-primary" /> إيصال استلام نقدية
              <span className="text-muted-foreground" dir="ltr">
                {r.ref}
              </span>
            </DialogTitle>
            <DialogDescription className="text-xs">
              {r.payer || r.customer?.name}
              {phone ? (
                <>
                  {" · "}
                  <span dir="ltr">{phone}</span>
                </>
              ) : null}
            </DialogDescription>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              onClick={() => run("wa")}
              disabled={!!busy}
              className="bg-[#1FA855] text-white hover:bg-[#178a45]"
              title={
                waNumber(phone)
                  ? "يبعت الإيصال للعميل على واتساب"
                  : "مفيش رقم صحيح — هتختار المحادثة بنفسك"
              }
            >
              {busy === "wa" ? (
                <LoaderCircle className="size-4 animate-spin" />
              ) : (
                <MessageCircle className="size-4" />
              )}
              واتساب
            </Button>
            <Button variant="outline" onClick={() => run("pdf")} disabled={!!busy}>
              {busy === "pdf" ? (
                <LoaderCircle className="size-4 animate-spin" />
              ) : (
                <Download className="size-4" />
              )}
              تنزيل PDF
            </Button>
            <Button variant="outline" onClick={() => run("print")} disabled={!!busy}>
              {busy === "print" ? (
                <LoaderCircle className="size-4 animate-spin" />
              ) : (
                <Printer className="size-4" />
              )}
              طباعة
            </Button>
          </div>
        </div>
        <div ref={setFrame} className="min-w-0 flex-1 overflow-auto bg-muted/60 p-3 sm:p-5">
          <div
            dir="ltr"
            className="mx-auto overflow-hidden rounded-md shadow-lg ring-1 ring-black/5"
            style={{ width: W * scale, height: height * scale }}
          >
            <div
              className="vx-paper"
              style={{ width: W, transform: `scale(${scale})`, transformOrigin: "top left" }}
            >
              <div ref={setSheet}>
                <CashReceiptPaper r={r} company={company} />
              </div>
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
