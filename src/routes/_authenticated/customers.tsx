import { createFileRoute } from "@tanstack/react-router";
import { useAuth } from "@/lib/auth";
import { NoAccess } from "@/features/master-data/components";
import { CustomersPage } from "@/features/customers/CustomersPage";

// «العملاء» (owner 2026-11-18): every customer in one sheet; a row opens /customer?id=.
export const Route = createFileRoute("/_authenticated/customers")({
  head: () => ({
    meta: [
      { title: "العملاء — Valley X" },
      {
        name: "description",
        content: "كل العملاء في شيت واحد: حجوزاتهم، اللي عليهم، رصيدهم عندنا والدفعات المتأخرة.",
      },
    ],
  }),
  component: CustomersRoute,
});

function CustomersRoute() {
  const { allows } = useAuth();
  if (!(
    allows("customers.view") ||
    allows("hotel_bookings.manage") ||
    allows("receipts.create") ||
    allows("finance.view")
  ))
    return <NoAccess what="العملاء" />;
  return <CustomersPage />;
}
