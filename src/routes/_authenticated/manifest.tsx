import { createFileRoute } from "@tanstack/react-router";
import { useAuth } from "@/lib/auth";
import { NoAccess } from "@/features/master-data/components";
import { ManifestPage } from "@/features/manifest/ManifestPage";

// «كشف الوصول»: who arrives / stays / leaves at each hotel or company, to send to them.
export const Route = createFileRoute("/_authenticated/manifest")({
  head: () => ({
    meta: [
      { title: "كشف الوصول — Valley X" },
      {
        name: "description",
        content: "كل الحجوزات حسب الفندق أو شركة النقل والتاريخ، تتبعت للفندق Excel أو PDF.",
      },
    ],
  }),
  component: ManifestRoute,
});

function ManifestRoute() {
  const { allows } = useAuth();
  if (!(allows("hotel_bookings.manage") || allows("receipts.create")))
    return <NoAccess what="كشف الوصول" />;
  // the page draws its own compact heading (icon, title, one line) beside the period controls
  return <ManifestPage />;
}
