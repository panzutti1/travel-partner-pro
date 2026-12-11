import { createFileRoute } from "@tanstack/react-router";
import { useAuth } from "@/lib/auth";
import { NoAccess } from "@/features/master-data/components";
import { CompanyPositionPage } from "@/features/company-position/CompanyPositionPage";
import { POSITION_TABS, type PositionTab } from "@/features/company-position/model";

// ?tab=customers | suppliers opens that tab (no tab = the overview)
type Search = { tab?: PositionTab };

export const Route = createFileRoute("/_authenticated/company-position")({
  validateSearch: (s: Record<string, unknown>): Search =>
    POSITION_TABS.includes(s["tab"] as PositionTab) && s["tab"] !== "overview"
      ? { tab: s["tab"] as PositionTab }
      : {},
  head: () => ({
    meta: [
      { title: "المركز المالي — Valley X" },
      { name: "description", content: "أصول الشركة وخصومها والصافي، للمدير العام فقط." },
    ],
  }),
  component: CompanyPosition,
});

function CompanyPosition() {
  const { allows } = useAuth();
  const { tab } = Route.useSearch();
  // the server only answers the general manager; this spares others an error page
  if (!allows("company_position.view")) return <NoAccess what="المركز المالي" />;
  return <CompanyPositionPage tab={tab ?? "overview"} />;
}
