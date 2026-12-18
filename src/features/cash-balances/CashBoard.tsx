// «أرصدة الخزائن والحسابات» (`/cash-balances`) in the owner's reference look (2026-12-05: «نسخة من الصورة»): header
// actions, four cards, filters, every treasury / bank / wallet as a card, the picked account's ledger with a running
// balance, and its details panel on the right. Reads only: `fin_cash_account_summary` (balances — unchanged),
// `fin_cash_period` (in / out per period), `fin_account_movements` (server pages, running balance — unchanged),
// `fin_cash_pending`, `fin_reconcile`. «إضافة حركة» opens the existing `NewDocumentDialog` with the account picked; a row
// opens the existing `DocumentSheet` (its reversal rules); «مطابقة الحساب» = the existing bank reconciliation page.
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeftRight,
  ArrowDownLeft,
  ArrowUpRight,
  BadgeCheck,
  CalendarDays,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  Database,
  Download,
  FileText,
  Filter,
  Info,
  Landmark,
  List,
  PanelRightOpen,
  Pencil,
  Plus,
  Printer,
  RefreshCw,
  Scale,
  Search,
  ShieldAlert,
  Smartphone,
  Vault,
  Wallet,
  X,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { useAuth } from "@/lib/auth";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { NoAccess } from "@/features/master-data/components";
import { cashAccountsQuery } from "@/features/master-data/api";
import { custodiansQuery } from "@/features/my-cash/api";
import { dateAr } from "@/features/operations/model";
import { todayCairo } from "@/features/finance/model";
import { DOC_KINDS, label } from "@/features/finance/model";
import { downloadText, toCsv } from "@/features/ledger/model";
import {
  DocumentSheet,
  NEW_DOC_TITLES,
  NewDocumentDialog,
  type NewDocKind,
} from "@/features/finance/components";
import {
  accountPendingQuery,
  accountSummaryQuery,
  allMovements,
  cashPeriodQuery,
  movementsPageQuery,
  reconcileQuery,
  type AccountSummary,
  type MovementRow,
} from "@/features/finance/api";
import {
  KIND_WORD,
  cardTotals,
  change,
  filterAccounts,
  isInternal,
  mainOf,
  money,
  monthStart,
  sumText,
  type AccountFilters,
} from "./model";
import { ACCOUNT_CARD_CSS, AccountCard } from "./AccountCard";
import { accountTheme } from "./account-theme";
import { isPartnerLoan, partnerOwed } from "@/features/partner-loan/model";
import { PartnerLoanPanel } from "@/features/partner-loan/PartnerLoanPanel";

const SIZES = [10, 25, 50, 100];
const FILTERS: AccountFilters = {
  q: "",
  kind: "",
  status: "active",
  currency: "",
  moved: false,
  internal: true,
};

const CHECK_LABELS: Record<string, string> = {
  movements_match_documents: "حركة الخزائن تطابق السندات",
  no_negative_account_balance: "لا يوجد حساب برصيد سالب",
  movement_currency_matches_account: "عملة الحركة = عملة الحساب",
  allocations_within_document: "لا يوجد سند مخصص بأكثر من قيمته",
  allocation_currency_matches: "عملة التخصيص = عملة السند",
  direct_payments_fully_allocated: "الدفع المباشر مخصص بالكامل",
  reversed_documents_clean: "المستندات المعكوسة بلا تخصيصات وبقيد عكسي واحد",
  drafts_without_money: "طلبات الصرف لم تحرك فلوسًا",
  customer_credit_not_negative: "أرصدة العملاء المقدمة غير سالبة",
  supplier_advance_not_negative: "الدفعات المقدمة للموردين غير سالبة",
  reservations_overpaid: "حجوزات مدفوع فيها أكثر من المستحق (بعد إلغاء/تخفيض)",
  suppliers_overpaid: "موردون مدفوع لهم أكثر من التكلفة على حجز",
};

const iconOf = (a: Pick<AccountSummary, "kind" | "code">) =>
  isInternal(a)
    ? ArrowLeftRight
    : a.kind === "cashbox"
      ? Vault
      : a.kind === "wallet"
        ? Smartphone
        : a.kind === "bank"
          ? Landmark
          : Wallet;

