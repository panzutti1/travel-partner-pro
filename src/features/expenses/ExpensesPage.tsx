// «المصروفات» (`/company-expenses`) in the look of the latest finance pages (owner 2026-12-05: «وبرده المصروفات
// ظبطها»): header with actions, four cards (vs the window just before), tabs, one filter bar, a sortable table with
// pages and the expense in a panel beside it; the fixed monthly expenses, the item × cost-centre report and the cost
// centres keep their data and rules. Same reads (`expenses_overview`, `expense_report`, ledger accounts); a new expense is
// the existing `ExpenseDialog`, cancelling the existing reversal (reason required), fixed ones `RecurringDialog`.
import { useMemo, useState, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  BarChart3,
  CalendarClock,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  CircleCheck,
  Coins,
  Download,
  FileText,
  FilterX,
  Hash,
  Landmark,
  Layers,
  Loader2,
  Pencil,
  Plus,
  Printer,
  Receipt,
  RefreshCw,
  Repeat,
  Search,
  SlidersHorizontal,
  Tag,
  User,
  Vault,
  Wallet,
  X,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";
import { ErrorBox } from "@/components/app/ui";
import { NoAccess } from "@/features/master-data/components";
import { ActionDialog } from "@/features/operations/components";
import { useAuth } from "@/lib/auth";
import { dateAr } from "@/features/operations/model";
import { newKey, todayCairo } from "@/features/finance/model";
import { accountsQuery } from "@/features/ledger/api";
import { ALL_CUR, curLabel, downloadText, monthStart, toCsv } from "@/features/ledger/model";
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
} from "@/features/finance-controls/components";
import { pivotExpenses } from "@/features/finance-controls/model";
import { PAGE_SIZES, pageOfList, prevWindow } from "@/features/cash-receipts/model";
import { Change, LOOK_CSS, money, moneyLines, pageButtons } from "@/features/cash-receipts/look";
import {
  NO_EXPENSE_FILTERS,
  activeExpenseFilters,
  applyExpenseFilters,
  dueRecurring,
  expenseKpis,
  expenseWhy,
  sortExpenses,
  type ExpenseFilters,
  type ExpenseSort,
} from "./model";

export type ExpenseTab = "list" | "recurring" | "report" | "centers";
export const EXPENSE_TABS: Record<ExpenseTab, string> = {
  list: "المصروفات",
  recurring: "مصروفات ثابتة كل شهر",
  report: "حسب البند ومركز التكلفة",
  centers: "مراكز التكلفة",
};

type Search = { tab?: ExpenseTab; from?: string; to?: string; cur?: string };

