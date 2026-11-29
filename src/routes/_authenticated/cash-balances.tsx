import { useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { CheckCircle2, ShieldAlert } from "lucide-react";
import { useAuth } from "@/lib/auth";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { DataTable, ErrorBox, Loading, PageHeader, Panel } from "@/components/app/ui";
import { NoAccess, Pager } from "@/features/master-data/components";
import { CASH_ACCOUNT_KINDS, label as mdLabel } from "@/features/master-data/model";
import { dateAr, formatMoney } from "@/features/operations/model";
import {
  accountPendingQuery,
  accountSummaryQuery,
  movementsQuery,
  reconcileQuery,
} from "@/features/finance/api";
import { DOC_KINDS, label, sumMoney } from "@/features/finance/model";

type Search = { account?: string };

const CHECK_LABELS: Record<string, string> = {
  movements_match_documents: "حركة الخزائن تطابق السندات",
  no_negative_account_balance: "لا يوجد حساب برصيد سالب",
  movement_currency_matches_account: "عملة الحركة = عملة الحساب",
  allocations_within_document: "لا يوجد سند مخصص بأكثر من قيمته",
  allocation_currency_matches: "عملة التخصيص = عملة السند",
  direct_payments_fully_allocated: "الدفع المباشر مخصص بالكامل",
  reversed_documents_clean: "المستندات المعكوسة بلا تخصيصات وبقيد عكسي واحد",
  drafts_without_money: "طلبات الصرف لم تحرك فلوسًا",
  customer_credit_not_negative: "أرصدة العملاء المقدمة غير سالبة",
  supplier_advance_not_negative: "الدفعات المقدمة للموردين غير سالبة",
  reservations_overpaid: "حجوزات مدفوع فيها أكثر من المستحق (بعد إلغاء/تخفيض)",
  suppliers_overpaid: "موردون مدفوع لهم أكثر من التكلفة على حجز",
};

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
  const { allows } = useAuth();
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const accounts = useQuery({ ...accountSummaryQuery, enabled: allows("finance.view") });
  const pending = useQuery({ ...accountPendingQuery, enabled: allows("finance.view") });
  const [checking, setChecking] = useState(false);
  if (!allows("finance.view")) return <NoAccess what="أرصدة الخزائن" />;

  const waiting = new Map<string, number>();
  for (const p of pending.data?.values() ?? [])
    waiting.set(p.currency, sumMoney([waiting.get(p.currency) ?? 0, p.amount]));
  const byCurrency = new Map<string, number>();
  for (const a of accounts.data ?? [])
    byCurrency.set(a.currency, sumMoney([byCurrency.get(a.currency) ?? 0, a.balance]));
  const selected = accounts.data?.find((a) => a.id === search.account);

  return (
    <>
      <PageHeader
        title="أرصدة الخزائن والحسابات"
        description="الرصيد محسوب من الحركات الفعلية فقط: التحويلات اللي لسه الحسابات ما أكدتش وصولها والكاش اللي لسه أمين الخزنة ما أكدش استلامه مش محسوبين فيه. الدفع المباشر للفندق لا يظهر هنا لأنه لم يدخل حسابات الشركة."
        actions={
          <Button variant="outline" onClick={() => setChecking((v) => !v)}>
            <ShieldAlert className="size-4" />
            مطابقة الحسابات
          </Button>
        }
      />
      {checking && <ReconcilePanel />}
      {accounts.error ? (
        <ErrorBox error={accounts.error} />
      ) : !accounts.data ? (
        <Loading label="جارٍ التحميل" />
      ) : accounts.data.length === 0 ? (
        <p className="rounded-lg border border-dashed py-10 text-center text-muted-foreground">
          لا توجد خزائن أو حسابات. أضفها من{" "}
          <Link to="/cash-accounts" className="text-primary hover:underline">
            الخزن والحسابات
          </Link>{" "}
          ثم سجّل الرصيد الافتتاحي من سندات القبض والصرف.
        </p>
      ) : (
        <>
          <div className="mb-4 flex flex-wrap gap-2 text-sm">
            {[...byCurrency.entries()].map(([c, v]) => (
              <span key={c} className="rounded-md border bg-card px-3 py-1.5">
                إجمالي {c}: <span className="tabular font-semibold">{formatMoney(v, c)}</span>
              </span>
            ))}
            {[...waiting.entries()].map(([c, v]) => (
              <Link
                key={`w-${c}`}
                to="/transfer-checks"
                className="rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-1.5 hover:underline"
              >
                مستني تأكيد الحسابات {c}:{" "}
                <span className="tabular font-semibold">{formatMoney(v, c)}</span> (مش محسوب)
              </Link>
            ))}
          </div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {accounts.data.map((a) => (
              <button
                key={a.id}
                type="button"
                onClick={() => void navigate({ search: { account: a.id }, replace: true })}
                className={cn(
                  "rounded-lg border bg-card p-4 text-start transition-colors hover:border-primary/40",
                  a.id === search.account && "border-primary ring-1 ring-primary/30",
                  !a.is_active && "opacity-60",
                )}
              >
                <div className="flex items-center justify-between gap-2 text-sm">
                  <span className="font-medium">{a.name}</span>
                  <span className="text-xs text-muted-foreground">
                    {mdLabel(CASH_ACCOUNT_KINDS, a.kind)}
                  </span>
                </div>
                <div
                  className={cn(
                    "tabular mt-2 text-xl font-semibold",
                    Number(a.balance) < 0 && "text-bad",
                  )}
                >
                  {formatMoney(a.balance, a.currency)}
                </div>
                <div className="mt-1 text-xs text-muted-foreground">
                  داخل {formatMoney(a.inflow, a.currency)} — خارج{" "}
                  {formatMoney(a.outflow, a.currency)}
                  {a.last_movement && ` — آخر حركة ${dateAr(a.last_movement)}`}
                </div>
                {pending.data?.get(a.id) && (
                  <div className="mt-2 rounded-md bg-amber-500/10 px-2 py-1 text-xs">
                    + {formatMoney(pending.data.get(a.id)!.amount, a.currency)} مستني تأكيد الحسابات
                    ({pending.data.get(a.id)!.transfers} حركة) — مش محسوب في الرصيد
                  </div>
                )}
              </button>
            ))}
          </div>
          {selected && (
            <Movements account={selected.id} name={selected.name} currency={selected.currency} />
          )}
        </>
      )}
    </>
  );
}

