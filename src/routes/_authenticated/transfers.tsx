import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Search } from "lucide-react";
import { cn } from "@/lib/utils";
import { useAuth } from "@/lib/auth";
import { Input } from "@/components/ui/input";
import { ErrorBox, Loading, PageHeader } from "@/components/app/ui";
import { NoAccess, useDebounced } from "@/features/master-data/components";
import { requestsQuery, supplierBalancesQuery } from "@/features/transfer-requests/api";
import { SupplierBalances } from "@/features/transfer-requests/SupplierBalances";
import { RequestsSheet } from "@/features/transfer-requests/components";

// «التحويلات»: the transfer officer's desk — approved requests to send, money suppliers owe back,
// and what was already sent.
type Tab = "todo" | "refunds" | "done";
const TABS: Record<Tab, string> = {
  todo: "للتحويل",
  refunds: "مستحق على الموردين",
  done: "اتحولت",
};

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
  component: TransfersPage,
});

function TransfersPage() {
  const { allows } = useAuth();
  const params = Route.useSearch();
  const navigate = Route.useNavigate();
  const canExecute = allows("transfer_requests.execute");
  const canSee = canExecute || allows("transfer_requests.approve");
  const tab: Tab = params.tab ?? "todo";
  const [search, setSearch] = useState("");
  const q = useDebounced(search, 300).trim();
  const todo = useQuery({ ...requestsQuery("urgent", tab === "todo" ? q : ""), enabled: canSee });
  const refunds = useQuery({
    ...requestsQuery("refunds", tab === "refunds" ? q : ""),
    enabled: canSee,
  });
  const all = useQuery({ ...requestsQuery("all", q), enabled: canSee && tab === "done" });
  const balances = useQuery({ ...supplierBalancesQuery, enabled: canSee });
  if (!canSee) return <NoAccess what="التحويلات" />;
  const list = tab === "todo" ? todo : tab === "refunds" ? refunds : all;
  const rows =
    tab === "done" ? (list.data ?? []).filter((t) => t.status === "executed") : (list.data ?? []);
  const counts: Record<Tab, number> = {
    todo: todo.data?.length ?? 0,
    refunds: (refunds.data?.length ?? 0) + (balances.data?.length ?? 0),
    done: 0,
  };

  return (
    <>
      <PageHeader
        title="التحويلات"
        description="الطلبات اللي المدير العام وافق عليها: حوّل الفلوس وسجّل رقم التحويل والإيصال، والطلب ينزل في «اتحولت»."
      />
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <nav
          className="flex gap-1 overflow-x-auto rounded-xl border bg-card p-1"
          aria-label="أقسام التحويلات"
        >
          {(Object.keys(TABS) as Tab[]).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => void navigate({ search: { tab: t } })}
              className={cn(
                "inline-flex shrink-0 items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium transition-colors",
                t === tab
                  ? "bg-primary text-primary-foreground shadow-sm"
                  : "text-muted-foreground hover:bg-muted hover:text-foreground",
              )}
            >
              {TABS[t]}
              {counts[t] > 0 && (
                <span
                  className={cn(
                    "min-w-5 rounded-full px-1.5 text-xs tabular-nums",
                    t === tab ? "bg-primary-foreground/20" : "bg-bad/15 text-bad",
                  )}
                >
                  {counts[t]}
                </span>
              )}
            </button>
          ))}
        </nav>
        <label className="relative min-w-56 flex-1">
          <span className="sr-only">بحث</span>
          <Search className="pointer-events-none absolute end-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            aria-label="بحث في التحويلات"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="رقم الطلب، المستفيد، العميل أو الحجز"
            className="h-10 pe-9"
          />
        </label>
      </div>
      {tab === "refunds" && <SupplierBalances refunds={refunds.data ?? []} />}
      {list.error ? (
        <ErrorBox error={list.error} />
      ) : !list.data ? (
        <Loading label="جارٍ تحميل التحويلات" />
      ) : rows.length === 0 ? (
        <p className="rounded-xl border border-dashed py-14 text-center text-muted-foreground">
          {tab === "todo"
            ? "مفيش تحويلات مستنية — كل اللي وافق عليه المدير اتحوّل."
            : tab === "refunds"
              ? (balances.data?.length ?? 0) > 0
                ? "مفيش جديات حجوزات ملغية مستنية ترجع."
                : "مفيش فلوس مستحقة على الموردين."
              : "لسه مفيش تحويلات."}
        </p>
      ) : (
        <RequestsSheet rows={rows} canApprove={false} canExecute={canExecute} />
      )}
    </>
  );
}
