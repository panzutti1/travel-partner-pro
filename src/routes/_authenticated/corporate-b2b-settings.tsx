import { createFileRoute } from "@tanstack/react-router";
import { useAuth } from "@/lib/auth";
import { NoAccess } from "@/features/master-data/components";
import { CorporateSettingsPage } from "@/features/corporate/SettingsPage";

export const Route = createFileRoute("/_authenticated/corporate-b2b-settings")({
  head: () => ({ meta: [{ title: "إعدادات Corporate (B2B)" }] }),
  component: function CorporateSettingsRoute() {
    const { allows } = useAuth();
    if (!allows("corporate.manage")) return <NoAccess what="أسعار Corporate" />;
    return <CorporateSettingsPage />;
  },
});
