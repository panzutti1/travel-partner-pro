// A document preview with «واتساب», «تنزيل PDF» and «طباعة» around any 794-px-wide paper (cash receipts,
// collection requests…). The paper is rendered at full size and scaled to fit; the PDF is taken from it.
import { useEffect, useLayoutEffect, useState, type ReactNode } from "react";
import { Download, LoaderCircle, MessageCircle, Printer } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { downloadBlob, nodeToPdf, openBlob, shareOnWhatsApp } from "./pdf";
import { waNumber } from "./model";
import { EmailButton, type EmailRequest } from "@/features/email/EmailComposer";
import type { DocName } from "@/features/email/model";

const W = 794;

export function PaperPreviewDialog({
  title,
  icon,
  subtitle,
  number,
  fileName,
  message,
  phone,
  onShared,
  email,
  onClose,
  children,
}: {
  title: string;
  icon: ReactNode;
  subtitle: ReactNode;
  number: string;
  fileName: string;
  message: string;
  phone: string;
  onShared?: (() => void) | undefined;
  /** «إيميل» beside WhatsApp: the PDF is this paper */
  email?: (Omit<EmailRequest, "attachments"> & { doc: DocName }) | undefined;
  onClose: () => void;
  children: ReactNode;
}) {
  const [sheet, setSheet] = useState<HTMLDivElement | null>(null);
  const [frame, setFrame] = useState<HTMLDivElement | null>(null);
  const [scale, setScale] = useState(1);
  const [height, setHeight] = useState(600);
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
        if (res !== "cancelled") onShared?.();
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
              {icon} {title}
              <span className="text-muted-foreground" dir="ltr">
                {number}
              </span>
            </DialogTitle>
            <DialogDescription className="text-xs">{subtitle}</DialogDescription>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              onClick={() => run("wa")}
              disabled={!!busy}
              className="bg-[#1FA855] text-white hover:bg-[#178a45]"
              title={
                waNumber(phone) ? "يبعت الملف على واتساب" : "مفيش رقم صحيح — هتختار المحادثة بنفسك"
              }
            >
              {busy === "wa" ? (
                <LoaderCircle className="size-4 animate-spin" />
              ) : (
                <MessageCircle className="size-4" />
              )}
              واتساب
            </Button>
            {email && (
              <EmailButton
                disabled={!!busy || !sheet}
                req={{
                  ...email,
                  attachments: [
                    {
                      name: fileName,
                      doc: email.doc,
                      make: () => {
                        if (!sheet) throw new Error("المستند لسه بيتحمل");
                        return nodeToPdf(sheet);
                      },
                    },
                  ],
                }}
              />
            )}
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
              <div ref={setSheet}>{children}</div>
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
