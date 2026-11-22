import { createFileRoute } from "@tanstack/react-router";
import { useAuth } from "@/lib/auth";
import { PageHeader } from "@/components/app/ui";
import { NoAccess } from "@/features/master-data/components";
import { ManifestPage } from "@/features/manifest/ManifestPage";

// «المكتملة»: الخدمات اللي خلصت مدتها من غير مشاكل — للقراءة بس.
export const Route = createFileRoute("/_authenticated/completed")({
  head: () => ({ meta: [{ title: "المكتملة — Valley X" }] }),
  component: CompletedRoute,
});

function CompletedRoute() {
  const { allows } = useAuth();
  if (!(allows("hotel_bookings.manage") || allows("receipts.create")))
    return <NoAccess what="المكتملة" />;
  return (
    <>
      <PageHeader
        title="المكتملة"
        description="الخدمات اللي خلصت مدتها وتم تنفيذها. للقراءة بس — مفيش تعديل هنا."
      />
      <ManifestPage phase="done" />
    </>
  );
}
