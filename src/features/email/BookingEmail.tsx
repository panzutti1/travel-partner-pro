// «إيميل» in the booking's documents (owner 2026-11-25: «ادوس عليها … يقول لي هتبعت ايه، اختار ده وده … يروح
// للعميل اللي الحجز تابع له بالفاوتشر / عرض السعر / الفاتورة / المطالبة … ولو اخترت كذا مع بعض تتعمل الصيغة»).
// The papers are drawn off screen exactly as in their own windows, ticked in the email window, made into PDFs
// when «ابعت» is pressed and sent together in one email to the party the booking belongs to.
import { useState } from "react";
import { useQueries, useQuery } from "@tanstack/react-query";
import { LoaderCircle, Mail } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { ErrorBox } from "@/components/app/ui";
import { useCompany } from "@/features/company/api";
import { detailQuery, type BookingDetail } from "@/features/hotel-bookings/api";
import { DocSheet, GroupInvoiceSheet } from "@/features/documents/Sheets";
import { docFileName } from "@/features/documents/model";
import { nodeToPdf } from "@/features/documents/pdf";
import { getVoucher, voucherListQuery, voucherSettingsQuery } from "@/features/vouchers/api";
import { VoucherSheet } from "@/features/vouchers/VoucherSheet";
import { pagesToPdf } from "@/features/vouchers/pdf";
import { verifyUrl, voucherFileName, voucherNumber } from "@/features/vouchers/model";
import { collectionRequestQuery } from "@/features/collection-request/api";
import { CollectionRequestPaper } from "@/features/collection-request/CollectionRequestPaper";
import { groupDue, payBy, requestNumber } from "@/features/collection-request/model";
import { formatMoney } from "@/features/operations/model";
import { EmailComposer, type EmailAttachment } from "./EmailComposer";
import { bookingContext, dayText } from "./context";

const W = 794;

/** The button: opens the email with every paper of the booking ready to tick. */
export function BookingEmailButton({
  ids,
  className,
  size = "sm",
}: {
  ids: readonly string[];
  className?: string | undefined;
  size?: "sm" | "default";
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        type="button"
        size={size}
        variant="outline"
        className={className}
        disabled={!ids.length}
        onClick={() => setOpen(true)}
        title="ابعت الفاوتشر / بيان الحساب / عرض السعر / المطالبة على إيميل العميل"
      >
        <Mail className="size-4" /> إيميل للعميل
      </Button>
      {open && <BookingEmail ids={ids} onClose={() => setOpen(false)} />}
    </>
  );
}