export function ExpensesPage({
  search,
  go,
}: {
  search: Search;
  go: (p: Record<string, string | undefined>) => void;
}) {
  const { allows } = useAuth();
  const can = allows("finance.view");
  const canManage = allows("expenses.manage");
  const qc = useQueryClient();
  const today = todayCairo();
  const tab: ExpenseTab = search.tab ?? "list";
  const from = search.from ?? monthStart(today);
  const to = search.to ?? today;
  const cur = search.cur ?? ALL_CUR;
  const data = useQuery({ ...expensesQuery(from, to), enabled: can });
  const prev = prevWindow(from, to);
  const before = useQuery({
    ...expensesQuery(prev?.from ?? "", prev?.to ?? ""),
    enabled: can && !!prev,
  });
  const accounts = useQuery({ ...accountsQuery("", cur), enabled: can });
  const report = useQuery({
    ...expenseReportQuery(from, to, cur),
    enabled: can && tab === "report",
  });
  const [f, setF] = useState<ExpenseFilters>(NO_EXPENSE_FILTERS);
  const [adv, setAdv] = useState(false);
  const [sort, setSort] = useState<ExpenseSort>({ key: "date", dir: "desc" });
  const [page, setPage] = useState(1);
  const [size, setSize] = useState(25);
  const [picked, setPicked] = useState<string | null>(null);
  const [adding, setAdding] = useState<{ from?: Recurring } | null>(null);
  const [editing, setEditing] = useState<Recurring | null | "new">(null);
  const [cancelling, setCancelling] = useState<Expense | null>(null);
  const [busy, setBusy] = useState(false);

  const accName = useMemo(() => {
    const m = new Map((accounts.data ?? []).map((a) => [a.id, `${a.code} ${a.name}`]));
    return (id: string) => m.get(id) ?? "";
  }, [accounts.data]);
  const centerName = useMemo(
    () => new Map((data.data?.costCenters ?? []).map((c) => [c.id, c.name])),
    [data.data],
  );
  const all = data.data?.expenses ?? [];
  const list = useMemo(() => applyExpenseFilters(all, f, cur, accName), [all, f, cur, accName]);
  const prevList = useMemo(
    () => applyExpenseFilters(before.data?.expenses ?? [], f, cur, accName),
    [before.data, f, cur, accName],
  );
  const k = expenseKpis(list);
  const kb = expenseKpis(prevList);
  const due = dueRecurring(data.data?.recurring ?? []);
  const sorted = useMemo(() => sortExpenses(list, sort), [list, sort]);
  const pg = pageOfList(sorted, page, size);
  const pivot = useMemo(() => pivotExpenses(report.data ?? []), [report.data]);
  const currencies = useMemo(() => [...new Set(all.map((e) => e.currency))].sort(), [all]);
  const usedAccounts = useMemo(
    () =>
      [...new Set(all.map((e) => e.account_id))]
        .map((id) => ({ id, name: accName(id) || "—" }))
        .sort((a, b) => a.name.localeCompare(b.name, "ar")),
    [all, accName],
  );
  const cashes = useMemo(
    () => [...new Set(all.map((e) => e.cash_account_name))].filter(Boolean).sort(),
    [all],
  );
  const sel = picked ? (all.find((e) => e.id === picked) ?? null) : null;

  if (!can) return <NoAccess what="المصروفات" />;

  const set = (patch: Partial<ExpenseFilters>) => {
    setF({ ...f, ...patch });
    setPage(1);
  };
  const sortBy = (key: ExpenseSort["key"]) => {
    setSort((s) =>
      s.key === key ? { key, dir: s.dir === "asc" ? "desc" : "asc" } : { key, dir: "desc" },
    );
    setPage(1);
  };
  const SortIcon = ({ k: key }: { k: ExpenseSort["key"] }) =>
    sort.key !== key ? (
      <ArrowUpDown aria-hidden="true" />
    ) : sort.dir === "asc" ? (
      <ArrowUp aria-hidden="true" />
    ) : (
      <ArrowDown aria-hidden="true" />
    );
  const refresh = () => void refreshFinance(qc);

  const listHead = [
    "#",
    "التاريخ",
    "رقم السند",
    "البند",
    "مركز التكلفة",
    "اتدفع لمين",
    "البيان",
    "اتدفع من",
    "سجّله",
    "الحالة",
    "العملة",
    "المبلغ",
  ];
  const listRows = () =>
    sorted.map((e, i) => [
      i + 1,
      e.doc_date,
      e.ref,
      accName(e.account_id),
      e.cost_center_name ?? "",
      e.payee,
      expenseWhy(e),
      e.cash_account_name,
      e.created_by_name ?? "",
      e.status === "reversed" ? "ملغي" : "مسجّل",
      e.currency,
      e.amount,
    ]);
  const reportHead = () => [
    "البند",
    ...pivot.cols.map((c) => (c ? (centerName.get(c) ?? c) : "بدون مركز")),
    "الإجمالي",
  ];
  const reportRows = () => [
    ...pivot.lines.map((l) => [accName(l.account) || l.account, ...l.cells, l.total]),
    ["الإجمالي", ...pivot.colTotals, pivot.total],
  ];
  const exportCsv = () => {
    setBusy(true);
    try {
      if (tab === "report")
        downloadText(toCsv(reportHead(), reportRows()), `المصروفات حسب البند ${from} - ${to}.csv`);
      else downloadText(toCsv(listHead, listRows()), `المصروفات ${from} - ${to}.csv`);
    } finally {
      setBusy(false);
    }
  };
  const print = () =>
    tab === "report"
      ? printTable(
          `المصروفات حسب البند ومركز التكلفة — ${curLabel(cur)}`,
          from,
          to,
          reportHead(),
          reportRows().map((r) => r.map(String)),
        )
      : printTable(
          "المصروفات",
          from,
          to,
          listHead,
          listRows().map((r) => r.map(String)),
        );
  const exportable =
    tab === "report" ? pivot.lines.length > 0 : tab === "list" && sorted.length > 0;

  return (
    <div className="vxcr vxex" dir="rtl">
      <style>{LOOK_CSS + EX_CSS}</style>
      <div className={`vxcr-layout ${sel && tab === "list" ? "has-panel" : ""}`}>
        {sel && tab === "list" && (
          <ExpensePanel
            e={sel}
            account={accName(sel.account_id)}
            canManage={canManage}
            onClose={() => setPicked(null)}
            onCancel={() => setCancelling(sel)}
          />
        )}
        <div className="grid gap-[14px]">
          <header className="vxcr-head">
            <div>
              <h1 className="vxcr-title">
                <Coins aria-hidden="true" /> المصروفات
              </h1>
              <p className="vxcr-sub">
                كل اللي الشركة بتصرفه: إيجار، مرتبات، إعلانات، مأموريات… كل مصروف على بند ومركز
                تكلفة، والدفاتر بتتسجل لوحدها. المصروفات اللي اتدفعت بطلب تحويل بتظهر هنا كمان.
              </p>
            </div>
            <div className="vxcr-actions">
              <button
                type="button"
                className="vxcr-btn"
                onClick={refresh}
                disabled={data.isFetching}
              >
                {data.isFetching ? <Loader2 className="animate-spin" /> : <RefreshCw />} تحديث
                البيانات
              </button>
              <button type="button" className="vxcr-btn" disabled={!exportable} onClick={print}>
                <Printer /> طباعة التقرير
              </button>
              <button
                type="button"
                className="vxcr-btn"
                disabled={!exportable || busy}
                onClick={exportCsv}
              >
                <Download /> تصدير Excel
              </button>
              {canManage && (
                <button
                  type="button"
                  className="vxcr-btn pri"
                  disabled={!accounts.data || !data.data}
                  onClick={() => setAdding({})}
                >
                  <Plus /> مصروف جديد
                </button>
              )}
            </div>
          </header>

          <section className="vxcr-kpis" aria-label="ملخص المصروفات">
            <div className="vxcr-kpi main">
              <div className="h">
                إجمالي المصروفات خلال الفترة
                <span className="ic">
                  <Wallet aria-hidden="true" />
                </span>
              </div>
              <div className="v">
                {data.data ? moneyLines(k.total) : <span className="num">…</span>}
              </div>
              <Change now={k.total.EGP ?? 0} before={prev ? (kb.total.EGP ?? 0) : undefined} />
            </div>
            <div className="vxcr-kpi">
              <div className="h">
                عدد المصروفات
                <span className="ic">
                  <Layers aria-hidden="true" />
                </span>
              </div>
              <div className="v num">{data.data ? k.count : "…"}</div>
              <Change now={k.count} before={prev ? kb.count : undefined} />
            </div>
            <div className="vxcr-kpi">
              <div className="h">
                أكبر بند صرف
                <span className="ic">
                  <BarChart3 aria-hidden="true" />
                </span>
              </div>
              <div className="v">
                {k.top ? (
                  <span className="num">{money(k.top.amount, "EGP")}</span>
                ) : (
                  <span className="num">—</span>
                )}
              </div>
              <span className="s">
                {k.top ? accName(k.top.account) || "—" : "مفيش مصروفات بالجنيه"}
              </span>
            </div>
            <button
              type="button"
              className={`vxcr-kpi ex-k ${due.count ? "warn" : ""}`}
              onClick={() => go({ tab: "recurring" })}
            >
              <div className="h">
                مصروفات ثابتة مستحقة الشهر ده
                <span className="ic">
                  <CalendarClock aria-hidden="true" />
                </span>
              </div>
              <div className="v">
                {due.count ? moneyLines(due.total) : <span className="num">0</span>}
              </div>
              <span className="s">
                {due.count ? `${due.count} مصروف لسه ما اتدفعش` : "كله اتدفع الشهر ده"}
              </span>
            </button>
          </section>

          {due.count > 0 && canManage && tab !== "recurring" && (
            <div className="vxcr-card ex-due">
              <CalendarClock aria-hidden="true" />
              <b>مستحق الشهر ده:</b>
              {due.items.map((r) => (
                <button key={r.id} type="button" onClick={() => setAdding({ from: r })}>
                  {r.name} <span className="num">({money(r.amount, r.currency)})</span>
                </button>
              ))}
            </div>
          )}

          <nav className="ex-tabs" aria-label="أقسام المصروفات">
            {(Object.keys(EXPENSE_TABS) as ExpenseTab[]).map((t) => (
              <button
                key={t}
                type="button"
                aria-current={t === tab ? "page" : undefined}
                onClick={() => (go({ tab: t }), setPicked(null))}
              >
                {EXPENSE_TABS[t]}
                {t === "recurring" && due.count > 0 && <span className="n num">{due.count}</span>}
              </button>
            ))}
          </nav>

          {(tab === "list" || tab === "report") && (
            <section className="vxcr-card vxcr-filters" aria-label="الفلاتر">
              <label className="vxcr-f">
                من
                <span className="vxcr-in">
                  <CalendarDays aria-hidden="true" />
                  <input
                    type="date"
                    dir="ltr"
                    value={from}
                    max={to}
                    onChange={(e) => (go({ from: e.target.value || undefined }), setPage(1))}
                  />
                </span>
              </label>
              <label className="vxcr-f">
                إلى
                <span className="vxcr-in">
                  <CalendarDays aria-hidden="true" />
                  <input
                    type="date"
                    dir="ltr"
                    value={to}
                    min={from}
                    onChange={(e) => (go({ to: e.target.value || undefined }), setPage(1))}
                  />
                </span>
              </label>
              <label className="vxcr-f">
                العملة
                <span className="vxcr-in" style={{ minWidth: 140 }}>
                  <Coins aria-hidden="true" />
                  <select value={cur} onChange={(e) => (go({ cur: e.target.value }), setPage(1))}>
                    <option value={ALL_CUR}>
                      {tab === "report" ? "كل العملات بالجنيه" : "كل العملات"}
                    </option>
                    {[...new Set(["EGP", ...currencies])].map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </span>
              </label>
              {tab === "list" && (
                <>
                  <label className="vxcr-f" style={{ flex: "1 1 14rem" }}>
                    بحث
                    <span className="vxcr-in">
                      <Search aria-hidden="true" />
                      <input
                        value={f.q}
                        onChange={(e) => set({ q: e.target.value })}
                        placeholder="رقم السند، اتدفع لمين، البيان…"
                      />
                    </span>
                  </label>
                  <button
                    type="button"
                    className="vxcr-btn vxcr-more"
                    onClick={() => setAdv((v) => !v)}
                    aria-expanded={adv}
                  >
                    <SlidersHorizontal /> فلاتر أكتر
                    {activeExpenseFilters(f) ? ` (${activeExpenseFilters(f)})` : ""}
                  </button>
                  <label className={`vxcr-f vxcr-adv ${adv ? "open" : ""}`}>
                    البند
                    <span className="vxcr-in" style={{ minWidth: 180 }}>
                      <Tag aria-hidden="true" />
                      <select value={f.account} onChange={(e) => set({ account: e.target.value })}>
                        <option value="">كل البنود</option>
                        {usedAccounts.map((a) => (
                          <option key={a.id} value={a.id}>
                            {a.name}
                          </option>
                        ))}
                      </select>
                    </span>
                  </label>
                  <label className={`vxcr-f vxcr-adv ${adv ? "open" : ""}`}>
                    مركز التكلفة
                    <span className="vxcr-in" style={{ minWidth: 150 }}>
                      <Landmark aria-hidden="true" />
                      <select value={f.center} onChange={(e) => set({ center: e.target.value })}>
                        <option value="">كل المراكز</option>
                        <option value="-">بدون مركز</option>
                        {(data.data?.costCenters ?? []).map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name}
                          </option>
                        ))}
                      </select>
                    </span>
                  </label>
                  <label className={`vxcr-f vxcr-adv ${adv ? "open" : ""}`}>
                    اتدفع من
                    <span className="vxcr-in" style={{ minWidth: 150 }}>
                      <Vault aria-hidden="true" />
                      <select value={f.cash} onChange={(e) => set({ cash: e.target.value })}>
                        <option value="">كل الخزن والحسابات</option>
                        {cashes.map((c) => (
                          <option key={c} value={c}>
                            {c}
                          </option>
                        ))}
                      </select>
                    </span>
                  </label>
                  <label className={`vxcr-f vxcr-adv ${adv ? "open" : ""}`}>
                    الحالة
                    <span className="vxcr-in" style={{ minWidth: 120 }}>
                      <FileText aria-hidden="true" />
                      <select
                        value={f.status}
                        onChange={(e) =>
                          set({ status: e.target.value as ExpenseFilters["status"] })
                        }
                      >
                        <option value="">الكل</option>
                        <option value="posted">مسجّل</option>
                        <option value="reversed">ملغي</option>
                      </select>
                    </span>
                  </label>
                  <button
                    type="button"
                    className="vxcr-btn ms-auto"
                    disabled={!activeExpenseFilters(f)}
                    onClick={() => (setF(NO_EXPENSE_FILTERS), setPage(1))}
                  >
                    <FilterX /> مسح الفلاتر
                  </button>
                </>
              )}
            </section>
          )}

          {data.error ? (
            <ErrorBox error={data.error} />
          ) : !data.data || !accounts.data ? (
            <div className="vxcr-card vxcr-empty">
              <Loader2 className="mx-auto mb-2 size-6 animate-spin" aria-hidden="true" />
              جارٍ تحميل المصروفات…
            </div>
          ) : tab === "list" ? (
            <section className="vxcr-card" aria-label="قائمة المصروفات">
              <div className="vxcr-list-h">
                <b>
                  <FileText aria-hidden="true" /> قائمة المصروفات{" "}
                  <small>
                    (<span className="num">{sorted.length}</span> مصروف
                    {k.cancelled ? ` · منهم ${k.cancelled} ملغي` : ""})
                  </small>
                </b>
              </div>
              {sorted.length === 0 ? (
                <div className="vxcr-empty">
                  {all.length
                    ? "مفيش مصروفات بالفلاتر دي — غيّرها أو امسحها."
                    : "مفيش مصروفات في الفترة دي."}
                </div>
              ) : (
                <>
                  <div className="vxcr-tw">
                    <table className="vxcr-t">
                      <thead>
                        <tr>
                          <th scope="col">#</th>
                          <th scope="col">
                            <button type="button" onClick={() => sortBy("date")}>
                              التاريخ <SortIcon k="date" />
                            </button>
                          </th>
                          <th scope="col">
                            <button type="button" onClick={() => sortBy("ref")}>
                              رقم السند <SortIcon k="ref" />
                            </button>
                          </th>
                          <th scope="col">البند</th>
                          <th scope="col">مركز التكلفة</th>
                          <th scope="col">البيان / اتدفع لمين</th>
                          <th scope="col">اتدفع من</th>
                          <th scope="col">
                            <button type="button" onClick={() => sortBy("amount")}>
                              المبلغ <SortIcon k="amount" />
                            </button>
                          </th>
                          <th scope="col">الإجراءات</th>
                        </tr>
                      </thead>
                      <tbody>
                        {pg.rows.map((e, i) => (
                          <tr
                            key={e.id}
                            aria-selected={picked === e.id}
                            className={e.status === "reversed" ? "rev" : ""}
                            onClick={() => setPicked(e.id)}
                          >
                            <td className="num">{pg.start + i + 1}</td>
                            <td className="whitespace-nowrap">{dateAr(e.doc_date)}</td>
                            <td>
                              <span className="ref num">{e.ref}</span>
                              {e.status === "reversed" && <div className="vxcr-chip bad">ملغي</div>}
                            </td>
                            <td style={{ fontSize: 12.5 }}>
                              <span className="cut">{accName(e.account_id) || "—"}</span>
                            </td>
                            <td className="muted" style={{ fontSize: 12.5 }}>
                              {e.cost_center_name ?? "—"}
                            </td>
                            <td>
                              <span className="cut" title={expenseWhy(e)}>
                                {expenseWhy(e)}
                              </span>
                              <div className="muted cut">
                                {e.payee}
                                {e.request_ref ? ` · طلب ${e.request_ref}` : ""}
                              </div>
                            </td>
                            <td className="muted" style={{ fontSize: 12.5 }}>
                              {e.cash_account_name}
                            </td>
                            <td className="amt num">{money(e.amount, e.currency)}</td>
                            <td onClick={(ev) => ev.stopPropagation()}>
                              <span className="ex-acts">
                                {canManage && e.status !== "reversed" && (
                                  <button
                                    type="button"
                                    className="vxcr-dot bad"
                                    aria-label={`إلغاء ${e.ref}`}
                                    title="إلغاء المصروف"
                                    onClick={() => setCancelling(e)}
                                  >
                                    <XCircle className="size-4" />
                                  </button>
                                )}
                                <button
                                  type="button"
                                  className="vxcr-dot"
                                  aria-label={`تفاصيل ${e.ref}`}
                                  onClick={() => setPicked(e.id)}
                                >
                                  ⋯
                                </button>
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <div className="vxcr-cards">
                    {pg.rows.map((e) => (
                      <button
                        key={e.id}
                        type="button"
                        className="vxcr-mc"
                        onClick={() => setPicked(e.id)}
                      >
                        <span className="r1">
                          <span style={{ color: "var(--c-acc)", fontWeight: 800 }} className="num">
                            {e.ref}
                          </span>
                          <b className="num">{money(e.amount, e.currency)}</b>
                        </span>
                        <span className="r1">
                          <span>{accName(e.account_id) || "—"}</span>
                          <span style={{ color: "var(--c-tx2)", fontSize: 12 }}>
                            {dateAr(e.doc_date)}
                          </span>
                        </span>
                        <span style={{ color: "var(--c-tx2)", fontSize: 12 }}>
                          {expenseWhy(e)} · {e.cash_account_name}
                        </span>
                        {e.status === "reversed" && <span className="vxcr-chip bad">ملغي</span>}
                      </button>
                    ))}
                  </div>
                  <div className="vxcr-foot">
                    <span className="text-sm">
                      إجمالي <span className="num">{sorted.length}</span> مصروف · صفحة{" "}
                      <span className="num">{pg.page}</span> من{" "}
                      <span className="num">{pg.pages}</span>
                    </span>
                    <nav className="vxcr-pages" aria-label="الصفحات">
                      <button
                        type="button"
                        className="vxcr-pg"
                        aria-label="الصفحة اللي قبل"
                        disabled={pg.page <= 1}
                        onClick={() => setPage(pg.page - 1)}
                      >
                        <ChevronRight className="size-4" />
                      </button>
                      {pageButtons(pg.page, pg.pages).map((p, i) =>
                        p === 0 ? (
                          <span key={`gap${i}`} className="px-1">
                            …
                          </span>
                        ) : (
                          <button
                            key={p}
                            type="button"
                            className="vxcr-pg num"
                            aria-current={p === pg.page ? "page" : undefined}
                            onClick={() => setPage(p)}
                          >
                            {p}
                          </button>
                        ),
                      )}
                      <button
                        type="button"
                        className="vxcr-pg"
                        aria-label="الصفحة اللي بعد"
                        disabled={pg.page >= pg.pages}
                        onClick={() => setPage(pg.page + 1)}
                      >
                        <ChevronLeft className="size-4" />
                      </button>
                    </nav>
                    <label className="flex items-center gap-2 text-sm">
                      لكل صفحة
                      <span className="vxcr-in" style={{ width: 84 }}>
                        <select
                          value={size}
                          onChange={(e) => (setSize(Number(e.target.value)), setPage(1))}
                        >
                          {PAGE_SIZES.map((n) => (
                            <option key={n} value={n}>
                              {n}
                            </option>
                          ))}
                        </select>
                      </span>
                    </label>
                  </div>
                </>
              )}
            </section>
          ) : tab === "recurring" ? (
            <section className="vxcr-card" aria-label="مصروفات ثابتة كل شهر">
              <div className="vxcr-list-h">
                <b>
                  <Repeat aria-hidden="true" /> مصروفات ثابتة كل شهر{" "}
                  <small>
                    (<span className="num">{data.data.recurring.length}</span>)
                  </small>
                </b>
                {canManage && (
                  <button type="button" className="vxcr-btn" onClick={() => setEditing("new")}>
                    <Plus /> مصروف ثابت جديد
                  </button>
                )}
              </div>
              {data.data.recurring.length === 0 ? (
                <div className="vxcr-empty">
                  سجّل الإيجار والإنترنت وأي حاجة بتتدفع كل شهر، وهتظهر لك أول كل شهر.
                </div>
              ) : (
                <div className="vxcr-tw ex-always">
                  <table className="vxcr-t">
                    <thead>
                      <tr>
                        <th scope="col">الاسم</th>
                        <th scope="col">البند / مركز التكلفة</th>
                        <th scope="col">يوم الدفع</th>
                        <th scope="col">من</th>
                        <th scope="col">المبلغ</th>
                        <th scope="col">الحالة</th>
                        <th scope="col">الإجراءات</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.data.recurring.map((r) => (
                        <tr key={r.id} className={!r.is_active ? "rev" : ""}>
                          <td>
                            <b>{r.name}</b>
                            {r.payee && <div className="muted">{r.payee}</div>}
                          </td>
                          <td style={{ fontSize: 12.5 }}>
                            {accName(r.expense_account_id) || "—"}
                            {r.cost_center_id && (
                              <div className="muted">{centerName.get(r.cost_center_id) ?? ""}</div>
                            )}
                          </td>
                          <td className="whitespace-nowrap">
                            يوم <span className="num">{r.day_of_month}</span>
                          </td>
                          <td className="muted" style={{ fontSize: 12.5 }}>
                            {r.cash_account_name}
                          </td>
                          <td className="amt num">{money(r.amount, r.currency)}</td>
                          <td>
                            {!r.is_active ? (
                              <span className="vxcr-chip bad">موقوف</span>
                            ) : r.due ? (
                              <span className="vxcr-chip wait">مستحق</span>
                            ) : (
                              <span className="vxcr-chip ok">اتدفع الشهر ده</span>
                            )}
                          </td>
                          <td>
                            <span className="ex-acts">
                              {canManage && r.is_active && r.due && (
                                <button
                                  type="button"
                                  className="vxcr-btn pri sm"
                                  onClick={() => setAdding({ from: r })}
                                >
                                  <Wallet /> ادفع
                                </button>
                              )}
                              {canManage && (
                                <button
                                  type="button"
                                  className="vxcr-dot"
                                  aria-label={`تعديل ${r.name}`}
                                  onClick={() => setEditing(r)}
                                >
                                  <Pencil className="size-4" />
                                </button>
                              )}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          ) : tab === "report" ? (
            <section className="vxcr-card" aria-label="حسب البند ومركز التكلفة">
              <div className="vxcr-list-h">
                <b>
                  <BarChart3 aria-hidden="true" /> حسب البند ومركز التكلفة{" "}
                  <small>({curLabel(cur)})</small>
                </b>
              </div>
              {report.error ? (
                <div className="p-3">
                  <ErrorBox error={report.error} />
                </div>
              ) : !report.data ? (
                <div className="vxcr-empty">
                  <Loader2 className="mx-auto mb-2 size-6 animate-spin" aria-hidden="true" />
                  جارٍ تجهيز التقرير…
                </div>
              ) : pivot.lines.length === 0 ? (
                <div className="vxcr-empty">مفيش مصروفات في الفترة دي.</div>
              ) : (
                <>
                  <div className="vxcr-tw ex-always">
                    <table className="vxcr-t ex-rep">
                      <thead>
                        <tr>
                          <th scope="col">البند</th>
                          {pivot.cols.map((c) => (
                            <th key={c} scope="col">
                              {c ? (centerName.get(c) ?? "—") : "بدون مركز"}
                            </th>
                          ))}
                          <th scope="col">الإجمالي</th>
                        </tr>
                      </thead>
                      <tbody>
                        {pivot.lines.map((l) => (
                          <tr key={l.account}>
                            <td>
                              <b>{accName(l.account) || "—"}</b>
                            </td>
                            {l.cells.map((v, i) => (
                              <td key={i} className="num">
                                {v ? fmt(v) : ""}
                              </td>
                            ))}
                            <td className="amt num">{fmt(l.total)}</td>
                          </tr>
                        ))}
                        <tr className="ex-total">
                          <td>الإجمالي</td>
                          {pivot.colTotals.map((v, i) => (
                            <td key={i} className="num">
                              {fmt(v)}
                            </td>
                          ))}
                          <td className="amt num">{fmt(pivot.total)}</td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                  <p className="ex-note">
                    من الدفاتر: فيه كمان المصروفات اللي اتسجلت بقيد يدوي (زي المرتبات المستحقة
                    والإهلاك).
                  </p>
                </>
              )}
            </section>
          ) : (
            <section className="vxcr-card ex-centers" aria-label="مراكز التكلفة">
              <CentersPanel centers={data.data.costCenters} canManage={canManage} />
            </section>
          )}
        </div>
      </div>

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
    </div>
  );
}

const fmt = (v: number) =>
  v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function ExpensePanel({
  e,
  account,
  canManage,
  onClose,
  onCancel,
}: {
  e: Expense;
  account: string;
  canManage: boolean;
  onClose: () => void;
  onCancel: () => void;
}) {
  const rev = e.status === "reversed";
  const receipt = e.receipt_path || e.request_receipt || "";
  return (
    <aside className="vxcr-panel" aria-label={`تفاصيل المصروف ${e.ref}`}>
      <div className="ph">
        تفاصيل المصروف
        <button type="button" className="vxcr-dot" aria-label="اقفل التفاصيل" onClick={onClose}>
          <X className="size-4" />
        </button>
      </div>
      <div className="vxcr-box flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Receipt className="size-8" style={{ color: "var(--c-acc)" }} aria-hidden="true" />
          <div>
            <b className="num" style={{ fontSize: 17 }}>
              {e.ref}
            </b>
            <div style={{ fontSize: 12, color: "var(--c-tx2)" }}>{account || "مصروف"}</div>
          </div>
        </div>
        <span className={`vxcr-chip ${rev ? "bad" : "ok"}`}>
          {rev ? <XCircle className="size-3.5" /> : <CircleCheck className="size-3.5" />}
          {rev ? "ملغي" : "مسجّل"}
        </span>
      </div>
      <div className="vxcr-box flex items-center justify-between">
        <div>
          <div style={{ fontSize: 12.5, color: "var(--c-tx2)" }}>المبلغ</div>
          <b className="num" style={{ fontSize: 24 }}>
            {money(e.amount, e.currency)}
          </b>
        </div>
        <Wallet className="size-9" style={{ color: "var(--c-acc)" }} aria-hidden="true" />
      </div>
      <div className="vxcr-sec">
        <h4>
          <FileText aria-hidden="true" /> بيانات المصروف
        </h4>
        <dl className="vxcr-kv">
          <Row icon={<Hash aria-hidden="true" />} label="رقم السند">
            <span className="num">{e.ref}</span>
          </Row>
          <Row icon={<CalendarDays aria-hidden="true" />} label="التاريخ">
            {dateAr(e.doc_date)}
          </Row>
          <Row icon={<Tag aria-hidden="true" />} label="البند">
            {account || "—"}
          </Row>
          <Row icon={<Landmark aria-hidden="true" />} label="مركز التكلفة">
            {e.cost_center_name ?? "—"}
          </Row>
          <Row icon={<User aria-hidden="true" />} label="اتدفع لمين">
            {e.payee || "—"}
          </Row>
          <Row icon={<Vault aria-hidden="true" />} label="اتدفع من">
            {e.cash_account_name || "—"}
          </Row>
          {e.created_by_name && (
            <Row icon={<User aria-hidden="true" />} label="سجّله">
              {e.created_by_name}
            </Row>
          )}
          {e.request_ref && (
            <Row icon={<FileText aria-hidden="true" />} label="طلب التحويل">
              <span className="num">{e.request_ref}</span>
            </Row>
          )}
        </dl>
      </div>
      {(e.notes || e.request_text) && (
        <div className="vxcr-sec">
          <h4>
            <FileText aria-hidden="true" /> البيان
          </h4>
          <p style={{ padding: "10px 12px", fontSize: 13, whiteSpace: "pre-line" }}>
            {e.notes}
            {e.notes && e.request_text && e.request_text !== e.notes ? "\n" : ""}
            {e.request_text && e.request_text !== e.notes ? e.request_text : ""}
          </p>
        </div>
      )}
      <div className="vxcr-sec">
        <h4>
          <Receipt aria-hidden="true" /> الإيصال
        </h4>
        <div style={{ padding: "10px 12px" }}>
          {receipt ? (
            <FileLink path={receipt} label="افتح الإيصال" />
          ) : (
            <span style={{ fontSize: 12.5, color: "var(--c-tx2)" }}>مفيش إيصال متسجل</span>
          )}
        </div>
      </div>
      {canManage && !rev && (
        <div className="acts">
          <button type="button" className="vxcr-btn wide ex-cancel" onClick={onCancel}>
            <XCircle /> إلغاء المصروف (سند عكسي)
          </button>
        </div>
      )}
    </aside>
  );
}

function Row({ icon, label, children }: { icon: ReactNode; label: string; children: ReactNode }) {
  return (
    <>
      <dt>
        {icon} {label}
      </dt>
      <dd>{children}</dd>
    </>
  );
}

const esc = (s: string) =>
  s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] ?? c);

function printTable(title: string, from: string, to: string, head: string[], rows: string[][]) {
  const w = window.open("", "_blank");
  if (!w) return;
  w.document.write(
    `<!doctype html><html dir="rtl" lang="ar"><head><meta charset="utf-8"><title>${esc(title)}</title>` +
      `<style>@page{size:A4 landscape;margin:12mm}body{font-family:"Cairo",Tahoma,sans-serif;color:#132c30}h1{font-size:18px;margin:0 0 4px}p{margin:0 0 10px;color:#5a7275;font-size:12px}` +
      `table{width:100%;border-collapse:collapse;font-size:11px}th{background:#0a6f64;color:#fff;padding:6px;text-align:start}` +
      `td{padding:5px 6px;border-bottom:1px solid #d6e3e4}</style></head><body><h1>${esc(title)}</h1><p>من ${esc(from)} إلى ${esc(to)}</p>` +
      `<table><thead><tr>${head.map((h) => `<th>${esc(h)}</th>`).join("")}</tr></thead><tbody>${rows
        .map((r) => `<tr>${r.map((c) => `<td>${esc(c)}</td>`).join("")}</tr>`)
        .join(
          "",
        )}</tbody></table><script>window.onload=function(){window.print()}</script></body></html>`,
  );
  w.document.close();
}

const EX_CSS = `
.vxex .ex-k{all:unset;box-sizing:border-box;cursor:pointer;display:flex;flex-direction:column;gap:6px;padding:14px 16px;border-radius:12px;border:1px solid var(--c-ln);background:linear-gradient(180deg,var(--c-sf),var(--c-sf2))}
.vxex .ex-k:hover{border-color:var(--c-acc)}
.vxex .ex-k:focus-visible{outline:2px solid var(--c-acc);outline-offset:2px}
.vxex .ex-k.warn{border-color:color-mix(in oklab,var(--c-warn) 55%,transparent)}
.vxex .ex-k.warn .v{color:var(--c-warn)}
.vxex .ex-due{display:flex;flex-wrap:wrap;align-items:center;gap:6px 12px;padding:10px 14px;font-size:13px;border-color:color-mix(in oklab,var(--c-warn) 50%,transparent)}
.vxex .ex-due svg{width:18px;height:18px;color:var(--c-warn)}
.vxex .ex-due button{all:unset;cursor:pointer;color:var(--c-acc);font-weight:700;text-decoration:underline;text-underline-offset:3px}
.ex-tabs{display:flex;gap:6px;overflow-x:auto;padding:4px;border:1px solid var(--c-ln);border-radius:12px;background:var(--c-sf);width:fit-content;max-width:100%}
.ex-tabs button{all:unset;box-sizing:border-box;cursor:pointer;display:inline-flex;align-items:center;gap:8px;height:38px;padding:0 16px;border-radius:9px;font-size:13.5px;font-weight:700;color:var(--c-tx2);white-space:nowrap}
.ex-tabs button:hover{color:var(--c-tx);background:var(--c-hover)}
.ex-tabs button[aria-current=page]{background:var(--c-acc);color:var(--c-acc-fg)}
.ex-tabs button:focus-visible{outline:2px solid var(--c-acc);outline-offset:1px}
.ex-tabs .n{min-width:20px;padding:0 6px;border-radius:999px;font-size:11.5px;text-align:center;background:color-mix(in oklab,var(--c-warn) 22%,transparent);color:var(--c-warn)}
.ex-tabs button[aria-current=page] .n{background:rgba(0,0,0,.18);color:inherit}
.vxex .vxcr-list-h{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px}
.vxex .ex-acts{display:inline-flex;align-items:center;gap:6px}
.vxex .vxcr-dot.bad{color:var(--c-bad);border-color:color-mix(in oklab,var(--c-bad) 45%,transparent)}
.vxex .vxcr-btn.sm{height:32px;padding:0 10px;font-size:12.5px}
.vxex .vxcr-btn.sm svg{width:15px;height:15px}
.vxex .ex-cancel{color:var(--c-bad);border-color:color-mix(in oklab,var(--c-bad) 50%,transparent)}
.vxex .ex-rep th:not(:first-child),.vxex .ex-rep td:not(:first-child){text-align:left}
.vxex .ex-total td{font-weight:800;background:var(--c-sf2)}
.vxex .ex-note{padding:8px 14px 12px;font-size:12px;color:var(--c-tx2)}
.vxex .ex-centers{padding:14px;font-family:inherit}
.vxex .vxcr-chip{white-space:nowrap}
@media(max-width:767px){.vxex .ex-always{display:block;overflow-x:auto}.vxex .vxcr-kpi .v{font-size:17px}.ex-tabs{width:100%}.ex-tabs button{padding:0 10px;font-size:12.5px}}
`;
