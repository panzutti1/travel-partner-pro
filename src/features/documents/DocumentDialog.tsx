// Preview of a customer document with «واتساب», «تنزيل PDF» and «طباعة».
import { CustomerLink } from "@/features/customers/CustomerLink";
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
import { DocSheet, GroupInvoiceSheet, shortDate } from "./Sheets";
import { TripVoucherSheet } from "./TripVoucher";
import { VoucherDialog } from "@/features/vouchers/VoucherDialog";
import { PriceWaitGate } from "./PriceWaitGate";
import { readDocs } from "@/features/booking-docs/api";
import { buildPack, nameFile } from "@/features/booking-docs/pack";
import {
  DOC_TITLE,
  docFileName,
  docMessage,
  groupMessage,
  groupRef,
  voucherMessage,
  receiptTitle,
  waNumber,
  type DocKind,
} from "./model";
import { downloadBlob, nodeToPdf, openBlob, shareOnWhatsApp } from "./pdf";
import { EmailButton } from "@/features/email/EmailComposer";
import { bookingContext, money } from "@/features/email/context";

export type DocRequest = {
  kind: DocKind;
  payment?: DetailPayment;
  /** quote / invoice of the whole booking (every service booked together) */
  whole?: boolean;
};

const SHEET_W = 794;

/** The voucher has its own issued, versioned document now; everything else stays here. */
export function DocumentDialog(props: {
  b: BookingDetail;
  doc: DocRequest;
  group?: readonly BookingDetail[] | undefined;
  onClose: () => void;
}) {
  // a receipt is money that came in: always available; the rest waits for the GM's price (owner 2026-11-28)
  if (props.doc.kind === "receipt") return <PaperDialog {...props} />;
  const ids =
    props.group && props.group.length > 1 && (props.doc.whole || props.doc.kind === "voucher")
      ? props.group.map((x) => x.reservation_id)
      : [props.b.reservation_id];
  return (
    <PriceWaitGate ids={ids} onClose={props.onClose}>
      {props.doc.kind === "voucher" ? (
        <VoucherDialog
          reservationId={props.b.reservation_id}
          whole={!!props.group && props.group.length > 1}
          onClose={props.onClose}
        />
      ) : (
        <PaperDialog {...props} />
      )}
    </PriceWaitGate>
  );
}

function PaperDialog({
  b,
  doc,
  group,
  onClose,
}: {
  b: BookingDetail;
  doc: DocRequest;
  /** the whole booking (every service booked together): one quote / invoice */
  group?: readonly BookingDetail[] | undefined;
  onClose: () => void;
}) {
  const whole =
    group &&
    group.length > 1 &&
    (doc.kind === "quote" || doc.kind === "invoice" || doc.kind === "voucher");
  const trip = whole ? group : [b];
  const company = useCompany();
  const [sheet, setSheet] = useState<HTMLDivElement | null>(null);
  const [frame, setFrame] = useState<HTMLDivElement | null>(null);
  const [scale, setScale] = useState(1);
  const [busy, setBusy] = useState<"" | "wa" | "pdf" | "print">("");
  const [height, setHeight] = useState(1123);
  // prices on the voucher: on by default; remembered per browser (off when it goes to a hotel)
  const [prices, setPrices] = useState(() => {
    try {
      return localStorage.getItem("vx.voucher.prices") !== "off";
    } catch {
      return true;
    }
  });
  const togglePrices = (v: boolean) => {
    setPrices(v);
    try {
      localStorage.setItem("vx.voucher.prices", v ? "on" : "off");
    } catch {
      /* private mode: keep it for this dialog only */
    }
  };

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
  const fileName =
    doc.kind === "voucher"
      ? nameFile("فاوتشر", b.customer.name, whole ? `${b.ref} +${group.length - 1}` : b.ref)
      : whole
        ? docFileName(doc.kind, b.ref, "all")
        : docFileName(doc.kind, b.ref, doc.payment?.ref ?? "");
  const message =
    whole && doc.kind === "voucher"
      ? voucherMessage(group, company.name)
      : whole
        ? groupMessage(doc.kind as "quote" | "invoice", group, company.name)
        : docMessage(doc.kind, b, company.name, shortDate, doc.payment);
  // the voucher carries what came back from the suppliers (visa, tickets) after its page
  const attached =
    doc.kind === "voucher"
      ? trip.flatMap((x) => readDocs(x.docs)?.files.filter((f) => f.doc_kind === "result") ?? [])
      : [];
  const phone = b.customer.phone;

  async function pdf(): Promise<Blob> {
    if (!sheet) throw new Error("المستند لسه بيتحمل");
    if (attached.length === 0) return nodeToPdf(sheet);
    const { blob, skipped } = await buildPack(sheet, attached);
    if (skipped.length) toast.warning(`ملفات متضافتش: ${skipped.join("، ")}`);
    return blob;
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
              {whole && " الحجز كله"}
              <span className="text-muted-foreground" dir="ltr">
                {whole ? groupRef(group) : (doc.payment?.ref ?? b.ref)}
              </span>
            </DialogTitle>
            <DialogDescription className="text-xs">
              <CustomerLink id={b.customer.id} name={b.customer.name} />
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
          <div className="flex flex-wrap items-center gap-2">
            {doc.kind === "voucher" && (
              <label className="me-1 inline-flex cursor-pointer items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  className="size-4 accent-[var(--primary)]"
                  checked={prices}
                  onChange={(e) => togglePrices(e.target.checked)}
                />
                الأسعار
              </label>
            )}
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
            {doc.kind !== "voucher" && (
              <EmailButton
                disabled={!!busy || !sheet}
                req={{
                  kind: doc.kind === "receipt" ? "receipt" : doc.kind === "quote" ? "quote" : "invoice",
                  reservationId: b.reservation_id,
                  partyId: b.customer.id,
                  docRef: doc.payment?.ref ?? "",
                  context: (lang) => ({
                    ...bookingContext(b, whole ? group : null)(lang),
                    ...(doc.payment
                      ? { docNo: doc.payment.ref, amount: money(doc.payment.amount, doc.payment.currency) }
                      : {}),
                  }),
                  attachments: [
                    {
                      name: fileName,
                      doc: doc.kind === "receipt" ? "receipt" : doc.kind === "quote" ? "quote" : "invoice",
                      make: pdf,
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
            style={{ width: SHEET_W * scale, height: height * scale }}
          >
            <div
              className="vx-paper"
              style={{ width: SHEET_W, transform: `scale(${scale})`, transformOrigin: "top left" }}
            >
              <div ref={setSheet}>
                {doc.kind === "voucher" ? (
                  <TripVoucherSheet list={trip} company={company} prices={prices} />
                ) : whole ? (
                  <GroupInvoiceSheet
                    list={group}
                    company={company}
                    kind={doc.kind === "quote" ? "quote" : "invoice"}
                  />
                ) : (
                  <DocSheet kind={doc.kind} b={b} company={company} payment={doc.payment} />
                )}
              </div>
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
