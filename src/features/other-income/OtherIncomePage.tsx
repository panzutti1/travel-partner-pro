// «إيرادات أخرى»: money in that is not a booking — bank interest, a supplier's commission, an asset sold.
// Owner's redesign 2026-12-05: the same look as «إيصالات استلام نقدية» (`.vxcr`, `cash-receipts/look.tsx`), fitted to
// income: cards (total · count · average · the biggest item) vs the window just before, filters, a dense paged table
// and the document's details beside it. Same reads (`other_income_list`), same «تسجيل إيراد» form, nothing edited
// (a mistake is reversed from «سندات القبض والصرف»).
import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  BarChart3,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  CircleCheck,
  Download,
  FileText,
  FilterX,
  Hash,
  Landmark,
  Layers,
  Loader2,
  Plus,
  Printer,
  Receipt,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Tag,
  TrendingUp,
  User,
  Vault,
  Wallet,
  X,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";
import { ErrorBox, SelectField, TextField } from "@/components/app/ui";
import { FormDialog } from "@/components/app/FormDialog";
import { FormError, NoAccess } from "@/features/master-data/components";
import { dateAr } from "@/features/operations/model";
import { newKey, todayCairo } from "@/features/finance/model";
import { accountSummaryQuery } from "@/features/finance/api";
import { useCompany } from "@/features/company/api";
import { cashReceiptsQuery } from "@/features/cash-receipts/api";
import { CashReceiptDialog } from "@/features/cash-receipts/CashReceiptDialog";
import { PAGE_SIZES, pageOfList, prevWindow } from "@/features/cash-receipts/model";
import { Change, LOOK_CSS, money, moneyLines, pageButtons } from "@/features/cash-receipts/look";
import { useAuth } from "@/lib/auth";
import { isPartnerLoan } from "@/features/partner-loan/model";
import { incomeKeys, incomeQuery, recordIncome } from "./api";
import { incomeXlsx, printIncomeReport } from "./export";
import {
  NO_INCOME_FILTERS,
  filterIncome,
  incomeKpis,
  incomeWhy,
  sortIncome,
  type IncomeFilters,
  type IncomeList,
  type IncomeRow,
  type IncomeSort,
} from "./model";

const active = (f: IncomeFilters) => Object.values(f).filter((v) => v.trim() !== "").length;

