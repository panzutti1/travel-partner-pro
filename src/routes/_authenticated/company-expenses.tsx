import { createFileRoute } from "@tanstack/react-router";
import { readLedgerSearch } from "@/features/ledger/model";
import { EXPENSE_TABS, ExpensesPage, type ExpenseTab } from "@/features/expenses/ExpensesPage";

// «المصروفات»: what the company spends, on which account and cost centre; monthly fixed expenses; spending by
// account × cost centre (look: owner 2026-12-05, `features/expenses/ExpensesPage.tsx`).
export const Route = createFileRoute("/_authenticated/company-expenses")({
  validateSearch: (s: Record<string, unknown>) => ({
    ...readLedgerSearch(s),
    ...(typeof s["tab"] === "string" && s["tab"] in EXPENSE_TABS
      ? { tab: s["tab"] as ExpenseTab }
      : {}),
  }),
  head: () => ({
    meta: [
      { title: "المصروفات — Valley X" },
      { name: "description", content: "مصروفات الشركة على البنود ومراكز التكلفة." },
    ],
  }),
  component: ExpensesRoute,
});

function ExpensesRoute() {
  const s = Route.useSearch();
  const navigate = Route.useNavigate();
  return <ExpensesPage search={s} go={(p) => void navigate({ search: (o) => ({ ...o, ...p }) })} />;
}
