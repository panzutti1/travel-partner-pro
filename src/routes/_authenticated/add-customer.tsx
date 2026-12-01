import { createFileRoute } from "@tanstack/react-router";
import { useAuth } from "@/lib/auth";
import { NoAccess } from "@/features/master-data/components";
import { CustomersPage } from "@/features/customers/CustomersPage";

// «إضافة عميل» (owner 2026-12-01): a side-menu entry under «العملاء», like «إضافة مورد». It opens the customers
// sheet with the «عميل جديد» form already open (the same form and the same permission as that button).
export const Route = createFileRoute("/_authenticated/add-customer")({
  head: () => ({
    meta: [
      { title: "إضافة عميل — Valley X" },
      { name: "description", content: "تسجيل عميل جديد: شركة أو هيئة أو فرد." },
    ],
  }),
  component: AddCustomerRoute,
});

function AddCustomerRoute() {
  const { allows } = useAuth();
  if (!(allows("customers.create") || allows("hotel_bookings.manage"))) return <NoAccess what="إضافة عميل" />;
  return <CustomersPage startCreating />;
}
