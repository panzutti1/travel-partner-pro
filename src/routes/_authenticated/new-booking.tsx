import { createFileRoute } from "@tanstack/react-router";
import { useAuth } from "@/lib/auth";
import { PageHeader } from "@/components/app/ui";
import { NoAccess } from "@/features/master-data/components";
import { NewBookingPage } from "@/features/new-booking/NewBookingPage";

export const Route = createFileRoute("/_authenticated/new-booking")({
  head: () => ({
    meta: [
      { title: "حجز جديد — Valley X" },
      {
        name: "description",
        content: "احجز فندق ونقل وطيران وتأشيرة وحج وعمرة لعميل واحد ومسافرينه من صفحة واحدة.",
      },
    ],
  }),
  component: NewBookingRoute,
});

function NewBookingRoute() {
  const { allows } = useAuth();
  if (!allows("hotel_bookings.manage")) return <NoAccess what="حجز جديد" />;
  return (
    <>
      <PageHeader
        title="حجز جديد"
        description="تليفون العميل ← المسافرين ← اضغط الخدمات ← احجز. كل خدمة بتنزل حجز في المتابعة والحسابات."
      />
      <NewBookingPage />
    </>
  );
}
