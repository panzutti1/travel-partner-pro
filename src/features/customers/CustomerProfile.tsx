// The customer's own page (owner 2026-11-18): everything about one customer on its own page — who he is,
// what he booked, what he owes and paid, his balance and credit, instalments, statement, papers, contacts
// and every movement he made with us — and the things you can do for him from here.
import { useMemo, useState, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlarmClock,
  ArrowRight,
  ArrowRightLeft,
  CalendarClock,
  CirclePlus,
  ArrowDownToLine,
  ArrowUpFromLine,
  Briefcase,
  CalendarDays,
  Coins,
  Contact,
  CreditCard,
  FileText,
  HandCoins,
  LayoutGrid,
  MessageCircle,
  NotebookPen,
  Pencil,
  Phone,
  Plus,
  Settings2,
  UserRound,
  Wallet,
  Repeat,
  Copy,
  Mail,
  Scale,
  FileSpreadsheet,
  Zap,
  TrendingUp,
  Percent,
  ReceiptText,
} from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { getLang } from "@/lib/i18n";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Empty, ErrorBox, Loading } from "@/components/app/ui";
import { FormError } from "@/features/master-data/components";
import { contactsQuery } from "@/features/master-data/api";
import { KeyContactsCard } from "./KeyContacts";
import { dateAr, dateTimeAr, formatMoney } from "@/features/operations/model";
import { DOC_KINDS, parseAmount, todayCairo } from "@/features/finance/model";
import { STAGE_LABEL, eventNote } from "@/features/hotel-bookings/model";
import { customerAccountsQuery } from "@/features/hotel-bookings/api";
import { restWayLabel } from "@/features/new-booking/payment";
import { logCollection } from "@/features/receivables/api";
import { StatementView } from "@/features/statements/StatementView";
import { PartyDocumentsPanel } from "@/features/suppliers/SupplierDocs";
import { SupplierAvatar } from "@/features/suppliers/SuppliersPage";
import { SupplierLink } from "@/features/suppliers/SupplierLink";
import { NewRequestDialog } from "@/features/transfer-requests/components";
import { PartyDiscounts } from "@/features/discounts/PartyDiscounts";
import { CollectionRequestButton } from "@/features/collection-request/CollectionRequestButton";
import { PartyEmailButton } from "@/features/email/PartyEmail";
import { discountsQuery } from "@/features/discounts/api";
import { additionTotals, discountTotals, netProfit } from "@/features/discounts/model";
import { DecorArt, EmptyArt, PartyCover, type ArtName } from "./ProfileArt";
import { PartyNetButton } from "@/features/party-net/PartyNetBar";
import { PartySideSwitch } from "@/features/party-net/PartySideSwitch";
import { PartyAdjustButton } from "@/features/discounts/PartyDiscounts";
import { OpeningButton, OpeningsStrip } from "@/features/openings/PartyOpenings";
import { DebtPlanButton } from "@/features/receivables/DebtPlan";
import { ChequesButton, ChequesStrip } from "@/features/cheques/CustomerCheques";
import {
  asList,
  customerSince,
  customerSummary,
  owesAfterBalance,
  trips,
  volumeQuery,
} from "./summary";
import { ApplyBalanceDialog } from "./ApplyBalanceDialog";
import { Fold, Metric, MoneyCard } from "@/features/suppliers/SupplierProfile";
import {
  NO_PERIOD,
  PeriodFilter,
  hasPeriod,
  inPeriod,
  type Period,
} from "@/features/party-net/PeriodFilter";
import { PortalSection } from "@/features/supplier-portal/PortalSection";
import { SupplierMoves } from "@/features/suppliers/SupplierMoves";
import { StatementDialog } from "@/features/statements/StatementDialog";
import { statementDetailQuery } from "@/features/statements/api";
import { statementQuery } from "@/features/finance/api";
import { useCompany } from "@/features/company/api";
import { useAuth } from "@/lib/auth";
import { CreditDialog, DepositDialog, NettingDialog } from "./AccountDialogs";
import { CustomerEditDialog } from "./CustomerEditDialog";
import { PartyTypeDialog, usePartyTypePerms } from "./PartyTypeDialog";
import { ArchivePartyButton } from "@/features/party-archive/ArchiveParty";
import { ContactDialog } from "./PartyForms";
import { CustomerWhtTile } from "@/features/wht/CustomerWhtTile";
import { CustomerWhtBlock } from "@/features/wht/CustomerWhtBlock";
import { BadgePercent, Link2 } from "lucide-react";
import { customerKeys, customerProfileQuery, setCustomerKind, type ClassifyKind } from "./api";
import {
  ACT_FILTERS,
  BOOK_KIND,
  CBOOK_FILTERS,
  activityText,
  filterActivity,
  filterCustBookings,
  reminderText,
  waNumber,
  type ActFilter,
  type CBookFilter,
  type CustomerProfile,
  COMPANY_TYPE_TEXT,
  CUST_KIND_LABEL,
  custKind,
  kindText,
} from "./model";

export type CustomerTab =
  "overview" | "bookings" | "money" | "statement" | "activity" | "wht" | "data";
export const CUSTOMER_TABS: CustomerTab[] = [
  "overview",
  "bookings",
  "money",
  "statement",
  "activity",
  "wht",
  "data",
];

const moneyList = (m: { currency: string; v: number | null | undefined }[]) =>
  m
    .filter((x) => x.v !== null && x.v !== undefined && Number(x.v) !== 0)
    .map((x) => formatMoney(Number(x.v), x.currency))
    .join(" + ") || "—";

function Tile({
  label,
  value,
  hint,
  tone,
  icon,
}: {
  label: string;
  value: ReactNode;
  hint?: string | undefined;
  tone?: "good" | "bad" | undefined;
  icon?: ReactNode;
}) {
  return (
    <div
      className={cn(
        "vx-card flex flex-col rounded-xl border bg-card px-3.5 py-3",
        tone === "good" && "border-good/25 bg-good/10",
        tone === "bad" && "border-bad/30 bg-bad/10",
      )}
    >
      <div className="flex items-center justify-between gap-2 text-muted-foreground">
        <p className="text-xs">{label}</p>
        {icon && (
          <span aria-hidden="true" className="shrink-0 [&_svg]:size-4">
            {icon}
          </span>
        )}
      </div>
      <p
        className={cn(
          "mt-1 font-display text-lg font-semibold tabular-nums",
          tone === "good" && "text-good",
          tone === "bad" && "text-bad",
        )}
      >
        {value}
      </p>
      {hint && <p className="text-[11px] text-muted-foreground">{hint}</p>}
    </div>
  );
}

/** «هامش مجمل الربح %» on the services already done, after the GM's discounts are left aside */
function marginHint(
  money: readonly { currency: string; sold_realized?: number; profit_realized?: number | null }[],
) {
  const parts = money
    .filter((m) => Number(m.sold_realized ?? 0) > 0 && m.profit_realized != null)
    .map(
      (m) =>
        `${Math.round((Number(m.profit_realized) / Number(m.sold_realized)) * 1000) / 10}% ${m.currency}`,
    );
  return parts.length
    ? `الخدمات اللي بدأت · هامش ${parts.join(" · ")} · بعد خصومات المدير العام`
    : "الخدمات اللي بدأت (البيع − تكلفة الموردين − خصومات المدير العام)";
}

/** the dark tile that repeats «عليه لينا» (same text, passed in — never calculated here) */
function BalanceHero({ value, after }: { value: string; after?: string | undefined }) {
  return (
    <div className="relative col-span-2 flex flex-col justify-center overflow-hidden rounded-xl border border-white/10 bg-[oklch(0.22_0.045_225)] px-4 py-3 text-white shadow-sm">
      <DecorArt
        name="overview-teal-wave"
        className="inset-0 size-full opacity-40 mix-blend-screen"
      />
      <div className="relative flex items-center justify-between gap-2">
        <p className="text-xs text-white/80">الرصيد المستحق على العميل</p>
        <Coins aria-hidden="true" className="size-5 text-amber-300" />
      </div>
      <p className="relative mt-1 font-display text-2xl font-semibold tabular-nums">{value}</p>
      {after ? (
        <p className="relative mt-0.5 text-xs font-medium text-amber-200">{after}</p>
      ) : (
        <p className="relative text-[11px] text-white/70">حتى تاريخه</p>
      )}
    </div>
  );
}

/** a labelled row of tiles (الحجوزات / الفلوس) */
function TileRow({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section aria-label={title}>
      <p className="mb-1 text-[11px] font-normal text-muted-foreground/70">{title}</p>
      <div className="grid grid-cols-2 gap-2.5 md:grid-cols-3 xl:grid-cols-6">{children}</div>
    </section>
  );
}

