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
    // the first screen's type (owner's «Apogee» prompt): Suisse Intl, IBM Plex Sans Arabic for Arabic
    links: [
      { rel: "stylesheet", href: "https://db.onlinewebfonts.com/c/13ab13418f633c1b0516fed6e30bedbc?family=Suisse+Int%27l" },
      { rel: "stylesheet", href: "https://fonts.googleapis.com/css2?family=IBM+Plex+Sans+Arabic:wght@400;500&family=Chakra+Petch:wght@700&family=Inter:wght@400;700&family=Cairo:wght@400;600;700&display=swap" },
    ],
  }),
  component: PortalRoute,
});

function PortalRoute() {
  const { token } = Route.useParams();
  return <PortalPage token={token} />;
}
