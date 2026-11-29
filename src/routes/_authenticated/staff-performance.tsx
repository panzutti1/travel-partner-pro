import { createFileRoute } from "@tanstack/react-router";
import { useAuth } from "@/lib/auth";
import { NoAccess } from "@/features/master-data/components";
import { StaffPage } from "@/features/strategy/StaffPage";

export const Route = createFileRoute("/_authenticated/staff-performance")({
  head: () => ({
    meta: [
      { title: "أداء الموظفين — Valley X" },
      { name: "description", content: "مبيعات وربح وتحصيل وأهداف كل موظف." },
    ],
  }),
  component: StaffPerformance,
});

function StaffPerformance() {
  const { allows } = useAuth();
  // the server checks `strategy.staff` on every call (GM only)
  if (!allows("strategy.staff")) return <NoAccess what="أداء الموظفين" />;
  return <StaffPage />;
}
