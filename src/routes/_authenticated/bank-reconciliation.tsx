import { useState, type ReactNode } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { FileUp, Wand2 } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { useAuth } from "@/lib/auth";
import { isPartnerLoan } from "@/features/partner-loan/model";
import { Button } from "@/components/ui/button";
import { ErrorBox, Field, Loading, NativeSelect, PageHeader } from "@/components/app/ui";
import { NoAccess } from "@/features/master-data/components";
import { ActionDialog } from "@/features/operations/components";
import { dateAr } from "@/features/operations/model";
import { activeAccountsQuery } from "@/features/finance/api";
import { accountsQuery } from "@/features/ledger/api";
import { Amount } from "@/features/ledger/components";
import { fmt } from "@/features/ledger/model";
import {
  bankAutoMatch,
  bankQuery,
  bankSet,
  expensesQuery,
  refreshFinance,
  type StatementLine,
} from "@/features/finance-controls/api";
import {
  BankExpenseDialog,
  ImportDialog,
  MatchSheet,
  SummaryCard,
  TabBar,
} from "@/features/finance-controls/components";

// «تسوية البنك»: the bank's statement next to the system's movements on the same account.
type Tab = "open" | "book" | "done";
const TABS: Record<Tab, string> = {
  open: "في البنك ومش في السيستم",
  book: "في السيستم ومش في البنك",
  done: "اتطابق",
};
const KIND: Record<string, string> = {
  receipt: "تحصيل",
  customer_refund: "رد لعميل",
  supplier_payment: "دفع لمورد",
  supplier_refund: "مرتجع مورد",
  account_transfer: "تحويل بين حسابات",
  opening_balance: "رصيد افتتاحي",
  expense: "مصروف",
  other_income: "إيراد آخر",
  reversal: "عكس",
};

export const Route = createFileRoute("/_authenticated/bank-reconciliation")({
  validateSearch: (s: Record<string, unknown>): { account?: string; tab?: Tab } => ({
    ...(typeof s["account"] === "string" && /^[0-9a-f-]{36}$/i.test(s["account"])
      ? { account: s["account"] }
      : {}),
    ...(typeof s["tab"] === "string" && s["tab"] in TABS ? { tab: s["tab"] as Tab } : {}),
  }),
  head: () => ({
    meta: [
      { title: "تسوية البنك — Valley X" },
      { name: "description", content: "مطابقة كشف البنك مع حركات السيستم." },
    ],
  }),
  component: BankPage,
});