function Movements({
  account,
  name,
  currency,
}: {
  account: string;
  name: string;
  currency: string;
}) {
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [page, setPage] = useState(1);
  const q = useQuery(movementsQuery({ account, from, to, page }));
  return (
    <Panel
      title={`حركة ${name}`}
      className="mt-6"
      actions={
        <div className="flex gap-2">
          <Input
            type="date"
            dir="ltr"
            aria-label="من تاريخ"
            value={from}
            onChange={(e) => {
              setFrom(e.target.value);
              setPage(1);
            }}
            className="h-8 w-36"
          />
          <Input
            type="date"
            dir="ltr"
            aria-label="إلى تاريخ"
            value={to}
            onChange={(e) => {
              setTo(e.target.value);
              setPage(1);
            }}
            className="h-8 w-36"
          />
        </div>
      }
    >
      {q.error ? (
        <ErrorBox error={q.error} />
      ) : !q.data ? (
        <Loading label="جارٍ التحميل" />
      ) : (
        <>
          <DataTable
            rows={q.data.rows}
            empty={<p className="py-6 text-center text-muted-foreground">لا توجد حركات.</p>}
            columns={[
              {
                key: "date",
                header: "التاريخ",
                cell: (m) => <span className="whitespace-nowrap">{dateAr(m.movement_date)}</span>,
              },
              {
                key: "ref",
                header: "المستند",
                cell: (m) => (
                  <Link
                    to="/vouchers"
                    search={{ doc: m.document_id }}
                    dir="ltr"
                    className="font-medium text-primary hover:underline"
                  >
                    {m.ref}
                  </Link>
                ),
              },
              { key: "kind", header: "النوع", cell: (m) => label(DOC_KINDS, m.kind) },
              {
                key: "party",
                header: "الطرف / البيان",
                cell: (m) => (
                  <span>
                    {m.party_name ?? "—"}
                    <span className="block text-xs text-muted-foreground">{m.description}</span>
                  </span>
                ),
              },
              {
                key: "in",
                header: "داخل",
                cell: (m) =>
                  m.direction > 0 ? (
                    <span className="tabular text-good">{formatMoney(m.amount, currency)}</span>
                  ) : (
                    ""
                  ),
              },
              {
                key: "out",
                header: "خارج",
                cell: (m) =>
                  m.direction < 0 ? (
                    <span className="tabular text-bad">{formatMoney(m.amount, currency)}</span>
                  ) : (
                    ""
                  ),
              },
              {
                key: "bal",
                header: "الرصيد",
                cell: (m) => (
                  <span className="tabular font-medium">{formatMoney(m.balance, currency)}</span>
                ),
              },
            ]}
          />
          <Pager page={page} total={q.data.total} onPage={setPage} size={50} />
        </>
      )}
    </Panel>
  );
}

function ReconcilePanel() {
  const q = useQuery({ ...reconcileQuery, staleTime: 0 });
  return (
    <Panel title="مطابقة الحسابات" className="mb-6">
      {q.error ? (
        <ErrorBox error={q.error} />
      ) : !q.data ? (
        <Loading label="جارٍ الفحص" />
      ) : (
        <ul className="grid gap-1 text-sm sm:grid-cols-2">
          {q.data.map((c) => {
            const ok = Number(c.problem_count) === 0;
            const refs = Array.isArray(c.details)
              ? (c.details as unknown[]).filter((x): x is string => typeof x === "string")
              : [];
            return (
              <li key={c.check_code} className="flex items-start gap-2 rounded-md border px-3 py-2">
                {ok ? (
                  <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-good" />
                ) : (
                  <ShieldAlert
                    className={cn(
                      "mt-0.5 size-4 shrink-0",
                      c.severity === "error" ? "text-bad" : "text-[oklch(0.45_0.11_65)]",
                    )}
                  />
                )}
                <span>
                  {CHECK_LABELS[c.check_code] ?? c.check_code}
                  {!ok && (
                    <span className="block text-xs text-muted-foreground">
                      {Number(c.problem_count).toLocaleString("ar-EG")}{" "}
                      {c.severity === "error" ? "خطأ" : "تنبيه"}
                      {refs.length > 0 && (
                        <>
                          {": "}
                          <span dir="ltr">{refs.slice(0, 8).join(", ")}</span>
                        </>
                      )}
                    </span>
                  )}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </Panel>
  );
}
