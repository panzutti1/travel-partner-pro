import { createFileRoute } from "@tanstack/react-router";
import { useAuth } from "@/lib/auth";
import { PageHeader } from "@/components/app/ui";
import { NoAccess } from "@/features/master-data/components";
import { ManifestPage } from "@/features/manifest/ManifestPage";

// «قيد التنفيذ»: الحجوزات والغرف اللي اتسكنت وبتتنفذ عليها الخدمة لحد ما مدتها تخلص.
export const Route = createFileRoute("/_authenticated/in-progress")({
  head: () => ({ meta: [{ title: "قيد التنفيذ — Valley X" }] }),
  component: InProgressRoute,
});

function InProgressRoute() {
  const { allows } = useAuth();
  if (!(allows("hotel_bookings.manage") || allows("receipts.create")))
    return <NoAccess what="قيد التنفيذ" />;
  return (
    <>
      <PageHeader
        title="قيد التنفيذ"
        description="الحجوزات اللي اتسكنت وبتتنفذ عليها الخدمة دلوقتي، لحد ما مدتها تخلص وتروح لـ «المكتملة». افتح أي حجز لتسوية خروج مبكر أو مشكلة."
      />
      <ManifestPage phase="running" />
    </>
  );
}
