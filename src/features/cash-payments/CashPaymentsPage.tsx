// «إيصالات صرف نقدية» (finance → فلوس خارجة): every money-out of a cashbox, each with its cash disbursement receipt.
// Owner 2026-12-05: the same look as «إيصالات استلام نقدية» — header with actions, four cards from the real payments
// (vs the window just before), one filter bar, a sortable table with 10 / 25 / 50 / 100 rows a page, and the details in
// a panel beside it. Same read (`cash_payments`), same receipt paper; «صرف جديد» opens the existing forms (each with its
// own permission); nothing here writes money. Posted money is never edited (only reversed elsewhere).
import { useMemo, useState, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Banknote,
  BarChart3,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  CircleCheck,
  Download,
  ExternalLink,
  FileText,
  FilterX,
  Hash,
  Layers,
  Link2,
  Loader2,
  Phone,
  Plus,
  Printer,
  RefreshCw,
  Search,
  SlidersHorizontal,
  User,
  Vault,
  Wallet,
  X,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";
import { Link } from "@tanstack/react-router";
import { ErrorBox } from "@/components/app/ui";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { NoAccess } from "@/features/master-data/components";
import { useAuth } from "@/lib/auth";
import { dateAr } from "@/features/operations/model";
import { todayCairo } from "@/features/finance/model";
import { NEW_DOC_TITLES, NewDocumentDialog, type NewDocKind } from "@/features/finance/components";
import { useCompany } from "@/features/company/api";
import { PAGE_SIZES, pageOfList, prevWindow } from "@/features/cash-receipts/model";
import {
  Change,
  LOOK_CSS as CSS,
  money,
  moneyLines,
  pageButtons,
} from "@/features/cash-receipts/look";
import { cashPaymentsQuery } from "./api";
import { CashPaymentDialog } from "./CashPaymentDialog";
import {
  NO_PAYMENT_FILTERS,
  PAYMENT_KIND,
  activePaymentFilters,
  applyPaymentFilters,
  paymentFor,
  paymentKpis,
  paymentState,
  paymentTotals,
  sortPayments,
  type CashPayment,
  type PaymentFilters,
  type PaymentSort,
} from "./model";
import { paymentsXlsx, printPaymentsReport } from "./export";

export function CashPaymentsPage() {
  const { allows } = useAuth();
  const can = allows("finance.view") || allows("receipts.create");
  const qc = useQueryClient();
  const company = useCompany();
  const today = todayCairo();
  const [from, setFrom] = useState(`${today.slice(0, 8)}01`);
  const [to, setTo] = useState(today);
  const [f, setF] = useState<PaymentFilters>(NO_PAYMENT_FILTERS);
  const [sort, setSort] = useState<PaymentSort>({ key: "date", dir: "desc" });
  const [page, setPage] = useState(1);
  const [size, setSize] = useState(25);
  const [picked, setPicked] = useState<string | null>(null);
  const [paper, setPaper] = useState<CashPayment | null>(null);
  const [creating, setCreating] = useState<NewDocKind | null>(null);
  const [adv, setAdv] = useState(false);
  const [busy, setBusy] = useState(false);
  const kinds: { kind: NewDocKind; show: boolean }[] = [
    { kind: "supplier_payment", show: allows("supplier_payments.create") },
    { kind: "customer_refund", show: allows("receipts.create") },
  ];
  const canExpense = allows("finance.view");
  const canCreate = kinds.some((k) => k.show) || canExpense;

  const data = useQuery({ ...cashPaymentsQuery({ from, to }), enabled: can });
  const prev = prevWindow(from, to);
  const before = useQuery({
    ...cashPaymentsQuery({ from: prev?.from ?? "", to: prev?.to ?? "" }),
    enabled: can && !!prev,
  });
  const all = data.data ?? [];
  const accounts = useMemo(
    () => [...new Set(all.map((r) => r.account))].filter(Boolean).sort(),
    [all],
  );
  const staff = useMemo(
    () =>
      [...new Set(all.map((r) => r.by ?? ""))]
        .filter(Boolean)
        .sort((a, b) => a.localeCompare(b, "ar")),
    [all],
  );
  const list = useMemo(() => applyPaymentFilters(all, f), [all, f]);
  const prevList = useMemo(() => applyPaymentFilters(before.data ?? [], f), [before.data, f]);
  const k = paymentKpis(list);
  const kb = paymentKpis(prevList);
  // the treasury card: the one picked, else the one that paid out the most in the period
  const byAccount = useMemo(() => {
    const live = applyPaymentFilters(all, { ...f, account: "" }).filter(
      (r) => r.status === "posted",
    );
    if (f.account)
      return { name: f.account, total: paymentTotals(live.filter((r) => r.account === f.account)) };
    const m = new Map<string, number>();
    for (const r of live)
      if (r.currency === "EGP") m.set(r.account, (m.get(r.account) ?? 0) + r.amount);
    const top = [...m.entries()].sort((a, b) => b[1] - a[1])[0];
    return top
      ? { name: top[0], total: paymentTotals(live.filter((r) => r.account === top[0])) }
      : null;
  }, [all, f]);
  const sorted = useMemo(() => sortPayments(list, sort), [list, sort]);
  const pg = pageOfList(sorted, page, size);
  const sel = picked ? (all.find((r) => r.id === picked) ?? null) : null;

  const set = (patch: Partial<PaymentFilters>) => {
    setF({ ...f, ...patch });
    setPage(1);
  };
  const sortBy = (key: PaymentSort["key"]) => {
    setSort((s) =>
      s.key === key ? { key, dir: s.dir === "asc" ? "desc" : "asc" } : { key, dir: "desc" },
    );
    setPage(1);
  };
  const refresh = () => void qc.invalidateQueries({ queryKey: ["hb", "cash-payments"] });
  const excel = async () => {
    setBusy(true);
    try {
      const blob = await paymentsXlsx(sorted, { from, to, company: company.name });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `Cash-Payments-${from}-${to}.xlsx`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "تعذر تجهيز ملف Excel");
    } finally {
      setBusy(false);
    }
  };

  if (!can) return <NoAccess what="إيصالات صرف النقدية" />;

  const SortIcon = ({ k: key }: { k: PaymentSort["key"] }) =>
    sort.key !== key ? (
      <ArrowUpDown aria-hidden="true" />
    ) : sort.dir === "asc" ? (
      <ArrowUp aria-hidden="true" />
    ) : (
      <ArrowDown aria-hidden="true" />
    );

  return (
    <div className="vxcr" dir="rtl">
      <style>{CSS}</style>
      <div className={`vxcr-layout ${sel ? "has-panel" : ""}`}>
        {sel && (
          <PaymentPanel r={sel} onClose={() => setPicked(null)} onPaper={() => setPaper(sel)} />
        )}
        <div className="grid gap-[14px]">
          <header className="vxcr-head">
            <div>
              <h1 className="vxcr-title">
                <Banknote aria-hidden="true" /> إيصالات صرف نقدية
              </h1>
              <p className="vxcr-sub">
                كل فلوس خرجت من خزنة كاش — دفعات للموردين أو مصروفات ومرتبات أو استرداد لعميل — ولكل
                واحدة إيصال صرف يتطبع ويتوقّع عليه المستلم.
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
              <button
                type="button"
                className="vxcr-btn"
                disabled={!sorted.length}
                onClick={() => printPaymentsReport(sorted, { from, to, company: company.name })}
              >
                <Printer /> طباعة التقرير
              </button>
              <button
                type="button"
                className="vxcr-btn"
                disabled={!sorted.length || busy}
                onClick={excel}
              >
                {busy ? <Loader2 className="animate-spin" /> : <Download />} تصدير Excel
              </button>
              {canCreate && (
                <DropdownMenu dir="rtl">
                  <DropdownMenuTrigger asChild>
                    <button type="button" className="vxcr-btn pri">
                      <Plus /> صرف جديد
                    </button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="start" className="min-w-56">
                    {kinds
                      .filter((x) => x.show)
                      .map((x) => (
                        <DropdownMenuItem key={x.kind} onSelect={() => setCreating(x.kind)}>
                          {NEW_DOC_TITLES[x.kind]}
                        </DropdownMenuItem>
                      ))}
                    {canExpense && (
                      <DropdownMenuItem asChild>
                        <Link to="/company-expenses">مصروف / مرتب (صفحة المصروفات)</Link>
                      </DropdownMenuItem>
                    )}
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
            </div>
          </header>

          <section className="vxcr-kpis" aria-label="ملخص المدفوعات">
            <div className="vxcr-kpi main">
              <div className="h">
                إجمالي المدفوعات خلال الفترة
                <span className="ic">
                  <Wallet aria-hidden="true" />
                </span>
              </div>
              <div className="v">{moneyLines(k.total)}</div>
              <Change now={k.total.EGP ?? 0} before={kb.total.EGP} />
            </div>
            <div className="vxcr-kpi">
              <div className="h">
                عدد الإيصالات
                <span className="ic">
                  <Layers aria-hidden="true" />
                </span>
              </div>
              <div className="v num">{k.count}</div>
              <Change now={k.count} before={kb.count} />
            </div>
            <div className="vxcr-kpi">
              <div className="h">
                متوسط قيمة الإيصال
                <span className="ic">
                  <BarChart3 aria-hidden="true" />
                </span>
              </div>
              <div className="v">{moneyLines(k.avg)}</div>
              <Change now={k.avg.EGP ?? 0} before={kb.avg.EGP} />
            </div>
            <div className="vxcr-kpi">
              <div className="h">
                إجمالي المدفوعات حسب الخزنة
                <span className="ic">
                  <Vault aria-hidden="true" />
                </span>
              </div>
              <div className="v">
                {byAccount ? moneyLines(byAccount.total) : <span className="num">—</span>}
              </div>
              <span className="s">
                {byAccount
                  ? `${f.account ? "الخزنة" : "أكتر خزنة صرفت"}: ${byAccount.name}`
                  : "مفيش مدفوعات"}
              </span>
            </div>
          </section>

          <section className="vxcr-card vxcr-filters" aria-label="الفلاتر">
            <label className="vxcr-f">
              من
              <span className="vxcr-in">
                <CalendarDays aria-hidden="true" />
                <input
                  type="date"
                  value={from}
                  max={to}
                  onChange={(e) => (setFrom(e.target.value), setPage(1))}
                  dir="ltr"
                />
              </span>
            </label>
            <label className="vxcr-f">
              إلى
              <span className="vxcr-in">
                <CalendarDays aria-hidden="true" />
                <input
                  type="date"
                  value={to}
                  min={from}
                  onChange={(e) => (setTo(e.target.value), setPage(1))}
                  dir="ltr"
                />
              </span>
            </label>
            <label className="vxcr-f">
              الخزنة
              <span className="vxcr-in" style={{ minWidth: 170 }}>
                <Vault aria-hidden="true" />
                <select value={f.account} onChange={(e) => set({ account: e.target.value })}>
                  <option value="">كل الخزن</option>
                  {accounts.map((a) => (
                    <option key={a} value={a}>
                      {a}
                    </option>
                  ))}
                </select>
              </span>
            </label>
            <label className="vxcr-f">
              رقم الإيصال
              <span className="vxcr-in" style={{ width: 170 }}>
                <Search aria-hidden="true" />
                <input
                  value={f.ref}
                  onChange={(e) => set({ ref: e.target.value })}
                  placeholder="رقم الإيصال أو الحجز…"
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
              {activePaymentFilters(f) ? ` (${activePaymentFilters(f)})` : ""}
            </button>
            <label className={`vxcr-f vxcr-adv ${adv ? "open" : ""}`}>
              المستلم
              <span className="vxcr-in" style={{ width: 180 }}>
                <User aria-hidden="true" />
                <input
                  value={f.payee}
                  onChange={(e) => set({ payee: e.target.value })}
                  placeholder="اسم أو تليفون…"
                />
              </span>
            </label>
            <label className={`vxcr-f vxcr-adv ${adv ? "open" : ""}`}>
              نوع الصرف
              <span className="vxcr-in" style={{ minWidth: 150 }}>
                <FileText aria-hidden="true" />
                <select
                  value={f.kind}
                  onChange={(e) => set({ kind: e.target.value as PaymentFilters["kind"] })}
                >
                  <option value="">كل الأنواع</option>
                  {(Object.keys(PAYMENT_KIND) as CashPayment["kind"][]).map((x) => (
                    <option key={x} value={x}>
                      {PAYMENT_KIND[x]}
                    </option>
                  ))}
                </select>
              </span>
            </label>
            <label className={`vxcr-f vxcr-adv ${adv ? "open" : ""}`}>
              صرفه
              <span className="vxcr-in" style={{ minWidth: 160 }}>
                <User aria-hidden="true" />
                <select value={f.by} onChange={(e) => set({ by: e.target.value })}>
                  <option value="">كل الموظفين</option>
                  {staff.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </span>
            </label>
            <button
              type="button"
              className="vxcr-btn ms-auto"
              disabled={!activePaymentFilters(f)}
              onClick={() => (setF(NO_PAYMENT_FILTERS), setPage(1))}
            >
              <FilterX /> مسح الفلاتر
            </button>
          </section>

          <section className="vxcr-card" aria-label="قائمة الإيصالات">
            <div className="vxcr-list-h">
              <b>
                <FileText aria-hidden="true" /> قائمة إيصالات الصرف{" "}
                <small>
                  (<span className="num">{sorted.length}</span> إيصال
                  {k.cancelled ? ` · منهم ${k.cancelled} ملغي` : ""})
                </small>
              </b>
            </div>
            {data.error ? (
              <div className="p-3">
                <ErrorBox error={data.error} />
              </div>
            ) : !data.data ? (
              <div className="vxcr-empty">
                <Loader2 className="mx-auto mb-2 size-6 animate-spin" aria-hidden="true" />
                بنجيب الإيصالات…
              </div>
            ) : sorted.length === 0 ? (
              <div className="vxcr-empty">
                {all.length
                  ? "مفيش إيصالات بالفلاتر دي — غيّرها أو امسحها."
                  : "مفيش فلوس كاش خرجت من الخزن في الفترة دي."}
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
                            تاريخ الإيصال <SortIcon k="date" />
                          </button>
                        </th>
                        <th scope="col">
                          <button type="button" onClick={() => sortBy("ref")}>
                            رقم الإيصال <SortIcon k="ref" />
                          </button>
                        </th>
                        <th scope="col">المستلم</th>
                        <th scope="col">البيان / سبب الصرف</th>
                        <th scope="col">النوع</th>
                        <th scope="col">الخزنة</th>
                        <th scope="col">صرفه</th>
                        <th scope="col">
                          <button type="button" onClick={() => sortBy("amount")}>
                            المبلغ <SortIcon k="amount" />
                          </button>
                        </th>
                        <th scope="col">الإجراءات</th>
                      </tr>
                    </thead>
                    <tbody>
                      {pg.rows.map((r, i) => {
                        const why = paymentFor(r);
                        return (
                          <tr
                            key={r.id}
                            aria-selected={picked === r.id}
                            className={r.status === "reversed" ? "rev" : ""}
                            onClick={() => setPicked(r.id)}
                          >
                            <td className="num">{pg.start + i + 1}</td>
                            <td className="whitespace-nowrap">{dateAr(r.date)}</td>
                            <td>
                              <span className="ref num">{r.ref}</span>
                              {r.status === "reversed" && <div className="vxcr-chip bad">ملغي</div>}
                            </td>
                            <td>
                              <b>{r.payee || r.party?.name || "—"}</b>
                              {r.party?.phone && <div className="muted num">{r.party.phone}</div>}
                            </td>
                            <td>
                              <span className="cut" title={why}>
                                {why}
                              </span>
                            </td>
                            <td style={{ fontSize: 12.5 }}>{PAYMENT_KIND[r.kind]}</td>
                            <td className="muted" style={{ fontSize: 12.5 }}>
                              {r.account}
                            </td>
                            <td>{r.by || "—"}</td>
                            <td className="amt num">{money(r.amount, r.currency)}</td>
                            <td>
                              <button
                                type="button"
                                className="vxcr-dot"
                                aria-label={`تفاصيل الإيصال ${r.ref}`}
                                onClick={(e) => (e.stopPropagation(), setPicked(r.id))}
                              >
                                ⋯
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                <div className="vxcr-cards">
                  {pg.rows.map((r) => (
                    <button
                      key={r.id}
                      type="button"
                      className="vxcr-mc"
                      onClick={() => setPicked(r.id)}
                    >
                      <span className="r1">
                        <span style={{ color: "var(--c-acc)", fontWeight: 800 }} className="num">
                          {r.ref}
                        </span>
                        <b className="num">{money(r.amount, r.currency)}</b>
                      </span>
                      <span className="r1">
                        <span>{r.payee || r.party?.name || "—"}</span>
                        <span style={{ color: "var(--c-tx2)", fontSize: 12 }}>
                          {dateAr(r.date)}
                        </span>
                      </span>
                      <span style={{ color: "var(--c-tx2)", fontSize: 12 }}>
                        {PAYMENT_KIND[r.kind]} · {r.account}
                      </span>
                      {r.status === "reversed" && <span className="vxcr-chip bad">ملغي</span>}
                    </button>
                  ))}
                </div>
                <div className="vxcr-foot">
                  <span className="text-sm">
                    إجمالي <span className="num">{sorted.length}</span> إيصال · صفحة{" "}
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
      {paper && <CashPaymentDialog r={paper} onClose={() => setPaper(null)} />}
      {creating && (
        <NewDocumentDialog
          kind={creating}
          onClose={() => setCreating(null)}
          onDone={() => {
            setCreating(null);
            refresh();
          }}
        />
      )}
    </div>
  );
}

function PaymentPanel({
  r,
  onClose,
  onPaper,
}: {
  r: CashPayment;
  onClose: () => void;
  onPaper: () => void;
}) {
  const st = paymentState(r);
  return (
    <aside className="vxcr-panel" aria-label={`تفاصيل الإيصال ${r.ref}`}>
      <div className="ph">
        تفاصيل الإيصال
        <button type="button" className="vxcr-dot" aria-label="اقفل التفاصيل" onClick={onClose}>
          <X className="size-4" />
        </button>
      </div>
      <div className="vxcr-box flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <FileText className="size-8" style={{ color: "var(--c-acc)" }} aria-hidden="true" />
          <div>
            <b className="num" style={{ fontSize: 17 }}>
              {r.ref}
            </b>
            <div style={{ fontSize: 12, color: "var(--c-tx2)" }}>
              إيصال صرف نقدي · {PAYMENT_KIND[r.kind]}
            </div>
          </div>
        </div>
        <span className={`vxcr-chip ${st.tone}`}>
          {st.tone === "ok" ? (
            <CircleCheck className="size-3.5" />
          ) : (
            <XCircle className="size-3.5" />
          )}
          {st.label}
        </span>
      </div>
      <div className="vxcr-box flex items-center justify-between">
        <div>
          <div style={{ fontSize: 12.5, color: "var(--c-tx2)" }}>قيمة الإيصال</div>
          <b className="num" style={{ fontSize: 24 }}>
            {money(r.amount, r.currency)}
          </b>
        </div>
        <Banknote className="size-9" style={{ color: "var(--c-acc)" }} aria-hidden="true" />
      </div>
      <div className="vxcr-sec">
        <h4>
          <FileText aria-hidden="true" /> بيانات الإيصال
        </h4>
        <dl className="vxcr-kv">
          <dt>
            <Hash aria-hidden="true" /> رقم الإيصال
          </dt>
          <dd className="num">{r.ref}</dd>
          <dt>
            <CalendarDays aria-hidden="true" /> تاريخ الإيصال
          </dt>
          <dd>{dateAr(r.date)}</dd>
          <dt>
            <User aria-hidden="true" /> المستلم
          </dt>
          <dd>{r.payee || r.party?.name || "—"}</dd>
          {r.party?.phone && (
            <>
              <dt>
                <Phone aria-hidden="true" /> رقم الهاتف
              </dt>
              <dd className="num">{r.party.phone}</dd>
            </>
          )}
          <dt>
            <Vault aria-hidden="true" /> الخزنة
          </dt>
          <dd>{r.account || "—"}</dd>
          <dt>
            <User aria-hidden="true" /> صرفه
          </dt>
          <dd>{r.by || "—"}</dd>
          <dt>
            <FileText aria-hidden="true" /> البيان
          </dt>
          <dd>{paymentFor(r)}</dd>
        </dl>
      </div>
      <div className="vxcr-sec">
        <h4>
          <Wallet aria-hidden="true" /> التفاصيل المالية
        </h4>
        <dl className="vxcr-kv">
          <dt>النوع</dt>
          <dd>{PAYMENT_KIND[r.kind]}</dd>
          <dt>طريقة الصرف</dt>
          <dd>{r.method || "نقدي"}</dd>
          {r.notes && r.bookings.length > 0 && (
            <>
              <dt>ملاحظات</dt>
              <dd>{r.notes}</dd>
            </>
          )}
        </dl>
      </div>
      {(r.bookings.length > 0 || r.party) && (
        <div className="vxcr-sec">
          <h4>
            <Link2 aria-hidden="true" /> الارتباطات
          </h4>
          <dl className="vxcr-kv">
            {r.bookings.map((b) => (
              <Row key={b.reservation_id} label="الحجز المرتبط">
                <Link
                  to="/booking-stages"
                  search={{ open: b.reservation_id } as never}
                  className="inline-flex items-center gap-1"
                  style={{ color: "var(--c-acc)" }}
                >
                  <span className="num">{b.ref}</span> <ExternalLink className="size-3.5" />
                </Link>
                {b.amount > 0 && (
                  <div className="num" style={{ fontSize: 11.5, color: "var(--c-tx2)" }}>
                    {money(b.amount, r.currency)}
                  </div>
                )}
              </Row>
            ))}
            {r.party && (
              <Row label={r.kind === "customer_refund" ? "العميل" : "المورد"}>
                <Link
                  to={r.kind === "customer_refund" ? "/customer" : "/suppliers"}
                  search={{ id: r.party.id } as never}
                  style={{ color: "var(--c-acc)" }}
                >
                  {r.party.name}
                </Link>
              </Row>
            )}
          </dl>
        </div>
      )}
      <div className="acts">
        <button type="button" className="vxcr-btn" onClick={onPaper}>
          <Printer /> طباعة
        </button>
        <button type="button" className="vxcr-btn" onClick={onPaper}>
          <Download /> تحميل PDF
        </button>
        <button type="button" className="vxcr-btn pri wide" onClick={onPaper}>
          <Banknote /> عرض الإيصال
        </button>
      </div>
    </aside>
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
