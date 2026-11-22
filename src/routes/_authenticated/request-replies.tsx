import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { PageHeader } from "@/components/app/ui";
import { useAuth } from "@/lib/auth";
import { NoAccess } from "@/features/master-data/components";
import { RepliesPanel } from "@/features/hotel-bookings/Replies";

// «ردود الطلبات»: كل رد على طلب الموظف (تحويل اتنفذ، تسوية غرف، سعر أقل، إلغاء، دفعة وصلت) في مكان واحد.
export const Route = createFileRoute("/_authenticated/request-replies")({
  head: () => ({
    meta: [
      { title: "ردود الطلبات — Valley X" },
      { name: "description", content: "كل الردود على طلباتك ومعاها اللي تكمّل بيه الحجز." },
    ],
  }),
  component: RepliesRoute,
});

function RepliesRoute() {
  const { allows } = useAuth();
  const navigate = useNavigate();
  if (!allows("hotel_bookings.manage")) return <NoAccess what="ردود الطلبات" />;
  return (
    <>
      <PageHeader
        title="ردود الطلبات"
        description="كل رد جالك على طلب عملته: تحويل اتنفذ، تسوية غرف، سعر أقل، إلغاء، أو دفعة وصلت — ومعاه الخطوة اللي تكمّل بيها."
      />
      <RepliesPanel
        onOpen={(id) => void navigate({ to: "/hotel-bookings", search: { open: id } })}
      />
    </>
  );
}
