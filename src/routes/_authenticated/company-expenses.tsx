import { useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Download, Pencil, Plus, Repeat } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { useAuth } from "@/lib/auth";
import { Button } from "@/components/ui/button";
import { ErrorBox, Loading, PageHeader } from "@/components/app/ui";
import { NoAccess } from "@/features/master-data/components";
import { ActionDialog } from "@/features/operations/components";
import { dateAr } from "@/features/operations/model";
import { newKey, todayCairo } from "@/features/finance/model";
import { accountsQuery } from "@/features/ledger/api";
import { Amount, PeriodBar } from "@/features/ledger/components";
import {
  ALL_CUR,
  curLabel,
  downloadText,
  monthStart,
  readLedgerSearch,
  toCsv,
} from "@/features/ledger/model";
import {
  expenseReportQuery,
  expensesQuery,
  refreshFinance,
  reverseDocument,
  type Expense,
  type Recurring,
} from "@/features/finance-controls/api";
import {
  CentersPanel,
  ExpenseDialog,
  FileLink,
  RecurringDialog,
  TabBar,
} from "@/features/finance-controls/components";
import { pivotExpenses } from "@/features/finance-controls/model";

// «المصروفات»: what the company spends, on which account and cost centre; monthly fixed expenses;
// spending by account × cost centre.
type Tab = "list" | "recurring" | "report" | "centers";
const TABS: Record<Tab, string> = {
  list: "المصروفات",
  recurring: "مصروفات ثابتة كل شهر",
  report: "حسب البند ومركز التكلفة",
  centers: "مراكز التكلفة",
};

export const Route = createFileRoute("/_authenticated/company-expenses")({
  validateSearch: (s: Record<string, unknown>) => ({
    ...readLedgerSearch(s),
    ...(typeof s["tab"] === "string" && s["tab"] in TABS ? { tab: s["tab"] as Tab } : {}),
  }),
  head: () => ({
    meta: [
      { title: "المصروفات — Valley X" },
      { name: "description", content: "مصروفات الشركة على البنود ومراكز التكلفة." },
    ],
  }),
  component: ExpensesPage,
});

