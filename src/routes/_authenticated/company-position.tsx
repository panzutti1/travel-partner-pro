import { createFileRoute } from "@tanstack/react-router";
import { useAuth } from "@/lib/auth";
import { NoAccess } from "@/features/master-data/components";
import { CompanyPositionPage } from "@/features/company-position/CompanyPositionPage";
import type { DetailView, PositionTab } from "@/features/company-position/model";

// ?tab=details opens «التفاصيل» (customers by default, &view=suppliers for the suppliers); no tab = the overview
type Search = { tab?: PositionTab; view?: DetailView };

export const Route = createFileRoute("/_authenticated/company-position")({
  validateSearch: (s: Record<string, unknown>): Search =>
    s["tab"] === "details"
      ? {
          tab: "details",
          ...(s["view"] === "suppliers" || s["view"] === "both"
            ? { view: s["view"] as DetailView }
            : {}),
        }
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
  const { tab, view } = Route.useSearch();
  // the server only answers the general manager; this spares others an error page
  if (!allows("company_position.view")) return <NoAccess what="المركز المالي" />;
  return <CompanyPositionPage tab={tab ?? "overview"} view={view ?? "customers"} />;
}
