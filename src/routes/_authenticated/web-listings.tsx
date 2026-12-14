import { createFileRoute } from "@tanstack/react-router";
import { useAuth } from "@/lib/auth";
import { NoAccess } from "@/features/master-data/components";
import { ListingReviewPage } from "@/features/website/ListingReviewPage";

// «طلبات النشر»: the general manager approves what the website admin wrote (cost + sell price).
export const Route = createFileRoute("/_authenticated/web-listings")({
  head: () => ({
    meta: [
      { title: "طلبات النشر — Valley X" },
      { name: "description", content: "ليستنجات الموقع اللي مستنية موافقة المدير العام." },
    ],
  }),
  component: WebListingsRoute,
});

function WebListingsRoute() {
  const { allows } = useAuth();
  if (!allows("website.manage") || !allows("sell_prices.manage"))
    return <NoAccess what="طلبات النشر" />;
  return <ListingReviewPage />;
}
