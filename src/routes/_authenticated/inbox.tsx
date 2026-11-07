import { createFileRoute } from "@tanstack/react-router";
import { PageHeader } from "@/components/app/ui";
import { InboxPage } from "@/features/chat/InboxPage";

// صندوق الإشعارات: mentions, bookings I follow, bookings handed to me, leave requests.
export const Route = createFileRoute("/_authenticated/inbox")({
  head: () => ({
    meta: [
      { title: "الإشعارات — Valley X" },
      { name: "description", content: "كل اللي وصلك: منشن، تحديثات حجوزاتك، حجوزات اتنقلت لك، وطلبات الإجازات." },
    ],
  }),
  component: InboxRoute,
});

function InboxRoute() {
  return (
    <>
      <PageHeader title="الإشعارات" description="منشن من زمايلك، تحديثات الحجوزات اللي بتتابعها، حجوزات اتنقلت لك، وطلبات الإجازات اللي مستنياك." />
      <InboxPage />
    </>
  );
}
