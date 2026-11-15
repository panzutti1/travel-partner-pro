import { createFileRoute } from "@tanstack/react-router";
import { useAuth } from "@/lib/auth";
import { PageHeader } from "@/components/app/ui";
import { NoAccess } from "@/features/master-data/components";
import { VouchersPage } from "@/features/vouchers/VouchersPage";

// «الفاوتشرات»: every issued voucher, searchable; a row opens it with its history and delivery.
export const Route = createFileRoute("/_authenticated/travel-vouchers")({
  head: () => ({ meta: [{ title: "الفاوتشرات — Valley X" }] }),
  component: VouchersRoute,
});

function VouchersRoute() {
  const { allows } = useAuth();
  if (!(allows("hotel_bookings.manage") || allows("receipts.create") || allows("finance.view")))
    return <NoAccess what="الفاوتشرات" />;
  return (
    <>
      <PageHeader
        title="الفاوتشرات"
        description="كل فاوتشر اتصدر برقمه ونسخه: مؤكد، تحت التأكيد، معدّل أو ملغي. دوّر برقم الفاوتشر أو اسم الضيف أو الفندق، وافتحه تبعته أو تطلّع نسخة جديدة."
      />
      <VouchersPage />
    </>
  );
}
