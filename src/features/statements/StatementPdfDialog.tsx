// Preview of the statement paper (A4 pages, scaled to fit) with «واتساب» / «تنزيل PDF». The PDF is one image
// per page (`pagesToPdf` over `[data-pdf-page]`), like the voucher and the manifest.
import { useLayoutEffect, useState } from "react";
import { Download, FileText, LoaderCircle, MessageCircle } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { useCompany } from "@/features/company/api";
import { downloadBlob, shareOnWhatsApp } from "@/features/documents/pdf";
import { waNumber } from "@/features/documents/model";
import type { StatementRow } from "@/features/finance/api";
import type { StatementDetail } from "./api";
import { StatementPaper } from "./StatementPaper";
import { paperModel } from "./paper";
import { customerFileName } from "./customer-sheet";

const W = 794;

export function StatementPdfDialog({
  d,
  rows,
  today,
  onClose,
}: {
  d: StatementDetail;
  rows: readonly StatementRow[];
  today: string;
  onClose: () => void;
}) {
  const company = useCompany();
  const cust = d.side === "customer";
  const number = paperModel(d, rows, today).number;
  const fileName = customerFileName(d, today, "pdf");
  const [frame, setFrame] = useState<HTMLDivElement | null>(null);
  const [sheet, setSheet] = useState<HTMLDivElement | null>(null);
  const [scale, setScale] = useState(0.7);
  const [height, setHeight] = useState(1123);
  const [busy, setBusy] = useState<"" | "wa" | "pdf">("");
  useLayoutEffect(() => {
    if (!frame) return;
    const fit = () => setScale(Math.min(1, (frame.clientWidth - 24) / W));
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(frame);
    return () => ro.disconnect();
  }, [frame]);
  useLayoutEffect(() => {
    if (!sheet) return;
    setHeight(sheet.offsetHeight);
    const ro = new ResizeObserver(() => setHeight(sheet.offsetHeight));
    ro.observe(sheet);
    return () => ro.disconnect();
  }, [sheet]);

  async function run(kind: "wa" | "pdf") {
    if (!sheet) return;
    setBusy(kind);
    try {
      const { pagesToPdf } = await import("@/features/vouchers/pdf");
      const blob = await pagesToPdf(
        Array.from(sheet.querySelectorAll<HTMLElement>("[data-pdf-page]")),
      );
      if (kind === "pdf") downloadBlob(blob, fileName);
      else {
        const text = cust
          ? `أهلاً ${d.party.name}، مرفق كشف حسابكم رقم ${number} من ${company.name}. يرجى مراجعته وإبلاغنا بأي ملاحظات.`
          : `أهلاً ${d.party.name}، مرفق كشف حسابكم كمورد رقم ${number} من ${company.name}. يرجى مراجعته وإبلاغنا بأي فروق.`;
        const res = await shareOnWhatsApp(blob, fileName, text, d.party.phone);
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
              <FileText className="size-5 text-primary" />
              {cust ? "كشف حساب" : "كشف حساب مورد"}
              <span className="text-muted-foreground" dir="ltr">
                {number}
              </span>
            </DialogTitle>
            <DialogDescription className="text-xs">
              {d.party.name} · {d.currency}
            </DialogDescription>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              onClick={() => run("wa")}
              disabled={!!busy}
              className="bg-[#1FA855] text-white hover:bg-[#178a45]"
              title={
                waNumber(d.party.phone)
                  ? "يبعت الملف على واتساب"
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
            <Button onClick={() => run("pdf")} disabled={!!busy}>
              {busy === "pdf" ? (
                <LoaderCircle className="size-4 animate-spin" />
              ) : (
                <Download className="size-4" />
              )}
              تنزيل PDF
            </Button>
          </div>
        </div>
        <div ref={setFrame} className="min-w-0 flex-1 overflow-auto bg-muted/60 p-3 sm:p-5">
          <div
            dir="ltr"
            className="mx-auto overflow-hidden"
            style={{ width: W * scale, height: height * scale }}
          >
            <div style={{ width: W, transform: `scale(${scale})`, transformOrigin: "top left" }}>
              <div ref={setSheet} dir="rtl">
                <StatementPaper d={d} rows={rows} company={company} today={today} />
              </div>
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