export function OtherIncomePage({
  from,
  to,
  onPeriod,
}: {
  from: string;
  to: string;
  onPeriod: (from: string, to: string) => void;
}) {
  const { allows } = useAuth();
  const can = allows("finance.view");
  const qc = useQueryClient();
  const company = useCompany();
  const [f, setF] = useState<IncomeFilters>(NO_INCOME_FILTERS);
  const [sort, setSort] = useState<IncomeSort>({ key: "date", dir: "desc" });
  const [page, setPage] = useState(1);
  const [size, setSize] = useState(25);
  const [picked, setPicked] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [adv, setAdv] = useState(false);
  const [busy, setBusy] = useState(false);
  const [paperId, setPaperId] = useState<string | null>(null);

  const q = useQuery({ ...incomeQuery(from, to), enabled: can });
  const prev = prevWindow(from, to);
  const before = useQuery({
    ...incomeQuery(prev?.from ?? "", prev?.to ?? ""),
    enabled: can && !!prev,
  });
  // money that came into a cashbox has a printable cash receipt (same document id)
  const receipts = useQuery({ ...cashReceiptsQuery({ from, to }), enabled: can });
  const rows = q.data?.rows ?? [];
  const items = useMemo(
    () =>
      [...new Set(rows.map((r) => r.account))]
        .filter(Boolean)
        .sort((a, b) => a.localeCompare(b, "ar")),
    [rows],
  );
  const boxes = useMemo(
    () =>
      [...new Set(rows.map((r) => r.cash))]
        .filter(Boolean)
        .sort((a, b) => a.localeCompare(b, "ar")),
    [rows],
  );
  const centers = useMemo(
    () => [...new Set(rows.map((r) => r.cost_center ?? ""))].filter(Boolean).sort(),
    [rows],
  );
  const list = useMemo(() => filterIncome(rows, f), [rows, f]);
  const k = incomeKpis(list);
  const kb = incomeKpis(filterIncome(before.data?.rows ?? [], f));
  const sorted = useMemo(() => sortIncome(list, sort), [list, sort]);
  const pg = pageOfList(sorted, page, size);
  const sel = picked ? (rows.find((r) => r.id === picked) ?? null) : null;
  const paper = paperId ? ((receipts.data ?? []).find((r) => r.id === paperId) ?? null) : null;

  const set = (patch: Partial<IncomeFilters>) => {
    setF({ ...f, ...patch });
    setPage(1);
  };
  const sortBy = (key: IncomeSort["key"]) => {
    setSort((s) =>
      s.key === key ? { key, dir: s.dir === "asc" ? "desc" : "asc" } : { key, dir: "desc" },
    );
    setPage(1);
  };
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: incomeKeys.all });
    void qc.invalidateQueries({ queryKey: ["hb", "cash-receipts"] });
  };
  const excel = async () => {
    setBusy(true);
    try {
      const blob = await incomeXlsx(sorted, { from, to, company: company.name });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `Other-Income-${from}-${to}.xlsx`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "تعذر تجهيز ملف Excel");
    } finally {
      setBusy(false);
    }
  };

  if (!can) return <NoAccess what="الإيرادات" />;

  const SortIcon = ({ k: key }: { k: IncomeSort["key"] }) =>
    sort.key !== key ? (
      <ArrowUpDown aria-hidden="true" />
    ) : sort.dir === "asc" ? (
      <ArrowUp aria-hidden="true" />
    ) : (
      <ArrowDown aria-hidden="true" />
    );
  const hasReceipt = (r: IncomeRow) => (receipts.data ?? []).some((x) => x.id === r.id);

  return (
    <div className="vxcr" dir="rtl">
      <style>{LOOK_CSS}</style>
      <div className={`vxcr-layout ${sel ? "has-panel" : ""}`}>
        {sel && (
          <IncomePanel
            r={sel}
            receipt={hasReceipt(sel)}
            onClose={() => setPicked(null)}
            onPaper={() => setPaperId(sel.id)}
          />
        )}
        <div className="grid gap-[14px]">
          <header className="vxcr-head">
            <div>
              <h1 className="vxcr-title">
                <TrendingUp aria-hidden="true" /> إيرادات أخرى
              </h1>
              <p className="vxcr-sub">
                فلوس داخلة للشركة من غير الحجوزات: فوايد بنك، عمولة من مورد، إيجار، أو بيع أصل.
              </p>
            </div>
            <div className="vxcr-actions">
              <button type="button" className="vxcr-btn" onClick={refresh} disabled={q.isFetching}>
                {q.isFetching ? <Loader2 className="animate-spin" /> : <RefreshCw />} تحديث البيانات
              </button>
              <button
                type="button"
                className="vxcr-btn"
                disabled={!sorted.length}
                onClick={() => printIncomeReport(sorted, { from, to, company: company.name })}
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
              {q.data?.can_manage && (
                <button type="button" className="vxcr-btn pri" onClick={() => setAdding(true)}>
                  <Plus /> تسجيل إيراد
                </button>
              )}
            </div>
          </header>

          <section className="vxcr-kpis" aria-label="ملخص الإيرادات">
            <div className="vxcr-kpi main">
              <div className="h">
                إجمالي الإيرادات خلال الفترة
                <span className="ic">
                  <Wallet aria-hidden="true" />
                </span>
              </div>
              <div className="v">{moneyLines(k.total)}</div>
              <Change now={k.total["EGP"] ?? 0} before={kb.total["EGP"]} />
            </div>
            <div className="vxcr-kpi">
              <div className="h">
                عدد السندات
                <span className="ic">
                  <Layers aria-hidden="true" />
                </span>
              </div>
              <div className="v num">{k.count}</div>
              <Change now={k.count} before={kb.count} />
            </div>
            <div className="vxcr-kpi">
              <div className="h">
                متوسط قيمة السند
                <span className="ic">
                  <BarChart3 aria-hidden="true" />
                </span>
              </div>
              <div className="v">{moneyLines(k.avg)}</div>
              <Change now={k.avg["EGP"] ?? 0} before={kb.avg["EGP"]} />
            </div>
            <div className="vxcr-kpi">
              <div className="h">
                أكبر بند
                <span className="ic">
                  <Tag aria-hidden="true" />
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
                {k.top ? (
                  <>
                    {k.top.item} · <span className="num">{k.top.share}%</span> من الإجمالي
                  </>
                ) : (
                  "مفيش إيرادات"
                )}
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
                  onChange={(e) => (onPeriod(e.target.value, to), setPage(1))}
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
                  onChange={(e) => (onPeriod(from, e.target.value), setPage(1))}
                  dir="ltr"
                />
              </span>
            </label>
            <label className="vxcr-f">
              البند
              <span className="vxcr-in" style={{ minWidth: 170 }}>
                <Tag aria-hidden="true" />
                <select value={f.item} onChange={(e) => set({ item: e.target.value })}>
                  <option value="">كل البنود</option>
                  {items.map((a) => (
                    <option key={a} value={a}>
                      {a}
                    </option>
                  ))}
                </select>
              </span>
            </label>
            <label className="vxcr-f">
              دخل على
              <span className="vxcr-in" style={{ minWidth: 170 }}>
                <Vault aria-hidden="true" />
                <select value={f.cash} onChange={(e) => set({ cash: e.target.value })}>
                  <option value="">كل الخزن والحسابات</option>
                  {boxes.map((a) => (
                    <option key={a} value={a}>
                      {a}
                    </option>
                  ))}
                </select>
              </span>
            </label>
            <label className="vxcr-f">
              رقم السند
              <span className="vxcr-in" style={{ width: 160 }}>
                <Search aria-hidden="true" />
                <input
                  value={f.ref}
                  onChange={(e) => set({ ref: e.target.value })}
                  placeholder="رقم السند…"
                />
              </span>
            </label>
            <button
              type="button"
              className="vxcr-btn vxcr-more"
              onClick={() => setAdv((v) => !v)}
              aria-expanded={adv}
            >
              <SlidersHorizontal /> فلاتر أكتر{active(f) ? ` (${active(f)})` : ""}
            </button>
            <label className={`vxcr-f vxcr-adv ${adv ? "open" : ""}`}>
              من مين
              <span className="vxcr-in" style={{ width: 180 }}>
                <User aria-hidden="true" />
                <input
                  value={f.payer}
                  onChange={(e) => set({ payer: e.target.value })}
                  placeholder="الاسم أو البيان…"
                />
              </span>
            </label>
            {centers.length > 0 && (
              <label className={`vxcr-f vxcr-adv ${adv ? "open" : ""}`}>
                مركز التكلفة
                <span className="vxcr-in" style={{ minWidth: 150 }}>
                  <Landmark aria-hidden="true" />
                  <select value={f.center} onChange={(e) => set({ center: e.target.value })}>
                    <option value="">الكل</option>
                    {centers.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </span>
              </label>
            )}
            <button
              type="button"
              className="vxcr-btn ms-auto"
              disabled={!active(f)}
              onClick={() => (setF(NO_INCOME_FILTERS), setPage(1))}
            >
              <FilterX /> مسح الفلاتر
            </button>
          </section>

          <section className="vxcr-card" aria-label="قائمة الإيرادات">
            <div className="vxcr-list-h">
              <b>
                <FileText aria-hidden="true" /> قائمة الإيرادات{" "}
                <small>
                  (<span className="num">{sorted.length}</span> سند
                  {k.cancelled ? ` · منهم ${k.cancelled} ملغي` : ""})
                </small>
              </b>
            </div>
            {q.error ? (
              <div className="p-3">
                <ErrorBox error={q.error} />
              </div>
            ) : !q.data ? (
              <div className="vxcr-empty">
                <Loader2 className="mx-auto mb-2 size-6 animate-spin" aria-hidden="true" />
                بنجيب الإيرادات…
              </div>
            ) : sorted.length === 0 ? (
              <div className="vxcr-empty">
                {rows.length
                  ? "مفيش إيرادات بالفلاتر دي — غيّرها أو امسحها."
                  : "مفيش إيرادات في الفترة دي."}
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
                        <th scope="col">من مين</th>
                        <th scope="col">البيان</th>
                        <th scope="col">دخل على</th>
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
                        const why = incomeWhy(r);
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
                              <b>{r.account}</b>
                              {r.asset && <div className="vxcr-chip wait">بيع {r.asset}</div>}
                              {r.cost_center && <div className="muted">{r.cost_center}</div>}
                            </td>
                            <td>{r.payer || "—"}</td>
                            <td>
                              <span className="cut" title={why}>
                                {why}
                              </span>
                            </td>
                            <td className="muted" style={{ fontSize: 12.5 }}>
                              {r.cash}
                            </td>
                            <td className="amt num">{money(r.amount, r.currency)}</td>
                            <td>
                              <button
                                type="button"
                                className="vxcr-dot"
                                aria-label={`تفاصيل السند ${r.ref}`}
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
                        <span>{r.account}</span>
                        <span style={{ color: "var(--c-tx2)", fontSize: 12 }}>
                          {dateAr(r.date)}
                        </span>
                      </span>
                      {r.status === "reversed" && <span className="vxcr-chip bad">ملغي</span>}
                    </button>
                  ))}
                </div>
                <div className="vxcr-foot">
                  <span className="text-sm">
                    إجمالي <span className="num">{sorted.length}</span> سند · صفحة{" "}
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
          <p style={{ fontSize: 12, color: "var(--c-tx2)" }}>
            لإلغاء إيراد اتسجل غلط: اعكس السند من «سندات القبض والصرف».
          </p>
        </div>
      </div>
      {paper && <CashReceiptDialog r={paper} onClose={() => setPaperId(null)} />}
      {adding && q.data && <AddDialog data={q.data} onClose={() => setAdding(false)} />}
    </div>
  );
}

