// «التحويلات» (finance → فلوس خارجة): the transfer officer's desk — approved requests to send, money suppliers owe
// back, and what was already sent. Owner 2026-12-05: the same look as the latest finance pages («إيصالات استلام
// نقدية»): header with actions, four cards, tabs, one filter bar, a sortable table with pages, and the request's details
// in a panel beside it. Same reads (`transfer_requests_list`, `transfer_requests_pay_by`, `supplier_balances_due`); paying
// is the existing `ExecuteDialog`, a supplier's refund the existing `RefundDialog`, «كل التفاصيل» the full `RequestCard`.
import { useMemo, useState, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowDown,
  ArrowLeftRight,
  ArrowUp,
  ArrowUpDown,
  Building2,
  CalendarClock,
  CalendarDays,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  CircleCheck,
  Clock,
  Download,
  ExternalLink,
  FileText,
  FilterX,
  Hash,
  Landmark,
  Link2,
  Loader2,
  Printer,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Undo2,
  User,
  Wallet,
  X,
  XCircle,
} from "lucide-react";
import { ErrorBox } from "@/components/app/ui";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { NoAccess, useDebounced } from "@/features/master-data/components";
import { useAuth } from "@/lib/auth";
import { dateAr } from "@/features/operations/model";
import { todayCairo } from "@/features/finance/model";
import { downloadText, toCsv } from "@/features/ledger/model";
import { PAGE_SIZES, pageOfList } from "@/features/cash-receipts/model";
import { LOOK_CSS, money, moneyLines, pageButtons } from "@/features/cash-receipts/look";
import {
  payByQuery,
  requestsQuery,
  supplierBalancesQuery,
  trKeys,
  type TransferRequest,
} from "@/features/transfer-requests/api";
import { ExecuteDialog, RefundDialog, RequestCard } from "@/features/transfer-requests/components";
import { cairoDay, payeeOf } from "@/features/transfer-requests/approvals";
import {
  PURPOSES,
  PURPOSE_ORDER,
  categoryLabel,
  purposeLabel,
} from "@/features/transfer-requests/model";
import {
  NO_TRANSFER_FILTERS,
  TABS,
  activeTransferFilters,
  dayOf,
  dueBack,
  filterTransfers,
  sortTransfers,
  sourceOf,
  transferKpis,
  transferState,
  type Tab,
  type TransferFilters,
  type TransferSort,
} from "./model";

