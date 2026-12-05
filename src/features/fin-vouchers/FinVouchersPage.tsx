// «سندات القبض والصرف» (owner's redesign 2026-12-05, reference screenshot + prompt), in the look of «إيصالات استلام
// نقدية» / «إيرادات أخرى»: header + «سند جديد» (same forms and permissions), four cards from the real vouchers of the
// period (vs the window just before), one filter bar, a dense sortable table (10 / 25 / 50 / 100), and the voucher's
// details in a panel beside it. Reads `fin_search_documents` / `fin_document_detail` as before; the actions are the
// existing ones (allocate, post / cancel a draft, reverse) with their own dialogs and rules. Posted money is never
// edited (owner: «مينفعش يحصل فيه تعديل … بس يتعمل سند عكسي أو تخصيص»), so there is no «تعديل».
import { useMemo, useState, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import {
  ArrowDown,
  ArrowDownLeft,
  ArrowUp,
  ArrowUpDown,
  ArrowUpRight,
  Ban,
  CalendarDays,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  CircleCheck,
  Clock,
  Copy,
  CreditCard,
  Database,
  Download,
  ExternalLink,
  FileText,
  Filter,
  FilterX,
  Hash,
  Layers,
  Link2,
  Loader2,
  Plus,
  Printer,
  RefreshCw,
  Search,
  Send,
  Tag,
  Undo2,
  User,
  Vault,
  X,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { ErrorBox } from "@/components/app/ui";
import { NoAccess } from "@/features/master-data/components";
import { ActionDialog } from "@/features/operations/components";
import { dateAr, dateTimeAr } from "@/features/operations/model";
import { useAuth } from "@/lib/auth";
import { useCompany } from "@/features/company/api";
import { PartyLink } from "@/features/party-net/PartyLink";
import { cancelDraft, documentQuery, reverseDocument, type DocDetail } from "@/features/finance/api";
import {
  AllocateDialog,
  DocumentSheet,
  NEW_DOC_TITLES,
  NewDocumentDialog,
  PostDraftDialog,
  useFinanceRefresh,
  type NewDocKind,
} from "@/features/finance/components";
import { DOC_KINDS, DOC_STATUS, newKey, todayCairo } from "@/features/finance/model";
import { PAGE_SIZES, pageOfList, prevWindow } from "@/features/cash-receipts/model";
import { Change, LOOK_CSS, money, moneyLines, pageButtons } from "@/features/cash-receipts/look";
import { vouchersQuery } from "./api";
import { printVoucher, printVouchersReport, vouchersXlsx } from "./export";
import {
  NO_VOUCHER_FILTERS,
  accountText,
  activeVoucherFilters,
  counts,
  flowOf,
  filterVouchers,
  kindText,
  partyText,
  sortVouchers,
  voucherKpis,
  voucherState,
  voucherWhy,
  type Voucher,
  type VoucherFilters,
  type VoucherSort,
} from "./model";

const EXTRA_CSS = `
.vxcr .vxv-kpis{grid-template-columns:repeat(1,minmax(0,1fr))}
@media(min-width:640px){.vxcr .vxv-kpis{grid-template-columns:repeat(3,minmax(0,1fr))}}
.vxcr button.vxcr-kpi{all:unset;box-sizing:border-box;cursor:pointer;position:relative;display:flex;flex-direction:column;gap:6px;padding:14px 16px;border-radius:12px;
border:1px solid var(--c-ln);background:linear-gradient(180deg,var(--c-sf),var(--c-sf2));transition:border-color .12s}
.vxcr button.vxcr-kpi:hover{border-color:var(--c-acc)}
.vxcr button.vxcr-kpi:focus-visible{outline:2px solid var(--c-acc);outline-offset:2px}
.vxcr button.vxcr-kpi[aria-pressed=true]{border:1.5px solid var(--c-acc);box-shadow:0 0 22px var(--c-glow)}
.vxcr .vxcr-kpi .ic.in{color:var(--c-ok)} .vxcr .vxcr-kpi .ic.out{color:var(--c-bad)}
.vxcr .vxcr-chip.off{color:var(--c-tx2);border:1px solid var(--c-ln)}
.vxcr .vxv-search{flex:1 1 260px}
.vxcr .vxcr-t td.sm{font-size:12.5px}
.vxcr .vxv-links a,.vxcr .vxv-links button{all:unset;cursor:pointer;display:inline-flex;align-items:center;gap:4px;color:var(--c-acc);font-weight:700}
.vxcr .vxcr-panel .acts.three{grid-template-columns:repeat(3,minmax(0,1fr))}
.vxcr .vxcr-btn.bad{color:var(--c-bad)}
`;

const GROUPS: NewDocKind[][] = [
  ["receipt", "supplier_payment", "payment_request"],
  ["direct_payment", "customer_refund", "supplier_refund"],
  ["account_transfer", "opening_balance"],
];

export function FinVouchersPage({ doc, onDoc }: { doc?: string; onDoc: (id: string | undefined) => void }) {
  const { allows } = useAuth();
  const can = allows("finance.view") || allows("payment_requests.create");
  const qc = useQueryClient();
  const company = useCompany();
  const today = todayCairo();
  const [from, setFrom] = useState(`${today.slice(0, 8)}01`);
  const [to, setTo] = useState(today);
  const [f, setF] = useState<VoucherFilters>(NO_VOUCHER_FILTERS);
  const [sort, setSort] = useState<VoucherSort>({ key: "date", dir: "desc" });
  const [page, setPage] = useState(1);
  const [size, setSize] = useState(25);
  const [creating, setCreating] = useState<NewDocKind | null>(null);
  const [adv, setAdv] = useState(false);
  const [busy, setBusy] = useState(false);
  const [full, setFull] = useState<string | null>(null);
  const [card, setCard] = useState<"" | "in" | "out">("");
  const pick = (c: "" | "in" | "out") => {
    setCard((now) => (now === c ? "" : c));
    setPage(1);
  };

  const data = useQuery({ ...vouchersQuery(from, to), enabled: can && !!from && !!to });
  const prev = prevWindow(from, to);
  const before = useQuery({ ...vouchersQuery(prev?.from ?? "", prev?.to ?? ""), enabled: can && !!prev });
  const all = data.data ?? [];
  const accounts = useMemo(
    () =>
      [...new Set(all.flatMap((v) => [v.account_name, v.to_account_name]))]
        .filter((x): x is string => !!x)
        .sort((a, b) => a.localeCompare(b, "ar")),
    [all],
  );
  const methods = useMemo(
    () => [...new Set(all.map((v) => v.method_name))].filter((x): x is string => !!x).sort(),
    [all],
  );
  const list = useMemo(() => filterVouchers(all, f), [all, f]);
  const k = voucherKpis(list);
  const kb = voucherKpis(filterVouchers(before.data ?? [], f));
  // a card pressed shows exactly the vouchers its total is made of (owner 2026-12-05)
  const shown = useMemo(() => (card ? list.filter((x) => counts(x) && flowOf(x) === card) : list), [list, card]);
  const sorted = useMemo(() => sortVouchers(shown, sort), [shown, sort]);
  const pg = pageOfList(sorted, page, size);
  const row = doc ? (all.find((v) => v.id === doc) ?? null) : null;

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

  const set = (patch: Partial<VoucherFilters>) => {
    setF({ ...f, ...patch });
    setPage(1);
  };
  const sortBy = (key: VoucherSort["key"]) => {
    setSort((s) => (s.key === key ? { key, dir: s.dir === "asc" ? "desc" : "asc" } : { key, dir: "desc" }));
    setPage(1);
  };
  const refresh = () => void qc.invalidateQueries({ queryKey: ["fin"] });
  const excel = async () => {
    setBusy(true);
    try {
      const blob = await vouchersXlsx(sorted, { from, to, company: company.name });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `Vouchers-${from}-${to}.xlsx`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "تعذر تجهيز ملف Excel");
    } finally {
      setBusy(false);
    }
  };

  if (!can) return <NoAccess what="سندات القبض والصرف" />;

  const SortIcon = ({ k: key }: { k: VoucherSort["key"] }) =>
    sort.key !== key ? (
      <ArrowUpDown aria-hidden="true" />
    ) : sort.dir === "asc" ? (
      <ArrowUp aria-hidden="true" />
    ) : (
      <ArrowDown aria-hidden="true" />
    );

  return (
    <div className="vxcr" dir="rtl">
      <style>{LOOK_CSS + EXTRA_CSS}</style>
      <div className={`vxcr-layout ${doc ? "has-panel" : ""}`}>
        {doc && (
          <VoucherPanel
            id={doc}
            row={row}
            company={company.name}
            onClose={() => onDoc(undefined)}
            onOpen={(id) => onDoc(id)}
            onFull={() => setFull(doc)}
          />
        )}
        <div className="grid gap-[14px]">
          <header className="vxcr-head">
            <div>
              <h1 className="vxcr-title">
                <FileText aria-hidden="true" /> سندات القبض والصرف
              </h1>
              <p className="vxcr-sub">
                إدارة جميع سندات القبض والصرف، ومتابعة حركة الأموال بين الخزائن والحسابات.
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
                onClick={() => printVouchersReport(sorted, { from, to, company: company.name })}
              >
                <Printer /> طباعة التقرير
              </button>
              <button type="button" className="vxcr-btn" disabled={!sorted.length || busy} onClick={excel}>
                {busy ? <Loader2 className="animate-spin" /> : <Download />} تصدير Excel
              </button>
              {visible.length > 0 && (
                <DropdownMenu dir="rtl">
                  <DropdownMenuTrigger asChild>
                    <button type="button" className="vxcr-btn pri">
                      <Plus /> سند جديد <ChevronDown />
                    </button>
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
              )}
            </div>
          </header>

          <section className="vxcr-kpis vxv-kpis" aria-label="ملخص السندات — اضغط على كارت يفلتر الجدول">
            <button type="button" className="vxcr-kpi" aria-pressed={card === ""} onClick={() => pick("")}>
              <span className="h">
                عدد السندات
                <span className="ic"><Layers aria-hidden="true" /></span>
              </span>
              <span className="v num">{k.count}</span>
              <span className="s">في الفترة المحددة · اضغط تشوفهم كلهم</span>
              <Change now={k.count} before={kb.count} />
            </button>
            <button type="button" className="vxcr-kpi" aria-pressed={card === "in"} onClick={() => pick("in")}>
              <span className="h">
                إجمالي المقبوضات
                <span className="ic in"><ArrowDownLeft aria-hidden="true" /></span>
              </span>
              <span className="v">{moneyLines(k.in)}</span>
              <span className="s"><span className="num">{k.inCount}</span> سند · اضغط تشوفهم</span>
              <Change now={k.in.EGP ?? 0} before={kb.in.EGP} />
            </button>
            <button type="button" className="vxcr-kpi" aria-pressed={card === "out"} onClick={() => pick("out")}>
              <span className="h">
                إجمالي المدفوعات
                <span className="ic out"><ArrowUpRight aria-hidden="true" /></span>
              </span>
              <span className="v">{moneyLines(k.out)}</span>
              <span className="s"><span className="num">{k.outCount}</span> سند · اضغط تشوفهم</span>
              <Change now={k.out.EGP ?? 0} before={kb.out.EGP} />
            </button>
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
              الحالة
              <span className="vxcr-in" style={{ minWidth: 140 }}>
                <Clock aria-hidden="true" />
                <select value={f.status} onChange={(e) => set({ status: e.target.value })}>
                  <option value="">كل الحالات</option>
                  {Object.entries(DOC_STATUS).map(([key, v]) => (
                    <option key={key} value={key}>{v}</option>
                  ))}
                </select>
              </span>
            </label>
            <label className="vxcr-f">
              النوع
              <span className="vxcr-in" style={{ minWidth: 150 }}>
                <Tag aria-hidden="true" />
                <select value={f.kind} onChange={(e) => set({ kind: e.target.value })}>
                  <option value="">كل الأنواع</option>
                  {Object.entries(DOC_KINDS).map(([key, v]) => (
                    <option key={key} value={key}>{v}</option>
                  ))}
                </select>
              </span>
            </label>
            <label className="vxcr-f">
              الخزنة / الحساب
              <span className="vxcr-in" style={{ minWidth: 170 }}>
                <Vault aria-hidden="true" />
                <select value={f.account} onChange={(e) => set({ account: e.target.value })}>
                  <option value="">كل الحسابات</option>
                  {accounts.map((a) => (
                    <option key={a} value={a}>{a}</option>
                  ))}
                </select>
              </span>
            </label>
            <label className="vxcr-f vxv-search">
              بحث
              <span className="vxcr-in">
                <Search aria-hidden="true" />
                <input
                  value={f.q}
                  onChange={(e) => set({ q: e.target.value })}
                  placeholder="رقم السند، العميل أو المورد، الحساب، البيان، رقم التحويل…"
                />
              </span>
            </label>
            <button type="button" className="vxcr-btn" onClick={() => setAdv((v) => !v)} aria-expanded={adv}>
              <Filter /> تصفية متقدمة
            </button>
            {adv && (
              <>
                <label className="vxcr-f">
                  الاتجاه
                  <span className="vxcr-in" style={{ minWidth: 150 }}>
                    <ArrowUpDown aria-hidden="true" />
                    <select value={f.flow} onChange={(e) => set({ flow: e.target.value as VoucherFilters["flow"] })}>
                      <option value="">الكل</option>
                      <option value="in">فلوس داخلة</option>
                      <option value="out">فلوس خارجة</option>
                      <option value="none">من غير دخول أو خروج</option>
                    </select>
                  </span>
                </label>
                <label className="vxcr-f">
                  طريقة الدفع
                  <span className="vxcr-in" style={{ minWidth: 150 }}>
                    <CreditCard aria-hidden="true" />
                    <select value={f.method} onChange={(e) => set({ method: e.target.value })}>
                      <option value="">كل الطرق</option>
                      {methods.map((m) => (
                        <option key={m} value={m}>{m}</option>
                      ))}
                    </select>
                  </span>
                </label>
              </>
            )}
            <button
              type="button"
              className="vxcr-btn ms-auto"
              disabled={!activeVoucherFilters(f) && !card}
              onClick={() => (setF(NO_VOUCHER_FILTERS), setCard(""), setPage(1))}
            >
              <FilterX /> مسح الفلاتر
            </button>
          </section>

          <section className="vxcr-card" aria-label="قائمة السندات">
            {data.error ? (
              <div className="p-3">
                <ErrorBox error={data.error} />
              </div>
            ) : !data.data ? (
              <div className="vxcr-empty">
                <Loader2 className="mx-auto mb-2 size-6 animate-spin" aria-hidden="true" />
                بنجيب السندات…
              </div>
            ) : sorted.length === 0 ? (
              <div className="vxcr-empty">
                {all.length ? "مفيش سندات بالفلاتر دي — غيّرها أو امسحها." : "مفيش سندات في الفترة دي."}
              </div>
            ) : (
              <>
                <div className="vxcr-tw">
                  <table className="vxcr-t">
                    <thead>
                      <tr>
                        <th scope="col">#</th>
                        <th scope="col">
                          <button type="button" onClick={() => sortBy("ref")}>رقم السند <SortIcon k="ref" /></button>
                        </th>
                        <th scope="col">
                          <button type="button" onClick={() => sortBy("date")}>التاريخ <SortIcon k="date" /></button>
                        </th>
                        <th scope="col">النوع</th>
                        <th scope="col">الطرف</th>
                        <th scope="col">الخزنة / الحساب</th>
                        <th scope="col">البيان</th>
                        <th scope="col">
                          <button type="button" onClick={() => sortBy("amount")}>المبلغ <SortIcon k="amount" /></button>
                        </th>
                        <th scope="col">الحالة</th>
                      </tr>
                    </thead>
                    <tbody>
                      {pg.rows.map((v, i) => {
                        const st = voucherState(v);
                        const why = voucherWhy(v);
                        const sub = [v.method_name, v.transfer_ref].filter(Boolean).join(" — ");
                        return (
                          <tr
                            key={v.id}
                            aria-selected={doc === v.id}
                            className={v.status === "cancelled" ? "rev" : ""}
                            onClick={() => onDoc(v.id)}
                          >
                            <td className="num">{pg.start + i + 1}</td>
                            <td>
                              <button
                                type="button"
                                className="ref num"
                                style={{ all: "unset", cursor: "pointer", color: "var(--c-acc)", fontWeight: 800 }}
                                onClick={(e) => (e.stopPropagation(), onDoc(v.id))}
                              >
                                {v.ref}
                              </button>
                            </td>
                            <td className="whitespace-nowrap">{dateAr(v.doc_date)}</td>
                            <td>
                              {kindText(v.kind)}
                              {v.reversal_of_ref && <div className="muted num">← {v.reversal_of_ref}</div>}
                            </td>
                            <td>
                              {partyText(v) || "—"}
                              {v.supplier_name && <div className="muted">إلى {v.supplier_name}</div>}
                            </td>
                            <td className="sm">
                              {accountText(v) || "—"}
                              {sub && <div className="muted">{sub}</div>}
                            </td>
                            <td className="sm">
                              <span className="cut" title={why}>{why || "—"}</span>
                            </td>
                            <td className="amt num">{money(v.amount, v.currency)}</td>
                            <td>
                              <StateChip tone={st.tone} label={st.label} />
                              {v.reversed_by_ref && <div className="muted num">{v.reversed_by_ref}</div>}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                <div className="vxcr-cards">
                  {pg.rows.map((v) => {
                    const st = voucherState(v);
                    return (
                      <button key={v.id} type="button" className="vxcr-mc" onClick={() => onDoc(v.id)}>
                        <span className="r1">
                          <span style={{ color: "var(--c-acc)", fontWeight: 800 }} className="num">{v.ref}</span>
                          <b className="num">{money(v.amount, v.currency)}</b>
                        </span>
                        <span className="r1">
                          <span>{kindText(v.kind)} · {partyText(v) || "—"}</span>
                          <span style={{ color: "var(--c-tx2)", fontSize: 12 }}>{dateAr(v.doc_date)}</span>
                        </span>
                        <span className="r1">
                          <span style={{ color: "var(--c-tx2)", fontSize: 12 }}>{accountText(v)}</span>
                          <StateChip tone={st.tone} label={st.label} />
                        </span>
                      </button>
                    );
                  })}
                </div>
                <div className="vxcr-foot">
                  <span className="text-sm">
                    إجمالي <b className="num">{sorted.length}</b> سند
                  </span>
                  <nav className="vxcr-pages" aria-label="الصفحات">
                    <button type="button" className="vxcr-pg" aria-label="أول صفحة" disabled={pg.page <= 1} onClick={() => setPage(1)}>
                      <ChevronsRight className="size-4" />
                    </button>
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
                    <button type="button" className="vxcr-pg" aria-label="آخر صفحة" disabled={pg.page >= pg.pages} onClick={() => setPage(pg.pages)}>
                      <ChevronsLeft className="size-4" />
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
      {creating && (
        <NewDocumentDialog
          kind={creating}
          onClose={() => setCreating(null)}
          onDone={(r) => {
            setCreating(null);
            refresh();
            onDoc(r.id);
          }}
        />
      )}
      {full && <DocumentSheet id={full} onClose={() => setFull(null)} />}
    </div>
  );
}

function StateChip({ tone, label }: { tone: "ok" | "wait" | "bad" | "off"; label: string }) {
  return (
    <span className={`vxcr-chip ${tone}`}>
      {tone === "ok" ? (
        <CircleCheck className="size-3.5" />
      ) : tone === "wait" ? (
        <Clock className="size-3.5" />
      ) : (
        <XCircle className="size-3.5" />
      )}
      {label}
    </span>
  );
}

/** the voucher's details beside the table: everything from `fin_document_detail`, actions = the existing ones */
function VoucherPanel({
  id,
  row,
  company,
  onClose,
  onOpen,
  onFull,
}: {
  id: string;
  row: Voucher | null;
  company: string;
  onClose: () => void;
  onOpen: (id: string) => void;
  onFull: () => void;
}) {
  const { allows } = useAuth();
  const refresh = useFinanceRefresh();
  const q = useQuery(documentQuery(id));
  const [dialog, setDialog] = useState<null | "allocate" | "post" | "cancel" | "reverse">(null);
  const [reverseKey] = useState(newKey);
  const d: DocDetail | undefined = q.data;
  // a voucher as the table knows it, from the detail when the row isn't in the loaded period
  const v: Voucher | null =
    row ??
    (d
      ? {
          id: d.id,
          ref: d.ref,
          kind: d.kind,
          status: d.status,
          doc_date: d.doc_date,
          party_id: d.party_id,
          party_name: d.party_name,
          supplier_name: d.supplier_name,
          account_name: d.account_name,
          to_account_name: d.to_account_name,
          method_name: d.method_name,
          currency: d.currency,
          amount: Number(d.amount) || 0,
          allocated: Number(d.allocated) || 0,
          transfer_ref: d.transfer_ref,
          counterparty_name: d.counterparty_name,
          notes: d.notes,
          reversal_of_ref: d.reversal_of_ref,
          reversed_by_ref: d.reversed_by?.ref ?? null,
          created_at: d.created_at,
        }
      : null);

  const canAllocate =
    !!d &&
    d.status === "posted" &&
    (d.unallocated ?? 0) > 0 &&
    ((d.kind === "receipt" && allows("receipts.create")) ||
      (d.kind === "supplier_payment" && allows("supplier_payments.create") && allows("supplier_costs.view")));
  const canPost = !!d && d.status === "draft" && allows("supplier_payments.create");
  const canCancel =
    !!d && d.status === "draft" && (allows("supplier_payments.create") || allows("payment_requests.create"));
  const canReverse = !!d && d.status === "posted" && d.kind !== "reversal" && allows("transactions.approve");
  const st = v ? voucherState(v) : null;
  const active = d?.allocations.filter((a) => a.status === "active") ?? [];

  const copy = async () => {
    if (!v) return;
    try {
      await navigator.clipboard.writeText(v.ref);
      toast.success(`اتنسخ رقم السند ${v.ref}`);
    } catch {
      toast.error("تعذر النسخ");
    }
  };

  return (
    <aside className="vxcr-panel" aria-label="تفاصيل السند">
      <div className="ph">
        تفاصيل السند
        <button type="button" className="vxcr-dot" aria-label="اقفل التفاصيل" onClick={onClose}>
          <X className="size-4" />
        </button>
      </div>
      {q.error && <ErrorBox error={q.error} />}
      {!v ? (
        <div className="vxcr-empty">
          <Loader2 className="mx-auto mb-2 size-6 animate-spin" aria-hidden="true" /> بنجيب السند…
        </div>
      ) : (
        <>
          <div className="vxcr-box flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <FileText className="size-8" style={{ color: "var(--c-acc)" }} aria-hidden="true" />
              <div>
                <b className="num" style={{ fontSize: 17 }}>{v.ref}</b>
                <div style={{ fontSize: 12, color: "var(--c-acc)" }}>{kindText(v.kind)}</div>
              </div>
            </div>
            {st && <StateChip tone={st.tone} label={st.label} />}
          </div>
          <div className="vxcr-box flex items-center justify-between">
            <div>
              <div style={{ fontSize: 12.5, color: "var(--c-tx2)" }}>قيمة السند</div>
              <b className="num" style={{ fontSize: 24 }}>{money(v.amount, v.currency)}</b>
              {d && d.unallocated !== null && d.status === "posted" && (d.unallocated ?? 0) > 0 && (
                <div style={{ fontSize: 12, color: "var(--c-warn)" }}>
                  غير مخصص <span className="num">{money(d.unallocated ?? 0, v.currency)}</span>
                </div>
              )}
            </div>
            <Database className="size-9" style={{ color: "var(--c-acc)" }} aria-hidden="true" />
          </div>
          <div className="vxcr-sec">
            <h4><FileText aria-hidden="true" /> بيانات السند</h4>
            <dl className="vxcr-kv">
              <Row icon={<Tag aria-hidden="true" />} label="النوع">{kindText(v.kind)}</Row>
              <Row icon={<CalendarDays aria-hidden="true" />} label="التاريخ">{dateAr(v.doc_date)}</Row>
              <Row icon={<Vault aria-hidden="true" />} label="الخزنة / الحساب">{accountText(v) || "—"}</Row>
              <Row icon={<User aria-hidden="true" />} label="الطرف">
                {v.party_name ? <PartyLink id={v.party_id} name={v.party_name} /> : v.counterparty_name || "—"}
              </Row>
              {v.supplier_name && <Row label="الفندق / المورد المستلم">{v.supplier_name}</Row>}
              {v.party_name && v.counterparty_name && <Row label="الدافع / المستلم">{v.counterparty_name}</Row>}
              <Row icon={<CreditCard aria-hidden="true" />} label="طريقة الدفع">{v.method_name || "—"}</Row>
              <Row icon={<Hash aria-hidden="true" />} label="رقم التحويل / المرجع">
                {v.transfer_ref ? <span className="num">{v.transfer_ref}</span> : "—"}
              </Row>
              <Row icon={<User aria-hidden="true" />} label="المنشئ">
                {d ? `${d.created_by_name ?? "—"}` : "…"}
                {d && <div className="muted" style={{ fontSize: 11, color: "var(--c-tx2)" }}>{dateTimeAr(d.created_at)}</div>}
              </Row>
              {d?.posted_at && d.posted_by_name && d.posted_by_name !== d.created_by_name && (
                <Row label="رحّله">{d.posted_by_name}</Row>
              )}
              <Row label="الحالة">{st && <StateChip tone={st.tone} label={st.label} />}</Row>
            </dl>
          </div>
          <div className="vxcr-sec">
            <h4><FileText aria-hidden="true" /> البيان</h4>
            <p style={{ margin: 0, padding: "10px 12px", fontSize: 13.5, fontWeight: 600, whiteSpace: "pre-wrap" }}>
              {voucherWhy(v) || "—"}
              {d?.reason && d.kind !== "reversal" && d.reason !== v.notes && (
                <span style={{ display: "block", color: "var(--c-tx2)", fontWeight: 500 }}>السبب: {d.reason}</span>
              )}
            </p>
          </div>
          {(d?.reversal_of || d?.reversed_by || active.length > 0 || (d?.planned?.length ?? 0) > 0) && (
            <div className="vxcr-sec">
              <h4><Link2 aria-hidden="true" /> الارتباطات</h4>
              <dl className="vxcr-kv vxv-links">
                {d?.reversal_of && d.reversal_of_ref && (
                  <Row label="عكس للسند">
                    <button type="button" onClick={() => onOpen(d.reversal_of!)}>
                      <span className="num">{d.reversal_of_ref}</span> <ExternalLink className="size-3.5" />
                    </button>
                  </Row>
                )}
                {d?.reversed_by && (
                  <Row label="اتعكس بالسند">
                    <button type="button" onClick={() => onOpen(d.reversed_by!.id)}>
                      <span className="num">{d.reversed_by.ref}</span> <ExternalLink className="size-3.5" />
                    </button>
                    {d.reversed_by.reason && (
                      <div style={{ fontSize: 11.5, color: "var(--c-tx2)", fontWeight: 500 }}>{d.reversed_by.reason}</div>
                    )}
                  </Row>
                )}
                {active.map((a) => (
                  <Row key={a.id} label="حجز">
                    <Link to="/booking-stages" search={{ open: a.reservation_id } as never}>
                      <span className="num">{a.reservation_ref}</span> <ExternalLink className="size-3.5" />
                    </Link>
                    <div className="num" style={{ fontSize: 11.5, color: "var(--c-tx2)", fontWeight: 500 }}>
                      {money(Number(a.amount) || 0, v.currency)}
                    </div>
                  </Row>
                ))}
                {d?.planned?.map((p) => (
                  <Row key={p.reservation_id} label="هيتخصص على">
                    <Link to="/booking-stages" search={{ open: p.reservation_id } as never}>
                      <span className="num">{p.reservation_ref}</span> <ExternalLink className="size-3.5" />
                    </Link>
                  </Row>
                ))}
              </dl>
            </div>
          )}
          {(canAllocate || canPost || canCancel || canReverse) && (
            <div className="acts">
              {canAllocate && (
                <button type="button" className="vxcr-btn" onClick={() => setDialog("allocate")}>
                  <Link2 /> تخصيص على حجز
                </button>
              )}
              {canPost && (
                <button type="button" className="vxcr-btn pri" onClick={() => setDialog("post")}>
                  <Send /> صرف الطلب
                </button>
              )}
              {canCancel && (
                <button type="button" className="vxcr-btn bad" onClick={() => setDialog("cancel")}>
                  <Ban /> إلغاء الطلب
                </button>
              )}
              {canReverse && (
                <button type="button" className="vxcr-btn bad" onClick={() => setDialog("reverse")}>
                  <Undo2 /> عكس المستند
                </button>
              )}
            </div>
          )}
          <div className="acts three">
            <button
              type="button"
              className="vxcr-btn"
              onClick={() =>
                printVoucher(v, {
                  company,
                  createdBy: d?.created_by_name,
                  bookings: active.map((a) => ({ ref: a.reservation_ref, amount: Number(a.amount) || 0 })),
                })
              }
            >
              <Printer /> طباعة
            </button>
            <button type="button" className="vxcr-btn" onClick={copy}>
              <Copy /> نسخ
            </button>
            <button type="button" className="vxcr-btn" onClick={onFull} disabled={!d}>
              <ExternalLink /> كل التفاصيل
            </button>
          </div>
        </>
      )}
      {d && dialog === "allocate" && <AllocateDialog doc={d} onClose={() => setDialog(null)} />}
      {d && dialog === "post" && (
        <PostDraftDialog id={d.id} currency={d.currency} onClose={() => setDialog(null)} />
      )}
      {d && dialog === "cancel" && (
        <ActionDialog
          title="إلغاء طلب الصرف"
          submitLabel="إلغاء الطلب"
          destructive
          needReason
          onClose={() => setDialog(null)}
          onSubmit={async (reason) => {
            await cancelDraft(d.id, reason);
            toast.success("تم إلغاء الطلب");
            refresh();
          }}
        />
      )}
      {d && dialog === "reverse" && (
        <ActionDialog
          title={`عكس ${d.ref}`}
          description="يُنشأ قيد عكسي بتاريخ اليوم يرجع حركة الخزينة ويلغي التخصيصات. المستند الأصلي يبقى كما هو في السجل."
          submitLabel="عكس المستند"
          destructive
          needReason
          reasonLabel="سبب العكس"
          onClose={() => setDialog(null)}
          onSubmit={async (reason) => {
            const r = await reverseDocument(reverseKey, d.id, reason);
            toast.success(`تم العكس بالمستند ${r.ref}`);
            refresh();
          }}
        />
      )}
    </aside>
  );
}

function Row({ icon, label, children }: { icon?: ReactNode; label: string; children: ReactNode }) {
  return (
    <>
      <dt>
        {icon} {label}
      </dt>
      <dd>{children}</dd>
    </>
  );
}
