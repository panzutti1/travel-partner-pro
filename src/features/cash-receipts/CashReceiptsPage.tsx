// «إيصالات استلام نقدية» (finance → فلوس داخلة): every money-in to a cashbox, each with its cash receipt.
// Owner's redesign 2026-12-05 (screenshot + spec): header with actions, four cards from the real receipts (vs the
// window just before), one filter bar, a dense sortable table with 10 / 25 / 50 / 100 rows a page, and the receipt's
// details in a panel beside it. Same read (`cash_receipts`), same receipt paper; creating = the existing «سند قبض»
// form; nothing here writes money. Posted money is never edited (only reversed elsewhere), so there is no «تعديل».
import { useMemo, useState, type ReactNode } from "react";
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
  Clock,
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
  Receipt,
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
import { NoAccess } from "@/features/master-data/components";
import { useAuth } from "@/lib/auth";
import { dateAr } from "@/features/operations/model";
import { todayCairo } from "@/features/finance/model";
import { NewDocumentDialog } from "@/features/finance/components";
import { useCompany } from "@/features/company/api";
import { cashReceiptsQuery } from "./api";
import { CashReceiptDialog } from "./CashReceiptDialog";
import {
  KIND_LABEL,
  NO_FILTERS,
  PAGE_SIZES,
  activeFilters,
  applyFilters,
  pageOfList,
  prevWindow,
  receiptEmployee,
  receiptFor,
  receiptKpis,
  receiptState,
  receiptTotals,
  sortReceipts,
  type CashReceipt,
  type ReceiptFilters,
  type ReceiptSort,
} from "./model";
import { receiptsXlsx, printReceiptsReport } from "./export";
import { Change, LOOK_CSS as CSS, money, moneyLines, pageButtons } from "./look";