function Block({
  title,
  icon,
  children,
  actions,
  art,
}: {
  title: string;
  icon?: ReactNode;
  children: ReactNode;
  actions?: ReactNode;
  /** a faint decorative picture (visual only) */
  art?: ReactNode;
}) {
  return (
    <section className="vx-card relative overflow-hidden rounded-2xl border bg-card shadow-sm">
      {art}
      <header className="relative flex flex-wrap items-center gap-2 border-b px-4 py-2.5">
        {icon}
        <h3 className="font-semibold">{title}</h3>
        {actions && <div className="ms-auto flex flex-wrap gap-2">{actions}</div>}
      </header>
      <div className="relative p-4">{children}</div>
    </section>
  );
}

/** a faint picture in the end corner of a block */
const corner = (name: ArtName, size = "h-24 w-44") => (
  <DecorArt
    name={name}
    className={`bottom-0 end-0 ${size} rounded-ss-2xl opacity-20 dark:opacity-30`}
  />
);
/** a faint strip behind a block's header only (never behind a table) */
const strip = (name: ArtName) => (
  <DecorArt name={name} className="end-0 top-0 h-11 w-64 opacity-15 dark:opacity-25" />
);

const TAB_CLS =
  "gap-1.5 rounded-lg px-3 py-2 data-[state=active]:bg-primary data-[state=active]:text-primary-foreground data-[state=active]:shadow-sm";

const bookingLink = (id: string) => ({
  to: "/booking-stages" as never,
  search: { open: id } as never,
});

