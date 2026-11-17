import { createFileRoute } from "@tanstack/react-router";
import { useAuth } from "@/lib/auth";
import { NoAccess } from "@/features/master-data/components";
import { WebsitePage } from "@/features/website/WebsitePage";

// «إدارة الموقع»: publishing on the B2B site (contracting / GM) and B2B prices (finance / GM).
export const Route = createFileRoute("/_authenticated/website")({
  head: () => ({
    meta: [
      { title: "إدارة الموقع — Valley X" },
      { name: "description", content: "الفنادق والعروض اللي بتظهر للشركات على موقع B2B وأسعارها." },
    ],
  }),
  component: WebsiteRoute,
});

function WebsiteRoute() {
  const { allows } = useAuth();
  if (!(allows("website.manage") || allows("sell_prices.manage")))
    return <NoAccess what="إدارة الموقع" />;
  return <WebsitePage />;
}
