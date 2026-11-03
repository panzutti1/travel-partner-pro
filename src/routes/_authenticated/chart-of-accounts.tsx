import { useMemo, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { ChevronDown, Download, Pencil, Plus } from "lucide-react";
import { cn } from "@/lib/utils";
import { useAuth } from "@/lib/auth";
import { Button } from "@/components/ui/button";
import { ErrorBox, Loading, PageHeader } from "@/components/app/ui";
import { NoAccess } from "@/features/master-data/components";
import { todayCairo } from "@/features/finance/model";
import { accountsQuery } from "@/features/ledger/api";
import { AccountDialog, Amount, PeriodBar } from "@/features/ledger/components";
import {
  TYPE_LABEL,
  buildTree,
  downloadText,
  flatten,
  natural,
  readLedgerSearch,
  toCsv,
  type Account,
  type AccountType,
  ALL_CUR,
  curLabel,
} from "@/features/ledger/model";

// «دليل الحسابات»: the chart as a tree with each account's balance on a date.
export const Route = createFileRoute("/_authenticated/chart-of-accounts")({
  validateSearch: readLedgerSearch,
  head: () => ({
    meta: [
      { title: "دليل الحسابات — Valley X" },
      { name: "description", content: "شجرة الحسابات ورصيد كل حساب." },
    ],
  }),
  component: ChartPage,
});

function ChartPage() {
  const { allows } = useAuth();
  const can = allows("finance.view");
  const canManage = allows("ledger.manage");
  const s = Route.useSearch();
  const navigate = Route.useNavigate();
  const today = todayCairo();
  const to = s.to ?? today;
  const cur = s.cur ?? ALL_CUR;
  const accounts = useQuery({ ...accountsQuery(to, cur), enabled: can });
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [dialog, setDialog] = useState<{ account?: Account; group?: Account } | null>(null);
  const tree = useMemo(() => buildTree(accounts.data ?? []), [accounts.data]);
  const rows = useMemo(() => flatten(tree, collapsed), [tree, collapsed]);
  if (!can) return <NoAccess what="دليل الحسابات" />;

  const toggle = (id: string) =>
    setCollapsed((c) => {
      const n = new Set(c);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  const exportCsv = () =>
    downloadText(
      toCsv(
        ["الكود", "الحساب", "النوع", "مجموعة", "الرصيد", "عدد الحركات"],
        flatten(tree).map((n) => [
          n.code,
          "  ".repeat(n.depth) + n.name,
          TYPE_LABEL[n.type as AccountType] ?? n.type,
          n.is_group ? "نعم" : "",
          natural(n.type, n.total),
          n.is_group ? "" : n.lines,
        ]),
      ),
      `دليل الحسابات ${to}.csv`,
    );

  return (
    <>
      <PageHeader
        title="دليل الحسابات"
        description="الحسابات مقسمة مجموعات، ورصيد كل مجموعة هو مجموع اللي تحتها. الخزن والبنوك بتتضاف لوحدها من «الخزن والحسابات البنكية». اضغط على حساب تشوف حركته."
        actions={
          <Button variant="outline" onClick={exportCsv} disabled={!accounts.data}>
            <Download className="size-4" /> Excel
          </Button>
        }
      />
      <PeriodBar
        asOf
        to={to}
        currency={cur}
        onChange={(p) =>
          void navigate({
            search: (o) => ({
              ...o,
              ...(p.to ? { to: p.to } : {}),
              ...(p.currency ? { cur: p.currency } : {}),
            }),
          })
        }
      />
      {accounts.error ? (
        <ErrorBox error={accounts.error} />
      ) : !accounts.data ? (
        <Loading label="جارٍ تحميل دليل الحسابات" />
      ) : (
        <div className="vx-card overflow-x-auto">
          <table className="w-full min-w-[640px] text-sm">
            <thead className="bg-muted/50 text-xs text-muted-foreground">
              <tr>
                <th className="px-3 py-2 text-start font-medium">الحساب</th>
                <th className="px-3 py-2 text-start font-medium">النوع</th>
                <th className="px-3 py-2 text-end font-medium">الرصيد</th>
                {canManage && <th className="w-24 px-3 py-2" />}
              </tr>
            </thead>
            <tbody>
              {rows.map((n) => (
                <tr
                  key={n.id}
                  className={cn(
                    "border-t",
                    n.depth === 0 && "bg-muted/30 font-semibold",
                    !n.is_active && "text-muted-foreground line-through",
                  )}
                >
                  <td className="px-3 py-1.5">
                    <div
                      className="flex items-center gap-1.5"
                      style={{ paddingInlineStart: `${n.depth * 1.25}rem` }}
                    >
                      {n.is_group ? (
                        <button
                          type="button"
                          onClick={() => toggle(n.id)}
                          aria-label={collapsed.has(n.id) ? `افتح ${n.name}` : `اقفل ${n.name}`}
                          className="grid size-5 place-items-center rounded hover:bg-muted"
                        >
                          <ChevronDown
                            className={cn(
                              "size-3.5 transition-transform",
                              collapsed.has(n.id) && "ltr:-rotate-90 rtl:rotate-90",
                            )}
                          />
                        </button>
                      ) : (
                        <span className="size-5" />
                      )}
                      <span dir="ltr" className="w-14 shrink-0 text-xs text-muted-foreground">
                        {n.code}
                      </span>
                      {n.is_group ? (
                        <span className={n.depth === 0 ? "" : "font-medium"}>{n.name}</span>
                      ) : (
                        <Link
                          to="/account-ledger"
                          search={{ account: n.id, cur }}
                          className="hover:text-primary hover:underline"
                        >
                          {n.name}
                        </Link>
                      )}
                      {n.system_key && !n.is_group && (
                        <span className="rounded bg-muted px-1.5 text-[0.65rem] text-muted-foreground">
                          تلقائي
                        </span>
                      )}
                    </div>
                  </td>
                  <td className="px-3 py-1.5 text-xs text-muted-foreground">
                    {n.depth === 0 ? TYPE_LABEL[n.type as AccountType] : ""}
                  </td>
                  <td className="px-3 py-1.5 text-end">
                    <Amount
                      v={natural(n.type, n.total)}
                      className={n.is_group ? "font-semibold" : ""}
                    />
                  </td>
                  {canManage && (
                    <td className="px-2 py-1 text-end">
                      <div className="flex justify-end gap-0.5">
                        {n.is_group && !n.system_key?.startsWith("cash") && (
                          <Button
                            size="icon"
                            variant="ghost"
                            className="size-7"
                            aria-label={`حساب جديد تحت ${n.name}`}
                            title="حساب جديد تحته"
                            onClick={() => setDialog({ group: n })}
                          >
                            <Plus className="size-3.5" />
                          </Button>
                        )}
                        <Button
                          size="icon"
                          variant="ghost"
                          className="size-7"
                          aria-label={`تعديل ${n.name}`}
                          title="تعديل"
                          onClick={() => setDialog({ account: n })}
                        >
                          <Pencil className="size-3.5" />
                        </Button>
                      </div>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {dialog && accounts.data && (
        <AccountDialog
          account={dialog.account ?? null}
          group={dialog.group ?? null}
          accounts={accounts.data}
          onClose={() => setDialog(null)}
        />
      )}
    </>
  );
}
