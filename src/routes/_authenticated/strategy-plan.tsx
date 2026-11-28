import { createFileRoute } from "@tanstack/react-router";
import { useAuth } from "@/lib/auth";
import { NoAccess } from "@/features/master-data/components";
import { PlanPage } from "@/features/strategy/PlanPage";

export const Route = createFileRoute("/_authenticated/strategy-plan")({
  head: () => ({
    meta: [
      { title: "الأهداف والتوزيع — Valley X" },
      { name: "description", content: "خطة الأهداف: الأهداف وأوزانها وتوزيعها والإنجاز." },
    ],
  }),
  component: StrategyPlan,
});

function StrategyPlan() {
  const { allows } = useAuth();
  // the server checks `strategy.view` / `strategy.manage` on every call
  if (!allows("strategy.view")) return <NoAccess what="الأهداف والتوزيع" />;
  return <PlanPage />;
}
