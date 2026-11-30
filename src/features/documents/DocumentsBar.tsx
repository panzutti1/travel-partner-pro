// «المستندات» row in the booking file: voucher, quote, invoice (and receipts from the payments list).
import { Files, FileText, Receipt, Ticket } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { BookingDetail, DetailPayment } from "@/features/hotel-bookings/api";
import type { DocRequest } from "./DocumentDialog";
import { CashReceiptsButton } from "@/features/cash-receipts/CashReceiptsButton";
import { CashPaymentsButton } from "@/features/cash-payments/CashPaymentsButton";
import { CollectionRequestButton } from "@/features/collection-request/CollectionRequestButton";
import { BookingEmailButton } from "@/features/email/BookingEmail";
import { BookingWhtButton } from "@/features/wht/BookingWhtButton";
import { CustomerWhtButton } from "@/features/wht/CustomerWhtButton";

export function DocumentsBar({ b, onOpen }: { b: BookingDetail; onOpen: (d: DocRequest) => void }) {
  const confirmed = ["confirmed", "checked_in"].includes(b.stage) && !!b.hotel_confirmation_no;
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-lg border bg-card px-3 py-2.5">
      <span className="me-1 text-sm font-semibold">المستندات</span>
      <Button
        size="sm"
        variant={confirmed ? "default" : "outline"}
        onClick={() => onOpen({ kind: "voucher" })}
        title={confirmed ? "" : "الحجز لسه ما اتأكدش — الفاوتشر هيطلع عليه «غير مؤكد بعد»"}
      >
        <Ticket className="size-4" /> فاوتشر
      </Button>
      <Button size="sm" variant="outline" onClick={() => onOpen({ kind: "quote" })}>
        <FileText className="size-4" /> عرض سعر
      </Button>
      <Button size="sm" variant="outline" onClick={() => onOpen({ kind: "invoice" })}>
        <FileText className="size-4" /> بيان حساب
      </Button>
      <CashReceiptsButton ids={[b.reservation_id]} />
      <CashPaymentsButton ids={[b.reservation_id]} />
      <CollectionRequestButton scope={{ kind: "bookings", ids: [b.reservation_id] }} />
      <BookingWhtButton reservation={b.reservation_id} />
      <CustomerWhtButton reservation={b.reservation_id} />
      <BookingEmailButton
        ids={b.group && b.group.members.length > 1 ? b.group.members.map((m) => m.reservation_id) : [b.reservation_id]}
      />
      {b.group && b.group.members.length > 1 && (
        <>
          <span className="mx-1 h-5 w-px bg-border" />
          <Button
            size="sm"
            variant={confirmed ? "default" : "outline"}
            onClick={() => onOpen({ kind: "voucher", whole: true })}
          >
            <Ticket className="size-4" /> فاوتشر الرحلة كلها ({b.group.members.length})
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={() => onOpen({ kind: "quote", whole: true })}
          >
            <Files className="size-4" /> عرض سعر الحجز كله ({b.group.members.length})
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={() => onOpen({ kind: "invoice", whole: true })}
          >
            <Files className="size-4" /> بيان حساب الحجز كله
          </Button>
        </>
      )}
      <span className="text-xs text-muted-foreground">
        PDF باسم الشركة ولوجوها، وتتبعت للعميل على واتساب أو إيميل
      </span>
    </div>
  );
}

export function ReceiptButton({
  p,
  onOpen,
}: {
  p: DetailPayment;
  onOpen: (d: DocRequest) => void;
}) {
  // no receipt for a transfer finance hasn't confirmed (it may never arrive)
  if (p.method === "خصم من المدير العام" || p.method === "خصم")
    return <span className="text-xs text-muted-foreground">خصم</span>;
  // the 3% withholding: a tax notice, never a receipt (owner 2026-11-30)
  if (p.method === "خصم تحت حساب الضريبة" || p.method === "خصم 3% من العميل (تحت حساب الضريبة)")
    return <span className="text-xs text-muted-foreground">خصم 3% تحت حساب الضريبة</span>;
  if (p.check === "pending")
    return (
      <span className="text-xs text-muted-foreground">
        الإيصال بعد ما الحسابات تأكد إن التحويل وصل
      </span>
    );
  return (
    <Button
      size="sm"
      variant="ghost"
      className="h-7 px-2 text-xs"
      onClick={() => onOpen({ kind: "receipt", payment: p })}
    >
      <Receipt className="size-3.5" /> إيصال
    </Button>
  );
}
