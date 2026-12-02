import { createFileRoute } from "@tanstack/react-router";
import { useAuth } from "@/lib/auth";
import { NoAccess } from "@/features/master-data/components";
import { CustodiesPage } from "@/features/custody/CustodiesPage";

// «العهد» (owner 2026-12-02): finance and the general manager.
export const Route = createFileRoute("/_authenticated/custodies")({
  head: () => ({ meta: [{ title: "العهد — Valley X" }] }),
  component: CustodiesRoute,
});

function CustodiesRoute() {
  const { allows } = useAuth();
  if (!(allows("transfer_requests.execute") || allows("transfer_requests.approve") || allows("finance.view")))
    return <NoAccess what="العهد" />;
  return <CustodiesPage />;
}
