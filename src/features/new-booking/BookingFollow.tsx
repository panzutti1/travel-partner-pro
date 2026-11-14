// The booking's own page («متابعة الحجز»): «إنشاء حجز» itself, opened on a saved booking.
import { useQuery } from "@tanstack/react-query";
import { ErrorBox, Loading } from "@/components/app/ui";
import { detailQuery } from "@/features/hotel-bookings/api";
import { NewBookingPage } from "./NewBookingPage";

export function BookingFollowPage({ id, onBack }: { id: string; onBack: () => void }) {
  const d = useQuery(detailQuery(id));
  if (d.error) return <ErrorBox error={d.error} />;
  if (!d.data) return <Loading label="جارٍ تحميل الحجز" />;
  return <NewBookingPage key={id} follow={{ anchor: d.data, onBack }} />;
}