function BookingEmail({ ids, onClose }: { ids: readonly string[]; onClose: () => void }) {
  const company = useCompany();
  const qs = useQueries({ queries: ids.map((id) => detailQuery(id)) });
  const error = qs.find((q) => q.error)?.error;
  const list = qs.map((q) => q.data).filter((d): d is BookingDetail => Boolean(d));
  const live = list.filter((b) => b.stage !== "cancelled");
  const group = live.length > 1 ? live : null;
  const b = live[0] ?? list[0];

  // the voucher: the whole trip's when the booking has one, else the service's
  const vlist = useQuery({ ...voucherListQuery(ids[0] ?? ""), enabled: !!ids[0] });
  const L = vlist.data;
  const vcur =
    // only a confirmed voucher goes to the customer
    (group && L?.has_trip ? L.trip : L?.service)?.find(
      (v) => v.is_current && (v.status === "confirmed" || v.status === "amended"),
    ) ?? null;
  const voucher = useQuery({
    queryKey: ["vouchers", "get", vcur?.id],
    queryFn: () => getVoucher(vcur?.id ?? ""),
    enabled: !!vcur,
  });
  const vset = useQuery(voucherSettingsQuery).data;

  // what is still owed on these bookings (a payment request only when something is)
  const req = useQuery({ ...collectionRequestQuery({ kind: "bookings", ids }), retry: false });
  const owed = (req.data?.groups ?? []).filter((g) => groupDue(g) > 0);

  const [invoice, setInvoice] = useState<HTMLDivElement | null>(null);
  const [quote, setQuote] = useState<HTMLDivElement | null>(null);
  const [collect, setCollect] = useState<HTMLDivElement | null>(null);
  const [vpages, setVpages] = useState<HTMLDivElement[]>([]);

  const loading =
    !error && (list.length < ids.length || vlist.isLoading || voucher.isLoading || req.isLoading);
  if (!b || loading || error)
    return (
      <Dialog open onOpenChange={(o) => !o && onClose()}>
        <DialogContent className="max-w-sm">
          <DialogTitle>إيميل للعميل</DialogTitle>
          <DialogDescription className="sr-only">تجهيز المستندات</DialogDescription>
          {error ? (
            <ErrorBox error={error} />
          ) : (
            <p className="flex items-center gap-2 text-sm text-muted-foreground">
              <LoaderCircle className="size-4 animate-spin" /> بنجهّز مستندات الحجز…
            </p>
          )}
        </DialogContent>
      </Dialog>
    );

  const ref = group ? `${b.ref} +${group.length - 1}` : b.ref;
  const need = (n: HTMLElement | null, what: string) => {
    if (!n) throw new Error(`${what} لسه بيتحمل — استنى ثانية وجرّب تاني`);
    return n;
  };
  const files: EmailAttachment[] = [];
  if (voucher.data)
    files.push({
      name: voucherFileName(voucher.data),
      doc: "voucher",
      make: () => {
        if (!vpages.length) throw new Error("الفاوتشر لسه بيتحمل — استنى ثانية وجرّب تاني");
        return pagesToPdf(vpages);
      },
    });
  files.push({
    name: docFileName("invoice", b.ref, group ? "all" : ""),
    doc: "invoice",
    make: () => nodeToPdf(need(invoice, "بيان الحساب")),
  });
  files.push({
    name: docFileName("quote", b.ref, group ? "all" : ""),
    doc: "quote",
    checked: false,
    make: () => nodeToPdf(need(quote, "عرض السعر")),
  });
  if (req.data && owed.length)
    files.push({
      name: `Payment-Request-${requestNumber(req.data)}.pdf`.replace(/[^A-Za-z0-9._-]+/g, "-"),
      doc: "collection",
      checked: false,
      make: () => nodeToPdf(need(collect, "المطالبة")),
    });

  return (
    <>
      {/* the papers, drawn off screen at full size: the PDFs are taken from them */}
      <div aria-hidden style={{ position: "fixed", left: -20000, top: 0, width: W, pointerEvents: "none" }}>
        <div dir="ltr" className="vx-paper" style={{ width: W }}>
          <div ref={setInvoice}>
            {group ? (
              <GroupInvoiceSheet list={group} company={company} kind="invoice" />
            ) : (
              <DocSheet kind="invoice" b={b} company={company} />
            )}
          </div>
          <div ref={setQuote}>
            {group ? (
              <GroupInvoiceSheet list={group} company={company} kind="quote" />
            ) : (
              <DocSheet kind="quote" b={b} company={company} />
            )}
          </div>
          {req.data && owed.length > 0 && (
            <div ref={setCollect}>
              <CollectionRequestPaper r={req.data} company={company} />
            </div>
          )}
          {voucher.data && (
            <VoucherSheet
              voucher={voucher.data}
              company={company}
              emergency={vset?.emergency_phone ?? ""}
              pagesRef={setVpages}
            />
          )}
        </div>
      </div>
      <EmailComposer
        req={{
          kind: "documents",
          reservationId: b.reservation_id,
          partyId: b.customer.id,
          docRef: ref,
          context: (lang) => ({
            ...bookingContext(b, group)(lang),
            docNo: voucher.data ? voucherNumber(voucher.data, lang) : undefined,
            link: voucher.data ? verifyUrl(voucher.data.token) : undefined,
            amount: owed.length ? owed.map((g) => formatMoney(groupDue(g), g.currency)).join(" + ") : undefined,
            dueDate:
              (req.data ? dayText(payBy(req.data).date, lang) : "") ||
              bookingContext(b, group)(lang).dueDate,
          }),
          attachments: files,
        }}
        onClose={onClose}
      />
    </>
  );
}
