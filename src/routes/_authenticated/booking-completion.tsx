import { createFileRoute } from "@tanstack/react-router";
import { useAuth } from "@/lib/auth";
import { NoAccess } from "@/features/master-data/components";
import { CompletionPage } from "@/features/strategy/CompletionPage";

export const Route = createFileRoute("/_authenticated/booking-completion")({
  head: () => ({
    meta: [
      { title: "اكتمال الحجوزات — Valley X" },
      { name: "description", content: "الحجوزات اللي اتنفذت ولسه فلوسها مش مقفولة، وليه." },
    ],
  }),
  component: BookingCompletion,
});

function BookingCompletion() {
  const { allows } = useAuth();
  // the server checks `strategy.completion` on every call (GM only)
  if (!allows("strategy.completion")) return <NoAccess what="اكتمال الحجوزات" />;
  return <CompletionPage />;
}
