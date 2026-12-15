import { useCallback } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useAuth } from "@/lib/auth";
import { NoAccess } from "@/features/master-data/components";
import { CompanyPositionPage } from "@/features/company-position/CompanyPositionPage";
import type { DetailView, PositionTab } from "@/features/company-position/model";

// ?tab=details opens «التفاصيل» (customers by default, &view=suppliers for the suppliers); ?tab=cash opens the treasuries
// board in this page (&account=<id> = the picked account); ?tab=income = «قائمة الدخل»; ?tab=profit = «تحليل الربح»; no tab = the overview
type Search = { tab?: PositionTab; view?: DetailView; account?: string };

export const Route = createFileRoute("/_authenticated/company-position")({
  validateSearch: (s: Record<string, unknown>): Search =>
    s["tab"] === "income" || s["tab"] === "profit"
      ? { tab: s["tab"] as PositionTab }
      : s["tab"] === "cash"
        ? { tab: "cash", ...(typeof s["account"] === "string" ? { account: s["account"] } : {}) }
        : s["tab"] === "details"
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
  const { tab, view, account } = Route.useSearch();
  const navigate = Route.useNavigate();
  const onAccount = useCallback(
    (id: string) => void navigate({ search: { tab: "cash", account: id }, replace: true }),
    [navigate],
  );
  // the server only answers the general manager; this spares others an error page
  if (!allows("company_position.view")) return <NoAccess what="المركز المالي" />;
  return (
    <CompanyPositionPage
      tab={tab ?? "overview"}
      view={view ?? "customers"}
      account={account}
      onAccount={onAccount}
    />
  );
}
