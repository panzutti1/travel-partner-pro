import { createFileRoute } from "@tanstack/react-router";
import { useAuth } from "@/lib/auth";
import { NoAccess } from "@/features/master-data/components";
import { AddHotelPage } from "@/features/corporate/AddHotelPage";

export const Route = createFileRoute("/_authenticated/corporate-b2b-add")({
  head: () => ({ meta: [{ title: "إضافة فندق — Corporate (B2B)" }] }),
  component: function CorporateAddRoute() {
    const { allows } = useAuth();
    if (!allows("corporate.manage")) return <NoAccess what="أسعار Corporate" />;
    return <AddHotelPage />;
  },
});
