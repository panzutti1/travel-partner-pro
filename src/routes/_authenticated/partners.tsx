import { createFileRoute } from "@tanstack/react-router";
import { useAuth } from "@/lib/auth";
import { NoAccess } from "@/features/master-data/components";
import { PartnersPage } from "@/features/partners/PartnersPage";

// «كل العملاء والموردين» (owner 2026-12-02): both directories in one sheet with cards on top.
export const Route = createFileRoute("/_authenticated/partners")({
  head: () => ({
    meta: [
      { title: "كل العملاء والموردين — Valley X" },
      { name: "description", content: "العملاء والموردين في شيت واحد مع الإجماليات والفلاتر." },
    ],
  }),
  component: PartnersRoute,
});

const PERMS = ["customers.view", "suppliers.view", "hotel_bookings.manage", "receipts.create", "finance.view", "hotels.manage"];

function PartnersRoute() {
  const { allows } = useAuth();
  if (!PERMS.some((p) => allows(p))) return <NoAccess what="كل العملاء والموردين" />;
  return <PartnersPage />;
}
