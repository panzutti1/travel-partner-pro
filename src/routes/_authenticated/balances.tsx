import { useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Printer, Search } from "lucide-react";
import { useAuth } from "@/lib/auth";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { CheckField, NoAccess, useDebounced } from "@/features/master-data/components";
import { DataTable, ErrorBox, Loading, PageHeader, Panel } from "@/components/app/ui";
import { dateAr, formatMoney } from "@/features/operations/model";
import {
  balancesQuery,
  partyBalancesQuery,
  statementQuery,
  type PartyKind,
} from "@/features/finance/api";
import { DOC_KINDS, label } from "@/features/finance/model";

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
        <StatementPanel party={search.party} side={side} currency={search.currency} />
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
          ? "bg-primary text-primary-foreground"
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

function StatementPanel({
  party,
  side,
  currency,
}: {
  party: string;
  side: PartyKind;
  currency: string;
}) {
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const balances = useQuery(partyBalancesQuery(party));
  const rows = useQuery(statementQuery({ party, side, currency, from, to }));
  const list = useQuery({ ...balancesQuery(side, "", false) });
  const head = list.data?.find((r) => r.party_id === party && r.currency === currency);
  const cust = balances.data?.customer.find((b) => b.currency === currency);
  const sup = balances.data?.supplier?.find((b) => b.currency === currency);
  const closing = rows.data && rows.data.length > 0 ? rows.data[rows.data.length - 1]?.balance : 0;

  return (
    <Panel
      title={`كشف حساب ${head?.name ?? ""} — ${currency}`}
      className="mt-6"
      actions={
        <div className="flex flex-wrap items-center gap-2 print:hidden">
          <Input
            type="date"
            dir="ltr"
            aria-label="من تاريخ"
            value={from}
            onChange={(e) => setFrom(e.target.value)}
            className="h-8 w-36"
          />
          <Input
            type="date"
            dir="ltr"
            aria-label="إلى تاريخ"
            value={to}
            onChange={(e) => setTo(e.target.value)}
            className="h-8 w-36"
          />
          <Button size="sm" variant="outline" onClick={() => window.print()}>
            <Printer className="size-4" />
            طباعة
          </Button>
        </div>
      }
    >
      {side === "customer" && cust && (
        <div className="mb-4 grid gap-2 text-sm sm:grid-cols-3 lg:grid-cols-6">
          <Fig l="المستحق" v={cust.charged} c={currency} />
          <Fig l="المحصل (قبض + دفع مباشر)" v={cust.received} c={currency} />
          <Fig l="المخصص على الحجوزات" v={cust.allocated} c={currency} />
          <Fig l="رصيد مقدم غير مخصص" v={cust.unallocated_credit} c={currency} />
          <Fig l="المردود للعميل" v={cust.refunded} c={currency} />
          <Fig l="المتبقي على الحجوزات" v={cust.remaining} c={currency} strong />
        </div>
      )}
      {side === "supplier" && sup && (
        <div className="mb-4 grid gap-2 text-sm sm:grid-cols-3 lg:grid-cols-6">
          <Fig l="التكلفة المستحقة" v={sup.owed} c={currency} />
          <Fig l="المدفوع (صرف + دفع مباشر)" v={sup.paid} c={currency} />
          <Fig l="المخصص على الحجوزات" v={sup.allocated} c={currency} />
          <Fig l="دفعات مقدمة غير مخصصة" v={sup.unallocated_advance} c={currency} />
          <Fig l="المسترد من المورد" v={sup.refunded} c={currency} />
          <Fig l="المتبقي للمورد" v={sup.remaining} c={currency} strong />
        </div>
      )}
      {rows.error ? (
        <ErrorBox error={rows.error} />
      ) : !rows.data ? (
        <Loading label="جارٍ التحميل" />
      ) : (
        <>
          <DataTable
            rows={rows.data}
            empty={
              <p className="py-6 text-center text-muted-foreground">لا توجد حركات في الفترة.</p>
            }
            columns={[
              {
                key: "date",
                header: "التاريخ",
                cell: (r) => (
                  <span className="whitespace-nowrap">
                    {r.entry_type === "opening" ? "—" : dateAr(r.entry_date)}
                  </span>
                ),
              },
              {
                key: "ref",
                header: "المرجع",
                cell: (r) =>
                  r.reservation_id ? (
                    <Link
                      to="/reservation"
                      search={{ id: r.reservation_id }}
                      dir="ltr"
                      className="text-primary hover:underline"
                    >
                      {r.ref}
                    </Link>
                  ) : r.document_id ? (
                    <Link
                      to="/vouchers"
                      search={{ doc: r.document_id }}
                      dir="ltr"
                      className="text-primary hover:underline"
                    >
                      {r.ref}
                    </Link>
                  ) : (
                    "—"
                  ),
              },
              {
                key: "desc",
                header: "البيان",
                cell: (r) => (
                  <span>
                    {r.entry_type === "reservation"
                      ? side === "customer"
                        ? "حجز"
                        : "تكلفة حجز"
                      : r.entry_type === "opening"
                        ? ""
                        : label(DOC_KINDS, r.entry_type)}
                    <span className="block text-xs text-muted-foreground">{r.description}</span>
                  </span>
                ),
              },
              {
                key: "charge",
                header: side === "customer" ? "مدين (مستحق)" : "دائن (مستحق للمورد)",
                cell: (r) => (Number(r.charge) ? <Money v={r.charge} c={currency} /> : ""),
              },
              {
                key: "payment",
                header: side === "customer" ? "دائن (مدفوع)" : "مدين (مدفوع)",
                cell: (r) => (Number(r.payment) ? <Money v={r.payment} c={currency} /> : ""),
              },
              {
                key: "balance",
                header: "الرصيد",
                cell: (r) => <Money v={r.balance} c={currency} strong />,
              },
            ]}
          />
          <p className="mt-3 text-sm">
            الرصيد الختامي: <Money v={closing ?? 0} c={currency} strong />{" "}
            <span className="text-muted-foreground">
              {Number(closing ?? 0) > 0
                ? side === "customer"
                  ? "مستحق على العميل"
                  : "مستحق للمورد"
                : Number(closing ?? 0) < 0
                  ? "رصيد مقدم"
                  : "لا يوجد رصيد"}
            </span>
          </p>
        </>
      )}
    </Panel>
  );
}

function Fig({ l, v, c, strong }: { l: string; v: number; c: string; strong?: boolean }) {
  return (
    <div className="rounded-md border p-2">
      <div className="text-xs text-muted-foreground">{l}</div>
      <Money v={v} c={c} {...(strong ? { strong } : {})} />
    </div>
  );
}
