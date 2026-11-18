import { createFileRoute } from "@tanstack/react-router";
import { useAuth } from "@/lib/auth";
import { NoAccess } from "@/features/master-data/components";
import {
  CUSTOMER_TABS,
  CustomerProfilePage,
  type CustomerTab,
} from "@/features/customers/CustomerProfile";

// The customer's own page (owner 2026-11-18): /customer?id=<party>&tab=overview|bookings|money|statement|activity|data
type Search = { id?: string; tab?: CustomerTab };

export const Route = createFileRoute("/_authenticated/customer")({
  validateSearch: (s: Record<string, unknown>): Search => ({
    ...(typeof s["id"] === "string" && s["id"] ? { id: s["id"] } : {}),
    ...(CUSTOMER_TABS.includes(s["tab"] as CustomerTab) ? { tab: s["tab"] as CustomerTab } : {}),
  }),
  head: () => ({
    meta: [
      { title: "صفحة العميل — Valley X" },
      {
        name: "description",
        content: "كل حاجة عن العميل: بياناته، حجوزاته، فلوسه، كشف حسابه وكل حركاته معانا.",
      },
    ],
  }),
  component: CustomerRoute,
});

function CustomerRoute() {
  const { allows } = useAuth();
  const { id, tab } = Route.useSearch();
  const navigate = Route.useNavigate();
  if (!(
    allows("customers.view") ||
    allows("hotel_bookings.manage") ||
    allows("receipts.create") ||
    allows("finance.view")
  ))
    return <NoAccess what="العملاء" />;
  if (!id) return <NoAccess what="العميل" />;
  return (
    <CustomerProfilePage
      key={id}
      id={id}
      tab={tab ?? "overview"}
      onTab={(t) =>
        void navigate({ search: { id, ...(t === "overview" ? {} : { tab: t }) }, replace: true })
      }
    />
  );
}
