import { createFileRoute } from "@tanstack/react-router";
import { useAuth } from "@/lib/auth";
import { NoAccess } from "@/features/master-data/components";
import { LogPage } from "@/features/email/LogPage";

// «سجل الإيميلات»: every email sent to customers and suppliers from the «إيميل» buttons.
export const Route = createFileRoute("/_authenticated/email-outbox")({
  head: () => ({
    meta: [
      { title: "سجل الإيميلات — Valley X" },
      {
        name: "description",
        content: "كل إيميل اتبعت للعملاء والموردين: فاوتشر، بيان حساب، عرض سعر، مطالبة، كشف حساب، طلب تأكيد.",
      },
    ],
  }),
  component: EmailOutboxRoute,
});

function EmailOutboxRoute() {
  const { allows } = useAuth();
  if (!(allows("hotel_bookings.manage") || allows("receipts.create") || allows("finance.view")))
    return <NoAccess what="سجل الإيميلات" />;
  return <LogPage />;
}
