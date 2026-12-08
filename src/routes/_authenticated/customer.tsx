import { useEffect } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { ErrorBox, Loading } from "@/components/app/ui";
import { useAuth } from "@/lib/auth";
import { NoAccess } from "@/features/master-data/components";
import {
  CUSTOMER_TABS,
  CustomerProfilePage,
  type CustomerTab,
} from "@/features/customers/CustomerProfile";

// The customer's own page (owner 2026-11-18): /customer?id=<party>&tab=overview|bookings|money|statement|activity|data
// Owner 2026-11-28: «أي صفحة فيها اسم العميل أو المورد لو دست عليه يفتح صفحته». Lists that don't carry the
// customer's id still link the name:
//   /customer?res=<reservation> → that booking's customer
//   /customer?party=<party>     → the party's own page: a customer here, a supplier-only party on «الموردين»
type Search = { id?: string; tab?: CustomerTab; res?: string; party?: string; portal?: number };

export const Route = createFileRoute("/_authenticated/customer")({
  validateSearch: (s: Record<string, unknown>): Search => ({
    ...(typeof s["id"] === "string" && s["id"] ? { id: s["id"] } : {}),
    ...(CUSTOMER_TABS.includes(s["tab"] as CustomerTab) ? { tab: s["tab"] as CustomerTab } : {}),
    ...(typeof s["res"] === "string" && s["res"] ? { res: s["res"] } : {}),
    ...(typeof s["party"] === "string" && s["party"] ? { party: s["party"] } : {}),
    ...(s["portal"] === 1 || s["portal"] === "1" ? { portal: 1 } : {}),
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
  const { id, tab, res, party, portal } = Route.useSearch();
  const navigate = Route.useNavigate();
  if (!id && (res || party)) return <Resolve res={res} party={party} />;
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
      tab={tab}
      portal={portal === 1}
      onTab={(t) => void navigate({ search: { id, tab: t }, replace: true })}
    />
  );
}

/** /customer?res= or ?party= → the right page, replacing the address so «رجوع» skips this step. */
function Resolve({ res, party }: { res?: string | undefined; party?: string | undefined }) {
  const navigate = Route.useNavigate();
  const go = useNavigate();
  const q = useQuery({
    queryKey: ["customer-resolve", res ?? "", party ?? ""],
    // one server call that answers by the pages' own rights (finance can open a customer page without
    // reading the reservations / parties tables directly)
    queryFn: async (): Promise<{ id: string; customer: boolean } | null> => {
      const r = await supabase.rpc(
        "party_page_of" as never,
        { _reservation: res ?? null, _party: party ?? null } as never,
      );
      if (r.error) throw new Error("تعذر فتح الصفحة.");
      const d = r.data as { id?: string; side?: string } | null;
      return d?.id ? { id: d.id, customer: d.side !== "supplier" } : null;
    },
  });
  const hit = q.data;
  useEffect(() => {
    if (!hit) return;
    if (hit.customer) void navigate({ search: { id: hit.id }, replace: true });
    else void go({ to: "/suppliers", search: { id: hit.id }, replace: true });
  }, [hit, navigate, go]);
  if (q.isError) return <ErrorBox error={q.error} />;
  if (q.isSuccess && !hit) return <NoAccess what="الصفحة" />;
  return <Loading />;
}
