import { createFileRoute } from "@tanstack/react-router";
import { useAuth } from "@/lib/auth";
import { PageHeader } from "@/components/app/ui";
import { NoAccess } from "@/features/master-data/components";
import { InHousePage } from "@/features/inhouse/InHousePage";

// «الإقامة الحالية»: occupied rooms, in-house guests, arrivals and bookings waiting for the supplier.
export const Route = createFileRoute("/_authenticated/in-house")({
  head: () => ({
    meta: [
      { title: "الإقامة الحالية — Valley X" },
      { name: "description", content: "الغرف المشغولة والضيوف الساكنين والوصول المتوقع وحجوزات مستنية المورد." },
    ],
  }),
  component: InHouseRoute,
});

function InHouseRoute() {
  const { allows } = useAuth();
  if (!(allows("hotel_bookings.manage") || allows("receipts.create") || allows("finance.view")))
    return <NoAccess what="الإقامة الحالية" />;
  return (
    <>
      <PageHeader
        title="الإقامة الحالية"
        description="بتتحسب لوحدها من الحجوزات: الساكن فعلًا (اللي اتسكّن) منفصل عن المتوقع، وحجز مستني تأكيد المورد مش بيتحسب ساكن. التسكين والمغادرة والإلغاء بتتحدّث هنا فورًا."
      />
      <InHousePage />
    </>
  );
}
