import { createFileRoute } from "@tanstack/react-router";
import { useAuth } from "@/lib/auth";
import { NoAccess } from "@/features/master-data/components";
import { CompanyPositionPage } from "@/features/company-position/CompanyPositionPage";

export const Route = createFileRoute("/_authenticated/company-position")({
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
  // the server only answers the general manager; this spares others an error page
  if (!allows("company_position.view")) return <NoAccess what="المركز المالي" />;
  return <CompanyPositionPage />;
}
