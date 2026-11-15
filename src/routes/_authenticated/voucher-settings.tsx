import { createFileRoute } from "@tanstack/react-router";
import { useAuth } from "@/lib/auth";
import { PageHeader } from "@/components/app/ui";
import { NoAccess } from "@/features/master-data/components";
import { VoucherSettings } from "@/features/vouchers/VoucherSettings";

// «إعدادات الفاوتشر»: default language, emergency number and default terms per voucher kind.
export const Route = createFileRoute("/_authenticated/voucher-settings")({
  head: () => ({ meta: [{ title: "إعدادات الفاوتشر — Valley X" }] }),
  component: VoucherSettingsRoute,
});

function VoucherSettingsRoute() {
  const { allows } = useAuth();
  if (!(allows("settings.edit") || allows("settings.view")))
    return <NoAccess what="إعدادات الفاوتشر" />;
  return (
    <>
      <PageHeader
        title="إعدادات الفاوتشر"
        description="الشروط والأحكام اللي بتنزل على كل فاوتشر حسب نوعه ولغته، ورقم الطوارئ، واللغة الافتراضية."
      />
      <VoucherSettings canEdit={allows("settings.edit")} />
    </>
  );
}
