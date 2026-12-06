import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Plus, Search } from "lucide-react";
import { cn } from "@/lib/utils";
import { useAuth } from "@/lib/auth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ErrorBox, Loading, PageHeader } from "@/components/app/ui";
import { NoAccess, useDebounced } from "@/features/master-data/components";
import { requestsQuery, type RequestScope } from "@/features/transfer-requests/api";
import { SCOPES } from "@/features/transfer-requests/model";
import { NewRequestDialog, RequestsSheet } from "@/features/transfer-requests/components";

/** `pay` = a booking ref from «مستحقات الدفع»: opens a new supplier-deposit request for it. */
type SearchParams = { tab?: RequestScope; pay?: string; amount?: number };
const ALL_SCOPES: RequestScope[] = ["mine", "approval", "all"];

export const Route = createFileRoute("/_authenticated/transfer-requests")({
  validateSearch: (s: Record<string, unknown>): SearchParams => ({
    ...(typeof s["tab"] === "string" && (ALL_SCOPES as string[]).includes(s["tab"])
      ? { tab: s["tab"] as RequestScope }
      : {}),
    ...(typeof s["pay"] === "string" && /^[\w-]{1,40}$/.test(s["pay"]) ? { pay: s["pay"] } : {}),
    // the instalment due now (from «مستحقات الدفع»)
    ...(Number(s["amount"]) > 0 ? { amount: Math.round(Number(s["amount"]) * 100) / 100 } : {}),
  }),
  head: () => ({
    meta: [
      { title: "طلبات التحويل — Valley X" },
      {
        name: "description",
        content: "طلبات تحويل وصرف: موافقة المدير العام ثم تنفيذ الحسابات.",
      },
    ],
  }),
  component: TransferRequestsPage,
});

function TransferRequestsPage() {
  const { allows } = useAuth();
  const params = Route.useSearch();
  const navigate = Route.useNavigate();
  const canApprove = allows("transfer_requests.approve");
  const canExecute = allows("transfer_requests.execute");
  const canSee = allows("workspace.view") || canApprove || canExecute;
  const scopes: RequestScope[] = [
    "mine",
    ...(canApprove ? (["approval"] as const) : []),
    ...(canApprove || canExecute ? (["all"] as const) : []),
  ];
  const scope: RequestScope =
    params.tab && scopes.includes(params.tab) ? params.tab : canApprove ? "approval" : "mine";
  const [search, setSearch] = useState("");
  const q = useDebounced(search, 300).trim();
  const list = useQuery({ ...requestsQuery(scope, q), enabled: canSee });
  const approvals = useQuery({ ...requestsQuery("approval", ""), enabled: canApprove });
  const [creating, setCreating] = useState(false);
  if (!canSee) return <NoAccess what="طلبات التحويل" />;
  // once the money is sent the request leaves this page (it lives on in «التحويلات»)
  const rows = (list.data ?? []).filter((t) => t.status !== "executed");
  const counts: Partial<Record<RequestScope, number>> = {
    approval: approvals.data?.length ?? 0,
  };

  return (
    <>
      <PageHeader
        title="طلبات التحويل"
        description="أي موظف يطلب تحويل أو صرف. المدير العام بيوافق من هنا، وبعد الموافقة الطلب بيروح لـ«التحويلات» عشان يتحوّل، ولما يتحوّل بيختفي من هنا."
        actions={
          <Button onClick={() => setCreating(true)}>
            <Plus className="size-4" /> طلب تحويل جديد
          </Button>
        }
      />
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <nav
          className="flex gap-1 overflow-x-auto rounded-xl border bg-card p-1"
          aria-label="أقسام طلبات التحويل"
        >
          {scopes.map((s) => {
            const active = s === scope;
            const count = counts[s] ?? 0;
            return (
              <button
                key={s}
                type="button"
                onClick={() => void navigate({ search: { tab: s } })}
                className={cn(
                  "inline-flex shrink-0 items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium transition-colors",
                  active
                    ? "bg-primary-solid text-primary-foreground shadow-sm"
                    : "text-muted-foreground hover:bg-muted hover:text-foreground",
                )}
              >
                {SCOPES[s]}
                {count > 0 && (
                  <span
                    className={cn(
                      "min-w-5 rounded-full px-1.5 text-xs tabular-nums",
                      active ? "bg-primary-foreground/20" : "bg-bad/15 text-bad",
                    )}
                  >
                    {count}
                  </span>
                )}
              </button>
            );
          })}
        </nav>
        <label className="relative min-w-56 flex-1">
          <span className="sr-only">بحث</span>
          <Search className="pointer-events-none absolute end-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            aria-label="بحث في الطلبات"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="رقم الطلب، المستفيد، العميل، الحجز أو مقدم الطلب"
            className="h-10 pe-9"
          />
        </label>
      </div>

      {list.error ? (
        <ErrorBox error={list.error} />
      ) : !list.data ? (
        <Loading label="جارٍ تحميل الطلبات" />
      ) : rows.length === 0 ? (
        <p className="rounded-xl border border-dashed py-14 text-center text-muted-foreground">
          {scope === "approval" ? "لا توجد طلبات تنتظر موافقتك." : "لا توجد طلبات مفتوحة."}
        </p>
      ) : (
        <RequestsSheet rows={rows} canApprove={canApprove} canExecute={false} />
      )}

      {(creating || params.pay) && (
        <NewRequestDialog
          payFor={params.pay}
          payAmount={params.amount}
          onClose={() => {
            setCreating(false);
            if (params.pay) void navigate({ search: params.tab ? { tab: params.tab } : {} });
          }}
        />
      )}
    </>
  );
}
