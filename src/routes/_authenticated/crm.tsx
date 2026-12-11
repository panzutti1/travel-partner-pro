import { createFileRoute } from "@tanstack/react-router";
import { useAuth } from "@/lib/auth";
import { NoAccess } from "@/features/master-data/components";
import { CRM_TABS, CrmPage, type CrmTab } from "@/features/crm/CrmPage";

type Search = { tab?: CrmTab; open?: string };

// «العملاء المحتملين» (owner 2026-11-21): leads from sheets, one-tap call results, follow-ups, reports.
export const Route = createFileRoute("/_authenticated/crm")({
  validateSearch: (s: Record<string, unknown>): Search => ({
    // «list» is the default and stays out of the address (old links keep working)
    ...(CRM_TABS.includes(s["tab"] as CrmTab) && s["tab"] !== "list"
      ? { tab: s["tab"] as CrmTab }
      : {}),
    ...(typeof s["open"] === "string" && /^[0-9a-f-]{36}$/i.test(s["open"])
      ? { open: s["open"] }
      : {}),
  }),
  head: () => ({
    meta: [
      { title: "العملاء المحتملين — Valley X" },
      {
        name: "description",
        content: "قوائم الشركات اللي بنكلمها، المكالمات والمتابعات، واللي يقفل يبقى عميل.",
      },
    ],
  }),
  component: CrmRoute,
});

function CrmRoute() {
  const { allows } = useAuth();
  const s = Route.useSearch();
  const navigate = Route.useNavigate();
  if (!(allows("crm.use") || allows("crm.manage"))) return <NoAccess what="العملاء المحتملين" />;
  return (
    <CrmPage
      tab={s.tab ?? "list"}
      open={s.open}
      onTab={(t) =>
        void navigate({
          search: { ...(t !== "list" ? { tab: t } : {}), ...(s.open ? { open: s.open } : {}) },
        })
      }
      onOpen={(id) =>
        void navigate({ search: { ...(s.tab ? { tab: s.tab } : {}), ...(id ? { open: id } : {}) } })
      }
    />
  );
}