function BankPage() {
  const { allows } = useAuth();
  const can = allows("bank.reconcile");
  const qc = useQueryClient();
  const s = Route.useSearch();
  const navigate = Route.useNavigate();
  const tab: Tab = s.tab ?? "open";
  const accs = useQuery({ ...activeAccountsQuery, enabled: can });
  const banks = (accs.data ?? []).filter(
    (a) => a.kind !== "cashbox" && !a.code.startsWith("NET-") && !isPartnerLoan(a),
  );
  const account = s.account ?? banks[0]?.id ?? "";
  const data = useQuery({ ...bankQuery(account), enabled: can && Boolean(account) });
  const ledgerAccounts = useQuery({ ...accountsQuery("", "EGP"), enabled: can });
  const centers = useQuery({ ...expensesQuery("", ""), enabled: can });
  const [importing, setImporting] = useState(false);
  const [matching, setMatching] = useState<StatementLine | null>(null);
  const [asExpense, setAsExpense] = useState<StatementLine | null>(null);
  const [ignoring, setIgnoring] = useState<StatementLine | null>(null);
  const auto = useMutation({
    mutationFn: () => bankAutoMatch(account),
    onSuccess: async (n) => {
      toast.success(n ? `اتطابق ${n} سطر` : "مفيش سطور جديدة اتطابقت");
      await refreshFinance(qc);
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "تعذر المطابقة"),
  });
  const reopen = useMutation({
    mutationFn: (id: string) => bankSet(id, "reopen"),
    onSuccess: () => refreshFinance(qc),
    onError: (e) => toast.error(e instanceof Error ? e.message : "تعذر"),
  });
  if (!can) return <NoAccess what="تسوية البنك" />;

  const d = data.data;
  const open = (d?.lines ?? []).filter((l) => l.status === "open");
  const done = (d?.lines ?? []).filter((l) => l.status !== "open");
  const openSum = open.reduce((x, l) => x + l.amount, 0);
  const bookSum = (d?.book_only ?? []).reduce((x, l) => x + l.amount, 0);
  const cur = d?.account.currency ?? "";

  return (
    <>
      <PageHeader
        title="تسوية البنك"
        description="ارفع كشف الحساب من البنك، والسيستم يطابق كل سطر مع التحصيل أو الدفع أو المصروف اللي عندنا. اللي يفضل هو اللي محتاج مراجعة: فلوس في البنك مش متسجلة، أو متسجلة ومدخلتش البنك."
        actions={
          <>
            <Button
              variant="outline"
              onClick={() => auto.mutate()}
              disabled={!account || auto.isPending}
            >
              <Wand2 className="size-4" /> طابق أوتوماتيك
            </Button>
            <Button onClick={() => setImporting(true)} disabled={!account}>
              <FileUp className="size-4" /> استيراد كشف البنك
            </Button>
          </>
        }
      />
      <div className="mb-4 flex flex-wrap items-end gap-3">
        <Field label="حساب البنك" className="min-w-64">
          <NativeSelect
            value={account}
            onChange={(e) => void navigate({ search: (o) => ({ ...o, account: e.target.value }) })}
          >
            {banks.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name} · {a.currency}
              </option>
            ))}
          </NativeSelect>
        </Field>
      </div>
      {!account ? (
        <p className="rounded-xl border border-dashed py-14 text-center text-muted-foreground">
          مفيش حسابات بنك.
        </p>
      ) : data.error ? (
        <ErrorBox error={data.error} />
      ) : !d ? (
        <Loading label="جارٍ التحميل" />
      ) : (
        <>
          <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <SummaryCard
              label="رصيد السيستم"
              value={<span dir="ltr">{fmt(d.book_balance, "0.00")}</span>}
              sub={cur}
            />
            <SummaryCard
              label="رصيد كشف البنك"
              value={
                d.statement_balance === null ? (
                  "—"
                ) : (
                  <span dir="ltr">{fmt(d.statement_balance, "0.00")}</span>
                )
              }
              sub={d.statement_date ? `في ${dateAr(d.statement_date)}` : "الكشف مفيهوش عمود رصيد"}
              {...(d.statement_balance !== null
                ? {
                    tone:
                      Math.abs(d.statement_balance - d.book_balance - openSum + bookSum) < 0.01
                        ? ("good" as const)
                        : ("bad" as const),
                  }
                : {})}
            />
            <SummaryCard
              label="في البنك ومش في السيستم"
              value={open.length}
              sub={open.length ? `صافي ${fmt(openSum, "0")} ${cur}` : "مفيش"}
              {...(open.length ? { tone: "bad" as const } : {})}
            />
            <SummaryCard
              label="في السيستم ومش في البنك"
              value={d.book_only.length}
              sub={
                d.book_only.length
                  ? `صافي ${fmt(bookSum, "0")} ${cur}`
                  : d.first_date
                    ? "مفيش"
                    : "ارفع كشف الأول"
              }
              {...(d.book_only.length ? { tone: "bad" as const } : {})}
            />
          </div>
          <div className="mb-3">
            <TabBar
              tabs={TABS}
              value={tab}
              onChange={(t) => void navigate({ search: (o) => ({ ...o, tab: t }) })}
              counts={{ open: open.length, book: d.book_only.length }}
            />
          </div>
          {tab === "open" ? (
            open.length === 0 ? (
              <p className="rounded-xl border border-dashed py-14 text-center text-muted-foreground">
                {d.first_date ? "كل سطور البنك متطابقة." : "ارفع أول كشف من «استيراد كشف البنك»."}
              </p>
            ) : (
              <LinesTable
                lines={open}
                actions={(l) => (
                  <div className="flex flex-wrap justify-end gap-1">
                    <Button size="sm" onClick={() => setMatching(l)}>
                      طابق
                    </Button>
                    {l.amount < 0 && (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => setAsExpense(l)}
                        disabled={!ledgerAccounts.data}
                      >
                        مصروف بنكي
                      </Button>
                    )}
                    <Button size="sm" variant="ghost" onClick={() => setIgnoring(l)}>
                      تجاهل
                    </Button>
                  </div>
                )}
              />
            )
          ) : tab === "book" ? (
            d.book_only.length === 0 ? (
              <p className="rounded-xl border border-dashed py-14 text-center text-muted-foreground">
                {d.first_date
                  ? "كل حركات السيستم ظاهرة في الكشف."
                  : "ارفع أول كشف من «استيراد كشف البنك»."}
              </p>
            ) : (
              <div className="vx-card overflow-x-auto">
                <p className="border-b px-3 py-2 text-xs text-muted-foreground">
                  حركات متسجلة على الحساب من أول تاريخ في الكشوف ({dateAr(d.first_date)}) ومش لاقيين
                  لها سطر في البنك: يا إما لسه موصلتش، يا إما اتسجلت غلط.
                </p>
                <table className="w-full min-w-[640px] text-sm">
                  <thead className="bg-muted/50 text-xs text-muted-foreground">
                    <tr>
                      <th className="px-3 py-2 text-start font-medium">التاريخ</th>
                      <th className="px-3 py-2 text-start font-medium">السند</th>
                      <th className="px-3 py-2 text-start font-medium">البيان</th>
                      <th className="px-3 py-2 text-end font-medium">المبلغ</th>
                    </tr>
                  </thead>
                  <tbody>
                    {d.book_only.map((m) => (
                      <tr key={m.movement_id} className="border-t">
                        <td className="whitespace-nowrap px-3 py-2">{dateAr(m.movement_date)}</td>
                        <td className="px-3 py-2">
                          <span dir="ltr">{m.document_ref}</span>
                          <span className="block text-xs text-muted-foreground">
                            {KIND[m.document_kind] ?? m.document_kind}
                          </span>
                        </td>
                        <td className="max-w-[22rem] px-3 py-2 text-xs">
                          {m.counterparty}
                          {m.transfer_ref ? ` · رقم ${m.transfer_ref}` : ""}
                          {m.notes ? ` · ${m.notes}` : ""}
                        </td>
                        <td className="px-3 py-2 text-end font-semibold">
                          <Amount v={m.amount} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )
          ) : done.length === 0 ? (
            <p className="rounded-xl border border-dashed py-14 text-center text-muted-foreground">
              لسه مفيش سطور متطابقة.
            </p>
          ) : (
            <LinesTable
              lines={done}
              actions={(l) => (
                <button
                  type="button"
                  className="text-xs text-muted-foreground hover:text-bad hover:underline"
                  onClick={() => reopen.mutate(l.id)}
                >
                  رجّع
                </button>
              )}
            />
          )}
        </>
      )}
      {importing && <ImportDialog account={account} onClose={() => setImporting(false)} />}
      <MatchSheet line={matching} onClose={() => setMatching(null)} />
      {asExpense && ledgerAccounts.data && (
        <BankExpenseDialog
          line={asExpense}
          accounts={ledgerAccounts.data}
          centers={centers.data?.costCenters ?? []}
          onClose={() => setAsExpense(null)}
        />
      )}
      {ignoring && (
        <ActionDialog
          title="تجاهل السطر"
          description="للسطور اللي مش محتاجة حركة في السيستم (زي تحويل بين حسابين متسجل مرة واحدة). السطر يفضل في «اتطابق» بالسبب، وتقدر ترجّعه."
          submitLabel="تجاهل"
          needReason
          onSubmit={async (note) => {
            await bankSet(ignoring.id, "ignore", undefined, note);
            await refreshFinance(qc);
          }}
          onClose={() => setIgnoring(null)}
        />
      )}
    </>
  );
}

