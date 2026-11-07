import { createFileRoute } from "@tanstack/react-router";
import { useAuth } from "@/lib/auth";
import { PageHeader } from "@/components/app/ui";
import { NoAccess } from "@/features/master-data/components";
import { NoShowPage } from "@/features/inhouse/NoShowPage";

// «لم يسكن»: confirmed bookings whose guests never checked in.
export const Route = createFileRoute("/_authenticated/no-show")({
  head: () => ({
    meta: [
      { title: "لم يسكن — Valley X" },
      { name: "description", content: "الحجوزات المؤكدة اللي موعد وصولها عدّى ومحدش اتسكّن فيها." },
    ],
  }),
  component: NoShowRoute,
});

function NoShowRoute() {
  const { allows } = useAuth();
  if (!(allows("hotel_bookings.manage") || allows("receipts.create") || allows("finance.view")))
    return <NoAccess what="لم يسكن" />;
  return (
    <>
      <PageHeader title="لم يسكن" description="الحجوزات المؤكدة اللي ضيوفها ما وصلوش في موعدهم. مش بتتحسب في الإقامة الحالية." />
      <NoShowPage />
    </>
  );
}
