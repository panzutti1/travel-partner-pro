import { createFileRoute } from "@tanstack/react-router";
import { PageHeader } from "@/components/app/ui";
import { useAuth } from "@/lib/auth";
import { NoAccess } from "@/features/master-data/components";
import { RoomingPage } from "@/features/manifest/RoomingPage";

// «التسكين الفعلي»: the page a manifest row opens (`?id=<reservation>`).
export const Route = createFileRoute("/_authenticated/rooming")({
  validateSearch: (s: Record<string, unknown>): { id?: string } =>
    typeof s["id"] === "string" && /^[0-9a-f-]{36}$/i.test(s["id"]) ? { id: s["id"] } : {},
  head: () => ({
    meta: [
      { title: "التسكين الفعلي — Valley X" },
      { name: "description", content: "تسجيل توزيع الغرف الفعلي للنزلاء على الحجز." },
    ],
  }),
  component: RoomingRoute,
});

function RoomingRoute() {
  const { allows } = useAuth();
  const { id } = Route.useSearch();
  if (!allows("hotel_bookings.manage")) return <NoAccess what="التسكين الفعلي" />;
  return (
    <>
      <PageHeader
        title="التسكين الفعلي"
        description="سجّل توزيع الغرف الفعلي للنزلاء على هذا الحجز."
      />
      {id ? (
        <RoomingPage id={id} />
      ) : (
        <p className="text-sm text-muted-foreground">افتح حجز من كشف الوصول.</p>
      )}
    </>
  );
}
