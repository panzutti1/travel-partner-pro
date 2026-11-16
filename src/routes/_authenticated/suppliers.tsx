import { createFileRoute } from "@tanstack/react-router";
import { useAuth } from "@/lib/auth";
import { PageHeader } from "@/components/app/ui";
import { NoAccess } from "@/features/master-data/components";
import { SuppliersPage } from "@/features/suppliers/SuppliersPage";
import { SupplierProfilePage } from "@/features/suppliers/SupplierProfile";

// «الموردين»: every supplier (contracted / outside, hotels, intermediaries, service companies,
// suppliers who are customers too); ?id= opens one supplier's full profile.
type Search = { id?: string };

export const Route = createFileRoute("/_authenticated/suppliers")({
  validateSearch: (s: Record<string, unknown>): Search =>
    typeof s["id"] === "string" && s["id"] ? { id: s["id"] } : {},
  head: () => ({
    meta: [
      { title: "الموردين — Valley X" },
      {
        name: "description",
        content:
          "كل الموردين في مكان واحد، وصفحة كاملة لكل مورد: بياناته، اللي بيقدمه، حجوزاته وفلوسه.",
      },
    ],
  }),
  component: SuppliersRoute,
});

function SuppliersRoute() {
  const { allows } = useAuth();
  const { id } = Route.useSearch();
  if (!(
    allows("suppliers.view") ||
    allows("hotel_bookings.manage") ||
    allows("finance.view") ||
    allows("hotels.manage")
  ))
    return <NoAccess what="الموردين" />;
  if (id) return <SupplierProfilePage id={id} />;
  return (
    <>
      <PageHeader
        title="الموردين"
        description="كل اللي بنتعامل معاهم: فنادق متعاقدة وخارجية، وسطاء، شركات نقل وطيران وتأشيرات وعمرة ورحلات، واللي مورد وعميل في نفس الوقت. دوس على أي مورد تفتح صفحته كاملة."
      />
      <SuppliersPage />
    </>
  );
}