function ExpensesPage() {
  const { allows } = useAuth();
  const can = allows("finance.view");
  const canManage = allows("expenses.manage");
  const qc = useQueryClient();
  const s = Route.useSearch();
  const navigate = Route.useNavigate();
  const today = todayCairo();
  const tab: Tab = s.tab ?? "list";
  const from = s.from ?? monthStart(today);
  const to = s.to ?? today;
  const cur = s.cur ?? ALL_CUR;
  const data = useQuery({ ...expensesQuery(from, to), enabled: can });
  const accounts = useQuery({ ...accountsQuery("", cur), enabled: can });
  const report = useQuery({
    ...expenseReportQuery(from, to, cur),
    enabled: can && tab === "report",
  });
  const [adding, setAdding] = useState<{ from?: Recurring } | null>(null);
  const [editing, setEditing] = useState<Recurring | null | "new">(null);
  const [cancelling, setCancelling] = useState<Expense | null>(null);
  const accName = useMemo(
    () => new Map((accounts.data ?? []).map((a) => [a.id, `${a.code} ${a.name}`])),
    [accounts.data],
  );
  const centerName = useMemo(
    () => new Map((data.data?.costCenters ?? []).map((c) => [c.id, c.name])),
    [data.data],
  );
  const pivot = useMemo(() => pivotExpenses(report.data ?? []), [report.data]);
  if (!can) return <NoAccess what="المصروفات" />;
  const expenses = data.data?.expenses ?? [];
  const live = expenses.filter(
    (e) => e.status === "posted" && (cur === ALL_CUR || e.currency === cur),
  );
  // «ALL» lists every currency; the total counts the pounds (foreign expenses are rare and shown on their row)
  const totalCur = cur === ALL_CUR ? "EGP" : cur;
  const total = live.reduce((x, e) => x + (e.currency === totalCur ? e.amount : 0), 0);
  const due = (data.data?.recurring ?? []).filter((r) => r.due);
  const go = (p: Record<string, string | undefined>) =>
    void navigate({ search: (o) => ({ ...o, ...p }) });

  const exportCsv = () =>
    tab === "report"
      ? downloadText(
          toCsv(
            [
              "البند",
              ...pivot.cols.map((c) => (c ? (centerName.get(c) ?? c) : "بدون مركز")),
              "الإجمالي",
            ],
            [
              ...pivot.lines.map((l) => [accName.get(l.account) ?? l.account, ...l.cells, l.total]),
              ["الإجمالي", ...pivot.colTotals, pivot.total],
            ],
          ),
          `المصروفات حسب البند ${from} - ${to}.csv`,
        )
      : downloadText(
          toCsv(
            [
              "التاريخ",
              "رقم السند",
              "البند",
              "مركز التكلفة",
              "اتدفع من",
              "اتدفع لمين",
              "البيان",
              "المبلغ",
              "العملة",
              "الحالة",
            ],
            expenses.map((e) => [
              e.doc_date,
              e.ref,
              accName.get(e.account_id) ?? "",
              e.cost_center_name ?? "",
              e.cash_account_name,
              e.payee,
              e.notes || e.request_text || "",
              e.amount,
              e.currency,
              e.status === "reversed" ? "ملغي" : "",
            ]),
          ),
          `المصروفات ${from} - ${to}.csv`,
        );

  return (
    <>
      <PageHeader
        title="المصروفات"
        description="كل اللي الشركة بتصرفه: إيجار، مرتبات، إعلانات، مأموريات… كل مصروف على بند ومركز تكلفة، والدفاتر بتتسجل لوحدها. المصروفات اللي اتدفعت بطلب تحويل بتظهر هنا كمان."
        actions={
          <>
            <Button variant="outline" onClick={exportCsv}>
              <Download className="size-4" /> Excel
            </Button>
            {canManage && (
              <Button onClick={() => setAdding({})} disabled={!accounts.data}>
                <Plus className="size-4" /> مصروف جديد
              </Button>
            )}
          </>
        }
      />
      {due.length > 0 && canManage && (
        <div className="mb-4 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-sm">
          <b>مستحق الشهر ده:</b>{" "}
          {due.map((r, i) => (
            <span key={r.id}>
              {i > 0 && " · "}
              <button
                type="button"
                className="text-primary underline"
                onClick={() => setAdding({ from: r })}
              >
                {r.name} ({r.amount.toLocaleString("en-EG")} {r.currency})
              </button>
            </span>
          ))}
        </div>
      )}
      <div className="mb-3">
        <TabBar
          tabs={TABS}
          value={tab}
          onChange={(t) => go({ tab: t })}
          counts={{ recurring: due.length }}
        />
      </div>
      {(tab === "list" || tab === "report") && (
        <PeriodBar
          from={from}
          to={to}
          currency={cur}
          onChange={(p) =>
            go({
              ...(p.from !== undefined ? { from: p.from } : {}),
              ...(p.to !== undefined ? { to: p.to } : {}),
              ...(p.currency ? { cur: p.currency } : {}),
            })
          }
        />
      )}
      {data.error ? (
        <ErrorBox error={data.error} />
      ) : !data.data || !accounts.data ? (
        <Loading label="جارٍ تحميل المصروفات" />
      ) : tab === "list" ? (
        expenses.length === 0 ? (
          <p className="rounded-xl border border-dashed py-14 text-center text-muted-foreground">
            مفيش مصروفات في الفترة دي.
          </p>
        ) : (
          <div className="vx-card overflow-x-auto">
            <table className="w-full min-w-[860px] text-sm">
              <thead className="bg-muted/50 text-xs text-muted-foreground">
                <tr>
                  <th className="px-3 py-2 text-start font-medium">التاريخ</th>
                  <th className="px-3 py-2 text-start font-medium">البند</th>
                  <th className="px-3 py-2 text-start font-medium">مركز التكلفة</th>
                  <th className="px-3 py-2 text-start font-medium">البيان</th>
                  <th className="px-3 py-2 text-start font-medium">اتدفع من</th>
                  <th className="px-3 py-2 text-end font-medium">المبلغ</th>
                  <th className="px-3 py-2" />
                </tr>
              </thead>
              <tbody>
                {expenses.map((e) => (
                  <tr
                    key={e.id}
                    className={cn(
                      "border-t align-top",
                      e.status === "reversed" && "text-muted-foreground line-through",
                    )}
                  >
                    <td className="whitespace-nowrap px-3 py-2">
                      {dateAr(e.doc_date)}
                      <span dir="ltr" className="block text-xs text-muted-foreground">
                        {e.ref}
                      </span>
                    </td>
                    <td className="px-3 py-2">{accName.get(e.account_id) ?? "—"}</td>
                    <td className="px-3 py-2 text-xs">{e.cost_center_name ?? "—"}</td>
                    <td className="max-w-[18rem] px-3 py-2">
                      <span className="line-clamp-2">{e.notes || e.request_text || "—"}</span>
                      <span className="block text-xs text-muted-foreground">
                        {e.payee}
                        {e.request_ref ? ` · طلب ${e.request_ref}` : ""}
                        {e.created_by_name ? ` · ${e.created_by_name}` : ""}
                      </span>
                    </td>
                    <td className="px-3 py-2 text-xs">{e.cash_account_name}</td>
                    <td className="whitespace-nowrap px-3 py-2 text-end font-semibold">
                      <Amount v={e.amount} />{" "}
                      <span className="text-xs font-normal">{e.currency}</span>
                    </td>
                    <td className="px-3 py-2 text-end">
                      <div className="flex flex-col items-end gap-1">
                        <FileLink path={e.receipt_path} label="الإيصال" />
                        {canManage && e.status === "posted" && (
                          <button
                            type="button"
                            className="text-xs text-bad hover:underline"
                            onClick={() => setCancelling(e)}
                          >
                            إلغاء
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t bg-muted/40 font-semibold">
                  <td className="px-3 py-2" colSpan={5}>
                    {live.length} مصروف · {curLabel(cur)}
                  </td>
                  <td className="px-3 py-2 text-end">
                    <Amount v={total} />
                  </td>
                  <td />
                </tr>
              </tfoot>
            </table>
          </div>
        )
      ) : tab === "recurring" ? (
        <div className="space-y-3">
          {canManage && (
            <Button variant="outline" onClick={() => setEditing("new")}>
              <Repeat className="size-4" /> مصروف ثابت جديد
            </Button>
          )}
          {(data.data.recurring ?? []).length === 0 ? (
            <p className="rounded-xl border border-dashed py-14 text-center text-muted-foreground">
              سجّل الإيجار والإنترنت وأي حاجة بتتدفع كل شهر، وهتظهر لك أول كل شهر.
            </p>
          ) : (
            <div className="vx-card overflow-x-auto">
              <table className="w-full min-w-[720px] text-sm">
                <thead className="bg-muted/50 text-xs text-muted-foreground">
                  <tr>
                    <th className="px-3 py-2 text-start font-medium">الاسم</th>
                    <th className="px-3 py-2 text-start font-medium">البند</th>
                    <th className="px-3 py-2 text-start font-medium">يوم الدفع</th>
                    <th className="px-3 py-2 text-start font-medium">من</th>
                    <th className="px-3 py-2 text-end font-medium">المبلغ</th>
                    <th className="px-3 py-2" />
                  </tr>
                </thead>
                <tbody>
                  {data.data.recurring.map((r) => (
                    <tr
                      key={r.id}
                      className={cn("border-t", !r.is_active && "text-muted-foreground")}
                    >
                      <td className="px-3 py-2">
                        {r.name}
                        {r.payee && (
                          <span className="block text-xs text-muted-foreground">{r.payee}</span>
                        )}
                      </td>
                      <td className="px-3 py-2 text-xs">
                        {accName.get(r.expense_account_id)}
                        {r.cost_center_id ? ` · ${centerName.get(r.cost_center_id) ?? ""}` : ""}
                      </td>
                      <td className="px-3 py-2">يوم {r.day_of_month}</td>
                      <td className="px-3 py-2 text-xs">{r.cash_account_name}</td>
                      <td className="px-3 py-2 text-end font-semibold">
                        <Amount v={r.amount} />{" "}
                        <span className="text-xs font-normal">{r.currency}</span>
                      </td>
                      <td className="px-3 py-2 text-end">
                        <div className="flex items-center justify-end gap-1">
                          {!r.is_active ? (
                            <span className="text-xs">موقوف</span>
                          ) : r.due ? (
                            canManage && (
                              <Button size="sm" onClick={() => setAdding({ from: r })}>
                                ادفع
                              </Button>
                            )
                          ) : (
                            <span className="text-xs text-good">اتدفع الشهر ده</span>
                          )}
                          {canManage && (
                            <Button
                              size="icon"
                              variant="ghost"
                              className="size-8"
                              aria-label={`تعديل ${r.name}`}
                              onClick={() => setEditing(r)}
                            >
                              <Pencil className="size-3.5" />
                            </Button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : tab === "report" ? (
        report.error ? (
          <ErrorBox error={report.error} />
        ) : !report.data ? (
          <Loading label="جارٍ تجهيز التقرير" />
        ) : pivot.lines.length === 0 ? (
          <p className="rounded-xl border border-dashed py-14 text-center text-muted-foreground">
            مفيش مصروفات في الفترة دي.
          </p>
        ) : (
          <div className="vx-card overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-muted/50 text-xs text-muted-foreground">
                <tr>
                  <th className="px-3 py-2 text-start font-medium">البند</th>
                  {pivot.cols.map((c) => (
                    <th key={c} className="px-3 py-2 text-end font-medium">
                      {c ? (centerName.get(c) ?? "—") : "بدون مركز"}
                    </th>
                  ))}
                  <th className="px-3 py-2 text-end font-medium">الإجمالي · {curLabel(cur)}</th>
                </tr>
              </thead>
              <tbody>
                {pivot.lines.map((l) => (
                  <tr key={l.account} className="border-t">
                    <td className="px-3 py-1.5">{accName.get(l.account) ?? "—"}</td>
                    {l.cells.map((v, i) => (
                      <td key={i} className="px-3 py-1.5 text-end">
                        <Amount v={v} zero="" />
                      </td>
                    ))}
                    <td className="px-3 py-1.5 text-end font-semibold">
                      <Amount v={l.total} />
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t bg-muted/40 font-semibold">
                  <td className="px-3 py-2">الإجمالي</td>
                  {pivot.colTotals.map((v, i) => (
                    <td key={i} className="px-3 py-2 text-end">
                      <Amount v={v} />
                    </td>
                  ))}
                  <td className="px-3 py-2 text-end">
                    <Amount v={pivot.total} />
                  </td>
                </tr>
              </tfoot>
            </table>
            <p className="px-3 py-2 text-xs text-muted-foreground">
              من الدفاتر: فيه كمان المصروفات اللي اتسجلت بقيد يدوي (زي المرتبات المستحقة والإهلاك).
            </p>
          </div>
        )
      ) : (
        <CentersPanel centers={data.data.costCenters} canManage={canManage} />
      )}
      {adding && accounts.data && data.data && (
        <ExpenseDialog
          accounts={accounts.data}
          centers={data.data.costCenters}
          from={adding.from ?? null}
          onClose={() => setAdding(null)}
        />
      )}
      {editing && accounts.data && data.data && (
        <RecurringDialog
          item={editing === "new" ? null : editing}
          accounts={accounts.data}
          centers={data.data.costCenters}
          onClose={() => setEditing(null)}
        />
      )}
      {cancelling && (
        <ActionDialog
          title={`إلغاء ${cancelling.ref}`}
          description="الفلوس بترجع للخزنة/البنك بسند عكسي بتاريخ النهارده، والمصروف يفضل ظاهر ومشطوب."
          submitLabel="إلغاء المصروف"
          destructive
          needReason
          onSubmit={async (reason) => {
            await reverseDocument(newKey(), cancelling.id, reason);
            toast.success("اتلغى");
            await refreshFinance(qc);
          }}
          onClose={() => setCancelling(null)}
        />
      )}
    </>
  );
}
