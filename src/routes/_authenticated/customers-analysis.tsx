import { createFileRoute } from "@tanstack/react-router";
import { useAuth } from "@/lib/auth";
import { NoAccess } from "@/features/master-data/components";
import { CustomersPage } from "@/features/strategy/CustomersPage";

export const Route = createFileRoute("/_authenticated/customers-analysis")({
  head: () => ({
    meta: [
      { title: "تحليل العملاء — Valley X" },
      {
        name: "description",
        content: "ترتيب العملاء، التركّز، مين بيكبر ومين بيقل، والأنواع والخدمات.",
      },
    ],
  }),
  component: CustomersAnalysis,
});

function CustomersAnalysis() {
  const { allows } = useAuth();
  // the server checks `strategy.customers` on every call (GM only)
  if (!allows("strategy.customers")) return <NoAccess what="تحليل العملاء" />;
  return <CustomersPage />;
}
