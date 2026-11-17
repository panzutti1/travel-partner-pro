import { createFileRoute } from "@tanstack/react-router";
import { useAuth } from "@/lib/auth";
import { NoAccess } from "@/features/master-data/components";
import { WebRequestsPage } from "@/features/website/WebRequestsPage";

// «طلبات الموقع»: booking requests from the B2B site, followed by the booking team.
export const Route = createFileRoute("/_authenticated/web-requests")({
  head: () => ({
    meta: [
      { title: "طلبات الموقع — Valley X" },
      { name: "description", content: "طلبات الحجز اللي جاية من موقع الشركات، لحد ما تتحول لحجز." },
    ],
  }),
  component: WebRequestsRoute,
});

function WebRequestsRoute() {
  const { allows } = useAuth();
  if (!allows("web_requests.manage")) return <NoAccess what="طلبات الموقع" />;
  return <WebRequestsPage />;
}