export function CustomerProfilePage({
  id,
  tab: tabParam,
  onTab,
  portal,
}: {
  id: string;
  /** open «بوابة العميل» (the link from a customer's comment notification) */
  portal?: boolean;
  /** none in the address = «كشف الحساب» first when he may see it (owner 2026-12-01), else «نظرة عامة» */
  tab: CustomerTab | undefined;
  onTab: (t: CustomerTab) => void;
}) {
  const q = useQuery(customerProfileQuery(id));
  const { allows } = useAuth();
  const acct = useQuery({ ...customerAccountsQuery("", id), enabled: Boolean(id) });
  const disc = useQuery({ ...discountsQuery(id), enabled: Boolean(id), retry: false });
  const vol = useQuery({ ...volumeQuery(id, "customer"), enabled: Boolean(id), retry: false });
  const [dialog, setDialog] = useState<
    | null
    | "deposit"
    | "credit"
    | "netting"
    | "withdraw"
    | "promise"
    | "note"
    | "edit"
    | "type"
    | "apply"
  >(null);
  const qc = useQueryClient();
  const typePerms = usePartyTypePerms();
  const companyInfo = useCompany();
  // the dashboard's folded sections and the panels in the middle of the page (owner 2026-12-08, the supplier page's
  // twin); a `tab` in the address opens its section
  const [sections, setSections] = useState<Set<string>>(
    () =>
      new Set<string>([
        ...(tabParam && tabParam !== "bookings" ? [tabParam] : []),
        ...(portal ? ["portal"] : []),
      ]),
  );
  const [panel, setPanel] = useState<"all" | "wht" | "bookings" | null>(
    tabParam === "bookings" ? "bookings" : null,
  );
  const [excelBusy, setExcelBusy] = useState(false);
  const [stmtPdf, setStmtPdf] = useState(false);
  const [stmtXlsBusy, setStmtXlsBusy] = useState(false);
  const [period, setPeriod] = useState<Period>(NO_PERIOD);
  const toggleSection = (k: string) =>
    setSections((s) => {
      const n = new Set(s);
      if (n.has(k)) n.delete(k);
      else {
        n.add(k);
        if (CUSTOMER_TABS.includes(k as CustomerTab)) onTab(k as CustomerTab);
      }
      return n;
    });
  if (q.error) return <ErrorBox error={q.error} />;
  if (q.isLoading || !q.data) return <Loading label="بنجمع كل حاجة عن العميل" />;
  const p = q.data;
  // «الخصم 3%» tab: the booking team, finance and the GM (owner 2026-12-05)
  const canWht =
    allows("hotel_bookings.manage") ||
    allows("receipts.create") ||
    allows("transfer_requests.approve");
  const a = acct.data?.[0];
  const phone = p.contacts.find((c) => c.phone)?.phone ?? "";
  const money = p.stats.money;
  // what he owes: the server's `stats.money[].owes` ALREADY includes what is left of his opening balance / additions
  // (`ops_private.customer_profile` adds `adj_open`), so it is not added again here (2026-11-29: a 50,000 opening
  // balance showed as 100,000 — «100k دي جت منين؟ هو عليه 50k بس»)
  const owedBy: Record<string, number> = {};
  for (const m of money) if (Number(m.owes) > 0) owedBy[m.currency] = Number(m.owes);
  const owes = Object.entries(owedBy)
    .filter(([, v]) => v > 0)
    .map(([currency, v]) => ({ currency, v }));
  const late = p.installments.reduce((s, i) => s + Number(i.late_count), 0);
  const owesText = moneyList(owes); // one value for «عليه لينا» and the dark balance tile
  // «عليه بعد خصم رصيده» (owner 2026-11-22): money on his account not yet spent on these bookings
  const unspent = owesAfterBalance(owes, p.balances);
  const afterText = unspent.length
    ? moneyList(
        owes.map((o) => ({
          currency: o.currency,
          v: unspent.find((u) => u.currency === o.currency)?.after ?? o.v,
        })),
      )
    : "";
  // applying unallocated credit is finance's / the GM's (owner decision 5, 2026-11-22; checked in the RPC too)
  const canApply = allows("customer_credit.apply");
  const pick = (
    k:
      | "pending"
      | "expected"
      | "penalties"
      | "penalties_unapproved"
      | "profit_expected"
      | "at_supplier"
      | "held_for_finance",
  ) =>
    money
      .filter((m) => Number(m[k] ?? 0) > 0)
      .map((m) => ({ currency: m.currency, v: Number(m[k] ?? 0) }));
  const pendingList = pick("pending");
  const expectedText = pendingList.length ? moneyList(pick("expected")) : "";
  const sum = customerSummary(p, todayCairo());
  const since = customerSince(p);
  const discounts = discountTotals(disc.data, "customer");
  const additions = additionTotals(disc.data, "customer");
  const refresh = () => void qc.invalidateQueries({ queryKey: customerKeys.one(id) });

  const remind = async () => {
    const text = reminderText(p.party.name, owes, formatMoney);
    try {
      await logCollection({
        party: id,
        kind: "reminder",
        note: "تذكير واتساب من صفحة العميل",
        refs: p.bookings.filter((b) => Number(b.owes) > 0).map((b) => b.ref),
      });
      refresh();
    } catch {
      /* the reminder still goes out */
    }
    window.open(
      `https://wa.me/${waNumber(phone)}?text=${encodeURIComponent(text)}`,
      "_blank",
      "noopener",
    );
  };

  const email = p.contacts.find((c) => c.email)?.email ?? "";
  const person =
    p.contacts.find((c) => c.is_primary && c.name && c.name !== p.party.name)?.name ?? "";
  const copy = (v: string) =>
    void navigator.clipboard
      ?.writeText(v)
      .then(() => toast.success("اتنسخ"))
      .catch(() => toast.error("تعذر النسخ"));
  // «صافي رصيد الحساب» per currency: what he owes on his bookings less his balance not spent yet
  // (+ = عليه لينا, − = ليه عندنا; owner 2026-12-08)
  const netBy: Record<string, number> = { ...owedBy };
  for (const b of p.balances) netBy[b.currency] = (netBy[b.currency] ?? 0) - Number(b.balance);
  const netList = Object.entries(netBy).filter(([, v]) => Math.abs(v) >= 0.005);
  const netText = netList.length
    ? netList.map(([c, v]) => (v < 0 ? "−" : "+") + formatMoney(Math.abs(v), c)).join("  ")
    : "—";
  const hasCredit = netList.some(([, v]) => v < 0);
  const balancesText = moneyList(p.balances.map((b) => ({ currency: b.currency, v: b.balance })));
  const profitList = netProfit(
    money.map((m) => ({ currency: m.currency, profit: m.profit_realized ?? m.profit })),
    disc.data,
    "customer",
  );
  const stmtCurrency =
    p.party.default_currency || money[0]?.currency || p.bookings[0]?.currency || "EGP";
  // «من / إلى» (owner 2026-12-08): the bookings of the period by their first day; the cards stay as of today
  const filtered = hasPeriod(period);
  const pb = filtered ? p.bookings.filter((b) => inPeriod(b.start, period)) : p.bookings;
  const pp: CustomerProfile = filtered ? { ...p, bookings: pb } : p;
  const live = pb.filter((b) => !b.cancelled);
  const sumOn = (k: "due" | "paid") => {
    const m: Record<string, number> = {};
    for (const b of live) m[b.currency] = (m[b.currency] ?? 0) + Number(b[k] ?? 0);
    return Object.entries(m).map(([currency, v]) => ({ currency, v: Math.round(v * 100) / 100 }));
  };
  const periodProfit = (() => {
    const m: Record<string, number> = {};
    for (const b of live) m[b.currency] = (m[b.currency] ?? 0) + Number(b.profit_realized ?? 0);
    return Object.entries(m).map(([currency, v]) => ({ currency, v: Math.round(v * 100) / 100 }));
  })();
  const periodTrips = new Set(live.map((b) => b.group_id ?? b.reservation_id)).size;
  // the last 5 bookings, newest booked first, one row per booking
  const latest: CustomerProfile["bookings"] = [];
  const seenRes = new Set<string>();
  for (const b of [...pb].sort((x, y) => y.created_at.localeCompare(x.created_at))) {
    const k = b.group_id ?? b.reservation_id;
    if (seenRes.has(k)) continue;
    seenRes.add(k);
    latest.push(b);
    if (latest.length === 5) break;
  }
  async function bookingsExcel() {
    setExcelBusy(true);
    try {
      const { downloadCustomerBookings } = await import("./bookings-excel");
      await downloadCustomerBookings(pp);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "تعذر تجهيز ملف الإكسل");
    } finally {
      setExcelBusy(false);
    }
  }
  async function statementExcel() {
    setStmtXlsBusy(true);
    try {
      const s = {
        party: p.party.id,
        side: "customer" as const,
        currency: stmtCurrency,
        from: period.from,
        to: period.to,
      };
      const [d, rows] = await Promise.all([
        qc.fetchQuery(statementDetailQuery(s)),
        qc.fetchQuery(statementQuery(s)),
      ]);
      const { downloadStatement } = await import("@/features/statements/excel");
      await downloadStatement(d, rows, companyInfo.name);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "تعذر تجهيز ملف Excel");
    } finally {
      setStmtXlsBusy(false);
    }
  }

  return (
    <div className="space-y-3">
      <Link
        to={"/customers" as never}
        className="inline-flex items-center gap-1 text-sm text-primary print:hidden"
      >
        <ArrowRight className="size-4 ltr:rotate-180" /> كل العملاء
      </Link>

      <OpeningsStrip party={p.party.id} side="customer" />
      <ChequesStrip party={p.party.id} />

      {/* A. who he is — the supplier page's header (owner 2026-12-08: «نسخة من صفحة المورد … مصطلحات العملاء») */}
      <header className="vx-card flex flex-wrap items-center gap-x-5 gap-y-3 rounded-2xl border bg-card p-3.5 shadow-sm print:hidden">
        <SupplierAvatar name={p.party.name} cover={null} className="size-16 text-xl" />
        <div className="min-w-[12rem] flex-1">
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="font-display text-xl font-semibold">{p.party.name}</h1>
            <PartySideSwitch party={p.party.id} view="customer" both={p.party.is_supplier} />
          </div>
          <p className="text-xs text-muted-foreground">
            <span dir="ltr">{p.party.code}</span>
            {p.party.legal_name ? ` · ${p.party.legal_name}` : ""}
            {p.party.category ? ` · ${p.party.category}` : ""}
          </p>
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            <span className="rounded-full bg-muted px-2 py-0.5 text-[11px]">
              {kindText(p.party)}
            </span>
            <span
              className={cn(
                "rounded-full px-2 py-0.5 text-[11px] font-medium",
                p.party.payment_mode === "credit" ? "bg-primary/10 text-primary" : "bg-muted",
              )}
            >
              {p.party.payment_mode === "credit" ? "كريديت" : "كاش"}
            </span>
            <span
              className={cn(
                "rounded-full px-2 py-0.5 text-[11px]",
                p.party.status === "active" ? "bg-good/15 text-good" : "bg-bad/10 text-bad",
              )}
            >
              {p.party.status === "active" ? "نشط" : "موقوف"}
            </span>
            {p.party.is_supplier &&
              (p.can.supplier_page ? (
                <SupplierLink id={p.party.id} name="مورد كمان — صفحته كمورد" />
              ) : (
                <span className="rounded-full bg-rose-500/12 px-2 py-0.5 text-[11px]">
                  مورد كمان
                </span>
              ))}
            {late > 0 && (
              <span className="flex items-center gap-1 rounded-full bg-bad/10 px-2 py-0.5 text-[11px] font-semibold text-bad">
                <AlarmClock className="size-3" />{" "}
                {late === 1 ? "دفعة فات ميعادها" : `${late} دفعات فات ميعادها`}
              </span>
            )}
            {p.party.is_demo && (
              <span className="rounded-full border px-2 py-0.5 text-[11px]">تجريبي</span>
            )}
          </div>
          {since && (
            <p className="mt-1 text-[11px] text-muted-foreground">
              بيتعامل معانا من {dateAr(since)}
              {p.party.created_by ? ` · سجّله ${p.party.created_by}` : ""}
            </p>
          )}
        </div>
        <div className="grid gap-1.5 text-sm">
          {phone && (
            <span className="flex items-center gap-1.5 rounded-lg border px-2.5 py-1">
              <a href={`tel:${phone}`} className="flex items-center gap-1.5" dir="ltr">
                <Phone className="size-4 text-muted-foreground" /> {phone}
              </a>
              <button
                type="button"
                aria-label="انسخ الرقم"
                onClick={() => copy(phone)}
                className="ms-auto text-muted-foreground hover:text-foreground"
              >
                <Copy className="size-3.5" />
              </button>
            </span>
          )}
          {email && (
            <span className="flex items-center gap-1.5 rounded-lg border px-2.5 py-1">
              <Mail className="size-4 text-muted-foreground" />
              <span dir="ltr" className="truncate">
                {email}
              </span>
              <button
                type="button"
                aria-label="انسخ الإيميل"
                onClick={() => copy(email)}
                className="ms-auto text-muted-foreground hover:text-foreground"
              >
                <Copy className="size-3.5" />
              </button>
            </span>
          )}
        </div>
        {person && (
          <div className="text-sm">
            <p className="text-[11px] text-muted-foreground">مسؤول التواصل</p>
            <p className="font-semibold">{person}</p>
          </div>
        )}
        <div className="flex flex-wrap gap-2">
          <PeriodFilter value={period} onChange={setPeriod} />
          {p.can.edit && (
            <Button size="sm" variant="outline" onClick={() => setDialog("edit")}>
              <Pencil className="size-4" /> تعديل العميل
            </Button>
          )}
          {p.can.statements && (
            <>
              <Button size="sm" onClick={() => setStmtPdf(true)}>
                <FileText className="size-4" /> كشف الحساب PDF
              </Button>
              <Button
                size="sm"
                variant="outline"
                disabled={stmtXlsBusy}
                onClick={() => void statementExcel()}
              >
                <FileSpreadsheet className="size-4" /> {stmtXlsBusy ? "بيجهّز…" : "Excel"}
              </Button>
            </>
          )}
        </div>
      </header>

      {/* B. where we stand with him */}
      <div className="grid grid-cols-2 gap-2.5 xl:grid-cols-4">
        <MoneyCard
          label="صافي رصيد الحساب"
          icon={<Scale />}
          value={<span dir="ltr">{netText}</span>}
          hint={
            hasCredit
              ? "بالسالب = ليه عندنا · حجوزاته بعد خصم رصيده"
              : "بالموجب = عليه لينا · حجوزاته بعد خصم رصيده"
          }
          tone={hasCredit ? "good" : netList.length ? "bad" : undefined}
        />
        <MoneyCard
          label="المستحقات على العميل"
          icon={<ArrowDownToLine />}
          value={owesText}
          hint={
            pick("at_supplier").length
              ? `من غير ${moneyList(pick("at_supplier"))} هيدفعها للفندق / المورد مباشرة`
              : expectedText
                ? `لو التحويلات المستنية اتأكدت يفضل عليه ${expectedText}`
                : Object.keys(sum.overdue).length
                  ? `منها ${moneyList(asList(sum.overdue))} فات ميعادها (${sum.overdueCount} حجز)`
                  : "الباقي على حجوزاته (مؤكد)"
          }
          tone="bad"
        />
        <MoneyCard
          label="المستحقات للعميل"
          icon={<ArrowUpFromLine />}
          value={balancesText}
          hint={
            pick("held_for_finance").length
              ? `+ ${moneyList(pick("held_for_finance"))} مستنية قرار الحسابات (رصيد ولا تترد)`
              : p.credit && Number(p.credit.pending_deposits) > 0
                ? `+ ${formatMoney(Number(p.credit.pending_deposits), p.credit.currency)} مستني تأكيد`
                : unspent.length
                  ? "رصيده عندنا لسه ما اتخصمش من حجوزاته المفتوحة"
                  : "رصيده عندنا — بيتخصم من حجوزاته الجاية"
          }
          tone="good"
        />
        {p.party.payment_mode === "credit" && p.credit ? (
          <MoneyCard
            label="الكريديت"
            icon={<CreditCard />}
            value={`${formatMoney(Number(p.credit.used), p.credit.currency)} من ${formatMoney(Number(p.credit.limit), p.credit.currency)}`}
            hint={`فاضل ${formatMoney(Number(p.credit.headroom), p.credit.currency)}`}
            tone={Number(p.credit.headroom) < 0 ? "bad" : "info"}
          />
        ) : (
          <MoneyCard
            label="الكريديت"
            icon={<CreditCard />}
            value="كاش"
            hint="من غير حد كريديت"
            tone="info"
          />
        )}
      </div>

      {/* C. the bookings in one line */}
      <div className="vx-card grid grid-cols-2 gap-3 rounded-2xl border bg-card p-3.5 md:grid-cols-4">
        <Metric
          label="عدد الحجوزات"
          icon={<CalendarDays />}
          value={filtered ? periodTrips : p.stats.trips}
          future={
            filtered
              ? "خلال الفترة"
              : p.stats.upcoming
                ? `${p.stats.upcoming} جاية${sum.next ? ` · أقرب وصول ${dateAr(sum.next)}` : ""}`
                : undefined
          }
        />
        <Metric
          label="إجمالي المبيعات"
          icon={<Coins />}
          value={moneyList(
            filtered ? sumOn("due") : money.map((m) => ({ currency: m.currency, v: m.sold })),
          )}
          future={
            filtered
              ? "خلال الفترة · من غير الملغي"
              : Object.keys(sum.average).length
                ? `متوسط الحجز ${moneyList(asList(sum.average))}`
                : undefined
          }
        />
        <Metric
          label="إجمالي المدفوع"
          icon={<HandCoins />}
          value={moneyList(
            filtered ? sumOn("paid") : money.map((m) => ({ currency: m.currency, v: m.paid })),
          )}
          future={
            filtered
              ? "على حجوزات الفترة"
              : pendingList.length
                ? `+ ${moneyList(pendingList)} مستني تأكيد`
                : undefined
          }
        />
        {p.can.money && (
          <Metric
            label="ربح الحجوزات (المحقق)"
            icon={<TrendingUp />}
            value={moneyList(filtered ? periodProfit : profitList)}
            tone="good"
            future={
              filtered
                ? "حجوزات الفترة اللي بدأ تنفيذها"
                : pick("profit_expected").length
                  ? `متوقع من حجوزات جاية: ${moneyList(pick("profit_expected"))}`
                  : undefined
            }
          />
        )}
      </div>

      {/* D. quick actions */}
      <div className="vx-card flex flex-wrap items-center gap-2 rounded-2xl border bg-card p-3 print:hidden">
        <button
          type="button"
          onClick={() => setPanel("all")}
          className="me-1 inline-flex items-center gap-1.5 font-semibold hover:text-primary"
          title="كل الإجراءات"
        >
          <Zap className="size-4 text-primary" /> الإجراءات السريعة
        </button>
        <Button
          variant="outline"
          disabled={p.balances.length === 0}
          title={p.balances.length === 0 ? "مفيش رصيد ليه عندنا" : undefined}
          onClick={() => setDialog("withdraw")}
        >
          <ArrowUpFromLine className="size-4" /> تسجيل دفع للعميل
        </Button>
        {p.can.deposit && a && (
          <Button variant="outline" onClick={() => setDialog("deposit")}>
            <ArrowDownToLine className="size-4" /> تسجيل تحصيل من العميل
          </Button>
        )}
        {canWht && (
          <Button variant="outline" onClick={() => setPanel("wht")}>
            <Percent className="size-4" /> خصم 3%
          </Button>
        )}
        <PartyAdjustButton party={p.party.id} side="customer" label="خصم وإضافة" solid />
        <Button variant="ghost" className="ms-auto" onClick={() => setPanel("all")}>
          <LayoutGrid className="size-4" /> كل الإجراءات
        </Button>
      </div>

      {/* E. the last bookings */}
      <section className="vx-card rounded-2xl border bg-card p-3.5">
        <div className="mb-2 flex items-center justify-between gap-2">
          <h2 className="flex items-center gap-1.5 font-semibold">
            <CalendarDays className="size-4 text-primary" /> آخر الحجوزات
          </h2>
          <span className="flex flex-wrap gap-2">
            <Button
              size="sm"
              variant="outline"
              disabled={excelBusy || !p.bookings.length}
              onClick={() => void bookingsExcel()}
            >
              <FileSpreadsheet className="size-4" />{" "}
              {excelBusy ? "بيجهّز…" : "نزّل كل الحجوزات Excel"}
            </Button>
            <Button size="sm" variant="outline" onClick={() => setPanel("bookings")}>
              عرض كل الحجوزات ({filtered ? pb.length : (p.bookings_total ?? p.bookings.length)})
            </Button>
          </span>
        </div>
        {latest.length === 0 ? (
          <p className="py-4 text-center text-sm text-muted-foreground">مفيش حجوزات لسه</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-xs text-muted-foreground">
                <tr className="border-b">
                  <th className="px-2 py-1.5 text-start font-medium">رقم الحجز</th>
                  <th className="px-2 py-1.5 text-start font-medium">الخدمة / البرنامج</th>
                  <th className="px-2 py-1.5 text-start font-medium">مستلم الخدمة</th>
                  <th className="px-2 py-1.5 text-start font-medium">التاريخ</th>
                  <th className="px-2 py-1.5 text-end font-medium">السعر</th>
                  <th className="px-2 py-1.5 text-end font-medium">المدفوع</th>
                  <th className="px-2 py-1.5 text-end font-medium">الباقي</th>
                  <th className="px-2 py-1.5 text-start font-medium">الحالة</th>
                </tr>
              </thead>
              <tbody>
                {latest.map((b) => (
                  <tr key={b.reservation_id} className="border-b last:border-0 hover:bg-muted/40">
                    <td className="px-2 py-1.5">
                      <Link
                        {...bookingLink(b.reservation_id)}
                        className="font-medium text-primary hover:underline"
                        dir="ltr"
                      >
                        {b.ref}
                      </Link>
                    </td>
                    <td className="px-2 py-1.5">
                      {b.title ?? "—"}
                      <span className="block text-[11px] text-muted-foreground">
                        {BOOK_KIND[b.kind] ?? b.kind}
                      </span>
                    </td>
                    <td className="px-2 py-1.5">{b.guest ?? "—"}</td>
                    <td className="whitespace-nowrap px-2 py-1.5 tabular-nums">
                      {b.start ? dateAr(b.start) : "—"}
                    </td>
                    <td className="whitespace-nowrap px-2 py-1.5 text-end tabular-nums">
                      {formatMoney(Number(b.due), b.currency)}
                    </td>
                    <td className="whitespace-nowrap px-2 py-1.5 text-end tabular-nums text-good">
                      {formatMoney(Number(b.paid), b.currency)}
                    </td>
                    <td className="whitespace-nowrap px-2 py-1.5 text-end tabular-nums">
                      {Number(b.owes) > 0 ? (
                        <span className="font-semibold text-bad">
                          {formatMoney(Number(b.owes), b.currency)}
                        </span>
                      ) : (
                        <span className="text-muted-foreground">خالص</span>
                      )}
                    </td>
                    <td className="px-2 py-1.5 text-xs">
                      {b.cancelled ? "ملغى" : (STAGE_LABEL[b.stage] ?? b.stage)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* F. the rest, folded */}
      <div className="grid gap-2.5 lg:grid-cols-2">
        {p.can.statements && (
          <Fold
            id="statement"
            title="الحركات المالية"
            icon={<FileText />}
            open={sections.has("statement")}
            onToggle={toggleSection}
            wide
          >
            <SupplierMoves
              side="customer"
              from={period.from}
              to={period.to}
              party={p.party.id}
              name={p.party.name}
              code={p.party.code}
              currencies={Array.from(
                new Set([
                  stmtCurrency,
                  ...money.map((m) => m.currency),
                  ...p.balances.map((b) => b.currency),
                ]),
              )}
            />
          </Fold>
        )}
        {p.can.statements && (allows("statements.view") || allows("finance.view")) && (
          <Fold
            id="portal"
            title="بوابة العميل (اللينكات والملاحظات)"
            icon={<Link2 />}
            open={sections.has("portal")}
            onToggle={toggleSection}
            wide
          >
            <PortalSection party={p.party.id} side="customer" />
          </Fold>
        )}
        <Fold
          id="money"
          title="الأقساط ومتابعة التحصيل"
          icon={<Coins />}
          open={sections.has("money")}
          onToggle={toggleSection}
          wide
        >
          <MoneyTab p={p} />
        </Fold>
        {canWht && (
          <Fold
            id="wht"
            title="الخصومات والإشعارات"
            icon={<ReceiptText />}
            open={sections.has("wht")}
            onToggle={toggleSection}
            wide
          >
            <CustomerWhtBlock party={p.party.id} />
          </Fold>
        )}
        <Fold
          id="activity"
          title={`كل الحركات (${p.activity.length})`}
          icon={<ArrowRightLeft />}
          open={sections.has("activity")}
          onToggle={toggleSection}
          wide
        >
          <ActivityTab p={p} />
        </Fold>
        <Fold
          id="data"
          title="بيانات التواصل والمسؤولون"
          icon={<UserRound />}
          open={sections.has("data")}
          onToggle={toggleSection}
          wide
        >
          <div className="space-y-4">
            {!p.party.is_individual && <KeyContactsCard party={p.party.id} canEdit={p.can.edit} />}
            <DataTab p={p} />
          </div>
        </Fold>
      </div>

      {/* the actions, in the middle of the page */}
      {panel && (
        <Dialog open onOpenChange={(o) => !o && setPanel(null)}>
          <DialogContent
            className={cn(
              "max-h-[90dvh] overflow-y-auto",
              panel === "all" ? "sm:max-w-2xl" : "sm:max-w-5xl",
            )}
          >
            <DialogTitle className="flex items-center gap-2">
              {panel === "all" && "كل الإجراءات"}
              {panel === "wht" && "خصم 3% والإشعارات"}
              {panel === "bookings" && "كل الحجوزات"}
            </DialogTitle>
            <DialogDescription>
              {p.party.name} · <span dir="ltr">{p.party.code}</span>
            </DialogDescription>
            {panel === "all" && (
              <div className="flex flex-wrap gap-2">
                {p.can.book && (
                  <Button asChild>
                    <Link to={"/new-booking" as never} search={{ customer: id } as never}>
                      <CirclePlus className="size-4" /> حجز جديد ليه
                    </Link>
                  </Button>
                )}
                <OpeningButton party={p.party.id} side="customer" />
                <DebtPlanButton party={p.party.id} name={p.party.name} />
                <ChequesButton party={p.party.id} name={p.party.name} bookings={p.bookings} />
                {canApply && unspent.length > 0 && (
                  <Button variant="outline" onClick={() => setDialog("apply")}>
                    <Wallet className="size-4" /> اخصم من رصيده على حجوزاته
                  </Button>
                )}
                {p.can.collect && owes.length > 0 && (
                  <CollectionRequestButton
                    scope={{ kind: "customer", party: p.party.id }}
                    size="default"
                  />
                )}
                <PartyEmailButton party={p.party.id} side="customer" />
                {p.can.collect && owes.length > 0 && phone && (
                  <Button variant="outline" onClick={() => void remind()}>
                    <MessageCircle className="size-4" /> فكّره بالدفع واتساب
                  </Button>
                )}
                {p.can.collect && owes.length > 0 && (
                  <Button variant="outline" onClick={() => setDialog("promise")}>
                    <CalendarClock className="size-4" /> وعد بالدفع
                  </Button>
                )}
                {p.can.collect && (
                  <Button variant="outline" onClick={() => setDialog("note")}>
                    <NotebookPen className="size-4" /> ملاحظة
                  </Button>
                )}
                {p.can.credit && a && (
                  <Button variant="outline" onClick={() => setDialog("credit")}>
                    <Settings2 className="size-4" /> كاش / كريديت والحد
                  </Button>
                )}
                {p.can.netting && a && (
                  <Button variant="outline" onClick={() => setDialog("netting")}>
                    <ArrowRightLeft className="size-4" /> مقاصة مع اللي ليه كمورد
                  </Button>
                )}
                {p.can.edit && (
                  <Button variant="outline" onClick={() => setDialog("edit")}>
                    <Pencil className="size-4" /> عدّل بياناته
                  </Button>
                )}
                {(typePerms.classify || typePerms.supplierEdit) && (
                  <Button variant="outline" onClick={() => setDialog("type")}>
                    <Repeat className="size-4" /> غيّر النوع
                  </Button>
                )}
                <ArchivePartyButton id={p.party.id} name={p.party.name} side="customer" />
                <PartyNetButton party={p.party.id} view="customer" both={p.party.is_supplier} />
              </div>
            )}
            {panel === "wht" && <CustomerWhtBlock party={p.party.id} />}
            {panel === "bookings" && (
              <>
                {(p.bookings_total ?? 0) > p.bookings.length && (
                  <p className="rounded-md bg-amber-500/10 p-2 text-xs text-amber-900 dark:text-amber-200">
                    بيظهر آخر {p.bookings.length} حجز من {p.bookings_total} — الأرقام فوق محسوبة على
                    كل الحجوزات.
                  </p>
                )}
                <BookingsTab p={pp} />
              </>
            )}
          </DialogContent>
        </Dialog>
      )}
      {stmtPdf && (
        <StatementDialog
          party={p.party.id}
          side="customer"
          from={period.from}
          to={period.to}
          currency={stmtCurrency}
          name={p.party.name}
          onClose={() => setStmtPdf(false)}
        />
      )}

      {a && dialog === "deposit" && (
        <DepositDialog
          a={a}
          onClose={() => {
            setDialog(null);
            refresh();
          }}
        />
      )}
      {a && dialog === "credit" && (
        <CreditDialog
          a={a}
          onClose={() => {
            setDialog(null);
            refresh();
          }}
        />
      )}
      {a && dialog === "netting" && (
        <NettingDialog
          a={a}
          onClose={() => {
            setDialog(null);
            refresh();
          }}
        />
      )}
      {dialog === "apply" && unspent[0] && (
        <ApplyBalanceDialog
          party={p.party.id}
          name={p.party.name}
          currency={unspent[0].currency}
          balance={unspent[0].balance}
          bookings={p.bookings}
          onClose={() => {
            setDialog(null);
            refresh();
          }}
        />
      )}
      {dialog === "withdraw" && (
        <NewRequestDialog
          withdrawFor={{ id: p.party.id, code: p.party.code, name: p.party.name }}
          onClose={() => setDialog(null)}
          onSent={() => {
            setDialog(null);
            refresh();
          }}
        />
      )}
      {(dialog === "promise" || dialog === "note") && (
        <FollowNoteDialog
          party={id}
          kind={dialog}
          owes={owes}
          refs={p.bookings.filter((b) => Number(b.owes) > 0).map((b) => b.ref)}
          onClose={() => {
            setDialog(null);
            refresh();
          }}
        />
      )}
      {dialog === "type" && (
        <PartyTypeDialog id={id} from="customer" onClose={() => setDialog(null)} />
      )}
      {dialog === "edit" && (
        <CustomerEditDialog
          id={id}
          onClose={() => {
            setDialog(null);
            refresh();
          }}
        />
      )}
    </div>
  );
}

function FollowNoteDialog({
  party,
  kind,
  owes,
  refs,
  onClose,
}: {
  party: string;
  kind: "promise" | "note";
  owes: { currency: string; v: number }[];
  refs: string[];
  onClose: () => void;
}) {
  const first = owes[0];
  const [date, setDate] = useState("");
  const [amount, setAmount] = useState(first ? String(first.v) : "");
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const today = todayCairo();
  const save = useMutation({
    mutationFn: () =>
      logCollection({
        party,
        kind,
        note: note.trim(),
        ...(kind === "promise"
          ? {
              promised: date,
              amount: parseAmount(amount) ?? 0,
              currency: first?.currency ?? "EGP",
              refs,
            }
          : {}),
      }),
    onSuccess: () => {
      toast.success(kind === "promise" ? "اتسجل الوعد" : "اتسجلت الملاحظة");
      onClose();
    },
    onError: (e) => setError(e instanceof Error ? e.message : "تعذر الحفظ"),
  });
  const bad =
    kind === "promise" ? !date || date < today || !(parseAmount(amount) ?? 0) : !note.trim();
  return (
    <Dialog open onOpenChange={(o) => !o && !save.isPending && onClose()}>
      <DialogContent className="max-w-md">
        <DialogTitle>{kind === "promise" ? "وعد بالدفع" : "ملاحظة متابعة"}</DialogTitle>
        <DialogDescription>
          {kind === "promise"
            ? "العميل قال هيدفع إمتى وكام — بتظهر في متابعة التحصيل وتوقع الكاش."
            : "أي حاجة اتقالت مع العميل عن الفلوس — بتفضل في حركاته."}
        </DialogDescription>
        <div className="space-y-3">
          {kind === "promise" && (
            <div className="grid grid-cols-2 gap-2">
              <label className="space-y-1 text-sm">
                <span>هيدفع يوم</span>
                <Input
                  type="date"
                  dir="ltr"
                  min={today}
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                />
              </label>
              <label className="space-y-1 text-sm">
                <span>المبلغ ({first?.currency ?? "EGP"})</span>
                <Input
                  dir="ltr"
                  inputMode="decimal"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                />
              </label>
            </div>
          )}
          <label className="block space-y-1 text-sm">
            <span>{kind === "promise" ? "ملاحظة (اختياري)" : "الملاحظة"}</span>
            <Input value={note} onChange={(e) => setNote(e.target.value)} />
          </label>
          <FormError message={error} />
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={onClose} disabled={save.isPending}>
              إلغاء
            </Button>
            <Button onClick={() => save.mutate()} disabled={bad || save.isPending}>
              احفظ
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function Overview({ p }: { p: CustomerProfile }) {
  const kinds = Object.entries(p.stats.by_kind).sort((a, b) => b[1] - a[1]);
  const maxYear = Math.max(1, ...p.stats.by_year.map((y) => y.bookings));
  const upcoming = p.bookings
    .filter((b) => !b.cancelled && (b.start ?? "") >= todayCairo())
    .sort((a, b) => (a.start ?? "").localeCompare(b.start ?? ""))
    .slice(0, 5);
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Block title="بيحجز إيه معانا" art={corner("overview-flight-routes", "h-24 w-52")}>
        {kinds.length === 0 ? (
          <p className="text-sm text-muted-foreground">لسه ماحجزش حاجة.</p>
        ) : (
          <ul className="flex flex-wrap gap-2">
            {kinds.map(([k, n]) => (
              <li key={k} className="rounded-lg border px-3 py-1.5 text-sm">
                {BOOK_KIND[k] ?? k} <b className="tabular-nums">{n}</b>
              </li>
            ))}
          </ul>
        )}
        {p.stats.first && (
          <p className="mt-3 text-xs text-muted-foreground">
            أول رحلة {dateAr(p.stats.first)} · آخر رحلة{" "}
            {(() => {
              const t = trips(p.bookings).at(-1);
              return t
                ? `${dateAr(t.start)} ← ${dateAr(t.end)}`
                : p.stats.last
                  ? dateAr(p.stats.last)
                  : "—";
            })()}
          </p>
        )}
      </Block>
      <Block title="رحلاته الجاية" art={strip("overview-luggage")}>
        {upcoming.length === 0 ? (
          <p className="text-sm text-muted-foreground">مفيش رحلات جاية.</p>
        ) : (
          <ul className="divide-y text-sm">
            {upcoming.map((b) => (
              <li key={b.reservation_id} className="flex flex-wrap items-center gap-2 py-2">
                <Link
                  {...bookingLink(b.reservation_id)}
                  className="font-mono text-xs text-primary hover:underline"
                >
                  {b.ref}
                </Link>
                <span className="truncate">{b.title ?? BOOK_KIND[b.kind] ?? b.kind}</span>
                <span className="ms-auto text-xs text-muted-foreground">
                  {b.start ? dateAr(b.start) : ""}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Block>
      <Block title="أكتر فنادق بيروحها" art={strip("overview-destination-city")}>
        {p.stats.top_hotels.length === 0 ? (
          <p className="text-sm text-muted-foreground">مفيش فنادق متعاقدة في حجوزاته.</p>
        ) : (
          <ol className="space-y-1.5 text-sm">
            {p.stats.top_hotels.map((h) => (
              <li key={h.id} className="flex items-center gap-2">
                <Link
                  to={"/hotel" as never}
                  search={{ id: h.id } as never}
                  className="hover:underline"
                >
                  {h.name}
                </Link>
                <span className="ms-auto tabular-nums text-muted-foreground">{h.bookings} حجز</span>
              </li>
            ))}
          </ol>
        )}
      </Block>
      <Block title="حجوزاته كل سنة">
        {p.stats.by_year.length === 0 ? (
          <p className="text-sm text-muted-foreground">—</p>
        ) : (
          <ul className="space-y-1.5 text-sm">
            {p.stats.by_year.map((y) => (
              <li key={y.year} className="flex items-center gap-2">
                <span className="w-12 tabular-nums">{y.year}</span>
                <span
                  className="h-2 rounded-full bg-primary/70"
                  style={{ width: `${(y.bookings / maxYear) * 70}%` }}
                />
                <span className="tabular-nums text-muted-foreground">{y.bookings}</span>
              </li>
            ))}
          </ul>
        )}
      </Block>
    </div>
  );
}

function BookingsTab({ p }: { p: CustomerProfile }) {
  const [f, setF] = useState<CBookFilter>("all");
  const today = todayCairo();
  const rows = filterCustBookings(p.bookings, f, today);
  // services / periods of one booking: mark them so they read as one booking
  const groupSize = new Map<string, number>();
  for (const b of p.bookings) {
    const k = b.group_id ?? b.reservation_id;
    groupSize.set(k, (groupSize.get(k) ?? 0) + 1);
  }
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-1.5">
        {CBOOK_FILTERS.map(([k, v]) => (
          <button
            key={k}
            type="button"
            aria-pressed={f === k}
            onClick={() => setF(k)}
            className={cn(
              "rounded-full border px-3 py-1 text-sm",
              f === k
                ? "border-primary bg-primary-solid text-primary-foreground"
                : "hover:bg-muted",
            )}
          >
            {v}{" "}
            <span className="tabular-nums opacity-70">
              {filterCustBookings(p.bookings, k, today).length}
            </span>
          </button>
        ))}
      </div>
      {rows.length === 0 ? (
        <div>
          <EmptyArt name="bookings-passport-boarding-pass" />
          <Empty title="مفيش حجوزات هنا" />
        </div>
      ) : (
        <div className="overflow-x-auto rounded-2xl border bg-card">
          <table className="w-full min-w-[56rem] text-sm">
            <thead className="bg-muted/60 text-xs text-muted-foreground">
              <tr>
                <th className="p-2.5 text-start font-medium">الحجز</th>
                <th className="p-2.5 text-start font-medium">الخدمة</th>
                <th className="p-2.5 text-start font-medium">مستلم الخدمة</th>
                <th className="p-2.5 text-start font-medium">التاريخ</th>
                <th className="p-2.5 text-start font-medium">المرحلة</th>
                <th className="p-2.5 text-start font-medium">السعر</th>
                <th className="p-2.5 text-start font-medium">دفع</th>
                <th className="p-2.5 text-start font-medium">باقي</th>
                <th className="p-2.5 text-start font-medium">عمله</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((b) => (
                <tr key={b.reservation_id} className={cn("border-t", b.cancelled && "opacity-60")}>
                  <td className="p-2.5">
                    <Link
                      {...bookingLink(b.reservation_id)}
                      className="font-mono text-xs text-primary hover:underline"
                    >
                      {b.ref}
                    </Link>
                    {(groupSize.get(b.group_id ?? b.reservation_id) ?? 1) > 1 && (
                      <p className="text-[11px] font-medium text-primary">
                        ضمن حجز مجمّع ({groupSize.get(b.group_id ?? b.reservation_id)})
                      </p>
                    )}
                    <p className="text-[11px] text-muted-foreground">
                      {dateAr(b.created_at.slice(0, 10))}
                    </p>
                  </td>
                  <td className="p-2.5">
                    <p className="max-w-56 truncate">{b.title ?? "—"}</p>
                    <p className="text-[11px] text-muted-foreground">
                      {BOOK_KIND[b.kind] ?? b.kind}
                    </p>
                  </td>
                  <td className="p-2.5 text-xs">{b.guest ?? "—"}</td>
                  <td className="p-2.5 text-xs whitespace-nowrap">
                    {b.start ? dateAr(b.start) : "—"}
                    {b.end && b.end !== b.start ? ` ← ${dateAr(b.end)}` : ""}
                  </td>
                  <td className="p-2.5 text-xs">
                    {b.cancelled ? "ملغي" : (STAGE_LABEL[b.stage] ?? b.stage)}
                  </td>
                  <td className="p-2.5 whitespace-nowrap tabular-nums">
                    {formatMoney(Number(b.due), b.currency)}
                  </td>
                  <td className="p-2.5 whitespace-nowrap tabular-nums text-good">
                    {formatMoney(Number(b.paid), b.currency)}
                  </td>
                  <td className="p-2.5 whitespace-nowrap tabular-nums">
                    {Number(b.owes) > 0 ? (
                      <>
                        <span className="font-semibold text-bad">
                          {formatMoney(Number(b.owes), b.currency)}
                        </span>
                        {b.due_date && (
                          <p
                            className={cn(
                              "text-[11px]",
                              b.due_date < today ? "text-bad" : "text-muted-foreground",
                            )}
                          >
                            {b.due_date < today ? "فات ميعاده " : "ميعاده "}
                            {dateAr(b.due_date)}
                            {b.pay_way ? ` · ${restWayLabel(b.pay_way)}` : ""}
                          </p>
                        )}
                      </>
                    ) : (
                      <span className="text-muted-foreground">خالص</span>
                    )}
                  </td>
                  <td className="p-2.5 text-xs">{b.by ?? "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

const CHECK: Record<string, string> = {
  pending: "مستني تأكيد الحسابات",
  confirmed: "الحسابات أكدت",
  rejected: "موصلش",
};

function MoneyTab({ p }: { p: CustomerProfile }) {
  return (
    <div className="space-y-4">
      <PartyDiscounts party={p.party.id} side="customer" />
      {p.installments.length > 0 && (
        <Block
          title="دفعاته المقسّطة"
          icon={<AlarmClock className="size-4 text-primary" />}
          art={strip("money-topographic")}
        >
          <div className="space-y-3">
            {p.installments.map((s) => (
              <div key={s.anchor} className="rounded-lg border p-3">
                <p className="mb-2 flex flex-wrap items-center gap-2 text-sm">
                  <Link
                    {...bookingLink(s.reservation_id)}
                    className="font-mono text-xs text-primary hover:underline"
                  >
                    {s.ref}
                  </Link>
                  <span className="text-muted-foreground">
                    فاضل {formatMoney(Number(s.left), s.currency)} من{" "}
                    {formatMoney(Number(s.total), s.currency)}
                  </span>
                  {Number(s.late_count) > 0 && (
                    <span className="ms-auto text-xs font-semibold text-bad">
                      فات ميعادها {formatMoney(Number(s.late_amount), s.currency)}
                    </span>
                  )}
                </p>
                <ol className="flex flex-wrap gap-1.5 text-xs">
                  {s.items.map((it, i) => (
                    <li
                      key={it.id}
                      className={cn(
                        "rounded-md border px-2 py-1 tabular-nums",
                        it.status === "paid" && "border-good/40 bg-good/10 text-good",
                        it.status === "late" && "border-bad/40 bg-bad/10 text-bad",
                      )}
                    >
                      {i + 1}. {dateAr(it.date)} · {formatMoney(Number(it.amount), s.currency)} ·{" "}
                      {restWayLabel(it.way)}
                    </li>
                  ))}
                </ol>
              </div>
            ))}
          </div>
        </Block>
      )}
      <Block
        title="الفلوس اللي دخلت منه أو رجعتله"
        icon={<Wallet className="size-4 text-primary" />}
        art={strip("money-globe")}
      >
        {p.payments.length === 0 ? (
          <p className="text-sm text-muted-foreground">مفيش حركات فلوس.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[48rem] text-sm">
              <thead className="text-xs text-muted-foreground">
                <tr>
                  <th className="p-2 text-start font-medium">التاريخ</th>
                  <th className="p-2 text-start font-medium">الحركة</th>
                  <th className="p-2 text-start font-medium">المبلغ</th>
                  <th className="p-2 text-start font-medium">إزاي</th>
                  <th className="p-2 text-start font-medium">على حجز</th>
                  <th className="p-2 text-start font-medium">الحالة</th>
                </tr>
              </thead>
              <tbody>
                {p.payments.map((d) => {
                  const off = d.status === "reversed" || d.status === "cancelled";
                  return (
                    <tr key={d.id} className={cn("border-t", off && "opacity-60")}>
                      <td className="p-2 text-xs whitespace-nowrap">{dateAr(d.date)}</td>
                      <td className="p-2">
                        <p>{DOC_KINDS[d.kind as keyof typeof DOC_KINDS] ?? d.kind}</p>
                        <p className="font-mono text-[11px] text-muted-foreground">{d.ref}</p>
                      </td>
                      <td
                        className={cn(
                          "p-2 whitespace-nowrap font-semibold tabular-nums",
                          d.kind === "customer_refund" ? "text-bad" : "text-good",
                        )}
                      >
                        {d.kind === "customer_refund" ? "− " : ""}
                        {formatMoney(Number(d.amount), d.currency)}
                      </td>
                      <td className="p-2 text-xs">
                        {[d.method, d.account].filter(Boolean).join(" · ") || "—"}
                        {d.transfer_ref && (
                          <p dir="ltr" className="text-muted-foreground">
                            {d.transfer_ref}
                          </p>
                        )}
                      </td>
                      <td className="p-2 text-xs">{d.refs.length ? d.refs.join("، ") : "رصيد"}</td>
                      <td className="p-2 text-xs">
                        {off ? "اتلغت" : d.check ? (CHECK[d.check] ?? d.check) : "—"}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Block>
      {p.requests.length > 0 && (
        <Block title="طلبات سحب / رد فلوس">
          <ul className="divide-y text-sm">
            {p.requests.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center gap-2 py-2">
                <span className="font-mono text-xs">{r.ref}</span>
                <span className="tabular-nums">{formatMoney(Number(r.amount), r.currency)}</span>
                <span className="text-xs text-muted-foreground">{r.note}</span>
                <span className="ms-auto text-xs">{r.status}</span>
              </li>
            ))}
          </ul>
        </Block>
      )}
      {p.notes.length > 0 && (
        <Block
          title="متابعة التحصيل (تذكير / وعود / ملاحظات)"
          icon={<NotebookPen className="size-4 text-primary" />}
        >
          <ul className="divide-y text-sm">
            {p.notes.map((n, i) => (
              <li key={i} className="flex flex-wrap items-center gap-2 py-2">
                <span className="font-medium">
                  {n.kind === "promise" ? "وعد بالدفع" : n.kind === "reminder" ? "تذكير" : "ملاحظة"}
                </span>
                {n.kind === "promise" && n.date && (
                  <span
                    className={cn(
                      "text-xs",
                      n.date < todayCairo() ? "text-bad" : "text-muted-foreground",
                    )}
                  >
                    يوم {dateAr(n.date)}
                    {n.amount ? ` · ${formatMoney(Number(n.amount), n.currency ?? "EGP")}` : ""}
                  </span>
                )}
                {n.note && <span className="text-xs text-muted-foreground">{n.note}</span>}
                <span className="ms-auto text-[11px] text-muted-foreground">
                  {n.by ?? ""} · {dateTimeAr(n.at)}
                </span>
              </li>
            ))}
          </ul>
        </Block>
      )}
    </div>
  );
}

function StatementTab({ p }: { p: CustomerProfile }) {
  const currencies = Array.from(
    new Set([
      ...p.stats.money.map((m) => m.currency),
      ...p.balances.map((b) => b.currency),
      p.party.default_currency || "EGP",
    ]),
  );
  const [currency, setCurrency] = useState(currencies[0] ?? "EGP");
  return (
    <div className="space-y-3">
      <div className="vx-card relative flex items-center gap-2 overflow-hidden rounded-xl border bg-card px-4 py-2.5 print:hidden">
        <DecorArt
          name="overview-teal-wave"
          className="end-0 top-0 h-full w-56 opacity-15 dark:opacity-25"
        />
        <FileText aria-hidden="true" className="relative size-4 text-primary" />
        <span className="relative text-sm font-semibold">كشف الحساب</span>
        <span className="relative text-xs text-muted-foreground" dir="ltr">
          {p.party.code}
        </span>
      </div>
      {currencies.length > 1 && (
        <div className="flex flex-wrap gap-1.5 print:hidden">
          {currencies.map((c) => (
            <button
              key={c}
              type="button"
              onClick={() => setCurrency(c)}
              className={cn(
                "rounded-full border px-3 py-1 text-sm",
                currency === c
                  ? "border-primary bg-primary-solid text-primary-foreground"
                  : "hover:bg-muted",
              )}
            >
              {c}
            </button>
          ))}
        </div>
      )}
      <StatementView party={p.party.id} side="customer" currency={currency} embedded />
    </div>
  );
}

function ActivityTab({ p }: { p: CustomerProfile }) {
  const [f, setF] = useState<ActFilter>("all");
  const rows = useMemo(() => filterActivity(p.activity, f), [p.activity, f]);
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-1.5">
        {ACT_FILTERS.map(([k, v]) => (
          <button
            key={k}
            type="button"
            aria-pressed={f === k}
            onClick={() => setF(k)}
            className={cn(
              "rounded-full border px-3 py-1 text-sm",
              f === k
                ? "border-primary bg-primary-solid text-primary-foreground"
                : "hover:bg-muted",
            )}
          >
            {v}{" "}
            <span className="tabular-nums opacity-70">{filterActivity(p.activity, k).length}</span>
          </button>
        ))}
      </div>
      {rows.length === 0 ? (
        <div>
          <EmptyArt name="activity-network-map" />
          <Empty title="مفيش حركات هنا" />
        </div>
      ) : (
        <ol className="relative space-y-0 border-s ps-4" aria-label="كل الحركات">
          {rows.map((a, i) => {
            const t = activityText(a);
            return (
              <li key={i} className="relative pb-3">
                <span
                  className={cn(
                    "absolute -start-[1.3rem] top-1.5 size-2.5 rounded-full border-2 border-card",
                    t.tone === "money" && "bg-good",
                    t.tone === "out" && "bg-amber-500",
                    t.tone === "bad" && "bg-bad",
                    t.tone === "plain" && "bg-primary",
                  )}
                />
                <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-sm">
                  <span className="font-medium">{t.title}</span>
                  {a.amount != null && Number(a.amount) !== 0 && (
                    <span
                      className={cn(
                        "tabular-nums",
                        t.tone === "money" && "text-good",
                        t.tone === "out" && "text-amber-700 dark:text-amber-300",
                      )}
                    >
                      {formatMoney(Number(a.amount), a.currency ?? "EGP")}
                    </span>
                  )}
                  {a.ref &&
                    (a.reservation_id ? (
                      <Link
                        {...bookingLink(a.reservation_id)}
                        className="font-mono text-xs text-primary hover:underline"
                      >
                        {a.ref}
                      </Link>
                    ) : (
                      <span className="font-mono text-xs text-muted-foreground">{a.ref}</span>
                    ))}
                  {a.type === "note" && a.date && (
                    <span className="text-xs text-muted-foreground">يوم {dateAr(a.date)}</span>
                  )}
                  <span className="ms-auto text-[11px] text-muted-foreground">
                    {a.by ? `${a.by} · ` : ""}
                    {dateTimeAr(a.at)}
                  </span>
                </div>
                {eventNote(a.reason) && (
                  <p className="text-xs text-muted-foreground">{eventNote(a.reason)}</p>
                )}
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}

/** The customer's kind on his data: «شركة · شركة سياحة» / «شركة · شركة لموظفيها» / «هيئة» / «فرد».
 * Changing it is for the General Manager only (owner 2026-11-28, `customers.classify`); an individual stays «فرد». */
function KindPick({ p }: { p: CustomerProfile }) {
  const qc = useQueryClient();
  const { allows } = useAuth();
  const kind = custKind(p.party);
  const current: ClassifyKind | null =
    kind === "authority" ? "authority" : (p.party.company_type ?? null);
  const save = useMutation({
    mutationFn: (k: ClassifyKind) => setCustomerKind(p.party.id, k),
    onSuccess: () => {
      toast.success("اتغير نوع العميل");
      void qc.invalidateQueries({ queryKey: customerKeys.one(p.party.id) });
      void qc.invalidateQueries({ queryKey: customerKeys.list });
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "تعذر تغيير النوع"),
  });
  if (kind === "individual" || !allows("customers.classify")) return <>{kindText(p.party)}</>;
  const opts: [ClassifyKind, string][] = [
    ["travel_agency", COMPANY_TYPE_TEXT.travel_agency],
    ["staff_travel", COMPANY_TYPE_TEXT.staff_travel],
    ["authority", CUST_KIND_LABEL.authority],
  ];
  return (
    <span className="inline-flex flex-wrap gap-1" role="radiogroup" aria-label="نوع العميل">
      {opts.map(([k, label]) => (
        <button
          key={k}
          type="button"
          role="radio"
          aria-checked={current === k}
          disabled={save.isPending}
          onClick={() => current !== k && save.mutate(k)}
          className={cn(
            "rounded-full border px-2.5 py-0.5 text-xs",
            current === k
              ? "border-primary bg-primary-solid text-primary-foreground"
              : "hover:bg-muted",
          )}
        >
          {label}
        </button>
      ))}
      {!current && <span className="text-xs text-warn">لسه ماتحددش نوعها</span>}
    </span>
  );
}

function DataTab({ p }: { p: CustomerProfile }) {
  const contacts = useQuery({ ...contactsQuery(p.party.id), enabled: p.can.edit });
  const [contact, setContact] = useState<null | {
    row: NonNullable<typeof contacts.data>[number] | undefined;
  }>(null);
  const rows: [string, ReactNode][] = [
    ["الاسم", p.party.name],
    ["الاسم القانوني", p.party.legal_name || "—"],
    ["الكود", <span dir="ltr">{p.party.code}</span>],
    ["الفئة", p.party.category ?? "—"],
    ["النوع", <KindPick p={p} />],
    ["العملة", p.party.default_currency],
    ["التعامل", p.party.payment_mode === "credit" ? "كريديت" : "كاش"],
    ["السجل التجاري", p.party.commercial_registration || "—"],
    ["البطاقة الضريبية", p.party.tax_id || "—"],
    ["العنوان", p.party.address || "—"],
    ["ملاحظات", p.party.notes || "—"],
    [
      "اتسجل",
      `${dateAr(p.party.created_at.slice(0, 10))}${p.party.created_by ? ` — ${p.party.created_by}` : ""}`,
    ],
  ];
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Block title="بياناته" icon={<Contact className="size-4 text-primary" />}>
        <dl className="grid grid-cols-[8rem_1fr] gap-x-3 gap-y-2 text-sm">
          {rows.map(([k, v]) => (
            <div key={k} className="contents">
              <dt className="text-muted-foreground">{k}</dt>
              <dd className="min-w-0 break-words">{v}</dd>
            </div>
          ))}
        </dl>
      </Block>
      <Block
        title="بنكلم مين"
        icon={<Phone className="size-4 text-primary" />}
        actions={
          p.can.edit && (
            <Button
              size="sm"
              variant="outline"
              className="h-8"
              onClick={() => setContact({ row: undefined })}
            >
              <Plus className="size-4" /> ضيف رقم
            </Button>
          )
        }
      >
        {p.contacts.length === 0 ? (
          <div>
            <EmptyArt name="data-luggage" className="h-20 w-36" />
            <p className="text-center text-sm text-muted-foreground">مفيش أرقام متسجلة.</p>
          </div>
        ) : (
          <ul className="divide-y text-sm">
            {p.contacts.map((c) => (
              <li key={c.id} className="flex flex-wrap items-center gap-2 py-2">
                <span className="font-medium">{c.name || "—"}</span>
                {c.is_primary && (
                  <span className="rounded bg-primary/10 px-1.5 text-[11px] text-primary">
                    الأساسي
                  </span>
                )}
                {c.department && (
                  <span className="text-xs text-muted-foreground">{c.department}</span>
                )}
                <span className="ms-auto flex items-center gap-2">
                  {c.phone && (
                    <a href={`tel:${c.phone}`} dir="ltr" className="tabular-nums hover:underline">
                      {c.phone}
                    </a>
                  )}
                  {c.email && (
                    <span dir="ltr" className="text-xs text-muted-foreground">
                      {c.email}
                    </span>
                  )}
                  {p.can.edit && (
                    <Button
                      size="icon"
                      variant="ghost"
                      className="size-7"
                      aria-label={`عدّل ${c.name}`}
                      onClick={() => setContact({ row: contacts.data?.find((x) => x.id === c.id) })}
                    >
                      <Pencil className="size-3.5" />
                    </Button>
                  )}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Block>
      <div className="lg:col-span-2">
        <Block title="ورق العميل (اختياري)">
          <PartyDocumentsPanel party={p.party.id} canUpload={p.can.docs} />
        </Block>
      </div>
      {p.web_requests.length > 0 && (
        <div className="lg:col-span-2">
          <Block title="طلباته من الموقع">
            <ul className="divide-y text-sm">
              {p.web_requests.map((w) => (
                <li key={w.id} className="flex flex-wrap items-center gap-2 py-2">
                  <span className="font-mono text-xs">{w.ref}</span>
                  <span>{w.title ?? "—"}</span>
                  <span className="ms-auto text-xs text-muted-foreground">{dateTimeAr(w.at)}</span>
                </li>
              ))}
            </ul>
          </Block>
        </div>
      )}
      {contact && (
        <ContactDialog partyId={p.party.id} row={contact.row} onClose={() => setContact(null)} />
      )}
    </div>
  );
}
