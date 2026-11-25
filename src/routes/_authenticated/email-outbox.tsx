import { createFileRoute } from "@tanstack/react-router";
import { useAuth } from "@/lib/auth";
import { NoAccess } from "@/features/master-data/components";
import { OutboxPage } from "@/features/email/OutboxPage";

// «الإيميلات»: drafts the system prepared on every event, reviewed and sent by an employee.
export const Route = createFileRoute("/_authenticated/email-outbox")({
  head: () => ({
    meta: [
      { title: "الإيميلات — Valley X" },
      {
        name: "description",
        content: "إيميلات العملاء والموردين اللي السيستم جهّزها: فاوتشر، بيان حساب، طلب حجز، مطالبة، كشف حساب.",
      },
    ],
  }),
  component: EmailOutboxRoute,
});

function EmailOutboxRoute() {
  const { allows } = useAuth();
  if (!(allows("hotel_bookings.manage") || allows("receipts.create") || allows("finance.view")))
    return <NoAccess what="الإيميلات" />;
  return <OutboxPage />;
}
