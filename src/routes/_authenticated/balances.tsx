import { useState } from "react";
import { SupplierLink } from "@/features/suppliers/SupplierLink";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Search } from "lucide-react";
import { useAuth } from "@/lib/auth";
import { cn } from "@/lib/utils";
import { Input } from "@/components/ui/input";
import { CheckField, NoAccess, useDebounced } from "@/features/master-data/components";
import { DataTable, ErrorBox, Loading, PageHeader } from "@/components/app/ui";
import { formatMoney } from "@/features/operations/model";
import { balancesQuery, type PartyKind } from "@/features/finance/api";
import { StatementView } from "@/features/statements/StatementView";

type Search = { side?: PartyKind; party?: string; currency?: string };

export const Route = createFileRoute("/_authenticated/balances")({
  validateSearch: (s: Record<string, unknown>): Search => ({
    ...(s["side"] === "customer" || s["side"] === "supplier" ? { side: s["side"] } : {}),
    ...(typeof s["party"] === "string" ? { party: s["party"] } : {}),
    ...(typeof s["currency"] === "string" ? { currency: s["currency"] } : {}),
  }),
  head: () => ({
    meta: [
      { title: "أرصدة العملاء والموردين — Valley X" },
      {
        name: "description",
        content: "المستحق والمسدد والرصيد المقدم والمتبقي لكل عميل ومورد، وكشف الحساب.",
      },
      { property: "og:title", content: "أرصدة العملاء والموردين — Valley X" },
      {
        property: "og:description",
        content: "المستحق والمسدد والرصيد المقدم والمتبقي لكل عميل ومورد، وكشف الحساب.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Balances,
});

function Balances() {
  const { allows } = useAuth();
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const canSee = allows("statements.view") || allows("finance.view");
  const canSuppliers = canSee && allows("supplier_costs.view");
  const side: PartyKind = search.side === "supplier" && canSuppliers ? "supplier" : "customer";
  const [q, setQ] = useState("");
  const [onlyOpen, setOnlyOpen] = useState(true);
  const debounced = useDebounced(q);
  const list = useQuery({ ...balancesQuery(side, debounced, onlyOpen), enabled: canSee });
  if (!canSee) return <NoAccess what="الأرصدة وكشوف الحساب" />;

  const isCustomer = side === "customer";
  return (
    <>
      <PageHeader
        title="أرصدة العملاء والموردين"
        description="كل الأرقام محسوبة من الحجوزات والسندات مباشرة، وكل عملة لوحدها بدون تحويل."
      />
      <div className="mb-3 flex flex-wrap items-center gap-2 print:hidden">
        <div className="inline-flex rounded-md border p-0.5">
          <TabButton
            active={isCustomer}
            onClick={() => void navigate({ search: { side: "customer" } })}
          >
            العملاء
          </TabButton>
          {canSuppliers && (
            <TabButton
              active={!isCustomer}
              onClick={() => void navigate({ search: { side: "supplier" } })}
            >
              الموردون
            </TabButton>
          )}
        </div>
        <div className="relative w-full max-w-xs">
          <Search className="pointer-events-none absolute end-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="الاسم أو الكود"
            aria-label="بحث"
            className="pe-8"
          />
        </div>
        <CheckField label="المفتوحة فقط" checked={onlyOpen} onChange={setOnlyOpen} />
      </div>
      {list.error ? (
        <ErrorBox error={list.error} />
      ) : !list.data ? (
        <Loading label="جارٍ التحميل" />
      ) : (
        <div className="print:hidden">
          <DataTable
            rows={list.data}
            empty={
              <p className="rounded-lg border border-dashed py-10 text-center text-muted-foreground">
                لا توجد أرصدة.
              </p>
            }
            columns={[
              {
                key: "name",
                header: isCustomer ? "العميل" : "المورد",
                cell: (r) => (
                  <>
                    <button
                      type="button"
                      className="text-start font-medium text-primary hover:underline"
                      onClick={() =>
                        void navigate({ search: { side, party: r.party_id, currency: r.currency } })
                      }
                    >
                      {r.name}
                      <span dir="ltr" className="block text-xs text-muted-foreground">
                        {r.code}
                      </span>
                    </button>
                    {!isCustomer && (
                      <SupplierLink id={r.party_id} className="block text-xs text-muted-foreground">
                        صفحة المورد
                      </SupplierLink>
                    )}
                  </>
                ),
              },
              { key: "cur", header: "العملة", cell: (r) => r.currency },
              {
                key: "charged",
                header: isCustomer ? "المستحق على الحجوزات" : "التكلفة المستحقة",
                cell: (r) => <Money v={r.charged} c={r.currency} />,
              },
              {
                key: "settled",
                header: "المسدد على الحجوزات",
                cell: (r) => <Money v={r.settled} c={r.currency} />,
              },
              {
                key: "remaining",
                header: "المتبقي على الحجوزات",
                cell: (r) => <Money v={r.remaining} c={r.currency} strong />,
              },
              {
                key: "unallocated",
                header: isCustomer ? "رصيد مقدم غير مخصص" : "دفعات مقدمة غير مخصصة",
                cell: (r) => <Money v={r.unallocated} c={r.currency} />,
              },
              {
                key: "net",
                header: "صافي الرصيد",
                cell: (r) => (
                  <span>
                    <Money v={r.net_balance} c={r.currency} strong />
                    {!isCustomer && Number(r.pending_cost_lines) > 0 && (
                      <span className="block text-xs text-[oklch(0.45_0.11_65)]">
                        {Number(r.pending_cost_lines).toLocaleString("ar-EG")} بند بدون تكلفة
                      </span>
                    )}
                  </span>
                ),
              },
            ]}
          />
          <p className="mt-2 text-xs text-muted-foreground">
            صافي الرصيد = المستحق − كل المدفوع + المردود. موجب:{" "}
            {isCustomer ? "على العميل لنا" : "علينا للمورد"}؛ سالب: رصيد مقدم.
          </p>
        </div>
      )}
      {search.party && search.currency && (
        <StatementView
          key={`${search.party}-${search.currency}-${side}`}
          party={search.party}
          side={side}
          currency={search.currency}
          onClose={() => void navigate({ search: { side } })}
        />
      )}
    </>
  );
}

function TabButton({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "rounded px-3 py-1 text-sm",
        active
          ? "bg-primary-solid text-primary-foreground"
          : "text-muted-foreground hover:text-foreground",
      )}
    >
      {children}
    </button>
  );
}

function Money({ v, c, strong }: { v: number | string | null; c: string; strong?: boolean }) {
  const n = Number(v ?? 0);
  return (
    <span
      className={cn("tabular whitespace-nowrap", strong && "font-semibold", n < 0 && "text-good")}
    >
      {formatMoney(n, c)}
    </span>
  );
}
