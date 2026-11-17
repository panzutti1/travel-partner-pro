import { createFileRoute } from "@tanstack/react-router";
import { useAuth } from "@/lib/auth";
import { NoAccess } from "@/features/master-data/components";
import { GmDeskPage } from "@/features/gm/GmDesk";
import { GM_DESK_PERMISSIONS, isDeskTab, type DeskTab } from "@/features/gm/api";

type DeskSearch = { tab?: Exclude<DeskTab, ""> };

export const Route = createFileRoute("/_authenticated/gm-desk")({
  validateSearch: (s: Record<string, unknown>): DeskSearch =>
    isDeskTab(s["tab"]) && s["tab"] !== "" ? { tab: s["tab"] as Exclude<DeskTab, ""> } : {},
  head: () => ({
    meta: [
      { title: "مكتب المدير العام — Valley X" },
      { name: "description", content: "كل اللي مستني موافقة المدير العام في مكان واحد." },
    ],
  }),
  component: GmDesk,
});

function GmDesk() {
  const { allows } = useAuth();
  const { tab } = Route.useSearch();
  if (!GM_DESK_PERMISSIONS.some((p) => allows(p))) return <NoAccess what="مكتب المدير العام" />;
  return <GmDeskPage key={tab ?? "all"} tab={tab ?? ""} />;
}
