// Quote / invoice of the whole booking: loads every booking of the group, then one document.
import { useQueries } from "@tanstack/react-query";
import { LoaderCircle } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { ErrorBox } from "@/components/app/ui";
import { detailQuery, type BookingDetail } from "@/features/hotel-bookings/api";
import { DocumentDialog, type EmailIntent } from "./DocumentDialog";
import { VoucherDialog } from "@/features/vouchers/VoucherDialog";

export function GroupDocDialog(props: {
  ids: readonly string[];
  kind: "quote" | "invoice" | "voucher";
  email?: EmailIntent | undefined;
  onClose: () => void;
}) {
  if (props.kind === "voucher" && props.ids[0])
    return (
      <VoucherDialog
        reservationId={props.ids[0]}
        whole={props.ids.length > 1}
        email={props.email}
        onClose={props.onClose}
      />
    );
  return <GroupPaperDialog {...props} />;
}

function GroupPaperDialog({
  ids,
  kind,
  email,
  onClose,
}: {
  ids: readonly string[];
  kind: "quote" | "invoice" | "voucher";
  email?: EmailIntent | undefined;
  onClose: () => void;
}) {
  const qs = useQueries({ queries: ids.map((id) => detailQuery(id)) });
  const error = qs.find((q) => q.error)?.error;
  const list = qs.map((q) => q.data).filter((d): d is BookingDetail => Boolean(d));
  if (!error && list.length === ids.length && list[0])
    return <DocumentDialog b={list[0]} doc={{ kind }} group={list} email={email} onClose={onClose} />;
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-sm">
        <DialogTitle>
          {kind === "quote"
            ? "عرض سعر الحجز كله"
            : kind === "voucher"
              ? "فاوتشر الرحلة"
              : "بيان حساب الحجز كله"}
        </DialogTitle>
        <DialogDescription className="sr-only">تحميل الحجوزات</DialogDescription>
        {error ? (
          <ErrorBox error={error} />
        ) : (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <LoaderCircle className="size-4 animate-spin" /> بنجهّز {ids.length} حجوزات…
          </p>
        )}
      </DialogContent>
    </Dialog>
  );
}