export function CashBoard({
  selectedId,
  onSelect,
}: {
  selectedId: string | undefined;
  onSelect: (id: string) => void;
}) {
  const { allows } = useAuth();
  const can = allows("finance.view");
  const qc = useQueryClient();
  const today = todayCairo();
  const [range, setRange] = useState({ from: monthStart(today), to: today });
  const all = range.from === "" && range.to === "";
  const accounts = useQuery({ ...accountSummaryQuery, enabled: can });
  const period = useQuery({
    ...cashPeriodQuery(all ? "2000-01-01" : range.from || "2000-01-01", range.to || today),
    enabled: can,
  });
  const pending = useQuery({ ...accountPendingQuery, enabled: can });
  // bank name / number for the branded cards (the same list the details panel reads)
  const details = useQuery(cashAccountsQuery);
  const detailOf = useMemo(
    () => new Map((details.data ?? []).map((d) => [d.id, d])),
    [details.data],
  );
  const [f, setF] = useState<AccountFilters>(FILTERS);
  const [more, setMore] = useState(false);
  const [checking, setChecking] = useState(false);
  const [creating, setCreating] = useState<NewDocKind | null>(null);
  const [doc, setDoc] = useState<string | null>(null);
  const [drawer, setDrawer] = useState(false);

  const list = accounts.data ?? [];
  const shown = useMemo(() => filterAccounts(list, f, period.data), [list, f, period.data]);
  // the four cards follow the filters (owner 2026-12-08); only internal accounts shown → count them
  const onlyInternal = shown.length > 0 && shown.every(isInternal);
  const t = useMemo(
    () => cardTotals(shown, period.data, { internal: onlyInternal }),
    [shown, period.data, onlyInternal],
  );
  const filtered = JSON.stringify(f) !== JSON.stringify(FILTERS);
  const currencies = useMemo(() => [...new Set(list.map((a) => a.currency))], [list]);
  const selected =
    list.find((a) => a.id === selectedId) ??
    shown.find((a) => !isInternal(a) && !isPartnerLoan(a)) ??
    shown[0];

  useEffect(() => {
    if (!selectedId && selected) onSelect(selected.id);
  }, [selectedId, selected, onSelect]);

  if (!can) return <NoAccess what="أرصدة الخزائن" />;

  const kinds: { kind: NewDocKind; show: boolean }[] = [
    { kind: "receipt", show: allows("receipts.create") },
    { kind: "supplier_payment", show: allows("supplier_payments.create") },
    { kind: "customer_refund", show: allows("receipts.create") },
    { kind: "supplier_refund", show: allows("supplier_payments.create") },
    { kind: "account_transfer", show: allows("cash_accounts.manage") },
    {
      kind: "opening_balance",
      // a partner-loan account takes its opening debt from «تمويل الشركاء», never a plain opening balance
      show:
        allows("cash_accounts.manage") &&
        Number(selected?.movements ?? 0) === 0 &&
        !isPartnerLoan(selected),
    },
  ];
  const canAdd = kinds.some((k) => k.show);
  const refresh = () => void qc.invalidateQueries({ queryKey: ["fin"] });
  const comp = !all && range.from !== "";

  const exportAccounts = () =>
    downloadText(
      toCsv(
        [
          "الحساب",
          "الكود",
          "النوع",
          "العملة",
          "الحالة",
          "الرصيد",
          "مقبوض في الفترة",
          "مدفوع في الفترة",
          "حركات الفترة",
        ],
        shown.map((a) => {
          const p = period.data?.get(a.id);
          return [
            a.name,
            a.code,
            KIND_WORD[a.kind] ?? a.kind,
            a.currency,
            a.is_active ? "نشط" : "موقوف",
            Number(a.balance),
            p?.inflow ?? 0,
            p?.outflow ?? 0,
            p?.movements ?? 0,
          ];
        }),
      ),
      `أرصدة الخزائن والحسابات ${today}.csv`,
    );

  const printAccounts = () =>
    printHtml(
      "أرصدة الخزائن والحسابات",
      `${range.from ? dateAr(range.from) : "من البداية"} – ${dateAr(range.to || today)}`,
      ["الحساب", "النوع", "العملة", "الرصيد", "مقبوض", "مدفوع", "حركات"],
      shown.map((a) => {
        const p = period.data?.get(a.id);
        return [
          a.name,
          KIND_WORD[a.kind] ?? a.kind,
          a.currency,
          money(Number(a.balance), a.currency),
          money(p?.inflow ?? 0, a.currency),
          money(p?.outflow ?? 0, a.currency),
          String(p?.movements ?? 0),
        ];
      }),
    );

  const panel = selected ? (
    <Details
      a={selected}
      period={period.data?.get(selected.id)}
      pending={pending.data?.get(selected.id)}
      all={all}
      canAdd={canAdd}
      kinds={kinds}
      onAll={() => setRange({ from: "", to: "" })}
      onAdd={setCreating}
      onClose={() => setDrawer(false)}
    />
  ) : null;

  return (
    <div className="vxcs" dir="rtl">
      <style>{CS_CSS + ACCOUNT_CARD_CSS}</style>
      <div className="cs-grid">
        <aside className="cs-side" aria-label="تفاصيل الخزينة / الحساب">
          {panel ?? <div className="cs-card cs-sk tall" />}
        </aside>

        <div className="cs-main">
          <header className="cs-head">
            <div>
              <h1>أرصدة الخزائن والحسابات</h1>
              <p>عرض أرصدة جميع الخزائن والحسابات البنكية ومتابعة حركاتها المالية بالتفصيل.</p>
            </div>
            <div className="cs-acts">
              <button type="button" className="cs-btn" onClick={refresh}>
                <RefreshCw aria-hidden /> تحديث البيانات
              </button>
              <button
                type="button"
                className="cs-btn"
                onClick={printAccounts}
                disabled={!shown.length}
              >
                <Printer aria-hidden /> طباعة التقرير
              </button>
              <button
                type="button"
                className="cs-btn"
                onClick={exportAccounts}
                disabled={!shown.length}
              >
                <Download aria-hidden /> تصدير Excel
              </button>
              <button type="button" className="cs-btn pri" onClick={() => setChecking(true)}>
                <Scale aria-hidden /> مطابقة الحسابات
              </button>
            </div>
          </header>

          {accounts.error ? (
            <div className="cs-card cs-err" role="alert">
              {accounts.error instanceof Error ? accounts.error.message : "تعذر تحميل الأرصدة."}
            </div>
          ) : null}

          <section className="cs-kpis" aria-label="ملخص الأرصدة">
            <Kpi
              strong
              icon={Database}
              title="إجمالي الأرصدة الحالية"
              value={accounts.data ? sumText(t.balance) : null}
              sub={
                filtered
                  ? `حسب الفلتر: ${shown.length} ${shown.length === 1 ? "حساب" : "حسابات"}${onlyInternal ? "" : " (من غير الداخلية)"}`
                  : "الحسابات النشطة (من غير الحسابات الداخلية)"
              }
            />
            <Kpi
              icon={FileText}
              title="عدد الحركات"
              value={period.data ? String(t.movements) : null}
              sub={
                <Delta
                  v={comp ? change(t.movements, t.prevMovements) : null}
                  label="في الفترة المحددة"
                />
              }
            />
            <Kpi
              icon={ArrowUpRight}
              tone="good"
              title="إجمالي المقبوضات"
              value={period.data ? sumText(t.inflow) : null}
              sub={
                <Delta
                  v={comp ? change(mainOf(t.inflow), mainOf(t.prevInflow)) : null}
                  label="في الفترة المحددة"
                />
              }
            />
            <Kpi
              icon={ArrowLeftRight}
              tone="bad"
              title="إجمالي المدفوعات"
              value={period.data ? sumText(t.outflow) : null}
              sub={
                <Delta
                  v={comp ? change(mainOf(t.outflow), mainOf(t.prevOutflow)) : null}
                  label="في الفترة المحددة"
                  invert
                />
              }
            />
          </section>

          <section className="cs-card cs-accounts" aria-label="الخزائن والحسابات">
            <div className="cs-bar">
              <label className="cs-sel">
                <span className="k">نوع الحساب:</span>
                <select
                  value={f.kind}
                  onChange={(e) => setF((x) => ({ ...x, kind: e.target.value }))}
                >
                  <option value="">الكل</option>
                  {Object.entries(KIND_WORD).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
                <ChevronDown className="cv" aria-hidden />
              </label>
              <label className="cs-sel">
                <span className="k">حالة الحساب:</span>
                <select
                  value={f.status}
                  onChange={(e) =>
                    setF((x) => ({ ...x, status: e.target.value as AccountFilters["status"] }))
                  }
                >
                  <option value="active">نشط</option>
                  <option value="inactive">موقوف</option>
                  <option value="">الكل</option>
                </select>
                <ChevronDown className="cv" aria-hidden />
              </label>
              <label className="cs-search">
                <Search aria-hidden />
                <input
                  value={f.q}
                  onChange={(e) => setF((x) => ({ ...x, q: e.target.value }))}
                  placeholder="بحث في الخزائن والحسابات..."
                  aria-label="بحث في الخزائن والحسابات"
                />
              </label>
              <button
                type="button"
                className={cn("cs-btn", more && "on")}
                aria-expanded={more}
                onClick={() => setMore((v) => !v)}
              >
                <Filter aria-hidden /> تصفية متقدمة
              </button>
              <button
                type="button"
                className="cs-btn only-sm"
                onClick={() => setDrawer(true)}
                disabled={!selected}
              >
                <PanelRightOpen aria-hidden /> تفاصيل الحساب
              </button>
            </div>
            {more && (
              <div className="cs-more">
                {currencies.length > 1 && (
                  <label className="cs-sel">
                    <span className="k">العملة:</span>
                    <select
                      value={f.currency}
                      onChange={(e) => setF((x) => ({ ...x, currency: e.target.value }))}
                    >
                      <option value="">الكل</option>
                      {currencies.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                    <ChevronDown className="cv" aria-hidden />
                  </label>
                )}
                <label className="cs-check">
                  <input
                    type="checkbox"
                    checked={f.moved}
                    onChange={(e) => setF((x) => ({ ...x, moved: e.target.checked }))}
                  />
                  اللي فيها حركة في الفترة بس
                </label>
                <label className="cs-check">
                  <input
                    type="checkbox"
                    checked={f.internal}
                    onChange={(e) => setF((x) => ({ ...x, internal: e.target.checked }))}
                  />
                  ورّي الحسابات الداخلية (المقاصة / الخصم)
                </label>
                <button type="button" className="cs-btn sm" onClick={() => setF(FILTERS)}>
                  <X aria-hidden /> مسح الفلاتر
                </button>
              </div>
            )}
            <PartnerLoanPanel onOpen={onSelect} />
            {!accounts.data ? (
              <div className="cs-cards">
                {Array.from({ length: 8 }, (_, i) => (
                  <div key={i} className="cs-acc cs-sk" />
                ))}
              </div>
            ) : shown.length === 0 ? (
              <p className="cs-empty">
                {list.length === 0 ? (
                  <>
                    لا توجد خزائن أو حسابات. أضفها من{" "}
                    <Link to="/cash-accounts" className="lnk">
                      الخزن والحسابات
                    </Link>
                    .
                  </>
                ) : (
                  "مفيش حساب على الفلاتر دي."
                )}
              </p>
            ) : (
              <div className="cs-cards" role="listbox" aria-label="اختار الحساب">
                {shown.map((a) => {
                  const Icon = iconOf(a);
                  const on = a.id === selected?.id;
                  const wait = pending.data?.get(a.id);
                  const d = detailOf.get(a.id);
                  // the owner's branded cards (2026-12-08); an account of no known brand keeps the plain card
                  const theme = accountTheme({ ...a, bank_name: d?.bank_name ?? "" });
                  if (theme)
                    return (
                      <AccountCard
                        key={a.id}
                        theme={theme}
                        name={a.name}
                        code={a.code}
                        number={d?.account_number}
                        balance={money(Number(a.balance), a.currency)}
                        negative={Number(a.balance) < 0}
                        active={a.is_active}
                        selected={on}
                        wait={wait ? money(wait.amount, a.currency) : null}
                        onSelect={() => onSelect(a.id)}
                      />
                    );
                  return (
                    <button
                      key={a.id}
                      type="button"
                      role="option"
                      aria-selected={on}
                      className={cn("cs-acc", on && "on", !a.is_active && "off")}
                      onClick={() => onSelect(a.id)}
                    >
                      <span className="txt">
                        <span className="nm">{a.name}</span>
                        <span className="kd">
                          {isPartnerLoan(a)
                            ? "تمويل الشريك · مش من فلوس الشركة"
                            : (KIND_WORD[a.kind] ?? a.kind)}
                          {!a.is_active ? " · موقوف" : ""}
                        </span>
                        {isPartnerLoan(a) ? (
                          <b className="bal num">
                            {money(partnerOwed(Number(a.balance)), a.currency)}
                            <span className="block text-xs font-normal">
                              {partnerOwed(Number(a.balance)) > 0 ? "مستحق للشريك" : "متسدد"}
                            </span>
                          </b>
                        ) : (
                          <b className={cn("bal num", Number(a.balance) < 0 && "neg")}>
                            {money(Number(a.balance), a.currency)}
                          </b>
                        )}
                        {wait ? (
                          <span className="wait">
                            + {money(wait.amount, a.currency)} مستني تأكيد
                          </span>
                        ) : null}
                      </span>
                      <span className="ic">
                        <Icon aria-hidden />
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </section>

          {selected && (
            <Ledger
              key={selected.id}
              a={selected}
              range={range}
              setRange={setRange}
              canAdd={canAdd}
              kinds={kinds}
              onAdd={setCreating}
              onOpen={setDoc}
            />
          )}
        </div>
      </div>

      <Sheet open={drawer} onOpenChange={setDrawer}>
        <SheetContent side="right" className="w-[92vw] max-w-sm overflow-y-auto border-0 p-0">
          <SheetTitle className="sr-only">تفاصيل الخزينة / الحساب</SheetTitle>
          <div className="vxcs drawer" dir="rtl">
            <style>{CS_CSS + ACCOUNT_CARD_CSS}</style>
            {panel}
          </div>
        </SheetContent>
      </Sheet>

      {checking && <ReconcileDialog onClose={() => setChecking(false)} />}
      {creating && selected && (
        <NewDocumentDialog
          kind={creating}
          preset={{ account: selected.id, currency: selected.currency }}
          onClose={() => setCreating(null)}
          onDone={() => {
            setCreating(null);
            refresh();
          }}
        />
      )}
      {doc && <DocumentSheet id={doc} onClose={() => setDoc(null)} />}
    </div>
  );
}

function Kpi({
  icon: Icon,
  title,
  value,
  sub,
  tone,
  strong,
}: {
  icon: typeof Wallet;
  title: string;
  value: string | null;
  sub: ReactNode;
  tone?: "good" | "bad";
  strong?: boolean;
}) {
  return (
    <div className={cn("cs-kpi", strong && "strong")}>
      <span className="tx">
        <span className="tt">{title}</span>
        {value === null ? (
          <span className="cs-sk line" />
        ) : (
          <b className={cn("vv num", strong && "acc")}>{value}</b>
        )}
        <span className="sb">{sub}</span>
      </span>
      <span className={cn("ic", tone)}>
        <Icon aria-hidden />
      </span>
    </div>
  );
}

function Delta({ v, label, invert }: { v: number | null; label: string; invert?: boolean }) {
  if (v === null) return <>{label}</>;
  const up = v >= 0;
  const good = invert ? !up : up;
  return (
    <span className={cn("delta", good ? "good" : "bad")}>
      <span className="num">
        {up ? "+" : ""}
        {v}%
      </span>
      {up ? <ArrowUpRight aria-hidden /> : <ArrowDownLeft aria-hidden />}
      <span className="muted">مقارنة بالفترة السابقة</span>
    </span>
  );
}

function AddMenu({
  kinds,
  onAdd,
  children,
}: {
  kinds: { kind: NewDocKind; show: boolean }[];
  onAdd: (k: NewDocKind) => void;
  children: ReactNode;
}) {
  return (
    <DropdownMenu dir="rtl">
      <DropdownMenuTrigger asChild>{children}</DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="min-w-56">
        {kinds
          .filter((k) => k.show)
          .map((k) => (
            <DropdownMenuItem key={k.kind} onSelect={() => onAdd(k.kind)}>
              {NEW_DOC_TITLES[k.kind]}
            </DropdownMenuItem>
          ))}
        <DropdownMenuItem asChild>
          <Link to="/company-expenses">مصروف (صفحة المصروفات)</Link>
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <Link to="/other-income">إيراد آخر (صفحة الإيرادات الأخرى)</Link>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function Details({
  a,
  period,
  pending,
  all,
  canAdd,
  kinds,
  onAll,
  onAdd,
  onClose,
}: {
  a: AccountSummary;
  period: { inflow: number; outflow: number; movements: number } | undefined;
  pending: { amount: number; transfers: number } | undefined;
  all: boolean;
  canAdd: boolean;
  kinds: { kind: NewDocKind; show: boolean }[];
  onAll: () => void;
  onAdd: (k: NewDocKind) => void;
  onClose: () => void;
}) {
  const { allows } = useAuth();
  const info = useQuery(cashAccountsQuery);
  const keepers = useQuery(custodiansQuery);
  const row = info.data?.find((x) => x.id === a.id);
  const keeper = keepers.data?.find((k) => k.account_id === a.id)?.custodian_name;
  const Icon = iconOf(a);
  const net = (period?.inflow ?? 0) - (period?.outflow ?? 0);
  const canRec = allows("bank.reconcile") && a.kind !== "cashbox" && !isInternal(a);
  return (
    <div className="cs-panel">
      <div className="ph">
        <h2>تفاصيل الخزينة / الحساب</h2>
        <button type="button" className="x" aria-label="اقفل" onClick={onClose}>
          <X />
        </button>
      </div>
      <div className="cs-card head">
        <span className="ic">
          <Icon aria-hidden />
        </span>
        <span className="who">
          <b>{a.name}</b>
          <small>{KIND_WORD[a.kind] ?? a.kind}</small>
        </span>
        <span className={cn("badge", a.is_active ? "good" : "bad")}>
          {a.is_active ? "نشط" : "موقوف"}
        </span>
      </div>
      <div className="cs-card bal">
        <span>
          <small>الرصيد الحالي</small>
          <b className={cn("num", Number(a.balance) < 0 && "neg")}>
            {money(Number(a.balance), a.currency)}
          </b>
        </span>
        <Database aria-hidden />
      </div>
      {pending && pending.amount > 0 && (
        <Link to="/transfer-checks" className="cs-card waitbox">
          + {money(pending.amount, a.currency)} مستني تأكيد الحسابات ({pending.transfers} حركة) — مش
          محسوب في الرصيد
        </Link>
      )}
      <section className="cs-card sec">
        <h3>
          معلومات الحساب <Info aria-hidden />
        </h3>
        <dl>
          <Row k="نوع الحساب" v={KIND_WORD[a.kind] ?? a.kind} />
          <Row
            k="الكود"
            v={
              <span className="num" dir="ltr">
                {a.code}
              </span>
            }
          />
          <Row k="العملة" v={a.currency} />
          {row?.bank_name ? <Row k="البنك" v={row.bank_name} /> : null}
          {row?.account_number ? (
            <Row
              k="رقم الحساب"
              v={
                <span className="num" dir="ltr">
                  {row.account_number}
                </span>
              }
            />
          ) : null}
          <Row k="تاريخ الإنشاء" v={row?.created_at ? dateAr(row.created_at.slice(0, 10)) : "—"} />
          <Row k="المسؤول" v={keeper ?? "—"} />
          <Row k="آخر حركة" v={a.last_movement ? dateAr(a.last_movement) : "—"} />
        </dl>
      </section>
      <section className="cs-card sec">
        <h3>
          ملخص الحركة {all ? "(من البداية)" : "في الفترة"} <CalendarDays aria-hidden />
        </h3>
        <dl className="sum">
          <Row
            k="إجمالي المقبوضات"
            v={<b className="num good">{money(period?.inflow ?? 0, a.currency)}</b>}
          />
          <Row
            k="إجمالي المدفوعات"
            v={<b className="num bad">{money(period?.outflow ?? 0, a.currency)}</b>}
          />
          <Row
            k="صافي الحركة"
            v={<b className={cn("num", net < 0 ? "bad" : "good")}>{money(net, a.currency)}</b>}
          />
          <Row k="عدد الحركات" v={<b className="num">{period?.movements ?? 0}</b>} />
        </dl>
      </section>
      <section className="cs-card sec">
        <h3>
          إجراءات الحساب <Pencil aria-hidden />
        </h3>
        <div className="actions">
          <button type="button" className="cs-btn line" onClick={onAll}>
            عرض كل الحركات <List aria-hidden />
          </button>
          {canAdd && (
            <AddMenu kinds={kinds} onAdd={onAdd}>
              <button type="button" className="cs-btn line">
                إضافة حركة جديدة <Plus aria-hidden />
              </button>
            </AddMenu>
          )}
          {canRec && (
            <Link
              to="/bank-reconciliation"
              search={{ account: a.id } as never}
              className="cs-btn line"
            >
              مطابقة الحساب <Scale aria-hidden />
            </Link>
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

function Ledger({
  a,
  range,
  setRange,
  canAdd,
  kinds,
  onAdd,
  onOpen,
}: {
  a: AccountSummary;
  range: { from: string; to: string };
  setRange: (r: { from: string; to: string }) => void;
  canAdd: boolean;
  kinds: { kind: NewDocKind; show: boolean }[];
  onAdd: (k: NewDocKind) => void;
  onOpen: (doc: string) => void;
}) {
  const [page, setPage] = useState(1);
  const [size, setSize] = useState(25);
  const [busy, setBusy] = useState<"" | "csv" | "print">("");
  const q = useQuery(
    movementsPageQuery({ account: a.id, from: range.from, to: range.to, page, size }),
  );
  useEffect(() => setPage(1), [range.from, range.to, size]);
  const total = q.data?.total ?? 0;
  const pages = Math.max(1, Math.ceil(total / size));
  const Icon = iconOf(a);
  const cur = a.currency;
  const nums = pageNumbers(page, pages);

  const fetchAll = async (kind: "csv" | "print") => {
    setBusy(kind);
    try {
      const rows = await allMovements(a.id, range.from, range.to);
      const when = `${range.from ? dateAr(range.from) : "من البداية"} – ${range.to ? dateAr(range.to) : "النهارده"}`;
      if (kind === "csv")
        downloadText(
          toCsv(
            [
              "التاريخ",
              "رقم الحركة",
              "النوع",
              "الطرف",
              "البيان",
              "مدين (مقبوض)",
              "دائن (مدفوع)",
              "الرصيد",
              "العملة",
            ],
            rows.map((m) => [
              m.movement_date,
              m.ref,
              label(DOC_KINDS, m.kind),
              m.party_name ?? "",
              m.description ?? "",
              m.direction > 0 ? Number(m.amount) : "",
              m.direction < 0 ? Number(m.amount) : "",
              Number(m.balance),
              cur,
            ]),
          ),
          `حركة ${a.name} ${todayCairo()}.csv`,
        );
      else
        printHtml(
          `حركة: ${a.name}`,
          when,
          ["التاريخ", "رقم الحركة", "النوع", "البيان", "مدين (مقبوض)", "دائن (مدفوع)", "الرصيد"],
          rows.map((m) => [
            dateAr(m.movement_date),
            m.ref,
            label(DOC_KINDS, m.kind),
            [m.party_name, m.description].filter(Boolean).join(" — "),
            m.direction > 0 ? money(Number(m.amount), cur) : "",
            m.direction < 0 ? money(Number(m.amount), cur) : "",
            money(Number(m.balance), cur),
          ]),
        );
    } finally {
      setBusy("");
    }
  };

  return (
    <section className="cs-card cs-ledger" aria-label={`حركة ${a.name}`}>
      <div className="lh">
        <h2>
          <span className="ic">
            <Icon aria-hidden />
          </span>
          حركة: {a.name}
        </h2>
        <div className="tools">
          <label className="cs-date">
            <CalendarDays aria-hidden />
            <input
              type="date"
              aria-label="من تاريخ"
              value={range.from}
              max={range.to || undefined}
              onChange={(e) => setRange({ ...range, from: e.target.value })}
            />
            {range.from && (
              <button
                type="button"
                aria-label="امسح"
                onClick={() => setRange({ ...range, from: "" })}
              >
                <X />
              </button>
            )}
          </label>
          <span className="to">إلى</span>
          <label className="cs-date">
            <CalendarDays aria-hidden />
            <input
              type="date"
              aria-label="إلى تاريخ"
              value={range.to}
              min={range.from || undefined}
              onChange={(e) => setRange({ ...range, to: e.target.value })}
            />
          </label>
          <button
            type="button"
            className="cs-btn sm"
            disabled={!!busy || !total}
            onClick={() => void fetchAll("print")}
          >
            <Printer aria-hidden /> {busy === "print" ? "بيجهز…" : "طباعة"}
          </button>
          <button
            type="button"
            className="cs-btn sm"
            disabled={!!busy || !total}
            onClick={() => void fetchAll("csv")}
          >
            <Download aria-hidden /> {busy === "csv" ? "بيجهز…" : "تصدير Excel"}
          </button>
          {canAdd && (
            <AddMenu kinds={kinds} onAdd={onAdd}>
              <button type="button" className="cs-btn pri sm">
                <Plus aria-hidden /> إضافة حركة
              </button>
            </AddMenu>
          )}
        </div>
      </div>

      {q.error ? (
        <p className="cs-err">
          {q.error instanceof Error ? q.error.message : "تعذر تحميل الحركة."}
        </p>
      ) : !q.data ? (
        <div className="cs-rows">
          {Array.from({ length: 6 }, (_, i) => (
            <div key={i} className="cs-sk row" />
          ))}
        </div>
      ) : q.data.rows.length === 0 ? (
        <p className="cs-empty">مفيش حركة على الحساب ده في الفترة دي.</p>
      ) : (
        <div className="cs-tablewrap">
          <table className="cs-table">
            <thead>
              <tr>
                <th>#</th>
                <th>التاريخ</th>
                <th>رقم الحركة</th>
                <th>النوع</th>
                <th>البيان / التفاصيل</th>
                <th>مدين (مقبوض)</th>
                <th>دائن (مدفوع)</th>
                <th>الرصيد</th>
              </tr>
            </thead>
            <tbody>
              {q.data.rows.map((m: MovementRow, i) => (
                <tr
                  key={m.id}
                  tabIndex={0}
                  onClick={() => onOpen(m.document_id)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") onOpen(m.document_id);
                  }}
                >
                  <td className="num muted" data-label="#">
                    {(page - 1) * size + i + 1}
                  </td>
                  <td className="num" data-label="التاريخ">
                    {dateAr(m.movement_date)}
                  </td>
                  <td data-label="رقم الحركة">
                    <span className="ref num" dir="ltr">
                      {m.ref}
                    </span>
                  </td>
                  <td data-label="النوع">{label(DOC_KINDS, m.kind)}</td>
                  <td className="desc" data-label="البيان">
                    {m.party_name ? <b>{m.party_name}</b> : null}
                    {m.description ? <small>{m.description}</small> : null}
                    {!m.party_name && !m.description ? "—" : null}
                  </td>
                  <td className="num good" data-label="مدين (مقبوض)">
                    {m.direction > 0 ? money(Number(m.amount), cur) : ""}
                  </td>
                  <td className="num bad" data-label="دائن (مدفوع)">
                    {m.direction < 0 ? money(Number(m.amount), cur) : ""}
                  </td>
                  <td className="num b" data-label="الرصيد">
                    {money(Number(m.balance), cur)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="foot">
        <span>
          إجمالي <b className="num">{total}</b> حركة · صفحة <b className="num">{page}</b> من{" "}
          <b className="num">{pages}</b>
        </span>
        <nav className="pg" aria-label="الصفحات">
          <button
            type="button"
            disabled={page <= 1}
            onClick={() => setPage(1)}
            aria-label="أول صفحة"
          >
            <ChevronsRight />
          </button>
          <button
            type="button"
            disabled={page <= 1}
            onClick={() => setPage(page - 1)}
            aria-label="اللي قبل"
          >
            <ChevronRight />
          </button>
          {nums.map((n) => (
            <button
              key={n}
              type="button"
              className="num"
              aria-current={n === page ? "page" : undefined}
              onClick={() => setPage(n)}
            >
              {n}
            </button>
          ))}
          <button
            type="button"
            disabled={page >= pages}
            onClick={() => setPage(page + 1)}
            aria-label="اللي بعد"
          >
            <ChevronLeft />
          </button>
          <button
            type="button"
            disabled={page >= pages}
            onClick={() => setPage(pages)}
            aria-label="آخر صفحة"
          >
            <ChevronsLeft />
          </button>
        </nav>
        <label className="cs-sel size">
          <span className="k">لكل صفحة</span>
          <select value={size} onChange={(e) => setSize(Number(e.target.value))}>
            {SIZES.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
          <ChevronDown className="cv" aria-hidden />
        </label>
      </div>
    </section>
  );
}

/** up to five page numbers around the current one */
export function pageNumbers(page: number, pages: number): number[] {
  const start = Math.max(1, Math.min(page - 2, pages - 4));
  return Array.from({ length: Math.min(5, pages) }, (_, i) => start + i);
}

function ReconcileDialog({ onClose }: { onClose: () => void }) {
  const q = useQuery({ ...reconcileQuery, staleTime: 0 });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] max-w-3xl overflow-y-auto" dir="rtl">
        <DialogTitle className="flex items-center gap-2">
          <Scale className="size-5 text-primary" /> مطابقة الحسابات
        </DialogTitle>
        <DialogDescription>
          فحص السندات والحركات والأرصدة (نفس المطابقة الموجودة في السيستم).
        </DialogDescription>
        {q.error ? (
          <p className="text-sm text-bad">
            {q.error instanceof Error ? q.error.message : "تعذر تشغيل المطابقة."}
          </p>
        ) : !q.data ? (
          <p className="text-sm text-muted-foreground">جارٍ الفحص…</p>
        ) : (
          <ul className="grid gap-1.5 text-sm sm:grid-cols-2">
            {q.data.map((c) => {
              const ok = Number(c.problem_count) === 0;
              const refs = Array.isArray(c.details)
                ? (c.details as unknown[]).filter((x): x is string => typeof x === "string")
                : [];
              return (
                <li
                  key={c.check_code}
                  className="flex items-start gap-2 rounded-md border px-3 py-2"
                >
                  {ok ? (
                    <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-good" />
                  ) : (
                    <ShieldAlert
                      className={cn(
                        "mt-0.5 size-4 shrink-0",
                        c.severity === "error" ? "text-bad" : "text-amber-600",
                      )}
                    />
                  )}
                  <span>
                    {CHECK_LABELS[c.check_code] ?? c.check_code}
                    {!ok && (
                      <span className="block text-xs text-muted-foreground">
                        {Number(c.problem_count).toLocaleString("ar-EG")}{" "}
                        {c.severity === "error" ? "خطأ" : "تنبيه"}
                        {refs.length > 0 && (
                          <>
                            {": "}
                            <span dir="ltr">{refs.slice(0, 8).join(", ")}</span>
                          </>
                        )}
                      </span>
                    )}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
        <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <BadgeCheck className="size-4" /> مطابقة كشف البنك نفسه من «تسوية البنك» لكل حساب.
        </p>
      </DialogContent>
    </Dialog>
  );
}

const esc = (s: string) =>
  s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] ?? c);

/** a plain printable page (title, period, table) in a new window */
function printHtml(title: string, sub: string, head: string[], rows: string[][]) {
  const w = window.open("", "_blank");
  if (!w) return;
  w.document.write(
    `<!doctype html><html dir="rtl" lang="ar"><head><meta charset="utf-8"><title>${esc(title)}</title>` +
      `<style>body{font-family:Cairo,Tahoma,sans-serif;margin:24px;color:#111}h1{font-size:20px;margin:0 0 4px}p{color:#555;margin:0 0 14px;font-size:12px}` +
      `table{width:100%;border-collapse:collapse;font-size:12px}th,td{border:1px solid #ccc;padding:5px 7px;text-align:start}th{background:#eef4f4}` +
      `td{font-variant-numeric:tabular-nums}@page{size:A4 landscape;margin:12mm}</style></head><body>` +
      `<h1>${esc(title)}</h1><p>${esc(sub)} · طُبع ${esc(dateAr(todayCairo()))}</p><table><thead><tr>${head
        .map((h) => `<th>${esc(h)}</th>`)
        .join("")}</tr></thead><tbody>${rows
        .map((r) => `<tr>${r.map((c) => `<td>${esc(c)}</td>`).join("")}</tr>`)
        .join("")}</tbody></table></body></html>`,
  );
  w.document.close();
  setTimeout(() => {
    w.focus();
    w.print();
  }, 300);
}

// the owner's palette (2026-12-05) under .dark; light tokens by default, like the other redesigned pages
const CS_CSS = `
.vxcs{--c-bg:var(--vx-bg);--c-sf:var(--vx-surface);--c-card:var(--vx-surface);--c-up:var(--vx-bg-2);--c-line:var(--vx-line);--c-row:var(--vx-divider);
--c-acc:var(--vx-teal);--c-good:var(--vx-success);--c-bad:var(--vx-danger);--c-warn:var(--vx-warning);--c-tx:var(--vx-text);--c-tx2:var(--vx-text-2);--c-okfg:#FFFFFF;--c-glow:rgba(229,88,43,.16)}
.dark .vxcs{--c-bg:#0F0F0F;--c-sf:#141414;--c-card:#171717;--c-up:#1F1F1F;--c-line:#2C2C2C;--c-row:#232323;
--c-acc:#FF6A3D;--c-good:#22C58B;--c-bad:#EF7777;--c-warn:#F2C66D;--c-tx:#F4F4F4;--c-tx2:#A2A2A2;--c-okfg:#171717;--c-glow:rgba(255,106,61,.22)}
.vxcs{font-family:"Cairo",var(--font-sans);color:var(--c-tx);background:var(--c-bg);border-radius:16px;padding:14px}
.vxcs.drawer{border-radius:0;min-height:100%}
.vxcs .num{font-variant-numeric:tabular-nums;unicode-bidi:isolate}
.vxcs svg{flex:none}
.vxcs .muted{color:var(--c-tx2)}
.vxcs .good{color:var(--c-good)}.vxcs .bad{color:var(--c-bad)}.vxcs .neg{color:var(--c-bad)}
.vxcs small{display:block;font-size:11px;color:var(--c-tx2);font-weight:500}
.cs-grid{display:grid;gap:16px;grid-template-columns:330px minmax(0,1fr);align-items:start}
.cs-side{position:sticky;top:4.5rem;max-height:calc(100dvh - 5.5rem);overflow-y:auto}
.cs-main{display:grid;gap:14px;min-width:0}
.cs-card{border:1px solid var(--c-line);border-radius:14px;background:var(--c-sf)}
.cs-err{padding:12px;color:var(--c-bad)}
.cs-head{display:flex;flex-wrap:wrap;align-items:flex-start;justify-content:space-between;gap:12px}
.cs-head h1{font-size:25px;font-weight:800;line-height:1.25}
.cs-head p{font-size:12.5px;color:var(--c-tx2);margin-top:4px}
.cs-acts{display:flex;flex-wrap:wrap;gap:8px}
.cs-btn{display:inline-flex;align-items:center;justify-content:center;gap:8px;height:40px;padding:0 16px;border-radius:10px;border:1px solid var(--c-line);background:var(--c-sf);color:var(--c-tx);font-size:13.5px;font-weight:700;white-space:nowrap;cursor:pointer;transition:border-color .15s,filter .15s}
.cs-btn svg{width:17px;height:17px}
.cs-btn:hover:not(:disabled){border-color:var(--c-acc)}
.cs-btn:focus-visible{outline:2px solid var(--c-acc);outline-offset:2px}
.cs-btn:disabled{opacity:.5;cursor:not-allowed}
.cs-btn.pri{background:var(--c-acc);border-color:var(--c-acc);color:var(--c-okfg)}
.cs-btn.pri:hover:not(:disabled){filter:brightness(1.08)}
.cs-btn.sm{height:36px;padding:0 12px;font-size:12.5px}
.cs-btn.on{border-color:var(--c-acc);color:var(--c-acc)}
.cs-btn.line{width:100%;justify-content:center;background:transparent;border-color:var(--c-tx2)}
.cs-btn.only-sm{display:none}
.cs-kpis{display:grid;gap:12px;grid-template-columns:repeat(4,minmax(0,1fr))}
.cs-kpi{display:flex;align-items:flex-start;justify-content:space-between;gap:12px;padding:14px 16px;border:1px solid var(--c-line);border-radius:14px;background:var(--c-sf);min-width:0}
.cs-kpi.strong{border:1.5px solid var(--c-acc);box-shadow:0 0 18px var(--c-glow)}
.cs-kpi .tx{display:flex;flex-direction:column;gap:6px;min-width:0}
.cs-kpi .tt{font-size:14px;font-weight:800}
.cs-kpi .vv{font-size:22px;font-weight:800;line-height:1.15;overflow-wrap:anywhere}
.cs-kpi .vv.acc{color:var(--c-acc)}
.cs-kpi .sb{font-size:11.5px;color:var(--c-tx2)}
.cs-kpi .ic{display:grid;place-items:center;width:46px;height:46px;border-radius:12px;background:var(--c-up);color:var(--c-acc)}
.cs-kpi .ic svg{width:24px;height:24px}
.cs-kpi .ic.good{color:var(--c-good)}.cs-kpi .ic.bad{color:var(--c-bad);background:color-mix(in oklab,var(--c-bad) 14%,transparent)}
.delta{display:inline-flex;align-items:center;gap:4px;font-weight:700}
.delta svg{width:13px;height:13px}
.delta.good{color:var(--c-good)}.delta.bad{color:var(--c-bad)}
.delta .muted{font-weight:500;margin-inline-start:4px}
.cs-sk{background:var(--c-up);border-radius:10px;animation:csp 1.2s ease-in-out infinite}
.cs-sk.line{display:block;height:26px;width:75%}
.cs-sk.tall{height:520px}
.cs-sk.row{height:40px}
@keyframes csp{50%{opacity:.5}}
.cs-accounts{padding:12px;display:grid;gap:12px}
.cs-bar{display:flex;flex-wrap:wrap;align-items:center;gap:10px}
.cs-sel{position:relative;display:inline-flex;align-items:center;gap:6px;height:38px;padding:0 12px;border:1px solid var(--c-line);border-radius:10px;background:var(--c-card);font-size:13px;min-width:12rem}
.cs-sel .k{color:var(--c-tx2);white-space:nowrap}
.cs-sel select{appearance:none;flex:1;background:transparent;border:0;color:var(--c-tx);font:inherit;font-weight:700;padding-inline-end:22px;cursor:pointer}
.cs-sel select option{background:var(--c-sf);color:var(--c-tx)}
.cs-sel select:focus-visible{outline:2px solid var(--c-acc);outline-offset:2px;border-radius:4px}
.cs-sel .cv{position:absolute;inset-inline-end:10px;width:15px;height:15px;color:var(--c-tx2);pointer-events:none}
.cs-sel.size{min-width:9rem}
.cs-search{display:flex;align-items:center;gap:8px;height:38px;flex:1;min-width:14rem;max-width:22rem;padding:0 12px;border:1px solid var(--c-line);border-radius:10px;background:var(--c-card)}
.cs-search svg{width:17px;height:17px;color:var(--c-tx2)}
.cs-search input{flex:1;min-width:0;background:transparent;border:0;color:var(--c-tx);font:inherit;font-size:13px}
.cs-search input:focus{outline:none}
.cs-search:focus-within{outline:2px solid var(--c-acc);outline-offset:1px}
.cs-bar>.cs-btn:last-of-type{margin-inline-start:auto}
.cs-more{display:flex;flex-wrap:wrap;align-items:center;gap:14px;padding:10px 12px;border:1px dashed var(--c-line);border-radius:10px}
.cs-check{display:inline-flex;align-items:center;gap:6px;font-size:12.5px;cursor:pointer}
.cs-check input{accent-color:var(--c-acc)}
.cs-cards{display:grid;gap:14px;grid-template-columns:repeat(auto-fill,minmax(min(100%,270px),1fr))}
.cs-acc{display:flex;align-items:center;justify-content:space-between;gap:10px;min-height:76px;padding:12px 14px;border:1px solid var(--c-line);border-radius:12px;background:var(--c-card);text-align:start;cursor:pointer;transition:border-color .15s,box-shadow .15s;min-width:0}
.cs-acc:hover{border-color:color-mix(in oklab,var(--c-acc) 60%,var(--c-line))}
.cs-acc:focus-visible{outline:2px solid var(--c-acc);outline-offset:2px}
.cs-acc.on{border:1.5px solid var(--c-acc);box-shadow:0 0 16px var(--c-glow)}
.cs-acc.off{opacity:.6}
.cs-acc .txt{display:flex;flex-direction:column;gap:2px;min-width:0}
.cs-acc .nm{font-size:13.5px;font-weight:800;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.cs-acc .kd{font-size:11px;color:var(--c-tx2)}
.cs-acc .bal{font-size:17px;font-weight:800;margin-top:2px}
.cs-acc .wait{font-size:10.5px;color:var(--c-warn)}
.cs-acc .ic{display:grid;place-items:center;width:42px;height:42px;border-radius:10px;background:var(--c-up);color:var(--c-tx2)}
.cs-acc.on .ic{color:var(--c-acc)}
.cs-acc .ic svg{width:21px;height:21px}
.cs-acc.cs-sk{min-height:76px;border:0}
.cs-empty{padding:28px 10px;text-align:center;color:var(--c-tx2)}
.cs-empty .lnk{color:var(--c-acc);text-decoration:underline}
.cs-ledger{padding:12px 12px 8px;display:grid;gap:10px}
.cs-ledger .lh{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px}
.cs-ledger h2{display:flex;align-items:center;gap:10px;font-size:19px;font-weight:800}
.cs-ledger h2 .ic{display:grid;place-items:center;width:36px;height:36px;border-radius:9px;background:var(--c-up);color:var(--c-acc)}
.cs-ledger h2 .ic svg{width:19px;height:19px}
.cs-ledger .tools{display:flex;flex-wrap:wrap;align-items:center;gap:8px}
.cs-ledger .to{font-size:12.5px;color:var(--c-tx2)}
.cs-date{display:inline-flex;align-items:center;gap:6px;height:36px;padding:0 10px;border:1px solid var(--c-line);border-radius:10px;background:var(--c-card)}
.cs-date svg{width:16px;height:16px;color:var(--c-tx2)}
.cs-date input{background:transparent;border:0;color:var(--c-tx);font:inherit;font-size:12.5px;font-weight:700;width:8.4rem;color-scheme:light}
.dark .cs-date input{color-scheme:dark}
.cs-date input:focus-visible{outline:2px solid var(--c-acc);border-radius:4px}
.cs-date button{display:grid;place-items:center;color:var(--c-tx2)}
.cs-date button svg{width:14px;height:14px}
.cs-tablewrap{overflow-x:auto}
.cs-table{width:100%;border-collapse:collapse;font-size:13px}
.cs-table th{height:40px;padding:0 10px;text-align:start;font-size:12.5px;font-weight:700;color:var(--c-tx2);background:var(--c-up);white-space:nowrap}
.cs-table th:first-child{border-start-start-radius:9px;border-end-start-radius:9px}
.cs-table th:last-child{border-start-end-radius:9px;border-end-end-radius:9px}
.cs-table td{padding:7px 10px;border-bottom:1px solid var(--c-row);white-space:nowrap}
.cs-table td.desc{white-space:normal;min-width:14rem}
.cs-table td.desc b{font-weight:700}
.cs-table td.b{font-weight:800}
.cs-table tbody tr{cursor:pointer;transition:background .12s}
.cs-table tbody tr:hover td{background:color-mix(in oklab,var(--c-acc) 6%,transparent)}
.cs-table tbody tr:focus-visible{outline:2px solid var(--c-acc);outline-offset:-2px}
.cs-table .ref{font-weight:800;color:var(--c-acc)}
.cs-rows{display:grid;gap:6px}
.cs-ledger .foot{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px;padding-top:6px;font-size:12.5px;color:var(--c-tx2)}
.cs-ledger .foot b{color:var(--c-tx)}
.pg{display:flex;gap:6px}
.pg button{min-width:34px;height:34px;border-radius:9px;border:1px solid var(--c-line);background:var(--c-card);color:var(--c-tx);font-size:12.5px;font-weight:700;display:grid;place-items:center}
.pg button svg{width:16px;height:16px}
.pg button[aria-current=page]{background:var(--c-acc);border-color:var(--c-acc);color:var(--c-okfg)}
.pg button:disabled{opacity:.4}
.pg button:focus-visible{outline:2px solid var(--c-acc)}
.cs-panel{display:grid;gap:12px}
.cs-panel .ph{display:flex;align-items:center;justify-content:space-between;padding:4px 4px 0}
.cs-panel .ph h2{font-size:17px;font-weight:800}
.cs-panel .ph .x{display:none;color:var(--c-tx2)}
.cs-panel .ph .x svg{width:20px;height:20px}
.cs-panel .head{display:flex;align-items:center;gap:10px;padding:12px}
.cs-panel .head .ic{display:grid;place-items:center;width:44px;height:44px;border-radius:11px;background:var(--c-up);color:var(--c-acc)}
.cs-panel .head .ic svg{width:22px;height:22px}
.cs-panel .head .who{flex:1;min-width:0}
.cs-panel .head .who b{display:block;font-size:15px;font-weight:800}
.badge{padding:3px 12px;border-radius:999px;font-size:12px;font-weight:700;border:1px solid}
.badge.good{color:var(--c-good);border-color:color-mix(in oklab,var(--c-good) 50%,transparent);background:color-mix(in oklab,var(--c-good) 12%,transparent)}
.badge.bad{color:var(--c-bad);border-color:color-mix(in oklab,var(--c-bad) 50%,transparent)}
.cs-panel .bal{display:flex;align-items:center;justify-content:space-between;padding:14px}
.cs-panel .bal b{display:block;font-size:24px;font-weight:800;margin-top:2px}
.cs-panel .bal>svg{width:30px;height:30px;color:var(--c-acc)}
.cs-panel .waitbox{display:block;padding:10px 12px;font-size:12px;color:var(--c-warn);border-color:color-mix(in oklab,var(--c-warn) 40%,transparent)}
.cs-panel .sec{padding:12px 14px}
.cs-panel .sec h3{display:flex;align-items:center;justify-content:space-between;font-size:14.5px;font-weight:800;margin-bottom:8px}
.cs-panel .sec h3 svg{width:18px;height:18px;color:var(--c-tx2)}
.cs-panel dl{display:grid}
.cs-panel dl>div{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:6px 0;border-bottom:1px solid var(--c-row);font-size:12.5px}
.cs-panel dl>div:last-child{border-bottom:0}
.cs-panel dt{color:var(--c-tx2)}
.cs-panel dd{font-weight:700;text-align:end}
.cs-panel dl.sum dd b{font-size:14px}
.cs-panel .actions{display:grid;gap:8px}
@media (max-width:1439px){.cs-kpis{grid-template-columns:repeat(2,minmax(0,1fr))}}
@media (max-width:1179px){.cs-grid{grid-template-columns:minmax(0,1fr)}.cs-side{display:none}.cs-btn.only-sm{display:inline-flex}.cs-panel .ph .x{display:grid}}
@media (max-width:767px){
.vxcs{padding:10px}
.cs-head h1{font-size:21px}
.cs-acts{width:100%}.cs-acts .cs-btn{flex:1 1 calc(50% - 8px);padding:0 8px}
.cs-kpis{grid-template-columns:minmax(0,1fr)}
.cs-sel,.cs-search{min-width:0;flex:1 1 100%;max-width:none}
.cs-bar>.cs-btn:last-of-type{margin-inline-start:0}
.cs-bar .cs-btn{flex:1}
.cs-acc{flex-direction:row-reverse;justify-content:flex-end;padding:10px}
.cs-acc .ic{width:34px;height:34px}.cs-acc .bal{font-size:14px}
.cs-ledger .tools{width:100%}.cs-date{flex:1}.cs-date input{width:100%}
.cs-table thead{display:none}
.cs-table,.cs-table tbody{display:block}
.cs-table tr{display:grid;grid-template-columns:1fr 1fr;gap:4px 10px;padding:10px 4px;border-bottom:1px solid var(--c-row)}
.cs-table td{display:block;padding:0;border:0;white-space:normal}
.cs-table td::before{content:attr(data-label);display:block;font-size:10px;color:var(--c-tx2)}
.cs-table td:first-child,.cs-table td:empty{display:none}
.cs-table td.desc{grid-column:1/-1;min-width:0}
.cs-ledger .foot{justify-content:center}
}
`;
