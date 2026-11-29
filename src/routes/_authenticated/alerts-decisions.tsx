import { createFileRoute } from "@tanstack/react-router";
import { useAuth } from "@/lib/auth";
import { NoAccess } from "@/features/master-data/components";
import { AlertsDecisionsPage } from "@/features/strategy/AlertsDecisionsPage";

export const Route = createFileRoute("/_authenticated/alerts-decisions")({
  head: () => ({
    meta: [
      { title: "التنبيهات والقرارات — Valley X" },
      {
        name: "description",
        content: "تنبيهات المدير العام والقرارات اللي اتاخدت عليها ومتابعتها.",
      },
    ],
  }),
  component: AlertsDecisions,
});

function AlertsDecisions() {
  const { allows } = useAuth();
  // the server checks `strategy.alerts` on every call (GM only)
  if (!allows("strategy.alerts")) return <NoAccess what="التنبيهات والقرارات" />;
  return <AlertsDecisionsPage />;
}
