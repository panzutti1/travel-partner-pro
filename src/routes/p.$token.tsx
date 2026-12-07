import { createFileRoute } from "@tanstack/react-router";
import { PortalPage } from "@/features/supplier-portal/PortalPage";

// The supplier portal (no login): his statement of account exactly as the PDF, from the fixed snapshot the link
// keeps; comments and PDF download. Owner 2026-12-08. Not /s (booking requests) nor /v (voucher check).
export const Route = createFileRoute("/p/$token")({
  ssr: false,
  head: () => ({
    meta: [
      { title: "كشف حساب مورد — Supplier Portal" },
      { name: "robots", content: "noindex, nofollow" },
      { name: "referrer", content: "no-referrer" },
    ],
  }),
  component: PortalRoute,
});

function PortalRoute() {
  const { token } = Route.useParams();
  return <PortalPage token={token} />;
}
