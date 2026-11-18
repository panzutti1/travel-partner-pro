import { createFileRoute } from "@tanstack/react-router";
import { useAuth } from "@/lib/auth";
import { NoAccess } from "@/features/master-data/components";
import { WebsitePage } from "@/features/website/WebsitePage";
import { isWebSection, type WebSection } from "@/features/website/model";

// «الموقع» department: one page per kind on the B2B site (?tab=hotels|pilgrimage|daytrip|transport|other) —
// publishing (contracting / GM) and B2B prices (finance / GM) together.
type WebSearch = { tab?: WebSection };

export const Route = createFileRoute("/_authenticated/website")({
  validateSearch: (s: Record<string, unknown>): WebSearch =>
    isWebSection(s["tab"]) ? { tab: s["tab"] } : {},
  head: () => ({
    meta: [
      { title: "الموقع — Valley X" },
      { name: "description", content: "الفنادق والعروض اللي بتظهر للشركات على موقع B2B وأسعارها." },
    ],
  }),
  component: WebsiteRoute,
});

function WebsiteRoute() {
  const { allows } = useAuth();
  const { tab } = Route.useSearch();
  if (!(allows("website.manage") || allows("sell_prices.manage")))
    return <NoAccess what="الموقع" />;
  return <WebsitePage key={tab ?? "hotels"} section={tab ?? "hotels"} />;
}
