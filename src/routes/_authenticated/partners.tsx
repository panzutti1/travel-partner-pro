import { createFileRoute } from "@tanstack/react-router";
import { useAuth } from "@/lib/auth";
import { NoAccess } from "@/features/master-data/components";
import { PartnersPage } from "@/features/partners/PartnersPage";
import { PartnersPositionView } from "@/features/partners/PartnersPositionView";
import type { DetailView } from "@/features/company-position/model";

// «كل العملاء والموردين»: since 2026-12-15 (owner) the general manager gets the customers / suppliers section of
// «المركز المالي» here (?view=suppliers | both; customers by default); everyone else keeps the older sheet with cards.
type Search = { view?: DetailView };

export const Route = createFileRoute("/_authenticated/partners")({
  validateSearch: (s: Record<string, unknown>): Search =>
    s["view"] === "suppliers" || s["view"] === "both" ? { view: s["view"] as DetailView } : {},
  head: () => ({
    meta: [
      { title: "كل العملاء والموردين — Valley X" },
      { name: "description", content: "العملاء والموردين بنفس أرقام المركز المالي." },
    ],
  }),
  component: PartnersRoute,
});

const PERMS = ["customers.view", "suppliers.view", "hotel_bookings.manage", "receipts.create", "finance.view", "hotels.manage"];

function PartnersRoute() {
  const { allows } = useAuth();
  const { view } = Route.useSearch();
  if (allows("company_position.view")) return <PartnersPositionView view={view ?? "customers"} />;
  if (!PERMS.some((p) => allows(p))) return <NoAccess what="كل العملاء والموردين" />;
  return <PartnersPage />;
}
