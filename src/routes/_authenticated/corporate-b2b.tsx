import { createFileRoute } from "@tanstack/react-router";
import { useAuth } from "@/lib/auth";
import { NoAccess } from "@/features/master-data/components";
import { CorporateDashboard } from "@/features/corporate/CorporateDashboard";

// «Corporate (B2B)» (owner 2026-12-20): contract rate sheets for travel companies, shown on the public site /corporate.
export const Route = createFileRoute("/_authenticated/corporate-b2b")({
  head: () => ({ meta: [{ title: "Corporate (B2B) — Valley X" }] }),
  component: function CorporateRoute() {
    const { allows } = useAuth();
    if (!allows("corporate.manage")) return <NoAccess what="أسعار Corporate" />;
    return <CorporateDashboard />;
  },
});