export function TransfersPage({ tab, onTab }: { tab: Tab; onTab: (t: Tab) => void }) {
  const { allows } = useAuth();
  const canExecute = allows("transfer_requests.execute");
  const canSee = canExecute || allows("transfer_requests.approve");
  const qc = useQueryClient();
  const today = todayCairo();
  const [search, setSearch] = useState("");
  const q = useDebounced(search, 300).trim();
  const [f, setF] = useState<TransferFilters>(NO_TRANSFER_FILTERS);
  const [adv, setAdv] = useState(false);
  const [sort, setSort] = useState<TransferSort>({ key: "date", dir: "desc" });
  const [page, setPage] = useState(1);
  const [size, setSize] = useState(25);
  const [picked, setPicked] = useState<string | null>(null);
  const [full, setFull] = useState<TransferRequest | null>(null);
  const [act, setAct] = useState<{ kind: "execute" | "refund"; t: TransferRequest } | null>(null);

  const todo = useQuery({ ...requestsQuery("urgent", tab === "todo" ? q : ""), enabled: canSee });
  const refunds = useQuery({
    ...requestsQuery("refunds", tab === "refunds" ? q : ""),
    enabled: canSee,
  });
  const allKpi = useQuery({ ...requestsQuery("all", ""), enabled: canSee });
  const allQ = useQuery({ ...requestsQuery("all", q), enabled: canSee && tab === "done" && !!q });
  const balances = useQuery({ ...supplierBalancesQuery, enabled: canSee && tab === "refunds" });

  const list = tab === "todo" ? todo : tab === "refunds" ? refunds : q ? allQ : allKpi;
  const raw = useMemo(
    () =>
      tab === "done" ? (list.data ?? []).filter((t) => t.status === "executed") : (list.data ?? []),
    [list.data, tab],
  );
  const payBy = useQuery({
    ...payByQuery((todo.data ?? []).map((t) => t.id)),
    enabled: canSee && (todo.data?.length ?? 0) > 0,
  });
  const k = transferKpis(todo.data ?? [], refunds.data ?? [], allKpi.data ?? [], today);
  const sources = useMemo(
    () => [...new Set(raw.map(sourceOf))].sort((a, b) => a.localeCompare(b, "ar")),
    [raw],
  );
  const shown = useMemo(
    () => filterTransfers(raw, f, payBy.data, today),
    [raw, f, payBy.data, today],
  );
  const sorted = useMemo(() => sortTransfers(shown, sort, payBy.data), [shown, sort, payBy.data]);
  const pg = pageOfList(sorted, page, size);
  const totals = useMemo(() => {
    const m: Record<string, number> = {};
    for (const t of shown)
      m[t.currency] =
        Math.round(
          ((m[t.currency] ?? 0) + (tab === "refunds" ? dueBack(t) : Number(t.amount))) * 100,
        ) / 100;
    return m;
  }, [shown, tab]);
  const sel = picked ? (raw.find((t) => t.id === picked) ?? null) : null;

  if (!canSee) return <NoAccess what="التحويلات" />;

  const refresh = () => void qc.invalidateQueries({ queryKey: trKeys.all });
  const set = (patch: Partial<TransferFilters>) => {
    setF({ ...f, ...patch });
    setPage(1);
  };
  const go = (t: Tab) => {
    onTab(t);
    setPicked(null);
    setPage(1);
    setF(NO_TRANSFER_FILTERS);
  };
  const sortBy = (key: TransferSort["key"]) => {
    setSort((s) =>
      s.key === key
        ? { key, dir: s.dir === "asc" ? "desc" : "asc" }
        : { key, dir: key === "payBy" ? "asc" : "desc" },
    );
    setPage(1);
  };
  const SortIcon = ({ k: key }: { k: TransferSort["key"] }) =>
    sort.key !== key ? (
      <ArrowUpDown aria-hidden="true" />
    ) : sort.dir === "asc" ? (
      <ArrowUp aria-hidden="true" />
    ) : (
      <ArrowDown aria-hidden="true" />
    );

  const head = [
    "#",
    "رقم الطلب",
    tab === "done" ? "تاريخ التحويل" : "تاريخ الطلب",
    "النوع",
    "المستفيد",
    "البنك / الحساب",
    "الحجز / العميل",
    "من حساب",
    "طلبه",
    "الحالة",
    "العملة",
    "المبلغ",
    "رقم التحويل",
  ];
  const rowsOut = () =>
    sorted.map((t, i) => [
      i + 1,
      t.ref,
      dayOf(t),
      purposeLabel(t.purpose),
      payeeOf(t),
      [t.payee_bank, t.payee_account].filter(Boolean).join(" "),
      t.booking_ref ? `${t.booking_ref} ${t.booking_title ?? ""}`.trim() : (t.party_name ?? ""),
      sourceOf(t),
      t.requested_by_name ?? "",
      transferState(t).label,
      t.currency,
      tab === "refunds" ? dueBack(t) : Number(t.amount),
      t.transfer_ref ?? "",
    ]);
  const exportCsv = () =>
    downloadText(toCsv(head, rowsOut()), `التحويلات - ${TABS[tab]} - ${today}.csv`);
  const print = () =>
    printTable(
      `التحويلات — ${TABS[tab]}`,
      head,
      rowsOut().map((r) => r.map(String)),
    );

  const cardTab = (t: Tab) => () => go(t);

  return (
    <div className="vxcr vxtf" dir="rtl">
      <style>{LOOK_CSS + TF_CSS}</style>
      <div className={`vxcr-layout ${sel ? "has-panel" : ""}`}>
        {sel && (
          <TransferPanel
            t={sel}
            payBy={payBy.data?.get(sel.id)}
            today={today}
            canExecute={canExecute}
            onClose={() => setPicked(null)}
            onFull={() => setFull(sel)}
            onExecute={() => setAct({ kind: "execute", t: sel })}
            onRefund={() => setAct({ kind: "refund", t: sel })}
          />
        )}
        <div className="grid gap-[14px]">
          <header className="vxcr-head">
            <div>
              <h1 className="vxcr-title">
                <ArrowLeftRight aria-hidden="true" /> التحويلات
              </h1>
              <p className="vxcr-sub">
                الطلبات اللي المدير العام وافق عليها: حوّل الفلوس وسجّل رقم التحويل والإيصال، والطلب
                ينزل في «اتحولت».
              </p>
            </div>
            <div className="vxcr-actions">
              <button
                type="button"
                className="vxcr-btn"
                onClick={refresh}
                disabled={list.isFetching}
              >
                {list.isFetching ? <Loader2 className="animate-spin" /> : <RefreshCw />} تحديث
                البيانات
              </button>
              <button type="button" className="vxcr-btn" onClick={print} disabled={!sorted.length}>
                <Printer /> طباعة التقرير
              </button>
              <button
                type="button"
                className="vxcr-btn"
                onClick={exportCsv}
                disabled={!sorted.length}
              >
                <Download /> تصدير Excel
              </button>
            </div>
          </header>

          <section className="vxcr-kpis" aria-label="ملخص التحويلات">
            <button
              type="button"
              className={`vxcr-kpi tf-k ${tab === "todo" ? "main" : ""}`}
              onClick={cardTab("todo")}
            >
              <div className="h">
                مستني التحويل
                <span className="ic">
                  <Clock aria-hidden="true" />
                </span>
              </div>
              <div className="v num">{todo.data ? k.todo : "…"}</div>
              <span className="s">طلب معتمد من المدير العام</span>
            </button>
            <button type="button" className="vxcr-kpi tf-k" onClick={cardTab("todo")}>
              <div className="h">
                فلوس مستنية تتحول
                <span className="ic">
                  <Wallet aria-hidden="true" />
                </span>
              </div>
              <div className="v">{moneyLines(k.value)}</div>
              <span className="s">إجمالي الطلبات المعتمدة</span>
            </button>
            <button
              type="button"
              className={`vxcr-kpi tf-k ${tab === "done" ? "main" : ""}`}
              onClick={cardTab("done")}
            >
              <div className="h">
                اتحول النهارده
                <span className="ic">
                  <CheckCircle2 aria-hidden="true" />
                </span>
              </div>
              <div className="v num">{allKpi.data ? k.doneToday : "…"}</div>
              <span className="s">
                {Object.entries(k.todayValue).length
                  ? Object.entries(k.todayValue)
                      .map(([c, v]) => money(v, c))
                      .join(" + ")
                  : "لسه مفيش تحويل النهارده"}
              </span>
            </button>
            <button
              type="button"
              className={`vxcr-kpi tf-k ${tab === "refunds" ? "main" : ""}`}
              onClick={cardTab("refunds")}
            >
              <div className="h">
                مستحق يرجع من الموردين
                <span className="ic">
                  <Undo2 aria-hidden="true" />
                </span>
              </div>
              <div className="v">{moneyLines(k.back)}</div>
              <span className="s">
                <span className="num">{refunds.data ? k.refunds : "…"}</span> جدية حجز ملغي
              </span>
            </button>
          </section>

          <nav className="tf-tabs" aria-label="أقسام التحويلات">
            {(Object.keys(TABS) as Tab[]).map((t) => {
              const n = t === "todo" ? k.todo : t === "refunds" ? k.refunds : 0;
              return (
                <button
                  key={t}
                  type="button"
                  aria-current={t === tab ? "page" : undefined}
                  onClick={() => go(t)}
                >
                  {TABS[t]}
                  {n > 0 && <span className="n num">{n}</span>}
                </button>
              );
            })}
          </nav>

          <section className="vxcr-card vxcr-filters" aria-label="الفلاتر">
            <label className="vxcr-f" style={{ flex: "1 1 16rem" }}>
              بحث
              <span className="vxcr-in">
                <Search aria-hidden="true" />
                <input
                  value={search}
                  onChange={(e) => (setSearch(e.target.value), setPage(1))}
                  placeholder="رقم الطلب، المستفيد، العميل أو الحجز…"
                  aria-label="بحث في التحويلات"
                />
              </span>
            </label>
            <label className="vxcr-f">
              النوع
              <span className="vxcr-in" style={{ minWidth: 160 }}>
                <FileText aria-hidden="true" />
                <select value={f.purpose} onChange={(e) => set({ purpose: e.target.value })}>
                  <option value="">كل الأنواع</option>
                  {PURPOSE_ORDER.map((p) => (
                    <option key={p} value={p}>
                      {PURPOSES[p].label}
                    </option>
                  ))}
                </select>
              </span>
            </label>
            <label className="vxcr-f">
              من حساب
              <span className="vxcr-in" style={{ minWidth: 160 }}>
                <Landmark aria-hidden="true" />
                <select value={f.source} onChange={(e) => set({ source: e.target.value })}>
                  <option value="">كل الحسابات</option>
                  {sources.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </span>
            </label>
            <button
              type="button"
              className="vxcr-btn vxcr-more"
              onClick={() => setAdv((v) => !v)}
              aria-expanded={adv}
            >
              <SlidersHorizontal /> فلاتر أكتر
              {activeTransferFilters(f) ? ` (${activeTransferFilters(f)})` : ""}
            </button>
            <label className={`vxcr-f vxcr-adv ${adv ? "open" : ""}`}>
              من تاريخ
              <span className="vxcr-in">
                <CalendarDays aria-hidden="true" />
                <input
                  type="date"
                  dir="ltr"
                  value={f.from}
                  max={f.to || undefined}
                  onChange={(e) => set({ from: e.target.value })}
                />
              </span>
            </label>
            <label className={`vxcr-f vxcr-adv ${adv ? "open" : ""}`}>
              إلى تاريخ
              <span className="vxcr-in">
                <CalendarDays aria-hidden="true" />
                <input
                  type="date"
                  dir="ltr"
                  value={f.to}
                  min={f.from || undefined}
                  onChange={(e) => set({ to: e.target.value })}
                />
              </span>
            </label>
            {tab === "todo" && (
              <label className={`vxcr-f vxcr-adv tf-check ${adv ? "open" : ""}`}>
                <span>
                  <input
                    type="checkbox"
                    checked={f.late}
                    onChange={(e) => set({ late: e.target.checked })}
                  />{" "}
                  عدّى آخر ميعاد بس
                </span>
              </label>
            )}
            <button
              type="button"
              className="vxcr-btn ms-auto"
              disabled={!activeTransferFilters(f) && !search}
              onClick={() => (setF(NO_TRANSFER_FILTERS), setSearch(""), setPage(1))}
            >
              <FilterX /> مسح الفلاتر
            </button>
          </section>

          {tab === "refunds" && (
            <SupplierBalancesCard rows={balances.data ?? []} refunds={refunds.data ?? []} />
          )}

          <section className="vxcr-card" aria-label="قائمة التحويلات">
            <div className="vxcr-list-h">
              <b>
                <FileText aria-hidden="true" /> {TABS[tab]}{" "}
                <small>
                  (<span className="num">{sorted.length}</span> طلب)
                </small>
              </b>
              {Object.keys(totals).length > 0 && (
                <span className="tf-total">
                  الإجمالي:{" "}
                  {Object.entries(totals).map(([c, v]) => (
                    <b key={c} className="num">
                      {money(v, c)}
                    </b>
                  ))}
                </span>
              )}
            </div>
            {list.error ? (
              <div className="p-3">
                <ErrorBox error={list.error} />
              </div>
            ) : !list.data ? (
              <div className="vxcr-empty">
                <Loader2 className="mx-auto mb-2 size-6 animate-spin" aria-hidden="true" />
                بنجيب التحويلات…
              </div>
            ) : sorted.length === 0 ? (
              <div className="vxcr-empty">
                {raw.length
                  ? "مفيش طلبات بالفلاتر دي — غيّرها أو امسحها."
                  : tab === "todo"
                    ? "مفيش تحويلات مستنية — كل اللي وافق عليه المدير اتحوّل."
                    : tab === "refunds"
                      ? "مفيش جديات حجوزات ملغية مستنية ترجع."
                      : "لسه مفيش تحويلات."}
              </div>
            ) : (
              <>
                <div className="vxcr-tw">
                  <table className="vxcr-t">
                    <thead>
                      <tr>
                        <th scope="col">#</th>
                        <th scope="col">
                          <button type="button" onClick={() => sortBy("ref")}>
                            رقم الطلب <SortIcon k="ref" />
                          </button>
                        </th>
                        <th scope="col">
                          <button type="button" onClick={() => sortBy("date")}>
                            {tab === "done" ? "تاريخ التحويل" : "التاريخ"} <SortIcon k="date" />
                          </button>
                        </th>
                        <th scope="col">النوع</th>
                        <th scope="col">
                          <button type="button" onClick={() => sortBy("payee")}>
                            المستفيد <SortIcon k="payee" />
                          </button>
                        </th>
                        <th scope="col">الحجز / العميل</th>
                        <th scope="col">من حساب</th>
                        {tab === "todo" && (
                          <th scope="col">
                            <button type="button" onClick={() => sortBy("payBy")}>
                              آخر ميعاد <SortIcon k="payBy" />
                            </button>
                          </th>
                        )}
                        <th scope="col">
                          <button type="button" onClick={() => sortBy("amount")}>
                            {tab === "refunds" ? "يرجع" : "المبلغ"} <SortIcon k="amount" />
                          </button>
                        </th>
                        <th scope="col">الحالة</th>
                        <th scope="col">الإجراءات</th>
                      </tr>
                    </thead>
                    <tbody>
                      {pg.rows.map((t, i) => {
                        const st = transferState(t);
                        const by = payBy.data?.get(t.id);
                        return (
                          <tr
                            key={t.id}
                            aria-selected={picked === t.id}
                            onClick={() => setPicked(t.id)}
                          >
                            <td className="num">{pg.start + i + 1}</td>
                            <td>
                              <span className="ref num">{t.ref}</span>
                            </td>
                            <td className="whitespace-nowrap">{dateAr(dayOf(t))}</td>
                            <td style={{ fontSize: 12.5 }}>
                              {purposeLabel(t.purpose)}
                              {t.category && (
                                <div className="muted">{categoryLabel(t.category)}</div>
                              )}
                            </td>
                            <td>
                              <b className="cut" title={payeeOf(t)}>
                                {payeeOf(t)}
                              </b>
                              {t.payee_account && (
                                <div className="muted num cut">
                                  {t.payee_bank} {t.payee_account}
                                </div>
                              )}
                            </td>
                            <td style={{ fontSize: 12.5 }}>
                              {t.booking_ref ? (
                                <>
                                  <span className="num">{t.booking_ref}</span>
                                  <div className="muted cut">{t.booking_title}</div>
                                </>
                              ) : (
                                <span className="cut">{t.party_name || "—"}</span>
                              )}
                            </td>
                            <td className="muted" style={{ fontSize: 12.5 }}>
                              {sourceOf(t)}
                            </td>
                            {tab === "todo" && (
                              <td
                                className={`whitespace-nowrap ${by && by < today ? "tf-late" : ""}`}
                                style={{ fontSize: 12.5 }}
                              >
                                {by ? (
                                  <>
                                    {dateAr(by)}
                                    {by < today && <div>عدّى</div>}
                                  </>
                                ) : (
                                  <span className="muted">—</span>
                                )}
                              </td>
                            )}
                            <td className="amt num">
                              {money(tab === "refunds" ? dueBack(t) : Number(t.amount), t.currency)}
                            </td>
                            <td>
                              <span className={`vxcr-chip ${st.tone}`}>{st.short}</span>
                            </td>
                            <td onClick={(e) => e.stopPropagation()}>
                              <span className="tf-acts">
                                {canExecute && t.status === "approved" && !t.refund_due ? (
                                  <button
                                    type="button"
                                    className="vxcr-btn pri sm"
                                    onClick={() => setAct({ kind: "execute", t })}
                                  >
                                    <ArrowLeftRight /> حوّل
                                  </button>
                                ) : canExecute && t.refund_due ? (
                                  <button
                                    type="button"
                                    className="vxcr-btn sm"
                                    onClick={() => setAct({ kind: "refund", t })}
                                  >
                                    <Undo2 /> رجعت
                                  </button>
                                ) : null}
                                <button
                                  type="button"
                                  className="vxcr-dot"
                                  aria-label={`تفاصيل الطلب ${t.ref}`}
                                  onClick={() => setPicked(t.id)}
                                >
                                  ⋯
                                </button>
                              </span>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                <div className="vxcr-cards">
                  {pg.rows.map((t) => {
                    const st = transferState(t);
                    return (
                      <button
                        key={t.id}
                        type="button"
                        className="vxcr-mc"
                        onClick={() => setPicked(t.id)}
                      >
                        <span className="r1">
                          <span style={{ color: "var(--c-acc)", fontWeight: 800 }} className="num">
                            {t.ref}
                          </span>
                          <b className="num">
                            {money(tab === "refunds" ? dueBack(t) : Number(t.amount), t.currency)}
                          </b>
                        </span>
                        <span className="r1">
                          <span>{payeeOf(t)}</span>
                          <span style={{ color: "var(--c-tx2)", fontSize: 12 }}>
                            {dateAr(dayOf(t))}
                          </span>
                        </span>
                        <span className="r1">
                          <span style={{ color: "var(--c-tx2)", fontSize: 12 }}>
                            {purposeLabel(t.purpose)} · من {sourceOf(t)}
                          </span>
                          <span className={`vxcr-chip ${st.tone}`}>{st.short}</span>
                        </span>
                      </button>
                    );
                  })}
                </div>
                <div className="vxcr-foot">
                  <span className="text-sm">
                    إجمالي <span className="num">{sorted.length}</span> طلب · صفحة{" "}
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
        </div>
      </div>

      <Sheet open={!!full} onOpenChange={(o) => !o && setFull(null)}>
        <SheetContent side="left" className="w-full overflow-y-auto sm:max-w-lg">
          <SheetTitle className="sr-only">طلب التحويل {full?.ref}</SheetTitle>
          <SheetDescription className="sr-only">تفاصيل الطلب وحالته</SheetDescription>
          {full && (
            <div className="mt-6">
              <RequestCard t={full} canApprove={false} canExecute={canExecute} />
            </div>
          )}
        </SheetContent>
      </Sheet>
      {act?.kind === "execute" && (
        <ExecuteDialog t={act.t} onClose={() => setAct(null)} onDone={refresh} />
      )}
      {act?.kind === "refund" && (
        <RefundDialog t={act.t} onClose={() => setAct(null)} onDone={refresh} />
      )}
    </div>
  );
}

function TransferPanel({
  t,
  payBy,
  today,
  canExecute,
  onClose,
  onFull,
  onExecute,
  onRefund,
}: {
  t: TransferRequest;
  payBy: string | undefined;
  today: string;
  canExecute: boolean;
  onClose: () => void;
  onFull: () => void;
  onExecute: () => void;
  onRefund: () => void;
}) {
  const st = transferState(t);
  const amount = t.refund_due ? dueBack(t) : Number(t.amount);
  return (
    <aside className="vxcr-panel" aria-label={`تفاصيل الطلب ${t.ref}`}>
      <div className="ph">
        تفاصيل الطلب
        <button type="button" className="vxcr-dot" aria-label="اقفل التفاصيل" onClick={onClose}>
          <X className="size-4" />
        </button>
      </div>
      <div className="vxcr-box flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <ArrowLeftRight className="size-8" style={{ color: "var(--c-acc)" }} aria-hidden="true" />
          <div>
            <b className="num" style={{ fontSize: 17 }}>
              {t.ref}
            </b>
            <div style={{ fontSize: 12, color: "var(--c-tx2)" }}>
              {purposeLabel(t.purpose)}
              {t.category ? ` · ${categoryLabel(t.category)}` : ""}
            </div>
          </div>
        </div>
        <span className={`vxcr-chip ${st.tone}`}>
          {st.tone === "ok" ? (
            <CircleCheck className="size-3.5" />
          ) : st.tone === "wait" ? (
            <Clock className="size-3.5" />
          ) : (
            <XCircle className="size-3.5" />
          )}
          {st.label}
        </span>
      </div>
      <div className="vxcr-box flex items-center justify-between">
        <div>
          <div style={{ fontSize: 12.5, color: "var(--c-tx2)" }}>
            {t.refund_due ? "المستحق يرجع" : "المبلغ"}
          </div>
          <b className="num" style={{ fontSize: 24 }}>
            {money(amount, t.currency)}
          </b>
          {t.refund_due && Number(t.amount) !== amount && (
            <div className="num" style={{ fontSize: 11.5, color: "var(--c-tx2)" }}>
              من جدية {money(Number(t.amount), t.currency)}
            </div>
          )}
        </div>
        <Wallet className="size-9" style={{ color: "var(--c-acc)" }} aria-hidden="true" />
      </div>
      {payBy && t.status === "approved" && (
        <div className={`vxcr-box tf-payby ${payBy < today ? "late" : ""}`}>
          <CalendarClock className="size-4" aria-hidden="true" /> آخر ميعاد للتحويل {dateAr(payBy)}
          {payBy < today ? " — عدّى" : ""}
        </div>
      )}
      <div className="vxcr-sec">
        <h4>
          <User aria-hidden="true" /> المستفيد
        </h4>
        <dl className="vxcr-kv">
          <dt>الاسم</dt>
          <dd>{payeeOf(t)}</dd>
          {t.payee_bank && (
            <>
              <dt>
                <Building2 aria-hidden="true" /> البنك
              </dt>
              <dd>{t.payee_bank}</dd>
            </>
          )}
          {t.payee_account && (
            <>
              <dt>
                <Hash aria-hidden="true" /> رقم الحساب
              </dt>
              <dd className="num">{t.payee_account}</dd>
            </>
          )}
        </dl>
      </div>
      <div className="vxcr-sec">
        <h4>
          <FileText aria-hidden="true" /> بيانات الطلب
        </h4>
        <dl className="vxcr-kv">
          <dt>
            <CalendarDays aria-hidden="true" /> تاريخ الطلب
          </dt>
          <dd>{dateAr(cairoDay(t.created_at))}</dd>
          <dt>
            <User aria-hidden="true" /> طلبه
          </dt>
          <dd>
            {t.requested_by_name || "—"}
            {t.department ? (
              <div style={{ fontSize: 11.5, color: "var(--c-tx2)" }}>{t.department}</div>
            ) : null}
          </dd>
          <dt>
            <Landmark aria-hidden="true" /> من حساب
          </dt>
          <dd>{sourceOf(t)}</dd>
          {t.decided_at && (
            <>
              <dt>
                <CheckCircle2 aria-hidden="true" /> اعتمده
              </dt>
              <dd>
                {t.decided_by_name || "المدير العام"}
                <div style={{ fontSize: 11.5, color: "var(--c-tx2)" }}>
                  {dateAr(cairoDay(t.decided_at))}
                </div>
              </dd>
            </>
          )}
          {t.decision_note && (
            <>
              <dt>ملاحظة المدير</dt>
              <dd>{t.decision_note}</dd>
            </>
          )}
          {t.description && (
            <>
              <dt>البيان</dt>
              <dd style={{ fontWeight: 500, whiteSpace: "pre-line" }}>{t.description}</dd>
            </>
          )}
        </dl>
      </div>
      {t.status === "executed" && (
        <div className="vxcr-sec">
          <h4>
            <CircleCheck aria-hidden="true" /> التحويل
          </h4>
          <dl className="vxcr-kv">
            <dt>اتحول يوم</dt>
            <dd>{dateAr(cairoDay(t.executed_at))}</dd>
            {t.executed_by_name && (
              <>
                <dt>حوّله</dt>
                <dd>{t.executed_by_name}</dd>
              </>
            )}
            {t.paid_from && (
              <>
                <dt>اتدفع من</dt>
                <dd>{t.paid_from}</dd>
              </>
            )}
            {t.transfer_ref && (
              <>
                <dt>رقم التحويل</dt>
                <dd className="num">{t.transfer_ref}</dd>
              </>
            )}
            {t.document_ref && (
              <>
                <dt>المستند</dt>
                <dd className="num">{t.document_ref}</dd>
              </>
            )}
          </dl>
        </div>
      )}
      {(t.reservation_id || t.party_id) && (
        <div className="vxcr-sec">
          <h4>
            <Link2 aria-hidden="true" /> الارتباطات
          </h4>
          <dl className="vxcr-kv">
            {t.reservation_id && (
              <Row label="الحجز">
                <Link
                  to="/booking-stages"
                  search={{ open: t.reservation_id } as never}
                  className="inline-flex items-center gap-1"
                  style={{ color: "var(--c-acc)" }}
                >
                  <span className="num">{t.booking_ref}</span> <ExternalLink className="size-3.5" />
                </Link>
                {t.booking_title && (
                  <div style={{ fontSize: 11.5, color: "var(--c-tx2)" }}>{t.booking_title}</div>
                )}
              </Row>
            )}
            {t.party_id && t.party_name && (
              <Row label={t.purpose === "customer_withdrawal" ? "العميل" : "المورد"}>
                <Link
                  to={t.purpose === "customer_withdrawal" ? "/customer" : "/suppliers"}
                  search={{ id: t.party_id } as never}
                  style={{ color: "var(--c-acc)" }}
                >
                  {t.party_name}
                </Link>
              </Row>
            )}
          </dl>
        </div>
      )}
      <div className="acts">
        <button
          type="button"
          className={`vxcr-btn ${canExecute && (t.status === "approved" || t.refund_due) ? "" : "wide"}`}
          onClick={onFull}
        >
          <FileText /> كل التفاصيل
        </button>
        {canExecute && t.status === "approved" && !t.refund_due && (
          <button type="button" className="vxcr-btn pri" onClick={onExecute}>
            <ArrowLeftRight /> حوّل وسجّل
          </button>
        )}
        {canExecute && t.refund_due && (
          <button type="button" className="vxcr-btn pri" onClick={onRefund}>
            <Undo2 /> الفلوس رجعت
          </button>
        )}
      </div>
    </aside>
  );
}

function SupplierBalancesCard({
  rows,
  refunds,
}: {
  rows: {
    supplier_id: string;
    supplier: string;
    currency: string;
    balance: number;
    last_offset: string | null;
  }[];
  refunds: readonly TransferRequest[];
}) {
  if (!rows.length) return null;
  const inDeposits = (id: string, cur: string) =>
    refunds
      .filter((t) => t.party_id === id && t.currency === cur && t.refund_due)
      .reduce((s, t) => s + dueBack(t), 0);
  return (
    <section className="vxcr-card" aria-label="رصيدنا عند الموردين">
      <div className="vxcr-list-h">
        <b>
          <Wallet aria-hidden="true" /> رصيدنا عند الموردين{" "}
          <small>
            (<span className="num">{rows.length}</span>)
          </small>
        </b>
      </div>
      <p className="tf-note">
        فلوس دفعناها للمورد أكتر من تكلفة حجوزاته دلوقتي (حجز اتعدل أو اتلغى). السيستم بيخصمها لوحده
        من أول حجز جديد يتبعت للمورد ده، أو تسجّل إنها رجعت من صفحة المورد («رجعلنا»).
      </p>
      <div className="vxcr-tw" style={{ display: "block" }}>
        <table className="vxcr-t">
          <thead>
            <tr>
              <th scope="col">المورد</th>
              <th scope="col">رصيدنا عنده</th>
              <th scope="col">ملاحظة</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const dep = inDeposits(r.supplier_id, r.currency);
              return (
                <tr key={`${r.supplier_id}-${r.currency}`}>
                  <td>
                    <Link
                      to="/suppliers"
                      search={{ id: r.supplier_id } as never}
                      style={{ color: "var(--c-acc)", fontWeight: 700 }}
                    >
                      {r.supplier}
                    </Link>
                  </td>
                  <td className="amt num" style={{ color: "var(--c-ok)" }}>
                    {money(r.balance, r.currency)}
                  </td>
                  <td className="muted">
                    {dep > 0.005 && <>منها {money(dep, r.currency)} جدية حجز ملغي (تحت) · </>}
                    {r.last_offset
                      ? `آخر خصم تلقائي ${dateAr(r.last_offset.slice(0, 10))}`
                      : "لسه ماتخصمش منه حاجة"}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <>
      <dt>{label}</dt>
      <dd>{children}</dd>
    </>
  );
}

const esc = (s: string) =>
  s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] ?? c);

function printTable(title: string, head: string[], rows: string[][]) {
  const w = window.open("", "_blank");
  if (!w) return;
  w.document.write(
    `<!doctype html><html dir="rtl" lang="ar"><head><meta charset="utf-8"><title>${esc(title)}</title>` +
      `<style>@page{size:A4 landscape;margin:12mm}body{font-family:"Cairo",Tahoma,sans-serif;color:#132c30}h1{font-size:18px;margin:0 0 10px}` +
      `table{width:100%;border-collapse:collapse;font-size:11px}th{background:#0a6f64;color:#fff;padding:6px;text-align:start}` +
      `td{padding:5px 6px;border-bottom:1px solid #d6e3e4}</style></head><body><h1>${esc(title)} — ${esc(dateAr(todayCairo()))}</h1>` +
      `<table><thead><tr>${head.map((h) => `<th>${esc(h)}</th>`).join("")}</tr></thead><tbody>${rows
        .map((r) => `<tr>${r.map((c) => `<td>${esc(c)}</td>`).join("")}</tr>`)
        .join(
          "",
        )}</tbody></table><script>window.onload=function(){window.print()}</script></body></html>`,
  );
  w.document.close();
}

const TF_CSS = `
.vxtf .tf-k{all:unset;box-sizing:border-box;cursor:pointer;display:flex;flex-direction:column;gap:6px;padding:14px 16px;border-radius:12px;border:1px solid var(--c-ln);background:linear-gradient(180deg,var(--c-sf),var(--c-sf2))}
.vxtf .tf-k.main{border:1.5px solid var(--c-acc);box-shadow:0 0 22px var(--c-glow)}
.vxtf .tf-k:focus-visible{outline:2px solid var(--c-acc);outline-offset:2px}
.vxtf .tf-k:hover{border-color:var(--c-acc)}
.tf-tabs{display:flex;gap:6px;overflow-x:auto;padding:4px;border:1px solid var(--c-ln);border-radius:12px;background:var(--c-sf);width:fit-content;max-width:100%}
.tf-tabs button{all:unset;box-sizing:border-box;cursor:pointer;display:inline-flex;align-items:center;gap:8px;height:38px;padding:0 16px;border-radius:9px;font-size:13.5px;font-weight:700;color:var(--c-tx2);white-space:nowrap}
.tf-tabs button:hover{color:var(--c-tx);background:var(--c-hover)}
.tf-tabs button[aria-current=page]{background:var(--c-acc);color:var(--c-acc-fg)}
.tf-tabs button:focus-visible{outline:2px solid var(--c-acc);outline-offset:1px}
.tf-tabs .n{min-width:20px;padding:0 6px;border-radius:999px;font-size:11.5px;text-align:center;background:color-mix(in oklab,var(--c-bad) 18%,transparent);color:var(--c-bad)}
.tf-tabs button[aria-current=page] .n{background:rgba(0,0,0,.18);color:inherit}
.vxtf .tf-total{font-size:12.5px;color:var(--c-tx2);display:inline-flex;flex-wrap:wrap;gap:4px 10px;align-items:center}
.vxtf .tf-total b{color:var(--c-tx)}
.vxtf .vxcr-list-h{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px}
.vxtf .tf-acts{display:inline-flex;align-items:center;gap:6px}
.vxtf .vxcr-btn.sm{height:32px;padding:0 10px;font-size:12.5px}
.vxtf .vxcr-btn.sm svg{width:15px;height:15px}
.vxtf .tf-late{color:var(--c-bad);font-weight:700}
.vxtf .tf-payby{display:flex;align-items:center;gap:8px;font-size:13px;font-weight:700}
.vxtf .tf-payby.late{color:var(--c-bad);border-color:color-mix(in oklab,var(--c-bad) 45%,transparent)}
.vxtf .tf-check span{display:inline-flex;align-items:center;gap:6px;height:38px;font-size:12.5px;color:var(--c-tx)}
.vxtf .tf-check input{accent-color:var(--c-acc)}
.vxtf .vxcr-chip{white-space:nowrap}
@media(max-width:767px){.vxtf .vxcr-kpi .v{font-size:17px}.tf-tabs{width:100%}.tf-tabs button{flex:1 1 0;justify-content:center;padding:0 8px;font-size:12.5px}}
.vxtf .tf-note{padding:0 14px 8px;font-size:12px;color:var(--c-tx2)}
`;