function LinesTable({
  lines,
  actions,
}: {
  lines: StatementLine[];
  actions: (l: StatementLine) => ReactNode;
}) {
  return (
    <div className="vx-card overflow-x-auto">
      <table className="w-full min-w-[760px] text-sm">
        <thead className="bg-muted/50 text-xs text-muted-foreground">
          <tr>
            <th className="px-3 py-2 text-start font-medium">التاريخ</th>
            <th className="px-3 py-2 text-start font-medium">بيان البنك</th>
            <th className="px-3 py-2 text-end font-medium">المبلغ</th>
            <th className="px-3 py-2 text-start font-medium">في السيستم</th>
            <th className="px-3 py-2" />
          </tr>
        </thead>
        <tbody>
          {lines.map((l) => (
            <tr key={l.id} className="border-t align-top">
              <td className="whitespace-nowrap px-3 py-2">{dateAr(l.line_date)}</td>
              <td className="max-w-[22rem] px-3 py-2">
                <span className="line-clamp-2">{l.description || "—"}</span>
                {l.reference && (
                  <span dir="ltr" className="block text-xs text-muted-foreground">
                    {l.reference}
                  </span>
                )}
              </td>
              <td className={cn("px-3 py-2 text-end font-semibold", l.amount > 0 && "text-good")}>
                <Amount v={l.amount} />
              </td>
              <td className="px-3 py-2 text-xs">
                {l.status === "matched" ? (
                  <>
                    <span dir="ltr" className="font-medium">
                      {l.document_ref}
                    </span>{" "}
                    · {KIND[l.document_kind ?? ""] ?? l.document_kind}
                    <span className="block text-muted-foreground">
                      {l.match_kind === "auto"
                        ? "أوتوماتيك"
                        : l.match_kind === "created"
                          ? "اتسجل من الكشف"
                          : "يدوي"}
                      {l.counterparty ? ` · ${l.counterparty}` : ""}
                      {l.note ? ` · ${l.note}` : ""}
                    </span>
                  </>
                ) : l.status === "ignored" ? (
                  <span className="text-muted-foreground">متجاهل · {l.note}</span>
                ) : (
                  <span className="text-bad">مش لاقيينه</span>
                )}
              </td>
              <td className="px-3 py-2 text-end">{actions(l)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
