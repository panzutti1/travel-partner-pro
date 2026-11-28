import { createFileRoute } from "@tanstack/react-router";
import { useAuth } from "@/lib/auth";
import { NoAccess } from "@/features/master-data/components";
import { ExecutivePage } from "@/features/strategy/ExecutivePage";

export const Route = createFileRoute("/_authenticated/executive")({
  head: () => ({
    meta: [
      { title: "القيادة التنفيذية — Valley X" },
      {
        name: "description",
        content: "لوحة قرار المدير العام: المبيعات والربح والفلوس وحالة الحجوزات.",
      },
    ],
  }),
  component: Executive,
});

function Executive() {
  const { allows } = useAuth();
  // the server checks `strategy.view` on every read; this only spares others an empty page
  if (!allows("strategy.view")) return <NoAccess what="القيادة التنفيذية" />;
  return <ExecutivePage />;
}
