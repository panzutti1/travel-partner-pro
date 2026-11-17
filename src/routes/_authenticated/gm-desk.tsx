import { createFileRoute } from "@tanstack/react-router";
import { useAuth } from "@/lib/auth";
import { NoAccess } from "@/features/master-data/components";
import { GmDeskPage } from "@/features/gm/GmDesk";
import { GM_DESK_PERMISSIONS } from "@/features/gm/api";

export const Route = createFileRoute("/_authenticated/gm-desk")({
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
  if (!GM_DESK_PERMISSIONS.some((p) => allows(p))) return <NoAccess what="مكتب المدير العام" />;
  return <GmDeskPage />;
}