function IncomePanel({
  r,
  receipt,
  onClose,
  onPaper,
}: {
  r: IncomeRow;
  receipt: boolean;
  onClose: () => void;
  onPaper: () => void;
}) {
  const live = r.status === "posted";
  return (
    <aside className="vxcr-panel" aria-label={`تفاصيل السند ${r.ref}`}>
      <div className="ph">
        تفاصيل السند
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
              سند إيراد{r.asset ? " · بيع أصل" : ""}
            </div>
          </div>
        </div>
        <span className={`vxcr-chip ${live ? "ok" : "bad"}`}>
          {live ? <CircleCheck className="size-3.5" /> : <XCircle className="size-3.5" />}
          {live ? "معتمد" : "ملغي"}
        </span>
      </div>
      <div className="vxcr-box flex items-center justify-between">
        <div>
          <div style={{ fontSize: 12.5, color: "var(--c-tx2)" }}>قيمة الإيراد</div>
          <b className="num" style={{ fontSize: 24 }}>
            {money(r.amount, r.currency)}
          </b>
        </div>
        <Wallet className="size-9" style={{ color: "var(--c-acc)" }} aria-hidden="true" />
      </div>
      <div className="vxcr-sec">
        <h4>
          <FileText aria-hidden="true" /> بيانات السند
        </h4>
        <dl className="vxcr-kv">
          <dt>
            <Hash aria-hidden="true" /> رقم السند
          </dt>
          <dd className="num">{r.ref}</dd>
          <dt>
            <CalendarDays aria-hidden="true" /> التاريخ
          </dt>
          <dd>{dateAr(r.date)}</dd>
          <dt>
            <Tag aria-hidden="true" /> البند
          </dt>
          <dd>{r.account}</dd>
          <dt>
            <User aria-hidden="true" /> من مين
          </dt>
          <dd>{r.payer || "—"}</dd>
          <dt>
            <FileText aria-hidden="true" /> البيان
          </dt>
          <dd>{incomeWhy(r)}</dd>
        </dl>
      </div>
      <div className="vxcr-sec">
        <h4>
          <Wallet aria-hidden="true" /> التفاصيل المالية
        </h4>
        <dl className="vxcr-kv">
          <dt>
            <Vault aria-hidden="true" /> دخل على
          </dt>
          <dd>{r.cash || "—"}</dd>
          <dt>
            <Landmark aria-hidden="true" /> مركز التكلفة
          </dt>
          <dd>{r.cost_center || "—"}</dd>
          {r.asset && (
            <>
              <dt>الأصل المباع</dt>
              <dd className="num">{r.asset}</dd>
            </>
          )}
          <dt>العملة</dt>
          <dd className="num">{r.currency}</dd>
        </dl>
      </div>
      <div className="acts">
        {receipt ? (
          <>
            <button type="button" className="vxcr-btn" onClick={onPaper}>
              <Printer /> طباعة
            </button>
            <button type="button" className="vxcr-btn" onClick={onPaper}>
              <Download /> تحميل PDF
            </button>
            <button type="button" className="vxcr-btn pri wide" onClick={onPaper}>
              <Receipt /> إيصال استلام نقدية
            </button>
          </>
        ) : (
          <p className="wide" style={{ gridColumn: "1/-1", fontSize: 12, color: "var(--c-tx2)" }}>
            الإيراد ده دخل حساب بنك أو محفظة — مالوش إيصال استلام نقدية.
          </p>
        )}
      </div>
    </aside>
  );
}

