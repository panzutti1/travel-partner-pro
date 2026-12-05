// The booking's own page («متابعة الحجز»): «إنشاء حجز» itself, opened on a saved booking.
import { useQuery } from "@tanstack/react-query";
import { ErrorBox, Loading } from "@/components/app/ui";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { detailQuery } from "@/features/hotel-bookings/api";
import { EditRegistryProvider } from "./edit-registry";
import { NewBookingPage } from "./NewBookingPage";

export function BookingFollowPage({ id, onBack }: { id: string; onBack: () => void }) {
  const d = useQuery(detailQuery(id));
  if (d.error) return <ErrorBox error={d.error} />;
  if (!d.data) return <Loading label="جارٍ تحميل الحجز" />;
  // every service open in its «إنشاء حجز» card, one «احفظ التعديلات» for all (owner 2026-12-05)
  return (
    <EditRegistryProvider key={id}>
      <NewBookingPage follow={{ anchor: d.data, onBack }} />
    </EditRegistryProvider>
  );
}

/**
 * The same booking page in a full-screen window (owner 2026-11-27: «التعديل من التلات نقط في كشف الوصول يكون
 * نسخة من التعديل اللي فيه كل الحجوزات والمدفوعات والإضافات») — every service, payments, «ضيف خدمة», documents.
 */
export function BookingPageDialog({ id, onClose }: { id: string; onClose: () => void }) {
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="h-[96vh] w-[min(98vw,1500px)] max-w-none overflow-y-auto p-4 sm:max-w-none sm:p-6">
        <DialogTitle className="sr-only">صفحة الحجز</DialogTitle>
        <DialogDescription className="sr-only">
          كل خدمات الحجز والمدفوعات والإضافات والمستندات
        </DialogDescription>
        <BookingFollowPage id={id} onBack={onClose} />
      </DialogContent>
    </Dialog>
  );
}
