import { createFileRoute } from "@tanstack/react-router";
import { NoAccess } from "@/features/master-data/components";
import { PartyAllPage } from "@/features/party-net/PartyAll";
import { useCanSeeNet } from "@/features/party-net/PartyNetBar";

// «الكل» — a party that is customer AND supplier on one page (owner 2026-11-22): /party?id=<party>
type Search = { id?: string };

export const Route = createFileRoute("/_authenticated/party")({
  validateSearch: (s: Record<string, unknown>): Search =>
    typeof s["id"] === "string" && s["id"] ? { id: s["id"] } : {},
  head: () => ({
    meta: [
      { title: "عميل ومورد — Valley X" },
      {
        name: "description",
        content: "كل الشغل مع الجهة كعميل وكمورد: البيع والشراء والمكسب والصافي والحجوزات.",
      },
    ],
  }),
  component: PartyRoute,
});

function PartyRoute() {
  const can = useCanSeeNet();
  const { id } = Route.useSearch();
  if (!can) return <NoAccess what="الحساب الموحّد" />;
  if (!id) return <NoAccess what="الجهة" />;
  return <PartyAllPage key={id} id={id} />;
}
