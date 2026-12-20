import { createFileRoute } from "@tanstack/react-router";
import { useAuth } from "@/lib/auth";
import { NoAccess } from "@/features/master-data/components";
import { EDITOR_TABS, HotelEditor, type EditorTab } from "@/features/corporate/HotelEditor";

// /corporate-b2b-hotel?id=<hotel>&tab=info|images|rates|policies|publish
type Search = { id: string; tab?: EditorTab };

export const Route = createFileRoute("/_authenticated/corporate-b2b-hotel")({
  validateSearch: (s: Record<string, unknown>): Search => ({
    id: typeof s["id"] === "string" ? s["id"] : "",
    ...(EDITOR_TABS.some(([k]) => k === s["tab"]) ? { tab: s["tab"] as EditorTab } : {}),
  }),
  head: () => ({ meta: [{ title: "أسعار الفندق — Corporate (B2B)" }] }),
  component: function CorporateHotelRoute() {
    const { allows } = useAuth();
    const { id, tab } = Route.useSearch();
    if (!allows("corporate.manage")) return <NoAccess what="أسعار Corporate" />;
    if (!id) return <p className="p-6 text-muted-foreground">اختار فندق.</p>;
    return <HotelEditor key={id} id={id} tab={tab ?? "rates"} />;
  },
});
