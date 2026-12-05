import { createFileRoute } from "@tanstack/react-router";
import { TransfersPage } from "@/features/transfers/TransfersPage";
import { TABS, type Tab } from "@/features/transfers/model";

// «التحويلات»: the transfer officer's desk — approved requests to send, money suppliers owe back, and what was already
// sent (look: owner 2026-12-05, `features/transfers/TransfersPage.tsx`).
export const Route = createFileRoute("/_authenticated/transfers")({
  validateSearch: (s: Record<string, unknown>): { tab?: Tab } =>
    typeof s["tab"] === "string" && s["tab"] in TABS ? { tab: s["tab"] as Tab } : {},
  head: () => ({
    meta: [
      { title: "التحويلات — Valley X" },
      {
        name: "description",
        content: "التحويلات اللي المدير وافق عليها: حوّلها وسجّل رقم التحويل.",
      },
    ],
  }),
  component: TransfersRoute,
});

function TransfersRoute() {
  const params = Route.useSearch();
  const navigate = Route.useNavigate();
  return (
    <TransfersPage
      tab={params.tab ?? "todo"}
      onTab={(t) => void navigate({ search: { tab: t } })}
    />
  );
}