type CashRow = {
  id: string;
  name: string;
  code: string;
  currency: string;
  balance: number;
  is_active: boolean;
};

function AddDialog({ data, onClose }: { data: IncomeList; onClose: () => void }) {
  const qc = useQueryClient();
  const cash = useQuery(accountSummaryQuery);
  const boxes = ((cash.data ?? []) as unknown as CashRow[]).filter(
    (a) => a.is_active && !a.code.startsWith("NET-") && !isPartnerLoan(a),
  );
  const [key] = useState(newKey);
  const [account, setAccount] = useState(data.accounts.find((a) => a.code === "4900")?.id ?? "");
  const [box, setBox] = useState("");
  const [amount, setAmount] = useState("");
  const [date, setDate] = useState(todayCairo());
  const [payer, setPayer] = useState("");
  const [notes, setNotes] = useState("");
  const [center, setCenter] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const acc = boxes.find((b) => b.id === box);
  return (
    <FormDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title="تسجيل إيراد"
      description="فلوس دخلت خزنة أو حساب، من غير حجز."
      submitLabel="تسجيل"
      busy={busy}
      onSubmit={async () => {
        setError("");
        if (!box) return setError("اختار الخزنة أو الحساب");
        const v = Number(amount.replace(/,/g, ""));
        if (!(v > 0)) return setError("اكتب المبلغ");
        setBusy(true);
        try {
          const r = await recordIncome({
            key,
            cash: box,
            account,
            costCenter: center || null,
            amount: v,
            date,
            payer,
            notes,
          });
          toast.success(`اتسجل — السند ${r.ref}`);
          void qc.invalidateQueries({ queryKey: incomeKeys.all });
          void qc.invalidateQueries();
          onClose();
        } catch (e) {
          setError(e instanceof Error ? e.message : "تعذر التسجيل");
        } finally {
          setBusy(false);
        }
      }}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <SelectField
          label="البند"
          value={account}
          onChange={(e) => setAccount(e.target.value)}
          required
        >
          {data.accounts.map((a) => (
            <option key={a.id} value={a.id}>
              {a.code} — {a.name}
            </option>
          ))}
        </SelectField>
        <SelectField label="دخل على" value={box} onChange={(e) => setBox(e.target.value)} required>
          <option value="">اختار الخزنة أو الحساب</option>
          {boxes.map((b) => (
            <option key={b.id} value={b.id}>
              {b.name} ({b.currency})
            </option>
          ))}
        </SelectField>
        <TextField
          label={`المبلغ${acc ? ` (${acc.currency})` : ""}`}
          type="number"
          dir="ltr"
          min={0}
          step="0.01"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
          required
        />
        <TextField
          label="التاريخ"
          type="date"
          dir="ltr"
          value={date}
          max={todayCairo()}
          onChange={(e) => setDate(e.target.value)}
          required
        />
        <TextField
          label="من مين (اختياري)"
          value={payer}
          onChange={(e) => setPayer(e.target.value)}
          maxLength={200}
          placeholder="البنك الأهلي"
        />
        {data.cost_centers.length > 0 ? (
          <SelectField
            label="مركز التكلفة (اختياري)"
            value={center}
            onChange={(e) => setCenter(e.target.value)}
          >
            <option value="">—</option>
            {data.cost_centers.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </SelectField>
        ) : (
          <span />
        )}
      </div>
      <TextField
        label="البيان"
        value={notes}
        onChange={(e) => setNotes(e.target.value)}
        maxLength={2000}
        placeholder="فوايد وديعة أكتوبر"
      />
      <FormError message={error} />
    </FormDialog>
  );
}
