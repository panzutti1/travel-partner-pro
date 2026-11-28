import { PartyLink } from "@/features/party-net/PartyLink";
import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { ChevronDown, Plus, Search } from "lucide-react";
import { useAuth } from "@/lib/auth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { DataTable, ErrorBox, Loading, NativeSelect, PageHeader } from "@/components/app/ui";
import { NoAccess, Pager, useDebounced } from "@/features/master-data/components";
import { Badge } from "@/features/operations/components";
import { dateAr, formatMoney } from "@/features/operations/model";
import { documentsQuery } from "@/features/finance/api";
import {
  DocumentSheet,
  NEW_DOC_TITLES,
  NewDocumentDialog,
  type NewDocKind,
} from "@/features/finance/components";
import { DOC_KINDS, DOC_STATUS, DOC_STATUS_TONE, label } from "@/features/finance/model";

type Search = { doc?: string };

const GROUPS: NewDocKind[][] = [
  ["receipt", "supplier_payment", "payment_request"],
  ["direct_payment", "customer_refund", "supplier_refund"],
  ["account_transfer", "opening_balance"],
];

export const Route = createFileRoute("/_authenticated/vouchers")({
  validateSearch: (s: Record<string, unknown>): Search =>
    typeof s["doc"] === "string" ? { doc: s["doc"] } : {},
  head: () => ({
    meta: [
      { title: "سندات القبض والصرف — Valley X" },
      {
        name: "description",
        content: "تحصيل من العملاء، صرف للموردين، ردود، دفع مباشر للفنادق، تحويلات وقيود عكسية.",
      },
      { property: "og:title", content: "سندات القبض والصرف — Valley X" },
      {
        property: "og:description",
        content: "تحصيل من العملاء، صرف للموردين، ردود، دفع مباشر للفنادق، تحويلات وقيود عكسية.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Vouchers,
});

function Vouchers() {
  const { allows } = useAuth();
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const [q, setQ] = useState("");
  const [kind, setKind] = useState("all");
  const [status, setStatus] = useState("all");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [page, setPage] = useState(1);
  const [creating, setCreating] = useState<NewDocKind | null>(null);
  const debounced = useDebounced(q);
  const canSee = allows("finance.view") || allows("payment_requests.create");
  const list = useQuery({
    ...documentsQuery({ q: debounced, kind, status, from, to, page }),
    enabled: canSee,
  });
  if (!canSee) return <NoAccess what="سندات القبض والصرف" />;

  const actions: Array<{ kind: NewDocKind; show: boolean }> = [
    { kind: "receipt", show: allows("receipts.create") },
    { kind: "supplier_payment", show: allows("supplier_payments.create") },
    {
      kind: "payment_request",
      show: allows("payment_requests.create") && !allows("supplier_payments.create"),
    },
    { kind: "direct_payment", show: allows("receipts.create") && allows("supplier_costs.view") },
    { kind: "customer_refund", show: allows("receipts.create") },
    { kind: "supplier_refund", show: allows("supplier_payments.create") },
    { kind: "account_transfer", show: allows("cash_accounts.manage") },
    { kind: "opening_balance", show: allows("cash_accounts.manage") },
  ];
  const visible = actions.filter((a) => a.show);
  const reset = () => setPage(1);
  const openDoc = (id: string | undefined) =>
    void navigate({ search: id ? { doc: id } : {}, replace: true });

  return (
    <>
      <PageHeader
        title="سندات القبض والصرف"
        description="كل حركة فلوس سند مُرحّل لا يُعدل؛ التصحيح بقيد عكسي. التحصيل ليس إيرادًا، والمبلغ غير المخصص يبقى رصيدًا مقدمًا."
        actions={
          visible.length > 0 && (
            <DropdownMenu dir="rtl">
              <DropdownMenuTrigger asChild>
                <Button>
                  <Plus className="size-4" />
                  مستند جديد
                  <ChevronDown className="size-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                {GROUPS.map((group, gi) => {
                  const items = visible.filter((a) => group.includes(a.kind));
                  if (items.length === 0) return null;
                  return (
                    <div key={gi}>
                      {gi > 0 && <DropdownMenuSeparator />}
                      {items.map((a) => (
                        <DropdownMenuItem key={a.kind} onSelect={() => setCreating(a.kind)}>
                          {NEW_DOC_TITLES[a.kind]}
                        </DropdownMenuItem>
                      ))}
                    </div>
                  );
                })}
              </DropdownMenuContent>
            </DropdownMenu>
          )
        }
      />
      <div className="mb-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-[1fr_auto_auto_auto_auto]">
        <div className="relative">
          <Search className="pointer-events-none absolute end-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              reset();
            }}
            placeholder="رقم السند، العميل/المورد، رقم التحويل، اسم الدافع"
            aria-label="بحث"
            className="pe-8"
          />
        </div>
        <NativeSelect
          aria-label="النوع"
          value={kind}
          onChange={(e) => {
            setKind(e.target.value);
            reset();
          }}
        >
          <option value="all">كل الأنواع</option>
          {Object.entries(DOC_KINDS).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </NativeSelect>
        <NativeSelect
          aria-label="الحالة"
          value={status}
          onChange={(e) => {
            setStatus(e.target.value);
            reset();
          }}
        >
          <option value="all">كل الحالات</option>
          {Object.entries(DOC_STATUS).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </NativeSelect>
        <Input
          type="date"
          dir="ltr"
          aria-label="من تاريخ"
          value={from}
          onChange={(e) => {
            setFrom(e.target.value);
            reset();
          }}
        />
        <Input
          type="date"
          dir="ltr"
          aria-label="إلى تاريخ"
          value={to}
          onChange={(e) => {
            setTo(e.target.value);
            reset();
          }}
        />
      </div>
      {list.error ? (
        <ErrorBox error={list.error} />
      ) : !list.data ? (
        <Loading label="جارٍ التحميل" />
      ) : (
        <>
          <DataTable
            rows={list.data.rows}
            empty={
              <p className="rounded-lg border border-dashed py-10 text-center text-muted-foreground">
                لا توجد سندات.
              </p>
            }
            columns={[
              {
                key: "ref",
                header: "رقم السند",
                cell: (r) => (
                  <button
                    type="button"
                    dir="ltr"
                    className="font-medium text-primary hover:underline"
                    onClick={() => openDoc(r.id)}
                  >
                    {r.ref}
                  </button>
                ),
              },
              {
                key: "date",
                header: "التاريخ",
                cell: (r) => <span className="whitespace-nowrap">{dateAr(r.doc_date)}</span>,
              },
              {
                key: "kind",
                header: "النوع",
                cell: (r) => (
                  <span>
                    {label(DOC_KINDS, r.kind)}
                    {r.reversal_of_ref && (
                      <span className="block text-xs text-muted-foreground" dir="ltr">
                        ← {r.reversal_of_ref}
                      </span>
                    )}
                  </span>
                ),
              },
              {
                key: "party",
                header: "الطرف",
                cell: (r) => (
                  <span>
                    {r.party_name ? <PartyLink id={r.party_id} name={r.party_name} /> : "—"}
                    {r.supplier_name && (
                      <span className="block text-xs text-muted-foreground">
                        إلى {r.supplier_name}
                      </span>
                    )}
                  </span>
                ),
              },
              {
                key: "account",
                header: "الخزينة / الطريقة",
                cell: (r) => (
                  <span className="text-sm">
                    {r.account_name ?? (r.kind === "direct_payment" ? "خارج الخزينة" : "—")}
                    {r.to_account_name && ` ← ${r.to_account_name}`}
                    <span className="block text-xs text-muted-foreground">
                      {[r.method_name, r.transfer_ref].filter(Boolean).join(" — ")}
                    </span>
                  </span>
                ),
              },
              {
                key: "amount",
                header: "المبلغ",
                cell: (r) => (
                  <span className="tabular whitespace-nowrap">
                    {formatMoney(r.amount, r.currency)}
                    {(r.kind === "receipt" || r.kind === "supplier_payment") &&
                      r.status === "posted" &&
                      Number(r.allocated) < Number(r.amount) && (
                        <span className="block text-xs text-muted-foreground">
                          غير مخصص {formatMoney(Number(r.amount) - Number(r.allocated), r.currency)}
                        </span>
                      )}
                  </span>
                ),
              },
              {
                key: "status",
                header: "الحالة",
                cell: (r) => (
                  <span className="flex flex-col gap-1">
                    <Badge
                      status={DOC_STATUS_TONE[r.status] ?? "draft"}
                      label={label(DOC_STATUS, r.status)}
                    />
                    {r.reversed_by_ref && (
                      <span className="text-xs text-muted-foreground" dir="ltr">
                        {r.reversed_by_ref}
                      </span>
                    )}
                  </span>
                ),
              },
            ]}
          />
          <Pager page={page} total={list.data.total} onPage={setPage} />
        </>
      )}
      {creating && (
        <NewDocumentDialog
          kind={creating}
          onClose={() => setCreating(null)}
          onDone={(r) => openDoc(r.id)}
        />
      )}
      {search.doc && <DocumentSheet id={search.doc} onClose={() => openDoc(undefined)} />}
    </>
  );
}
