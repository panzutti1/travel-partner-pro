// Preview of a customer document with «واتساب», «تنزيل PDF» and «طباعة».
import { useEffect, useLayoutEffect, useState } from "react";
import {
  Download,
  FileText,
  LoaderCircle,
  MessageCircle,
  Printer,
  Receipt,
  Ticket,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import type { BookingDetail, DetailPayment } from "@/features/hotel-bookings/api";
import { useCompany } from "@/features/company/api";
import { DocSheet, shortDate } from "./Sheets";
import { DOC_TITLE, docFileName, docMessage, receiptTitle, waNumber, type DocKind } from "./model";
import { downloadBlob, nodeToPdf, openBlob, shareOnWhatsApp } from "./pdf";

export type DocRequest = { kind: DocKind; payment?: DetailPayment };

const SHEET_W = 794;

export function DocumentDialog({
  b,
  doc,
  onClose,
}: {
  b: BookingDetail;
  doc: DocRequest;
  onClose: () => void;
}) {
  const company = useCompany();
  const [sheet, setSheet] = useState<HTMLDivElement | null>(null);
  const [frame, setFrame] = useState<HTMLDivElement | null>(null);
  const [scale, setScale] = useState(1);
  const [busy, setBusy] = useState<"" | "wa" | "pdf" | "print">("");
  const [height, setHeight] = useState(1123);

  // the dialog mounts in a portal after the first render, so measure once the nodes exist
  useLayoutEffect(() => {
    if (!frame) return;
    const fit = () => setScale(Math.min(1, (frame.clientWidth - 24) / SHEET_W));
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

  const title =
    doc.kind === "receipt" && doc.payment ? receiptTitle(doc.payment) : DOC_TITLE[doc.kind];
  const fileName = docFileName(doc.kind, b.ref, doc.payment?.ref ?? "");
  const message = docMessage(doc.kind, b, company.name, shortDate, doc.payment);
  const phone = b.customer.phone;

  async function pdf(): Promise<Blob> {
    if (!sheet) throw new Error("المستند لسه بيتحمل");
    return nodeToPdf(sheet);
  }
  async function run(kind: "wa" | "pdf" | "print") {
    setBusy(kind);
    try {
      const blob = await pdf();
      if (kind === "pdf") downloadBlob(blob, fileName);
      else if (kind === "print") openBlob(blob);
      else {
        const r = await shareOnWhatsApp(blob, fileName, message, phone);
        if (r === "downloaded")
          toast.success("الملف اتنزل — اسحبه في محادثة الواتساب اللي اتفتحت", { duration: 7000 });
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "تعذر تجهيز الملف");
    } finally {
      setBusy("");
    }
  }

  const Icon = doc.kind === "voucher" ? Ticket : doc.kind === "receipt" ? Receipt : FileText;
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="flex max-h-[94vh] w-[min(96vw,880px)] max-w-none flex-col gap-0 overflow-hidden p-0 sm:max-w-none">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b px-5 py-3">
          <div className="min-w-0">
            <DialogTitle className="flex items-center gap-2 text-lg">
              <Icon className="size-5 text-primary" /> {title}
              <span className="text-muted-foreground" dir="ltr">
                {doc.payment?.ref ?? b.ref}
              </span>
            </DialogTitle>
            <DialogDescription className="text-xs">
              {b.customer.name}
              {phone ? (
                <>
                  {" · "}
                  <span dir="ltr">{phone}</span>
                </>
              ) : (
                " · مفيش رقم تليفون للعميل"
              )}
            </DialogDescription>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              onClick={() => run("wa")}
              disabled={!!busy}
              className="bg-[#1FA855] text-white hover:bg-[#178a45]"
              title={
                waNumber(phone)
                  ? "يبعت الملف للعميل على واتساب"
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
            style={{ width: SHEET_W * scale, height: height * scale }}
          >
            <div
              style={{ width: SHEET_W, transform: `scale(${scale})`, transformOrigin: "top left" }}
            >
              <div ref={setSheet}>
                <DocSheet kind={doc.kind} b={b} company={company} payment={doc.payment} />
              </div>
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
