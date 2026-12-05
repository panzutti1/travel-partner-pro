import { useCallback } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { CashBoard } from "@/features/cash-balances/CashBoard";

type Search = { account?: string };

// «أرصدة الخزائن والحسابات»: every treasury / bank / wallet with its balance, the picked one's ledger and details —
// the page lives in `features/cash-balances/CashBoard.tsx` (owner's reference look, 2026-12-05).
export const Route = createFileRoute("/_authenticated/cash-balances")({
  validateSearch: (s: Record<string, unknown>): Search =>
    typeof s["account"] === "string" ? { account: s["account"] } : {},
  head: () => ({
    meta: [
      { title: "أرصدة الخزائن — Valley X" },
      {
        name: "description",
        content: "رصيد كل خزينة وحساب بنكي ومحفظة وحركتها برصيد جاري، ومطابقة الحسابات.",
      },
      { property: "og:title", content: "أرصدة الخزائن — Valley X" },
      {
        property: "og:description",
        content: "رصيد كل خزينة وحساب بنكي ومحفظة وحركتها برصيد جاري، ومطابقة الحسابات.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: CashBalances,
});

function CashBalances() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const onSelect = useCallback(
    (id: string) => void navigate({ search: { account: id }, replace: true }),
    [navigate],
  );
  return <CashBoard selectedId={search.account} onSelect={onSelect} />;
}
