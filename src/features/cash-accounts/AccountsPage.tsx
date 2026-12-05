// «الخزن والحسابات» (`/cash-accounts`) in the owner's reference look (2026-12-05: «نسخة من الصورة»): header actions,
// four cards, one filter bar, the accounts table (code · name · type · currency · account / number masked · custodian ·
// status · actions), pages, and a details drawer per account. Same data and rules as before: `cash_accounts` (RLS),
// `fin_cash_account_summary` for balances, the same add / edit dialog with the opening balance, the general manager's
// custodian and «إلغاء الخزينة» (never a delete — blocked while money or anything open sits on it) / «رجّعها».
import { useMemo, useState, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeftRight,
  Building2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  Download,
  ExternalLink,
  Filter,
  Landmark,
  Layers,
  Pencil,
  Plus,
  Printer,
  RefreshCw,
  RotateCcw,
  Search,
  Smartphone,
  Trash2,
  UserCog,
  Vault,
  Wallet,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { useAuth } from "@/lib/auth";
import { supabase } from "@/integrations/supabase/client";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { ActionDialog } from "@/features/operations/components";
import { NoAccess } from "@/features/master-data/components";
import { cashAccountsQuery, type CashAccount } from "@/features/master-data/api";
import { dbErrorMessage } from "@/features/master-data/model";
import { staffQuery } from "@/features/payments/api";
import { custodiansQuery } from "@/features/my-cash/api";
import { accountSummaryQuery, finKeys, movementsPageQuery } from "@/features/finance/api";
import { DOC_KINDS, label, todayCairo } from "@/features/finance/model";
import { dateAr } from "@/features/operations/model";
import { downloadText, toCsv } from "@/features/ledger/model";
import { CashAccountDialog, CloseAccountDialog, CustodianDialog, maskAccount } from "./dialogs";
import {
  EMPTY_FILTERS,
  KIND_WORD,
  accountCards,
  filterAccounts,
  type AccountFilters,
} from "./model";

const SIZES = [10, 25, 50];

const kindIcon = (a: Pick<CashAccount, "kind" | "code">) =>
  a.code.startsWith("NET-")
    ? ArrowLeftRight
    : a.kind === "cashbox"
      ? Vault
      : a.kind === "wallet"
        ? Smartphone
        : a.kind === "bank"
          ? Landmark
          : Wallet;

const money = (v: number, cur: string) =>
  `${cur} ${new Intl.NumberFormat("en-EG", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(v)}`;

export function AccountsPage() {
  const { allows } = useAuth();
  const canView = allows("cash_accounts.view");
  const canManage = allows("cash_accounts.manage");
  const seeMoney = allows("finance.view");
  // «إلغاء الخزينة» and the custodian are the general manager's only (owner 2026-11-30 / 2026-12-02)
  const isGm = allows("transfer_requests.approve");
  const list = useQuery({ ...cashAccountsQuery, enabled: canView });
  const summary = useQuery({ ...accountSummaryQuery, enabled: canView && seeMoney });
  const keepers = useQuery({ ...custodiansQuery, enabled: canView });
  const staff = useQuery({ ...staffQuery, enabled: isGm });
  const qc = useQueryClient();
  const [f, setF] = useState<AccountFilters>(EMPTY_FILTERS);
  const [more, setMore] = useState(false);
  const [page, setPage] = useState(1);
  const [size, setSize] = useState(25);
  const [editing, setEditing] = useState<{ row?: CashAccount } | null>(null);
  const [closing, setClosing] = useState<CashAccount | null>(null);
  const [reopening, setReopening] = useState<CashAccount | null>(null);
  const [naming, setNaming] = useState<CashAccount | null>(null);
  const [open, setOpen] = useState<string | null>(null);

  const keeperOf = useMemo(() => {
    const m = new Map<string, string>();
    for (const k of keepers.data ?? []) m.set(k.custodian_id, k.custodian_name);
    return (id: string | null) => (id ? (m.get(id) ?? "موظف") : null);
  }, [keepers.data]);
  const balances = useMemo(
    () => new Map((summary.data ?? []).map((s) => [s.id, Number(s.balance)])),
    [summary.data],
  );
  const all = list.data ?? [];
  const shown = useMemo(
    () => filterAccounts(all, f, (a) => keeperOf(a.custodian_id) ?? ""),
    [all, f, keeperOf],
  );
  const cards = useMemo(() => accountCards(all, balances), [all, balances]);
  const currencies = useMemo(() => [...new Set(all.map((a) => a.currency))], [all]);
  const keeperNames = useMemo(
    () =>
      [...new Set((keepers.data ?? []).map((k) => k.custodian_name))].sort((a, b) =>
        a.localeCompare(b, "ar"),
      ),
    [keepers.data],
  );
  const pages = Math.max(1, Math.ceil(shown.length / size));
  const pg = Math.min(page, pages);
  const rows = shown.slice((pg - 1) * size, pg * size);
  const nums = pageNumbers(pg, pages);
  const detail = all.find((a) => a.id === open) ?? null;
  const filtered = JSON.stringify(f) !== JSON.stringify(EMPTY_FILTERS);

  const refresh = async () => {
    await qc.invalidateQueries({ queryKey: cashAccountsQuery.queryKey });
    await qc.invalidateQueries({ queryKey: finKeys.all });
    await qc.invalidateQueries({ queryKey: ["my-cash"] });
  };
  const set = (patch: Partial<AccountFilters>) => {
    setF((x) => ({ ...x, ...patch }));
    setPage(1);
  };

  if (!canView) return <NoAccess what="الخزن والحسابات" />;

  const csvRows = () =>
    shown.map((a) => [
      a.code,
      a.name,
      KIND_WORD[a.kind] ?? a.kind,
      a.currency,
      [a.bank_name, a.account_number ? maskAccount(a.account_number) : ""]
        .filter(Boolean)
        .join(" "),
      keeperOf(a.custodian_id) ?? "",
      a.is_active ? "نشط" : "ملغي",
      ...(seeMoney ? [balances.get(a.id) ?? 0] : []),
    ]);
  const head = [
    "الكود",
    "الاسم",
    "النوع",
    "العملة",
    "الحساب / الرقم",
    "المسؤول",
    "الحالة",
    ...(seeMoney ? ["الرصيد"] : []),
  ];
  const exportCsv = () =>
    downloadText(toCsv(head, csvRows()), `الخزن والحسابات ${todayCairo()}.csv`);
  const print = () =>
    printTable(
      "الخزن والحسابات",
      head,
      csvRows().map((r) => r.map(String)),
    );

  return (
    <div className="vxca" dir="rtl">
      <style>{CA_CSS}</style>

      <header className="ca-head">
        <div className="tt">
          <span className="ic">
            <Landmark aria-hidden />
          </span>
          <div>
            <h1>الخزن والحسابات</h1>
            <p>الخزن والحسابات البنكية الخاصة بالشركة مع متابعة أرصدتها وحركتها على مدار الوقت.</p>
          </div>
        </div>
        <div className="acts">
          <button type="button" className="ca-btn" onClick={() => void refresh()}>
            <RefreshCw aria-hidden /> تحديث البيانات
          </button>
          <button type="button" className="ca-btn" onClick={print} disabled={!shown.length}>
            <Printer aria-hidden /> طباعة التقرير
          </button>
          <button type="button" className="ca-btn" onClick={exportCsv} disabled={!shown.length}>
            <Download aria-hidden /> تصدير Excel
          </button>
          {canManage && (
            <button type="button" className="ca-btn pri" onClick={() => setEditing({})}>
              <Plus aria-hidden /> إضافة حساب
            </button>
          )}
        </div>
      </header>

      <section className="ca-kpis" aria-label="ملخص الحسابات">
        <Kpi
          icon={Vault}
          title="عدد الخزن"
          value={list.data ? String(cards.cashboxes) : null}
          sub="خزينة نقدية نشطة"
        />
        <Kpi
          icon={Landmark}
          title="عدد البنوك"
          value={list.data ? String(cards.banks) : null}
          sub={`${cards.bankNames} بنك مختلف`}
        />
        <Kpi
          icon={Layers}
          title="عدد الحسابات"
          value={list.data ? String(cards.active) : null}
          sub={`حساب نشط${cards.wallets ? ` · منها ${cards.wallets} محفظة` : ""}${cards.closed ? ` · ${cards.closed} ملغي` : ""}`}
        />
        <Kpi
          icon={Building2}
          title="إجمالي الأرصدة"
          value={!seeMoney ? "—" : summary.data ? sumText(cards.total) : null}
          sub={
            seeMoney ? "الحسابات الفعلية (من غير الحسابات الداخلية)" : "محتاج صلاحية الاطلاع المالي"
          }
        />
      </section>

      <section className="ca-bar" aria-label="البحث والفلاتر">
        <label className="ca-search">
          <Search aria-hidden />
          <input
            value={f.q}
            onChange={(e) => set({ q: e.target.value })}
            placeholder="بحث عن حساب (الكود، الاسم، رقم الحساب …)"
            aria-label="بحث عن حساب"
          />
          {f.q && (
            <button type="button" aria-label="امسح البحث" onClick={() => set({ q: "" })}>
              <X />
            </button>
          )}
        </label>
        <Sel label="العملة:" value={f.currency} onChange={(v) => set({ currency: v })}>
          <option value="">الكل</option>
          {currencies.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </Sel>
        <Sel value={f.kind} onChange={(v) => set({ kind: v })}>
          <option value="">كل الأنواع</option>
          {Object.entries(KIND_WORD).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </Sel>
        <Sel value={f.status} onChange={(v) => set({ status: v as AccountFilters["status"] })}>
          <option value="active">النشطة</option>
          <option value="closed">الملغية</option>
          <option value="">كل الحالات</option>
        </Sel>
        <button
          type="button"
          className={cn("ca-btn", more && "on")}
          aria-expanded={more}
          onClick={() => setMore((v) => !v)}
        >
          <Filter aria-hidden /> تصفية متقدمة
        </button>
        {filtered && (
          <button type="button" className="ca-btn ghost" onClick={() => set(EMPTY_FILTERS)}>
            <X aria-hidden /> مسح الفلاتر
          </button>
        )}
      </section>
      {more && (
        <section className="ca-more">
          <Sel label="المسؤول:" value={f.keeper} onChange={(v) => set({ keeper: v })}>
            <option value="">الكل</option>
            <option value="-">من غير مسؤول</option>
            {keeperNames.map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </Sel>
          <label className="ca-check">
            <input
              type="checkbox"
              checked={f.internal}
              onChange={(e) => set({ internal: e.target.checked })}
            />
            ورّي الحسابات الداخلية (المقاصة / الخصم)
          </label>
        </section>
      )}

      <section className="ca-card ca-tablecard" aria-label="الحسابات">
        {list.error ? (
          <p className="ca-err">
            {list.error instanceof Error ? list.error.message : "تعذر تحميل الحسابات."}
          </p>
        ) : !list.data ? (
          <div className="ca-sk">
            {Array.from({ length: 6 }, (_, i) => (
              <div key={i} />
            ))}
          </div>
        ) : shown.length === 0 ? (
          <p className="ca-empty">
            {all.length === 0
              ? "لم تتم إضافة خزن أو حسابات بعد. أضف مثلًا: الخزينة الرئيسية، CIB-924، MISR-1841، فودافون كاش، إنستاباي."
              : "مفيش حساب على الفلاتر دي."}
          </p>
        ) : (
          <div className="ca-tablewrap">
            <table className="ca-table">
              <thead>
                <tr>
                  <th>الكود</th>
                  <th>الاسم</th>
                  <th>النوع</th>
                  <th>العملة</th>
                  <th>الحساب / الرقم</th>
                  <th>المسؤول</th>
                  <th>الحالة</th>
                  <th className="c-act">الإجراءات</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((a) => {
                  const Icon = kindIcon(a);
                  const internal = a.code.startsWith("NET-");
                  const why = (a as CashAccount & { close_reason?: string | null }).close_reason;
                  return (
                    <tr
                      key={a.id}
                      tabIndex={0}
                      onClick={() => setOpen(a.id)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") setOpen(a.id);
                      }}
                    >
                      <td data-label="الكود">
                        <span className="code" dir="ltr">
                          {a.code}
                        </span>
                      </td>
                      <td data-label="الاسم" className="nm">
                        {a.name}
                      </td>
                      <td data-label="النوع">
                        <span className="kind">
                          <Icon aria-hidden /> {KIND_WORD[a.kind] ?? a.kind}
                        </span>
                      </td>
                      <td data-label="العملة" className="b">
                        {a.currency}
                      </td>
                      <td data-label="الحساب / الرقم">
                        {a.bank_name || a.account_number ? (
                          <span className="acc">
                            {a.bank_name}
                            {a.account_number ? (
                              <span className="num" dir="ltr">
                                {maskAccount(a.account_number)}
                              </span>
                            ) : null}
                          </span>
                        ) : (
                          <span className="muted">—</span>
                        )}
                      </td>
                      <td data-label="المسؤول" onClick={(e) => e.stopPropagation()}>
                        {internal ? (
                          <span className="muted">—</span>
                        ) : (
                          <span className="keeper">
                            <span className={a.custodian_id ? "" : "muted"}>
                              {keeperOf(a.custodian_id) ?? "مفيش"}
                            </span>
                            {isGm && a.is_active && (
                              <button
                                type="button"
                                className="ca-ico"
                                aria-label={`${a.custodian_id ? "غيّر" : "عيّن"} مسؤول ${a.name}`}
                                title={a.custodian_id ? "غيّر المسؤول" : "عيّن مسؤول"}
                                onClick={() => setNaming(a)}
                              >
                                <UserCog />
                              </button>
                            )}
                          </span>
                        )}
                      </td>
                      <td data-label="الحالة">
                        {a.is_active ? (
                          <span className="ca-badge good">نشط</span>
                        ) : (
                          <span className="ca-badge bad" title={why ?? ""}>
                            ملغي
                          </span>
                        )}
                      </td>
                      <td className="c-act" onClick={(e) => e.stopPropagation()}>
                        <span className="acts">
                          {canManage && (
                            <button
                              type="button"
                              className="ca-ico"
                              aria-label={`تعديل: ${a.name}`}
                              title="تعديل"
                              onClick={() => setEditing({ row: a })}
                            >
                              <Pencil />
                            </button>
                          )}
                          {isGm && !internal && a.is_active && (
                            <button
                              type="button"
                              className="ca-ico bad"
                              aria-label={`إلغاء: ${a.name}`}
                              title="إلغاء الخزينة (مش بيتمسح)"
                              onClick={() => setClosing(a)}
                            >
                              <Trash2 />
                            </button>
                          )}
                          {isGm && !a.is_active && (
                            <button
                              type="button"
                              className="ca-ico"
                              aria-label={`رجّع: ${a.name}`}
                              title="رجّعها"
                              onClick={() => setReopening(a)}
                            >
                              <RotateCcw />
                            </button>
                          )}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        <div className="ca-foot">
          <span>
            إجمالي <b className="num">{shown.length}</b> حساب
          </span>
          {pages > 1 && (
            <nav className="ca-pg" aria-label="الصفحات">
              <button
                type="button"
                disabled={pg <= 1}
                onClick={() => setPage(1)}
                aria-label="أول صفحة"
              >
                <ChevronsRight />
              </button>
              <button
                type="button"
                disabled={pg <= 1}
                onClick={() => setPage(pg - 1)}
                aria-label="اللي قبل"
              >
                <ChevronRight />
              </button>
              {nums.map((n) => (
                <button
                  key={n}
                  type="button"
                  className="num"
                  aria-current={n === pg ? "page" : undefined}
                  onClick={() => setPage(n)}
                >
                  {n}
                </button>
              ))}
              <button
                type="button"
                disabled={pg >= pages}
                onClick={() => setPage(pg + 1)}
                aria-label="اللي بعد"
              >
                <ChevronLeft />
              </button>
              <button
                type="button"
                disabled={pg >= pages}
                onClick={() => setPage(pages)}
                aria-label="آخر صفحة"
              >
                <ChevronsLeft />
              </button>
            </nav>
          )}
          <Sel
            label="لكل صفحة"
            value={String(size)}
            onChange={(v) => {
              setSize(Number(v));
              setPage(1);
            }}
          >
            {SIZES.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </Sel>
        </div>
      </section>

      <Sheet open={!!detail} onOpenChange={(o) => !o && setOpen(null)}>
        <SheetContent side="right" className="w-[94vw] max-w-md overflow-y-auto border-0 p-0">
          <SheetTitle className="sr-only">تفاصيل الحساب</SheetTitle>
          {detail && (
            <div className="vxca drawer" dir="rtl">
              <style>{CA_CSS}</style>
              <Details
                a={detail}
                balance={seeMoney ? (balances.get(detail.id) ?? 0) : null}
                keeper={keeperOf(detail.custodian_id)}
                canManage={canManage}
                isGm={isGm}
                seeMoney={seeMoney}
                onEdit={() => setEditing({ row: detail })}
                onKeeper={() => setNaming(detail)}
                onClose={() => setClosing(detail)}
                onReopen={() => setReopening(detail)}
              />
            </div>
          )}
        </SheetContent>
      </Sheet>

      {editing && <CashAccountDialog row={editing.row} onClose={() => setEditing(null)} />}
      {naming && (
        <CustodianDialog
          row={naming}
          staff={staff.data ?? []}
          current={
            naming.custodian_id
              ? { id: naming.custodian_id, full_name: keeperOf(naming.custodian_id) ?? "" }
              : null
          }
          onDone={refresh}
          onClose={() => setNaming(null)}
        />
      )}
      {closing && (
        <CloseAccountDialog row={closing} onDone={refresh} onClose={() => setClosing(null)} />
      )}
      {reopening && (
        <ActionDialog
          title={`ترجّع «${reopening.name}» تشتغل تاني؟`}
          description="هترجع تظهر في التحصيل والصرف الجديد."
          submitLabel="رجّعها"
          needReason={false}
          onSubmit={async () => {
            const { error } = await supabase.rpc(
              "cash_account_reopen" as never,
              { _id: reopening.id } as never,
            );
            if (error) throw new Error(dbErrorMessage(error, "تعذر الرجوع"));
            toast.success("الخزينة رجعت تشتغل");
            await refresh();
          }}
          onClose={() => setReopening(null)}
        />
      )}
    </div>
  );
}

const sumText = (by: Record<string, number>) => {
  const e = Object.entries(by);
  return e.length ? e.map(([c, v]) => money(v, c)).join(" + ") : money(0, "EGP");
};

function Kpi({
  icon: Icon,
  title,
  value,
  sub,
}: {
  icon: typeof Wallet;
  title: string;
  value: string | null;
  sub: string;
}) {
  return (
    <div className="ca-kpi">
      <span className="tx">
        <span className="t">{title}</span>
        {value === null ? <span className="sk" /> : <b className="v num">{value}</b>}
        <span className="s">{sub}</span>
      </span>
      <span className="ic">
        <Icon aria-hidden />
      </span>
    </div>
  );
}

function Sel({
  label,
  value,
  onChange,
  children,
}: {
  label?: string;
  value: string;
  onChange: (v: string) => void;
  children: ReactNode;
}) {
  return (
    <label className="ca-sel">
      {label ? <span className="k">{label}</span> : null}
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-label={label ?? "اختيار"}
      >
        {children}
      </select>
      <ChevronDown className="cv" aria-hidden />
    </label>
  );
}

function Details({
  a,
  balance,
  keeper,
  canManage,
  isGm,
  seeMoney,
  onEdit,
  onKeeper,
  onClose,
  onReopen,
}: {
  a: CashAccount;
  balance: number | null;
  keeper: string | null;
  canManage: boolean;
  isGm: boolean;
  seeMoney: boolean;
  onEdit: () => void;
  onKeeper: () => void;
  onClose: () => void;
  onReopen: () => void;
}) {
  const recent = useQuery({
    ...movementsPageQuery({ account: a.id, from: "", to: "", page: 1, size: 8 }),
    enabled: seeMoney,
  });
  const Icon = kindIcon(a);
  const internal = a.code.startsWith("NET-");
  const why = (a as CashAccount & { close_reason?: string | null }).close_reason;
  return (
    <div className="ca-detail">
      <div className="ca-card head">
        <span className="ic">
          <Icon aria-hidden />
        </span>
        <span className="who">
          <b>{a.name}</b>
          <small>
            {KIND_WORD[a.kind] ?? a.kind} · <span dir="ltr">{a.code}</span>
          </small>
        </span>
        <span className={cn("ca-badge", a.is_active ? "good" : "bad")}>
          {a.is_active ? "نشط" : "ملغي"}
        </span>
      </div>
      {balance !== null && (
        <div className="ca-card bal">
          <small>الرصيد الحالي</small>
          <b className={cn("num", balance < 0 && "bad")}>{money(balance, a.currency)}</b>
        </div>
      )}
      <section className="ca-card sec">
        <h3>معلومات الحساب</h3>
        <dl>
          <Row k="العملة" v={a.currency} />
          {a.bank_name ? <Row k="البنك" v={a.bank_name} /> : null}
          {a.account_number ? (
            <Row
              k="رقم الحساب"
              v={
                <span dir="ltr" className="num">
                  {maskAccount(a.account_number)}
                </span>
              }
            />
          ) : null}
          {a.iban ? (
            <Row
              k="IBAN"
              v={
                <span dir="ltr" className="num">
                  {maskAccount(a.iban)}
                </span>
              }
            />
          ) : null}
          {a.holder_name ? <Row k="صاحب الحساب" v={a.holder_name} /> : null}
          <Row k="المسؤول" v={internal ? "—" : (keeper ?? "مفيش")} />
          <Row k="تاريخ الإنشاء" v={dateAr(a.created_at.slice(0, 10))} />
          {!a.is_active && why ? <Row k="سبب الإلغاء" v={why} /> : null}
          {a.notes ? <Row k="ملاحظات" v={a.notes} /> : null}
        </dl>
      </section>
      {seeMoney && (
        <section className="ca-card sec">
          <h3>آخر الحركات</h3>
          {!recent.data ? (
            <p className="muted">بيحمّل…</p>
          ) : recent.data.rows.length === 0 ? (
            <p className="muted">مفيش حركة على الحساب ده لسه.</p>
          ) : (
            <ul className="moves">
              {recent.data.rows.map((m) => (
                <li key={m.id}>
                  <span>
                    <b className="num" dir="ltr">
                      {m.ref}
                    </b>
                    <small>
                      {dateAr(m.movement_date)} · {label(DOC_KINDS, m.kind)}
                      {m.party_name ? ` · ${m.party_name}` : ""}
                    </small>
                  </span>
                  <span className={cn("num amt", m.direction > 0 ? "good" : "bad")}>
                    {m.direction > 0 ? "+" : "−"}
                    {money(Number(m.amount), a.currency)}
                  </span>
                </li>
              ))}
            </ul>
          )}
          <p className="muted small">إجمالي الحركات: {recent.data?.total ?? "…"}</p>
        </section>
      )}
      <section className="ca-card sec">
        <h3>إجراءات سريعة</h3>
        <div className="quick">
          {seeMoney && (
            <Link to="/cash-balances" search={{ account: a.id } as never} className="ca-btn line">
              <ExternalLink aria-hidden /> كل الحركات والرصيد
            </Link>
          )}
          {canManage && (
            <button type="button" className="ca-btn line" onClick={onEdit}>
              <Pencil aria-hidden /> تعديل البيانات
            </button>
          )}
          {isGm && !internal && a.is_active && (
            <button type="button" className="ca-btn line" onClick={onKeeper}>
              <UserCog aria-hidden /> {a.custodian_id ? "غيّر المسؤول" : "عيّن مسؤول"}
            </button>
          )}
          {isGm && !internal && a.is_active && (
            <button type="button" className="ca-btn line bad" onClick={onClose}>
              <Trash2 aria-hidden /> إلغاء الخزينة
            </button>
          )}
          {isGm && !a.is_active && (
            <button type="button" className="ca-btn line" onClick={onReopen}>
              <RotateCcw aria-hidden /> رجّعها
            </button>
          )}
        </div>
      </section>
    </div>
  );
}

function Row({ k, v }: { k: string; v: ReactNode }) {
  return (
    <div>
      <dt>{k}</dt>
      <dd>{v}</dd>
    </div>
  );
}

function pageNumbers(page: number, pages: number): number[] {
  const start = Math.max(1, Math.min(page - 2, pages - 4));
  return Array.from({ length: Math.min(5, pages) }, (_, i) => start + i);
}

const esc = (s: string) =>
  s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] ?? c);

function printTable(title: string, head: string[], rows: string[][]) {
  const w = window.open("", "_blank");
  if (!w) return;
  w.document.write(
    `<!doctype html><html dir="rtl" lang="ar"><head><meta charset="utf-8"><title>${esc(title)}</title>` +
      `<style>body{font-family:Cairo,Tahoma,sans-serif;margin:24px;color:#111}h1{font-size:20px;margin:0 0 12px}` +
      `table{width:100%;border-collapse:collapse;font-size:12px}th,td{border:1px solid #ccc;padding:5px 7px;text-align:start}th{background:#eef4f4}` +
      `@page{size:A4 landscape;margin:12mm}</style></head><body><h1>${esc(title)} — ${esc(dateAr(todayCairo()))}</h1>` +
      `<table><thead><tr>${head.map((h) => `<th>${esc(h)}</th>`).join("")}</tr></thead><tbody>${rows
        .map((r) => `<tr>${r.map((c) => `<td>${esc(c)}</td>`).join("")}</tr>`)
        .join("")}</tbody></table></body></html>`,
  );
  w.document.close();
  setTimeout(() => {
    w.focus();
    w.print();
  }, 300);
}

// the reference's dark palette under .dark; the day theme reads the shared --vx-* tokens
const CA_CSS = `
.vxca{--a-bg:var(--vx-bg);--a-card:var(--vx-surface);--a-up:var(--vx-bg-2);--a-line:var(--vx-line);--a-row:var(--vx-divider);
--a-acc:var(--vx-teal);--a-good:var(--vx-success);--a-good-bg:var(--vx-success-bg);--a-bad:var(--vx-danger);--a-bad-bg:var(--vx-danger-bg);
--a-tx:var(--vx-text);--a-tx2:var(--vx-text-2);--a-onacc:#FFFFFF;--a-glow:rgba(7,143,130,.14)}
.dark .vxca{--a-bg:#031719;--a-card:#062326;--a-up:#0A2F33;--a-line:#174448;--a-row:#0F3A3D;
--a-acc:#19C9AE;--a-good:#22C58B;--a-good-bg:rgba(34,197,139,.14);--a-bad:#EF7777;--a-bad-bg:rgba(239,119,119,.12);
--a-tx:#F1F7F6;--a-tx2:#94AFAC;--a-onacc:#02312C;--a-glow:rgba(25,201,174,.22)}
.vxca{font-family:"Cairo",var(--font-sans);color:var(--a-tx);background:var(--a-bg);border-radius:16px;padding:16px;display:grid;gap:14px;grid-template-columns:minmax(0,1fr)}
.vxca.drawer{border-radius:0;min-height:100%}
.vxca .num{font-variant-numeric:tabular-nums;unicode-bidi:isolate}
.vxca svg{flex:none}
.vxca .muted{color:var(--a-tx2)}
.vxca .good{color:var(--a-good)}.vxca .bad{color:var(--a-bad)}
.vxca small{display:block;font-size:11.5px;color:var(--a-tx2)}
.ca-head{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:12px}
.ca-head .tt{display:flex;align-items:center;gap:12px}
.ca-head .tt .ic{display:grid;place-items:center;width:52px;height:52px;border-radius:14px;background:var(--a-up);color:var(--a-acc)}
.ca-head .tt .ic svg{width:28px;height:28px}
.ca-head h1{font-size:26px;font-weight:800;line-height:1.2}
.ca-head p{font-size:12.5px;color:var(--a-tx2);margin-top:3px}
.ca-head .acts{display:flex;flex-wrap:wrap;gap:8px}
.ca-btn{display:inline-flex;align-items:center;justify-content:center;gap:8px;height:40px;padding:0 16px;border-radius:10px;border:1px solid var(--a-line);background:var(--a-card);color:var(--a-tx);font-size:13.5px;font-weight:700;white-space:nowrap;cursor:pointer;transition:border-color .15s,filter .15s}
.ca-btn svg{width:17px;height:17px}
.ca-btn:hover:not(:disabled){border-color:var(--a-acc)}
.ca-btn:focus-visible{outline:2px solid var(--a-acc);outline-offset:2px}
.ca-btn:disabled{opacity:.5;cursor:not-allowed}
.ca-btn.pri{background:var(--a-acc);border-color:var(--a-acc);color:var(--a-onacc);box-shadow:0 0 16px var(--a-glow)}
.ca-btn.pri:hover:not(:disabled){filter:brightness(1.07)}
.ca-btn.ghost{background:transparent}
.ca-btn.on{border-color:var(--a-acc);color:var(--a-acc)}
.ca-btn.line{width:100%;background:transparent;border-color:var(--a-tx2)}
.ca-btn.line.bad{border-color:color-mix(in oklab,var(--a-bad) 60%,transparent);color:var(--a-bad)}
.ca-card{border:1px solid var(--a-line);border-radius:14px;background:var(--a-card)}
.ca-kpis{display:grid;gap:12px;grid-template-columns:repeat(4,minmax(0,1fr))}
.ca-kpi{display:flex;align-items:center;justify-content:space-between;gap:12px;min-height:96px;padding:14px 18px;border:1px solid var(--a-line);border-radius:14px;background:var(--a-card);min-width:0}
.ca-kpi .tx{display:flex;flex-direction:column;gap:6px;min-width:0}
.ca-kpi .t{font-size:14px;font-weight:800}
.ca-kpi .v{font-size:25px;font-weight:800;line-height:1.1;overflow-wrap:anywhere}
.ca-kpi .s{font-size:11.5px;color:var(--a-tx2)}
.ca-kpi .ic{display:grid;place-items:center;width:52px;height:52px;border-radius:50%;background:var(--a-up);color:var(--a-acc)}
.ca-kpi .ic svg{width:26px;height:26px}
.ca-kpi .sk{display:block;height:26px;width:60%;border-radius:8px;background:var(--a-up);animation:cap 1.2s ease-in-out infinite}
@keyframes cap{50%{opacity:.5}}
.ca-bar{display:flex;flex-wrap:wrap;align-items:center;gap:10px}
.ca-search{display:flex;align-items:center;gap:8px;height:40px;flex:1 1 20rem;padding:0 12px;border:1px solid var(--a-line);border-radius:10px;background:var(--a-card)}
.ca-search svg{width:17px;height:17px;color:var(--a-tx2)}
.ca-search input{flex:1;min-width:0;background:transparent;border:0;color:var(--a-tx);font:inherit;font-size:13px}
.ca-search input:focus{outline:none}
.ca-search:focus-within{outline:2px solid var(--a-acc);outline-offset:1px}
.ca-search button{display:grid;place-items:center;color:var(--a-tx2)}
.ca-search button svg{width:15px;height:15px}
.ca-sel{position:relative;display:inline-flex;align-items:center;gap:6px;height:40px;padding:0 12px;border:1px solid var(--a-line);border-radius:10px;background:var(--a-card);font-size:13px;min-width:11rem}
.ca-sel .k{color:var(--a-tx2);white-space:nowrap;font-weight:700}
.ca-sel select{appearance:none;flex:1;background:transparent;border:0;color:var(--a-tx);font:inherit;font-weight:700;padding-inline-end:22px;cursor:pointer}
.ca-sel select option{background:var(--a-card);color:var(--a-tx)}
.ca-sel select:focus-visible{outline:2px solid var(--a-acc);outline-offset:2px;border-radius:4px}
.ca-sel .cv{position:absolute;inset-inline-end:10px;width:15px;height:15px;color:var(--a-tx2);pointer-events:none}
.ca-more{display:flex;flex-wrap:wrap;align-items:center;gap:14px;padding:10px 12px;border:1px dashed var(--a-line);border-radius:10px}
.ca-check{display:inline-flex;align-items:center;gap:6px;font-size:12.5px;cursor:pointer}
.ca-check input{accent-color:var(--a-acc)}
.ca-tablecard{padding:6px 6px 0;overflow:hidden}
.ca-tablewrap{overflow-x:auto}
.ca-table{width:100%;border-collapse:collapse;font-size:13.5px}
.ca-table th{height:44px;padding:0 14px;text-align:start;font-size:13px;font-weight:800;color:var(--a-tx);background:var(--a-up);white-space:nowrap}
.ca-table th:first-child{border-start-start-radius:10px}
.ca-table th:last-child{border-start-end-radius:10px}
.ca-table td{height:46px;padding:4px 14px;border-bottom:1px solid var(--a-row);white-space:nowrap}
.ca-table td.nm{font-weight:700;white-space:normal;min-width:12rem}
.ca-table td.b{font-weight:800}
.ca-table tbody tr{cursor:pointer;transition:background .12s}
.ca-table tbody tr:hover td{background:color-mix(in oklab,var(--a-acc) 6%,transparent)}
.ca-table tbody tr:focus-visible{outline:2px solid var(--a-acc);outline-offset:-2px}
.ca-table .code{font-weight:800;color:var(--a-acc);font-variant-numeric:tabular-nums}
.ca-table .kind{display:inline-flex;align-items:center;gap:7px}
.ca-table .kind svg{width:17px;height:17px;color:var(--a-tx2)}
.ca-table .acc{display:inline-flex;align-items:center;gap:6px}
.ca-table .acc .num{color:var(--a-tx2)}
.ca-table .keeper{display:inline-flex;align-items:center;gap:6px}
.ca-table .c-act{width:1%}
.ca-table .acts{display:inline-flex;gap:8px}
.ca-ico{display:grid;place-items:center;width:32px;height:32px;border-radius:8px;border:1px solid var(--a-line);background:transparent;color:var(--a-tx);cursor:pointer}
.ca-ico svg{width:16px;height:16px}
.ca-ico:hover{border-color:var(--a-acc);color:var(--a-acc)}
.ca-ico:focus-visible{outline:2px solid var(--a-acc);outline-offset:1px}
.ca-ico.bad{color:var(--a-bad);border-color:color-mix(in oklab,var(--a-bad) 55%,transparent)}
.ca-ico.bad:hover{background:var(--a-bad-bg);color:var(--a-bad)}
.ca-badge{display:inline-flex;align-items:center;height:24px;padding:0 12px;border-radius:999px;font-size:12px;font-weight:700;border:1px solid}
.ca-badge.good{color:var(--a-good);background:var(--a-good-bg);border-color:color-mix(in oklab,var(--a-good) 45%,transparent)}
.ca-badge.bad{color:var(--a-bad);background:var(--a-bad-bg);border-color:color-mix(in oklab,var(--a-bad) 45%,transparent)}
.ca-foot{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px;padding:12px 10px;font-size:13px;color:var(--a-tx2)}
.ca-foot b{color:var(--a-tx)}
.ca-foot .ca-sel{min-width:8rem}
.ca-pg{display:flex;gap:6px}
.ca-pg button{min-width:36px;height:36px;border-radius:9px;border:1px solid var(--a-line);background:var(--a-card);color:var(--a-tx);font-size:13px;font-weight:700;display:grid;place-items:center}
.ca-pg button svg{width:16px;height:16px}
.ca-pg button[aria-current=page]{background:var(--a-acc);border-color:var(--a-acc);color:var(--a-onacc)}
.ca-pg button:disabled{opacity:.4}
.ca-sk{display:grid;gap:8px;padding:8px}
.ca-sk div{height:42px;border-radius:9px;background:var(--a-up);animation:cap 1.2s ease-in-out infinite}
.ca-empty,.ca-err{padding:34px 12px;text-align:center;color:var(--a-tx2)}
.ca-err{color:var(--a-bad)}
.ca-detail{display:grid;gap:12px}
.ca-detail .head{display:flex;align-items:center;gap:10px;padding:12px}
.ca-detail .head .ic{display:grid;place-items:center;width:44px;height:44px;border-radius:11px;background:var(--a-up);color:var(--a-acc)}
.ca-detail .head .ic svg{width:22px;height:22px}
.ca-detail .head .who{flex:1;min-width:0}
.ca-detail .head .who b{display:block;font-size:15.5px;font-weight:800}
.ca-detail .bal{padding:14px}
.ca-detail .bal b{display:block;font-size:24px;font-weight:800;margin-top:2px}
.ca-detail .sec{padding:12px 14px}
.ca-detail h3{font-size:14.5px;font-weight:800;margin-bottom:8px}
.ca-detail dl{display:grid}
.ca-detail dl>div{display:flex;justify-content:space-between;gap:10px;padding:6px 0;border-bottom:1px solid var(--a-row);font-size:13px}
.ca-detail dl>div:last-child{border-bottom:0}
.ca-detail dt{color:var(--a-tx2)}
.ca-detail dd{font-weight:700;text-align:end}
.ca-detail .moves{display:grid}
.ca-detail .moves li{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:7px 0;border-bottom:1px solid var(--a-row);font-size:12.5px}
.ca-detail .moves li:last-child{border-bottom:0}
.ca-detail .moves .amt{font-weight:800;white-space:nowrap}
.ca-detail .small{font-size:11.5px;margin-top:6px}
.ca-detail .quick{display:grid;gap:8px}
@media (max-width:1279px){.ca-kpis{grid-template-columns:repeat(2,minmax(0,1fr))}}
@media (max-width:767px){
.vxca{padding:10px}
.ca-head h1{font-size:21px}
.ca-head .acts{width:100%}.ca-head .acts .ca-btn{flex:1 1 calc(50% - 8px);padding:0 8px}
.ca-kpis{grid-template-columns:minmax(0,1fr) minmax(0,1fr)}.ca-kpi{min-height:84px;padding:12px}.ca-kpi .v{font-size:19px}.ca-kpi .ic{width:40px;height:40px}
.ca-kpis>.ca-kpi:nth-child(3){grid-column:1/-1}.ca-kpis>.ca-kpi:last-child{grid-column:1/-1;order:-1}
.ca-search{flex-basis:100%}.ca-sel{flex:1 1 calc(50% - 10px);min-width:0}
.ca-table thead{display:none}
.ca-table,.ca-table tbody{display:block}
.ca-table tr{display:grid;grid-template-columns:1fr 1fr;gap:6px 12px;padding:12px;border-bottom:1px solid var(--a-row)}
.ca-table td{display:block;height:auto;padding:0;border:0;white-space:normal}
.ca-table td[data-label]::before{content:attr(data-label);display:block;font-size:10.5px;color:var(--a-tx2)}
.ca-table td.nm{grid-column:1/-1;min-width:0;order:-1;font-size:15px}
.ca-table td.c-act{grid-column:1/-1;width:auto}
.ca-foot{justify-content:center}
}
`;