export function CashReceiptsPage() {
  const { allows } = useAuth();
  const can = allows("finance.view") || allows("receipts.create");
  const canCreate = allows("receipts.create");
  const qc = useQueryClient();
  const company = useCompany();
  const today = todayCairo();
  const [from, setFrom] = useState(`${today.slice(0, 8)}01`);
  const [to, setTo] = useState(today);
  const [f, setF] = useState<ReceiptFilters>(NO_FILTERS);
  const [sort, setSort] = useState<ReceiptSort>({ key: "date", dir: "desc" });
  const [page, setPage] = useState(1);
  const [size, setSize] = useState(25);
  const [picked, setPicked] = useState<string | null>(null);
  const [paper, setPaper] = useState<CashReceipt | null>(null);
  const [creating, setCreating] = useState(false);
  const [adv, setAdv] = useState(false);
  const [busy, setBusy] = useState(false);

  const data = useQuery({ ...cashReceiptsQuery({ from, to }), enabled: can });
  const prev = prevWindow(from, to);
  const before = useQuery({
    ...cashReceiptsQuery({ from: prev?.from ?? "", to: prev?.to ?? "" }),
    enabled: can && !!prev,
  });
  const all = data.data ?? [];
  const accounts = useMemo(() => [...new Set(all.map((r) => r.account))].filter(Boolean).sort(), [all]);
  const staff = useMemo(
    () => [...new Set(all.map(receiptEmployee))].filter(Boolean).sort((a, b) => a.localeCompare(b, "ar")),
    [all],
  );
  const list = useMemo(() => applyFilters(all, f), [all, f]);
  const prevList = useMemo(() => applyFilters(before.data ?? [], f), [before.data, f]);
  const k = receiptKpis(list);
  const kb = receiptKpis(prevList);
  // the treasury card: the one picked, else the one with the most money in the period
  const byAccount = useMemo(() => {
    const live = applyFilters(all, { ...f, account: "" }).filter((r) => r.status === "posted");
    const m = new Map<string, number>();
    for (const r of live) if (r.currency === "EGP") m.set(r.account, (m.get(r.account) ?? 0) + r.amount);
    if (f.account) return { name: f.account, total: receiptTotals(live.filter((r) => r.account === f.account)) };
    const top = [...m.entries()].sort((a, b) => b[1] - a[1])[0];
    return top ? { name: top[0], total: receiptTotals(live.filter((r) => r.account === top[0])) } : null;
  }, [all, f]);
  const sorted = useMemo(() => sortReceipts(list, sort), [list, sort]);
  const pg = pageOfList(sorted, page, size);
  const sel = picked ? (all.find((r) => r.id === picked) ?? null) : null;

  const set = (patch: Partial<ReceiptFilters>) => {
    setF({ ...f, ...patch });
    setPage(1);
  };
  const sortBy = (key: ReceiptSort["key"]) => {
    setSort((s) => (s.key === key ? { key, dir: s.dir === "asc" ? "desc" : "asc" } : { key, dir: "desc" }));
    setPage(1);
  };
  const refresh = () => void qc.invalidateQueries({ queryKey: ["hb", "cash-receipts"] });
  const excel = async () => {
    setBusy(true);
    try {
      const blob = await receiptsXlsx(sorted, { from, to, company: company.name });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `Cash-Receipts-${from}-${to}.xlsx`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "تعذر تجهيز ملف Excel");
    } finally {
      setBusy(false);
    }
  };

  if (!can) return <NoAccess what="إيصالات استلام النقدية" />;

  const SortIcon = ({ k: key }: { k: ReceiptSort["key"] }) =>
    sort.key !== key ? <ArrowUpDown aria-hidden="true" /> : sort.dir === "asc" ? <ArrowUp aria-hidden="true" /> : <ArrowDown aria-hidden="true" />;

  return (
    <div className="vxcr" dir="rtl">
      <style>{CSS}</style>
      <div className={`vxcr-layout ${sel ? "has-panel" : ""}`}>
        {sel && (
          <ReceiptPanel r={sel} onClose={() => setPicked(null)} onPaper={() => setPaper(sel)} />
        )}
        <div className="grid gap-[14px]">
          <header className="vxcr-head">
            <div>
              <h1 className="vxcr-title">
                <Receipt aria-hidden="true" /> إيصالات استلام نقدية
              </h1>
              <p className="vxcr-sub">
                إدارة ومراجعة جميع المبالغ المستلمة من العملاء والموردين ومصادر الإيرادات المختلفة.
              </p>
            </div>
            <div className="vxcr-actions">
              <button type="button" className="vxcr-btn" onClick={refresh} disabled={data.isFetching}>
                {data.isFetching ? <Loader2 className="animate-spin" /> : <RefreshCw />} تحديث البيانات
              </button>
              <button
                type="button"
                className="vxcr-btn"
                disabled={!sorted.length}
                onClick={() => printReceiptsReport(sorted, { from, to, company: company.name })}
              >
                <Printer /> طباعة التقرير
              </button>
              <button type="button" className="vxcr-btn" disabled={!sorted.length || busy} onClick={excel}>
                {busy ? <Loader2 className="animate-spin" /> : <Download />} تصدير Excel
              </button>
              {canCreate && (
                <button type="button" className="vxcr-btn pri" onClick={() => setCreating(true)}>
                  <Plus /> إنشاء إيصال استلام
                </button>
              )}
            </div>
          </header>

          <section className="vxcr-kpis" aria-label="ملخص المقبوضات">
            <div className="vxcr-kpi main">
              <div className="h">
                إجمالي المقبوضات خلال الفترة
                <span className="ic"><Wallet aria-hidden="true" /></span>
              </div>
              <div className="v">{moneyLines(k.total)}</div>
              <Change now={k.total.EGP ?? 0} before={kb.total.EGP} />
            </div>
            <div className="vxcr-kpi">
              <div className="h">
                عدد الإيصالات
                <span className="ic"><Layers aria-hidden="true" /></span>
              </div>
              <div className="v num">{k.count}</div>
              <Change now={k.count} before={kb.count} />
            </div>
            <div className="vxcr-kpi">
              <div className="h">
                متوسط قيمة الإيصال
                <span className="ic"><BarChart3 aria-hidden="true" /></span>
              </div>
              <div className="v">{moneyLines(k.avg)}</div>
              <Change now={k.avg.EGP ?? 0} before={kb.avg.EGP} />
            </div>
            <div className="vxcr-kpi">
              <div className="h">
                إجمالي المقبوضات حسب الخزنة
                <span className="ic"><Vault aria-hidden="true" /></span>
              </div>
              <div className="v">{byAccount ? moneyLines(byAccount.total) : <span className="num">—</span>}</div>
              <span className="s">
                {byAccount ? `${f.account ? "الخزنة" : "أكتر خزنة"}: ${byAccount.name}` : "مفيش مقبوضات"}
              </span>
            </div>
          </section>

          <section className="vxcr-card vxcr-filters" aria-label="الفلاتر">
            <label className="vxcr-f">
              من
              <span className="vxcr-in">
                <CalendarDays aria-hidden="true" />
                <input type="date" value={from} max={to} onChange={(e) => (setFrom(e.target.value), setPage(1))} dir="ltr" />
              </span>
            </label>
            <label className="vxcr-f">
              إلى
              <span className="vxcr-in">
                <CalendarDays aria-hidden="true" />
                <input type="date" value={to} min={from} onChange={(e) => (setTo(e.target.value), setPage(1))} dir="ltr" />
              </span>
            </label>
            <label className="vxcr-f">
              الخزنة
              <span className="vxcr-in" style={{ minWidth: 170 }}>
                <Vault aria-hidden="true" />
                <select value={f.account} onChange={(e) => set({ account: e.target.value })}>
                  <option value="">كل الخزن</option>
                  {accounts.map((a) => (
                    <option key={a} value={a}>{a}</option>
                  ))}
                </select>
              </span>
            </label>
            <label className="vxcr-f">
              رقم الإيصال
              <span className="vxcr-in" style={{ width: 170 }}>
                <Search aria-hidden="true" />
                <input value={f.ref} onChange={(e) => set({ ref: e.target.value })} placeholder="رقم الإيصال أو الحجز…" />
              </span>
            </label>
            <button type="button" className="vxcr-btn vxcr-more" onClick={() => setAdv((v) => !v)} aria-expanded={adv}>
              <SlidersHorizontal /> فلاتر أكتر{activeFilters(f) ? ` (${activeFilters(f)})` : ""}
            </button>
            <label className={`vxcr-f vxcr-adv ${adv ? "open" : ""}`}>
              المستلم منه
              <span className="vxcr-in" style={{ width: 180 }}>
                <User aria-hidden="true" />
                <input value={f.payer} onChange={(e) => set({ payer: e.target.value })} placeholder="اسم أو تليفون…" />
              </span>
            </label>
            <label className={`vxcr-f vxcr-adv ${adv ? "open" : ""}`}>
              نوع الإيصال
              <span className="vxcr-in" style={{ minWidth: 140 }}>
                <FileText aria-hidden="true" />
                <select value={f.kind} onChange={(e) => set({ kind: e.target.value as ReceiptFilters["kind"] })}>
                  <option value="">كل الأنواع</option>
                  <option value="receipt">{KIND_LABEL.receipt}</option>
                  <option value="other_income">{KIND_LABEL.other_income}</option>
                </select>
              </span>
            </label>
            <label className={`vxcr-f vxcr-adv ${adv ? "open" : ""}`}>
              الموظف المسؤول
              <span className="vxcr-in" style={{ minWidth: 160 }}>
                <User aria-hidden="true" />
                <select value={f.by} onChange={(e) => set({ by: e.target.value })}>
                  <option value="">كل الموظفين</option>
                  {staff.map((s) => (
                    <option key={s} value={s}>{s}</option>
                  ))}
                </select>
              </span>
            </label>
            <button
              type="button"
              className="vxcr-btn ms-auto"
              disabled={!activeFilters(f)}
              onClick={() => (setF(NO_FILTERS), setPage(1))}
            >
              <FilterX /> مسح الفلاتر
            </button>
          </section>

          <section className="vxcr-card" aria-label="قائمة الإيصالات">
            <div className="vxcr-list-h">
              <b>
                <FileText aria-hidden="true" /> قائمة الإيصالات{" "}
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
                {all.length ? "مفيش إيصالات بالفلاتر دي — غيّرها أو امسحها." : "مفيش فلوس كاش دخلت الخزن في الفترة دي."}
              </div>
            ) : (
              <>
                <div className="vxcr-tw">
                  <table className="vxcr-t">
                    <thead>
                      <tr>
                        <th scope="col">#</th>
                        <th scope="col">
                          <button type="button" onClick={() => sortBy("date")}>تاريخ الإيصال <SortIcon k="date" /></button>
                        </th>
                        <th scope="col">
                          <button type="button" onClick={() => sortBy("ref")}>رقم الإيصال <SortIcon k="ref" /></button>
                        </th>
                        <th scope="col">المستلم منه</th>
                        <th scope="col">البيان / سبب الاستلام</th>
                        <th scope="col">الخزنة</th>
                        <th scope="col">الموظف المسؤول</th>
                        <th scope="col">
                          <button type="button" onClick={() => sortBy("amount")}>المبلغ <SortIcon k="amount" /></button>
                        </th>
                        <th scope="col">الإجراءات</th>
                      </tr>
                    </thead>
                    <tbody>
                      {pg.rows.map((r, i) => {
                        const why = receiptFor(r);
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
                              {r.check === "pending" && r.status !== "reversed" && (
                                <div className="vxcr-chip wait">مستني تأكيد</div>
                              )}
                            </td>
                            <td>
                              <b>{r.payer || r.customer?.name || "—"}</b>
                              {r.customer?.phone && <div className="muted num">{r.customer.phone}</div>}
                            </td>
                            <td>
                              <span className="cut" title={why}>{why}</span>
                            </td>
                            <td className="muted" style={{ fontSize: 12.5 }}>{r.account}</td>
                            <td>{receiptEmployee(r) || "—"}</td>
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
                    <button key={r.id} type="button" className="vxcr-mc" onClick={() => setPicked(r.id)}>
                      <span className="r1">
                        <span style={{ color: "var(--c-acc)", fontWeight: 800 }} className="num">{r.ref}</span>
                        <b className="num">{money(r.amount, r.currency)}</b>
                      </span>
                      <span className="r1">
                        <span>{r.payer || r.customer?.name || "—"}</span>
                        <span style={{ color: "var(--c-tx2)", fontSize: 12 }}>{dateAr(r.date)}</span>
                      </span>
                      {r.status === "reversed" && <span className="vxcr-chip bad">ملغي</span>}
                    </button>
                  ))}
                </div>
                <div className="vxcr-foot">
                  <span className="text-sm">
                    إجمالي <span className="num">{sorted.length}</span> إيصال · صفحة{" "}
                    <span className="num">{pg.page}</span> من <span className="num">{pg.pages}</span>
                  </span>
                  <nav className="vxcr-pages" aria-label="الصفحات">
                    <button type="button" className="vxcr-pg" aria-label="الصفحة اللي قبل" disabled={pg.page <= 1} onClick={() => setPage(pg.page - 1)}>
                      <ChevronRight className="size-4" />
                    </button>
                    {pageButtons(pg.page, pg.pages).map((p, i) =>
                      p === 0 ? (
                        <span key={`gap${i}`} className="px-1">…</span>
                      ) : (
                        <button key={p} type="button" className="vxcr-pg num" aria-current={p === pg.page ? "page" : undefined} onClick={() => setPage(p)}>
                          {p}
                        </button>
                      ),
                    )}
                    <button type="button" className="vxcr-pg" aria-label="الصفحة اللي بعد" disabled={pg.page >= pg.pages} onClick={() => setPage(pg.page + 1)}>
                      <ChevronLeft className="size-4" />
                    </button>
                  </nav>
                  <label className="flex items-center gap-2 text-sm">
                    لكل صفحة
                    <span className="vxcr-in" style={{ width: 84 }}>
                      <select value={size} onChange={(e) => (setSize(Number(e.target.value)), setPage(1))}>
                        {PAGE_SIZES.map((n) => (
                          <option key={n} value={n}>{n}</option>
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
      {paper && <CashReceiptDialog r={paper} onClose={() => setPaper(null)} />}
      {creating && (
        <NewDocumentDialog
          kind="receipt"
          onClose={() => setCreating(false)}
          onDone={() => {
            setCreating(false);
            refresh();
          }}
        />
      )}
    </div>
  );
}

function ReceiptPanel({ r, onClose, onPaper }: { r: CashReceipt; onClose: () => void; onPaper: () => void }) {
  const st = receiptState(r);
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
            <b className="num" style={{ fontSize: 17 }}>{r.ref}</b>
            <div style={{ fontSize: 12, color: "var(--c-tx2)" }}>إيصال استلام نقدي · {KIND_LABEL[r.kind]}</div>
          </div>
        </div>
        <span className={`vxcr-chip ${st.tone}`}>
          {st.tone === "ok" ? <CircleCheck className="size-3.5" /> : st.tone === "wait" ? <Clock className="size-3.5" /> : <XCircle className="size-3.5" />}
          {st.label}
        </span>
      </div>
      <div className="vxcr-box flex items-center justify-between">
        <div>
          <div style={{ fontSize: 12.5, color: "var(--c-tx2)" }}>قيمة الإيصال</div>
          <b className="num" style={{ fontSize: 24 }}>{money(r.amount, r.currency)}</b>
        </div>
        <Wallet className="size-9" style={{ color: "var(--c-acc)" }} aria-hidden="true" />
      </div>
      <div className="vxcr-sec">
        <h4><FileText aria-hidden="true" /> بيانات الإيصال</h4>
        <dl className="vxcr-kv">
          <dt><Hash aria-hidden="true" /> رقم الإيصال</dt>
          <dd className="num">{r.ref}</dd>
          <dt><CalendarDays aria-hidden="true" /> تاريخ الإيصال</dt>
          <dd>{dateAr(r.date)}</dd>
          <dt><User aria-hidden="true" /> المستلم منه</dt>
          <dd>{r.payer || r.customer?.name || "—"}</dd>
          {r.customer?.phone && (
            <>
              <dt><Phone aria-hidden="true" /> رقم الهاتف</dt>
              <dd className="num">{r.customer.phone}</dd>
            </>
          )}
          <dt><Vault aria-hidden="true" /> الخزنة</dt>
          <dd>{r.account || "—"}</dd>
          <dt><User aria-hidden="true" /> الموظف المسؤول</dt>
          <dd>{receiptEmployee(r) || "—"}</dd>
          {r.receiver && r.by && r.receiver !== r.by && (
            <>
              <dt><User aria-hidden="true" /> سجّله</dt>
              <dd>{r.by}</dd>
            </>
          )}
          <dt><FileText aria-hidden="true" /> البيان</dt>
          <dd>{receiptFor(r)}</dd>
        </dl>
      </div>
      <div className="vxcr-sec">
        <h4><Wallet aria-hidden="true" /> التفاصيل المالية</h4>
        <dl className="vxcr-kv">
          <dt>طريقة السداد</dt>
          <dd>{r.method || "نقدي"}</dd>
          <dt>تأكيد الخزنة</dt>
          <dd>{r.check === "pending" ? "مستني تأكيد أمين الخزنة" : r.check === "rejected" ? "اترفض" : r.check === "confirmed" ? "اتأكد" : "—"}</dd>
          {r.notes && r.bookings.length > 0 && (
            <>
              <dt>ملاحظات</dt>
              <dd>{r.notes}</dd>
            </>
          )}
        </dl>
      </div>
      {(r.bookings.length > 0 || r.customer) && (
        <div className="vxcr-sec">
          <h4><Link2 aria-hidden="true" /> الارتباطات</h4>
          <dl className="vxcr-kv">
            {r.bookings.map((b) => (
              <FragmentRow key={b.reservation_id} label="الحجز المرتبط">
                <Link to="/booking-stages" search={{ open: b.reservation_id } as never} className="inline-flex items-center gap-1" style={{ color: "var(--c-acc)" }}>
                  <span className="num">{b.ref}</span> <ExternalLink className="size-3.5" />
                </Link>
                {b.amount > 0 && <div className="num" style={{ fontSize: 11.5, color: "var(--c-tx2)" }}>{money(b.amount, r.currency)}</div>}
              </FragmentRow>
            ))}
            {r.customer && (
              <FragmentRow label="العميل">
                <Link to="/customer" search={{ id: r.customer.id } as never} style={{ color: "var(--c-acc)" }}>
                  {r.customer.name}
                </Link>
              </FragmentRow>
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
          <Receipt /> عرض الإيصال
        </button>
      </div>
    </aside>
  );
}

function FragmentRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <>
      <dt>{label}</dt>
      <dd>{children}</dd>
    </>
  );
}
