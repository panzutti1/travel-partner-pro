// «الكل» — the whole relationship with a party that is customer AND supplier on one page (owner 2026-11-22):
// who he is, what we sold him, what we bought from him, our profit on both, the net, every booking on both sides
// and his contacts. Same look as the customer / supplier pages. Finance and the GM only (it shows our costs).
import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  ArrowDownToLine,
  ArrowRight,
  ArrowUpFromLine,
  Briefcase,
  CalendarDays,
  Coins,
  Handshake,
  HandCoins,
  LayoutGrid,
  Phone,
  ShoppingBag,
  TrendingUp,
  Truck,
  UserRound,
  Users,
  ArrowLeftRight,
  Copy,
  FileSpreadsheet,
  FileText,
  Mail,
  Scale,
  Zap,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { getLang } from "@/lib/i18n";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Empty, ErrorBox, Loading } from "@/components/app/ui";
import { STAGE_LABEL } from "@/features/hotel-bookings/model";
import { dateAr, formatMoney, todayIso } from "@/features/operations/model";
import { customerProfileQuery } from "@/features/customers/api";
import { BOOK_KIND, CUST_KIND_LABEL, custKind } from "@/features/customers/model";
import { DecorArt, EmptyArt, PartyCover } from "@/features/customers/ProfileArt";
import { nextStart, owesAfterBalance } from "@/features/customers/summary";
import { supplierGroupSettlementsQuery, supplierProfileQuery } from "@/features/suppliers/api";
import { supplierStanding } from "@/features/suppliers/model";
import { discountsQuery } from "@/features/discounts/api";
import { netProfit } from "@/features/discounts/model";
import { KIND_LABEL } from "@/features/suppliers/model";
import { SupplierAvatar } from "@/features/suppliers/SuppliersPage";
import { Block, Row, Tile, TileRow } from "@/features/suppliers/SupplierProfile";
import { offsetRoomsQuery, partyNetQuery, type OffsetRoom } from "./api";
import { NetDialog, PartyNetBar } from "./PartyNetBar";
import { CombinedStatementDialog } from "./CombinedStatement";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Fold, Metric, MoneyCard } from "@/features/suppliers/SupplierProfile";
import { SupplierMoves } from "@/features/suppliers/SupplierMoves";
import { PoolRequestDialog } from "@/features/suppliers/SupplierMoney";
import { nextPayable } from "@/features/suppliers/SupplierActions";
import { PartyAdjustButton } from "@/features/discounts/PartyDiscounts";
import { NewRequestDialog } from "@/features/transfer-requests/components";
import { DepositDialog } from "@/features/customers/AccountDialogs";
import { customerAccountsQuery } from "@/features/hotel-bookings/api";
import { PartySideSwitch } from "./PartySideSwitch";
import { NO_PERIOD, PeriodFilter, hasPeriod, inPeriod, type Period } from "./PeriodFilter";
import { PriceCompareBlock } from "./PriceCompare";
import {
  ALL_FILTERS,
  allBookings,
  byYear,
  earliest,
  filterAll,
  latest,
  monthly,
  partyTotals,
  trend,
  unifiedAccount,
  type AllFilter,
  type Money,
} from "./all";

const MONTH_AR = [
  "يناير",
  "فبراير",
  "مارس",
  "أبريل",
  "مايو",
  "يونيو",
  "يوليو",
  "أغسطس",
  "سبتمبر",
  "أكتوبر",
  "نوفمبر",
  "ديسمبر",
];
const monthLabel = (ym: string) => MONTH_AR[Number(ym.slice(5, 7)) - 1] ?? ym;

/** «البيع والشراء بالشهور»: two bars a month — what we sold him and what we bought from him */
function MonthlyChart({ rows, today }: { rows: ReturnType<typeof allBookings>; today: string }) {
  const { currency, months } = monthly(rows, today);
  const max = Math.max(1, ...months.flatMap((m) => [m.sold, m.bought]));
  const tr = trend(months);
  const empty = months.every((m) => !m.sold && !m.bought);
  return (
    <Block
      title="البيع والشراء معاه بالشهور"
      icon={<TrendingUp className="size-4" />}
      actions={
        tr && (
          <span
            className={cn(
              "rounded-full px-2 py-0.5 text-xs font-semibold",
              tr === "up" && "bg-good/10 text-good",
              tr === "down" && "bg-bad/10 text-bad",
              tr === "flat" && "bg-muted text-muted-foreground",
            )}
          >
            {tr === "up"
              ? "الشغل معاه بيزيد"
              : tr === "down"
                ? "الشغل معاه بيقل"
                : "الشغل معاه ثابت"}{" "}
            (آخر 3 شهور)
          </span>
        )
      }
    >
      {empty ? (
        <Empty title="مفيش شغل معاه في آخر سنة" />
      ) : (
        <div className="space-y-2">
          <div className="flex flex-wrap gap-4 text-xs text-muted-foreground">
            <span className="flex items-center gap-1.5">
              <span className="size-2.5 rounded-sm bg-sky-500" /> بعناله (كعميل)
            </span>
            <span className="flex items-center gap-1.5">
              <span className="size-2.5 rounded-sm bg-violet-500" /> اشترينا منه (كمورد)
            </span>
            <span className="ms-auto">بالـ {currency} · حسب شهر الخدمة</span>
          </div>
          <div className="overflow-x-auto">
            <div className="flex h-44 min-w-[36rem] items-end gap-1.5 border-b pb-px">
              {months.map((m) => (
                <div
                  key={m.month}
                  className="flex h-full flex-1 items-end justify-center gap-0.5"
                  title={`${monthLabel(m.month)} ${m.month.slice(0, 4)} — بعناله ${formatMoney(m.sold, currency)} · اشترينا ${formatMoney(m.bought, currency)}`}
                >
                  <div
                    className="w-1/2 max-w-4 rounded-t bg-sky-500"
                    style={{ height: `${(m.sold / max) * 100}%` }}
                  />
                  <div
                    className="w-1/2 max-w-4 rounded-t bg-violet-500"
                    style={{ height: `${(m.bought / max) * 100}%` }}
                  />
                </div>
              ))}
            </div>
            <div className="flex min-w-[36rem] gap-1.5 pt-1">
              {months.map((m) => (
                <span
                  key={m.month}
                  className="flex-1 text-center text-[10px] text-muted-foreground"
                >
                  {monthLabel(m.month)}
                </span>
              ))}
            </div>
          </div>
        </div>
      )}
    </Block>
  );
}

const list = (m: Money) =>
  Object.entries(m)
    .map(([c, v]) => formatMoney(v, c))
    .join(" + ") || "—";
const TAB_CLS =
  "gap-1.5 rounded-lg px-3 py-2 data-[state=active]:bg-primary data-[state=active]:text-primary-foreground data-[state=active]:shadow-sm";
const bookingLink = (id: string) => ({
  to: "/booking-stages" as never,
  search: { open: id } as never,
});

export function PartyAllPage({ id }: { id: string }) {
  const cq = useQuery(customerProfileQuery(id));
  const sq = useQuery(supplierProfileQuery(id));
  const nq = useQuery(partyNetQuery(id));
  const rooms = useQuery({ ...offsetRoomsQuery(id), retry: false });
  const disc = useQuery({ ...discountsQuery(id), enabled: Boolean(id), retry: false });
  const groupSettlements = useQuery({
    ...supplierGroupSettlementsQuery(id),
    enabled: Boolean(sq.data?.can.money && sq.data.bookings.length),
  });
  const acct = useQuery({ ...customerAccountsQuery("", id), enabled: Boolean(id) });
  const qc = useQueryClient();
  const [sections, setSections] = useState<Set<string>>(() => new Set<string>());
  const [panel, setPanel] = useState<"all" | "bookings" | "net" | null>(null);
  const [bookSide, setBookSide] = useState<"all" | "customer" | "supplier">("all");
  const [excelBusy, setExcelBusy] = useState(false);
  const [netting, setNetting] = useState<OffsetRoom | null>(null);
  const [paper, setPaper] = useState(false);
  const [deposit, setDeposit] = useState(false);
  const [pay, setPay] = useState(false);
  const [period, setPeriod] = useState<Period>(NO_PERIOD);
  if (cq.error) return <ErrorBox error={cq.error} />;
  if (sq.error) return <ErrorBox error={sq.error} />;
  if (!cq.data || !sq.data) return <Loading label="بنجمع حسابه كعميل وكمورد" />;
  const c = cq.data;
  const s = sq.data;
  const t = partyTotals(c, s);
  const rows = allBookings(c, s);
  const today = todayIso();
  const next = nextStart(
    rows.map((r) => ({ start: r.start, cancelled: r.cancelled })),
    today,
  );
  const phone =
    c.contacts.find((x) => x.phone)?.phone ?? s.contacts.find((x) => x.phone)?.phone ?? "";
  const since = earliest(c.stats.first_booked?.slice(0, 10) ?? c.stats.first, s.stats.first);
  const last = latest(c.stats.last, s.stats.last);
  const live = c.stats.live + s.stats.live;
  const unspent = owesAfterBalance(
    Object.entries(t.owesUs).map(([currency, v]) => ({ currency, v })),
    c.balances,
  );
  const services = [
    ...new Set([...s.party.types, ...s.services.map((x) => x.kind)].map((k) => KIND_LABEL[k] ?? k)),
  ];

  // «الكل» = the totals of the whole relationship (owner 2026-12-08: «نفس فكرة العميل والمورد … بس الكل يبقى
  // الإجمالي»): the four cards come from `party_offset_rooms` — everything owed both ways, per currency
  const rm = [...(rooms.data?.values() ?? [])];
  // the unified account = his customer page + his supplier page, the same figures (owner 2026-12-08)
  const standing = supplierStanding(s, groupSettlements.data ?? []);
  const u = unifiedAccount(c, standing.after);
  const moneyBusy = Boolean(s.bookings.length && groupSettlements.isPending);
  const netList = Object.entries(u.net);
  const netText = moneyBusy
    ? "جار الحساب…"
    : netList.length
      ? netList.map(([cur, v]) => (v < 0 ? "−" : "+") + formatMoney(Math.abs(v), cur)).join("  ")
      : "خالص";
  const weOweMore = netList.some(([, v]) => v < 0);
  const insurance = standing.insurance;
  const parts = (a: [string, Money], b: [string, Money]) =>
    [a, b]
      .filter(([, m]) => Object.keys(m).length)
      .map(([w, m]) => `${w} ${list(m)}`)
      .join(" · ");
  // what can be recorded now (the server counts every open booking, coming ones too)
  const serverRoom: Money = Object.fromEntries(
    rm.filter((r) => r.room > 0.005).map((r): [string, number] => [r.currency, r.room]),
  );
  const roomDiffers = Object.keys({ ...serverRoom, ...u.room }).some(
    (k) => Math.abs((serverRoom[k] ?? 0) - (u.room[k] ?? 0)) > 0.005,
  );
  // «من / إلى» (owner 2026-12-08): bookings of the period by their first day; the cards stay as of today
  const filtered = hasPeriod(period);
  const pRows = filtered ? rows.filter((r) => inPeriod(r.start, period)) : rows;
  const sBooks = filtered ? s.bookings.filter((b) => inPeriod(b.start, period)) : s.bookings;
  // the work with him: each side as its own page counts it
  const comingCost: Money = {};
  for (const b of sBooks)
    if (b.checked_in === false && !b.cancelled)
      comingCost[b.currency] = (comingCost[b.currency] ?? 0) + Number(b.cost ?? 0);
  const soldM: Money = {};
  const boughtM: Money = {};
  if (filtered) {
    for (const r of pRows)
      if (r.side === "customer" && !r.cancelled)
        soldM[r.currency] = (soldM[r.currency] ?? 0) + r.amount;
    for (const b of sBooks)
      if (b.checked_in !== false && !b.cancelled)
        boughtM[b.currency] = (boughtM[b.currency] ?? 0) + Number(b.cost ?? 0);
  } else {
    for (const m of c.stats.money) if (Number(m.sold) > 0) soldM[m.currency] = Number(m.sold);
    for (const m of s.stats.money)
      boughtM[m.currency] = Number(m.cost ?? 0) - (comingCost[m.currency] ?? 0);
  }
  const asMoney = (xs: { currency: string; v: number }[]): Money =>
    Object.fromEntries(xs.map((x): [string, number] => [x.currency, x.v]));
  const custProfit = asMoney(
    netProfit(
      c.stats.money.map((m) => ({ currency: m.currency, profit: m.profit_realized ?? m.profit })),
      disc.data,
      "customer",
    ),
  );
  const supProfit = asMoney(
    netProfit(
      s.stats.money.map((m) => ({ currency: m.currency, profit: m.profit_realized ?? m.profit })),
      disc.data,
      "supplier",
    ),
  );
  const cleanM = (m: Money): Money =>
    Object.fromEntries(Object.entries(m).filter(([, v]) => Math.abs(v) >= 0.005));
  // the period's realized profit: his bookings (per booking from `customer_profile`) + ours from him (sell − cost
  // of the checked-in ones)
  const pCustM: Money = {};
  const pSupM: Money = {};
  if (filtered) {
    for (const b of c.bookings)
      if (!b.cancelled && inPeriod(b.start, period))
        pCustM[b.currency] = (pCustM[b.currency] ?? 0) + Number(b.profit_realized ?? 0);
    for (const b of sBooks)
      if (b.checked_in !== false && !b.cancelled && b.cost !== null)
        pSupM[b.currency] = (pSupM[b.currency] ?? 0) + Number(b.sell ?? 0) - Number(b.cost ?? 0);
  }
  const pCust = cleanM(pCustM);
  const pSup = cleanM(pSupM);
  const periodProfit = cleanM(
    Object.fromEntries(
      [...new Set([...Object.keys(pCust), ...Object.keys(pSup)])].map((k): [string, number] => [
        k,
        (pCust[k] ?? 0) + (pSup[k] ?? 0),
      ]),
    ),
  );
  const sold = cleanM(soldM);
  const bought = cleanM(boughtM);
  const volume = cleanM(
    Object.fromEntries(
      [...new Set([...Object.keys(sold), ...Object.keys(bought)])].map((k): [string, number] => [
        k,
        (sold[k] ?? 0) + (bought[k] ?? 0),
      ]),
    ),
  );
  const profitAll = cleanM(
    Object.fromEntries(
      [...new Set([...Object.keys(custProfit), ...Object.keys(supProfit)])].map(
        (k): [string, number] => [k, (custProfit[k] ?? 0) + (supProfit[k] ?? 0)],
      ),
    ),
  );
  const roomList = rm.filter((r) => r.room > 0.005);
  const canNet = Boolean(nq.data?.can_net) && roomList.length > 0;
  const shownRows = pRows.filter((r) => bookSide === "all" || r.side === bookSide);
  const last5 = shownRows.slice(0, 5);
  const count = (k: "customer" | "supplier") => pRows.filter((r) => r.side === k).length;
  const nextPay = s.can.money ? nextPayable(s.payables) : null;
  const currencies = Array.from(
    new Set([
      c.party.default_currency || "EGP",
      ...rm.map((r) => r.currency),
      ...Object.keys(t.volume),
    ]),
  );
  const toggleSection = (k: string) =>
    setSections((x) => {
      const n = new Set(x);
      if (n.has(k)) n.delete(k);
      else n.add(k);
      return n;
    });
  async function bookingsExcel() {
    setExcelBusy(true);
    try {
      const { downloadAllBookings } = await import("./all-excel");
      await downloadAllBookings(c.party, pRows);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "تعذر تجهيز ملف الإكسل");
    } finally {
      setExcelBusy(false);
    }
  }
  const email =
    c.contacts.find((x) => x.email)?.email ?? s.contacts.find((x) => x.email)?.email ?? "";
  const copy = (v: string) =>
    void navigator.clipboard
      ?.writeText(v)
      .then(() => toast.success("اتنسخ"))
      .catch(() => toast.error("تعذر النسخ"));
  const startNet = () => {
    if (roomList.length === 1 && roomList[0]) setNetting(roomList[0]);
    else setPanel("net");
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-4 print:hidden">
        <Link
          to={"/customers" as never}
          className="inline-flex items-center gap-1 text-sm text-primary"
        >
          <ArrowRight className="size-4 ltr:rotate-180" /> كل العملاء
        </Link>
        <Link to="/suppliers" className="inline-flex items-center gap-1 text-sm text-primary">
          <ArrowRight className="size-4 ltr:rotate-180" /> كل الموردين
        </Link>
      </div>

      {/* A. who he is */}
      <header className="vx-card flex flex-wrap items-center gap-x-5 gap-y-3 rounded-2xl border bg-card p-3.5 shadow-sm print:hidden">
        <SupplierAvatar name={c.party.name} cover={null} className="size-16 text-xl" />
        <div className="min-w-[12rem] flex-1">
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="font-display text-xl font-semibold">{c.party.name}</h1>
            <PartySideSwitch party={id} view="all" both />
          </div>
          <p className="text-xs text-muted-foreground">
            <span dir="ltr">{c.party.code}</span>
            {c.party.legal_name ? ` · ${c.party.legal_name}` : ""}
            {c.party.category ? ` · ${c.party.category}` : ""}
          </p>
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            <span className="rounded-full bg-primary/10 px-2 py-0.5 text-[11px] font-medium text-primary">
              عميل ومورد
            </span>
            <span className="rounded-full bg-muted px-2 py-0.5 text-[11px]">
              {CUST_KIND_LABEL[custKind(c.party)]}
            </span>
            <span className="rounded-full bg-muted px-2 py-0.5 text-[11px]">
              {c.party.payment_mode === "credit" ? "كريديت" : "كاش"}
            </span>
            {services.map((x) => (
              <span key={x} className="rounded-full bg-violet-500/12 px-2 py-0.5 text-[11px]">
                {x}
              </span>
            ))}
            {c.party.is_demo && (
              <span className="rounded-full border px-2 py-0.5 text-[11px]">تجريبي</span>
            )}
          </div>
          {since && (
            <p className="mt-1 text-[11px] text-muted-foreground">
              بنتعامل معاه من {dateAr(since)}
              {last ? ` · آخر حجز ${dateAr(last)}` : ""}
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
        <div className="flex flex-wrap gap-2">
          <PeriodFilter value={period} onChange={setPeriod} />
          <Button size="sm" disabled={!nq.data} onClick={() => setPaper(true)}>
            <FileText className="size-4" /> كشف حساب موحّد PDF
          </Button>
        </div>
      </header>

      {/* B. the totals of the whole account */}
      <div className="grid grid-cols-2 gap-2.5 xl:grid-cols-4">
        <MoneyCard
          label="صافي الحساب الموحّد"
          icon={<Scale />}
          value={<span dir="ltr">{netText}</span>}
          hint={
            weOweMore
              ? "بالسالب = إحنا علينا له · حسابه كعميل + حسابه كمورد"
              : "بالموجب = هو عليه لينا · حسابه كعميل + حسابه كمورد"
          }
          tone={weOweMore ? "bad" : netList.length ? "good" : undefined}
        />
        <MoneyCard
          label="إجمالي المستحق لينا"
          icon={<ArrowDownToLine />}
          value={moneyBusy ? "…" : list(u.ours)}
          hint={
            parts(["عليه كعميل", u.custOwes], ["على المورد لينا", u.supAhead]) ||
            "مفيش فلوس لينا عنده"
          }
          tone="good"
        />
        <MoneyCard
          label="إجمالي المستحق علينا"
          icon={<ArrowUpFromLine />}
          value={moneyBusy ? "…" : list(u.theirs)}
          hint={
            parts(["علينا للمورد", u.supNow], ["رصيده كعميل", u.custBalance]) ||
            "مفيش فلوس علينا له"
          }
          future={
            Object.keys(insurance).length
              ? `تأميننا عنده (مش داخل في الحساب): ${list(insurance)}`
              : undefined
          }
          tone="bad"
        />
        <MoneyCard
          label="متاح للمقاصة"
          icon={<ArrowLeftRight />}
          value={moneyBusy ? "…" : list(u.room)}
          hint={
            Object.keys(u.room).length
              ? "الأصغر بين اللي لينا واللي علينا — بيقفل الاتنين من غير ما فلوس تتحرك"
              : "مفيش حاجة تتقاص — الفلوس في اتجاه واحد"
          }
          future={
            roomDiffers && !moneyBusy
              ? `اللي ينفع يتسجل كمقاصة دلوقتي: ${list(serverRoom)} (بيحسب كل الحجوزات المفتوحة مع المورد، حتى اللي لسه ما اتسكنتش)`
              : undefined
          }
          tone="info"
        />
      </div>

      {/* C. the work with him in one line */}
      <div className="vx-card grid grid-cols-2 gap-3 rounded-2xl border bg-card p-3.5 md:grid-cols-4">
        <Metric
          label="حجم التعامل"
          icon={<Handshake />}
          value={list(volume)}
          future={`${count("customer")} خد مننا · ${count("supplier")} خدنا منه${filtered ? " · خلال الفترة" : live ? ` · ${live} شغالة` : ""}`}
        />
        <Metric
          label="مبيعاتنا له (كعميل)"
          icon={<ShoppingBag />}
          value={list(sold)}
          future={filtered ? "خلال الفترة · من غير الملغي" : "من غير الملغي — زي صفحته كعميل"}
        />
        <Metric
          label="مشترياتنا منه (كمورد)"
          icon={<Truck />}
          value={list(bought)}
          future={
            Object.keys(cleanM(comingCost)).length
              ? `+ ${list(cleanM(comingCost))} حجوزات لسه ما اتسكنتش`
              : "اللي اتسكن — زي صفحته كمورد"
          }
        />
        <Metric
          label="الربح المحقق"
          icon={<TrendingUp />}
          value={list(filtered ? periodProfit : profitAll)}
          tone="good"
          future={
            (filtered
              ? parts(["منه كعميل", pCust], ["منه كمورد", pSup])
              : parts(["منه كعميل", cleanM(custProfit)], ["منه كمورد", cleanM(supProfit)])) ||
            undefined
          }
        />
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
        {nq.data?.can_net && (
          <Button
            disabled={!canNet}
            title={canNet ? undefined : "مفيش حاجة تتقاص دلوقتي"}
            onClick={startNet}
          >
            <ArrowLeftRight className="size-4" /> اعمل مقاصة
            {roomList.length === 1 && roomList[0]
              ? ` ${formatMoney(roomList[0].room, roomList[0].currency)}`
              : ""}
          </Button>
        )}
        {c.can.deposit && acct.data?.[0] && (
          <Button variant="outline" onClick={() => setDeposit(true)}>
            <ArrowDownToLine className="size-4" /> تسجيل تحصيل منه
          </Button>
        )}
        {s.can.money && (
          <Button variant="outline" onClick={() => setPay(true)}>
            <ArrowUpFromLine className="size-4" /> تسجيل دفع له
          </Button>
        )}
        <PartyAdjustButton party={id} side="customer" label="خصم وإضافة" />
        <Button variant="ghost" className="ms-auto" onClick={() => setPanel("all")}>
          <LayoutGrid className="size-4" /> كل الإجراءات
        </Button>
      </div>

      {/* E. the bookings — both sides, tagged */}
      <section className="vx-card rounded-2xl border bg-card p-3.5">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <h2 className="flex items-center gap-1.5 font-semibold">
            <CalendarDays className="size-4 text-primary" /> آخر الحجوزات
          </h2>
          <span className="inline-flex items-center gap-0.5 rounded-full bg-muted p-0.5 ring-1 ring-inset ring-border">
            {(
              [
                ["all", "الكل", pRows.length],
                ["customer", "خد مننا", count("customer")],
                ["supplier", "خدنا منه", count("supplier")],
              ] as const
            ).map(([k, label, n]) => (
              <button
                key={k}
                type="button"
                aria-pressed={bookSide === k}
                onClick={() => setBookSide(k)}
                className={cn(
                  "rounded-full px-3 py-1 text-xs font-medium",
                  bookSide === k
                    ? "bg-primary-solid text-primary-foreground shadow-sm"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                {label} <span className="tabular-nums opacity-70">{n}</span>
              </button>
            ))}
          </span>
          <span className="flex flex-wrap gap-2">
            <Button
              size="sm"
              variant="outline"
              disabled={excelBusy || !pRows.length}
              onClick={() => void bookingsExcel()}
            >
              <FileSpreadsheet className="size-4" />{" "}
              {excelBusy ? "بيجهّز…" : "نزّل كل الحجوزات Excel"}
            </Button>
            <Button size="sm" variant="outline" onClick={() => setPanel("bookings")}>
              عرض كل الحجوزات ({pRows.length})
            </Button>
          </span>
        </div>
        {last5.length === 0 ? (
          <p className="py-4 text-center text-sm text-muted-foreground">مفيش حجوزات هنا</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-xs text-muted-foreground">
                <tr className="border-b">
                  <th className="px-2 py-1.5 text-start font-medium">الحالة معاه</th>
                  <th className="px-2 py-1.5 text-start font-medium">رقم الحجز</th>
                  <th className="px-2 py-1.5 text-start font-medium">الخدمة / البرنامج</th>
                  <th className="px-2 py-1.5 text-start font-medium">لمين</th>
                  <th className="px-2 py-1.5 text-start font-medium">التاريخ</th>
                  <th className="px-2 py-1.5 text-end font-medium">المبلغ</th>
                  <th className="px-2 py-1.5 text-end font-medium">المدفوع</th>
                  <th className="px-2 py-1.5 text-end font-medium">الباقي</th>
                </tr>
              </thead>
              <tbody>
                {last5.map((r) => (
                  <tr
                    key={`${r.side}-${r.reservation_id}`}
                    className={cn(
                      "border-b last:border-0 hover:bg-muted/40",
                      r.cancelled && "opacity-60",
                    )}
                  >
                    <td className="px-2 py-1.5">
                      <SideBadge side={r.side} />
                    </td>
                    <td className="px-2 py-1.5">
                      <Link
                        {...bookingLink(r.reservation_id)}
                        className="font-medium text-primary hover:underline"
                        dir="ltr"
                      >
                        {r.ref}
                      </Link>
                    </td>
                    <td className="px-2 py-1.5">
                      {r.title ?? "—"}
                      <span className="block text-[11px] text-muted-foreground">
                        {BOOK_KIND[r.kind] ?? r.kind}
                        {r.cancelled ? " · ملغى" : ""}
                      </span>
                    </td>
                    <td className="px-2 py-1.5">{r.who ?? "—"}</td>
                    <td className="whitespace-nowrap px-2 py-1.5 tabular-nums">
                      {r.start ? dateAr(r.start) : "—"}
                    </td>
                    <td className="whitespace-nowrap px-2 py-1.5 text-end tabular-nums">
                      {formatMoney(r.amount, r.currency)}
                    </td>
                    <td className="whitespace-nowrap px-2 py-1.5 text-end tabular-nums text-good">
                      {formatMoney(r.paid, r.currency)}
                    </td>
                    <td className="whitespace-nowrap px-2 py-1.5 text-end tabular-nums">
                      {r.left > 0.005 ? (
                        <span className="font-semibold text-bad">
                          {formatMoney(r.left, r.currency)}
                        </span>
                      ) : (
                        <span className="text-muted-foreground">خالص</span>
                      )}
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
        <Fold
          id="moves"
          title="الحركات المالية"
          icon={<FileText />}
          open={sections.has("moves")}
          onToggle={toggleSection}
          wide
        >
          <SupplierMoves
            from={period.from}
            to={period.to}
            side="customer"
            both
            party={id}
            name={c.party.name}
            code={c.party.code}
            currencies={currencies}
          />
        </Fold>
        <Fold
          id="monthly"
          title="البيع والشراء بالشهور"
          icon={<TrendingUp />}
          open={sections.has("monthly")}
          onToggle={toggleSection}
          wide
        >
          <MonthlyChart rows={rows} today={today} />
        </Fold>
        <Fold
          id="prices"
          title="مقارنة أسعاره بالموردين التانيين"
          icon={<Coins />}
          open={sections.has("prices")}
          onToggle={toggleSection}
          wide
        >
          <PriceCompareBlock party={id} />
        </Fold>
        <Fold
          id="data"
          title="بيانات التواصل"
          icon={<UserRound />}
          open={sections.has("data")}
          onToggle={toggleSection}
          wide
        >
          <DataTab c={c} s={s} />
        </Fold>
      </div>

      {panel && (
        <Dialog open onOpenChange={(o) => !o && setPanel(null)}>
          <DialogContent
            className={cn(
              "max-h-[90dvh] overflow-y-auto",
              panel === "all" ? "sm:max-w-2xl" : "sm:max-w-5xl",
            )}
          >
            <DialogTitle>
              {panel === "all" && "كل الإجراءات"}
              {panel === "bookings" && "كل الحجوزات معاه"}
              {panel === "net" && "الصافي والمقاصة"}
            </DialogTitle>
            <DialogDescription>
              {c.party.name} · <span dir="ltr">{c.party.code}</span>
            </DialogDescription>
            {panel === "all" && (
              <div className="flex flex-wrap gap-2">
                <Button variant="outline" onClick={() => setPanel("net")}>
                  <Scale className="size-4" /> الصافي والمقاصة بالتفصيل
                </Button>
                <Button variant="outline" disabled={!nq.data} onClick={() => setPaper(true)}>
                  <FileText className="size-4" /> كشف حساب موحّد
                </Button>
                <PartyAdjustButton party={id} side="supplier" label="خصم وإضافة كمورد" />
                <Button asChild variant="outline">
                  <Link to={"/customer" as never} search={{ id } as never}>
                    <UserRound className="size-4" /> صفحته كعميل
                  </Link>
                </Button>
                <Button asChild variant="outline">
                  <Link to="/suppliers" search={{ id } as never}>
                    <Truck className="size-4" /> صفحته كمورد
                  </Link>
                </Button>
              </div>
            )}
            {panel === "bookings" && <AllBookingsTab rows={pRows} />}
            {panel === "net" && <PartyNetBar party={id} view="all" both nav={false} />}
          </DialogContent>
        </Dialog>
      )}
      {netting && (
        <NetDialog party={id} name={c.party.name} c={netting} onClose={() => setNetting(null)} />
      )}
      {paper && nq.data && (
        <CombinedStatementDialog
          from={period.from}
          to={period.to}
          net={nq.data}
          standing={Object.fromEntries(
            [
              ...new Set([
                ...Object.keys(u.ours),
                ...Object.keys(u.theirs),
                ...Object.keys(insurance),
              ]),
            ].map((k) => [
              k,
              {
                ours: u.ours[k] ?? 0,
                theirs: u.theirs[k] ?? 0,
                net: u.net[k] ?? 0,
                insurance: insurance[k] ?? 0,
              },
            ]),
          )}
          currencies={currencies}
          onClose={() => setPaper(false)}
        />
      )}
      {deposit && acct.data?.[0] && (
        <DepositDialog
          a={acct.data[0]}
          onClose={() => {
            setDeposit(false);
            void qc.invalidateQueries();
          }}
        />
      )}
      {pay &&
        (nextPay ? (
          <NewRequestDialog
            payFor={nextPay.ref}
            payAmount={Number(nextPay.request_room ?? nextPay.remaining)}
            onClose={() => setPay(false)}
            onSent={() => void qc.invalidateQueries()}
          />
        ) : (
          <PoolRequestDialog p={s} pool="balance" onClose={() => setPay(false)} />
        ))}
    </div>
  );
}

/** «خد مننا» (he is the customer) / «خدنا منه» (he is the supplier) */
function SideBadge({ side }: { side: "customer" | "supplier" }) {
  return (
    <span
      className={cn(
        "whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-semibold",
        side === "customer"
          ? "bg-orange-500/12 text-orange-700 dark:text-orange-300"
          : "bg-violet-500/12 text-violet-700 dark:text-violet-300",
      )}
    >
      {side === "customer" ? "خد مننا" : "خدنا منه"}
    </span>
  );
}

function SideCard({
  title,
  icon,
  to,
  id,
  rows,
}: {
  title: string;
  icon: React.ReactNode;
  to: "/customer" | "/suppliers";
  id: string;
  rows: [string, string, ("good" | "bad" | undefined)?][];
}) {
  return (
    <Block
      title={title}
      icon={icon}
      art={
        <DecorArt
          name={to === "/customer" ? "overview-luggage" : "overview-flight-routes"}
          className="bottom-0 end-0 h-24 w-48 rounded-ss-2xl opacity-20 dark:opacity-30"
        />
      }
      actions={
        <Button asChild size="sm" variant="outline">
          <Link to={to as never} search={{ id } as never}>
            صفحته كاملة
          </Link>
        </Button>
      }
    >
      <dl>
        {rows.map(([k, v, tone]) => (
          <div key={k} className="flex justify-between gap-3 border-b py-1.5 text-sm last:border-0">
            <dt className="text-muted-foreground">{k}</dt>
            <dd
              className={cn(
                "text-end font-medium tabular-nums",
                tone === "good" && "text-good",
                tone === "bad" && "text-bad",
              )}
            >
              {v}
            </dd>
          </div>
        ))}
      </dl>
    </Block>
  );
}

function Overview({
  c,
  s,
  t,
  rows,
  today,
}: {
  c: Parameters<typeof partyTotals>[0];
  s: Parameters<typeof partyTotals>[1];
  t: ReturnType<typeof partyTotals>;
  rows: ReturnType<typeof allBookings>;
  today: string;
}) {
  const years = byYear(c, s);
  const kinds = new Map<string, { customer: number; supplier: number }>();
  for (const [k, n] of Object.entries(c.stats.by_kind))
    kinds.set(k, { customer: n, supplier: kinds.get(k)?.supplier ?? 0 });
  for (const [k, n] of Object.entries(s.stats.by_kind))
    kinds.set(k, { customer: kinds.get(k)?.customer ?? 0, supplier: n });
  const currencies = [
    ...new Set([...Object.keys(t.sold), ...Object.keys(t.bought), ...Object.keys(t.profit)]),
  ];
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <div className="lg:col-span-2">
        {(c.bookings_total ?? 0) > c.bookings.length ||
        (s.bookings_total ?? 0) > s.bookings.length ? (
          <p className="mb-2 rounded-md bg-amber-500/10 p-2 text-xs text-amber-900 dark:text-amber-200">
            الرسم مبني على آخر {c.bookings.length} حجز كعميل وآخر {s.bookings.length} كمورد بس — مش
            كل التاريخ.
          </p>
        ) : null}
        <MonthlyChart rows={rows} today={today} />
      </div>
      <div className="lg:col-span-2">
        <PriceCompareBlock party={c.party.id} />
      </div>
      <Block title="الفلوس بالعملة" icon={<HandCoins className="size-4" />}>
        {currencies.length === 0 ? (
          <Empty title="مفيش فلوس لسه" />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-xs text-muted-foreground">
                <tr>
                  <th className="p-2 text-start font-medium">العملة</th>
                  <th className="p-2 text-start font-medium">اتباعله</th>
                  <th className="p-2 text-start font-medium">اشترينا منه</th>
                  <th className="p-2 text-start font-medium">مجمل الربح</th>
                </tr>
              </thead>
              <tbody>
                {currencies.map((cur) => (
                  <tr key={cur} className="border-t">
                    <td className="p-2 font-medium">{cur}</td>
                    <td className="p-2 tabular-nums">{formatMoney(t.sold[cur] ?? 0, cur)}</td>
                    <td className="p-2 tabular-nums">{formatMoney(t.bought[cur] ?? 0, cur)}</td>
                    <td className="p-2 tabular-nums text-good">
                      {formatMoney(t.profit[cur] ?? 0, cur)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="mt-2 text-xs text-muted-foreground">
          <ArrowDownToLine className="inline size-3" /> دفع لينا {list(t.paidUs)} ·{" "}
          <ArrowUpFromLine className="inline size-3" /> دفعناله {list(t.paidHim)}
        </p>
      </Block>
      <Block title="الحجوزات حسب النوع" icon={<Handshake className="size-4" />}>
        {kinds.size === 0 ? (
          <Empty title="مفيش حجوزات لسه" />
        ) : (
          <table className="w-full text-sm">
            <thead className="text-xs text-muted-foreground">
              <tr>
                <th className="p-2 text-start font-medium">النوع</th>
                <th className="p-2 text-start font-medium">كعميل</th>
                <th className="p-2 text-start font-medium">كمورد</th>
              </tr>
            </thead>
            <tbody>
              {[...kinds.entries()].map(([k, v]) => (
                <tr key={k} className="border-t">
                  <td className="p-2">{BOOK_KIND[k] ?? KIND_LABEL[k] ?? k}</td>
                  <td className="p-2 tabular-nums">{v.customer}</td>
                  <td className="p-2 tabular-nums">{v.supplier}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Block>
      {years.length > 0 && (
        <Block title="الحجوزات بالسنة" icon={<CalendarDays className="size-4" />}>
          <table className="w-full text-sm">
            <thead className="text-xs text-muted-foreground">
              <tr>
                <th className="p-2 text-start font-medium">السنة</th>
                <th className="p-2 text-start font-medium">كعميل</th>
                <th className="p-2 text-start font-medium">كمورد</th>
              </tr>
            </thead>
            <tbody>
              {years.map((y) => (
                <tr key={y.year} className="border-t">
                  <td className="p-2 font-medium">{y.year}</td>
                  <td className="p-2 tabular-nums">{y.customer}</td>
                  <td className="p-2 tabular-nums">{y.supplier}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Block>
      )}
    </div>
  );
}

function AllBookingsTab({ rows }: { rows: ReturnType<typeof allBookings> }) {
  const [f, setF] = useState<AllFilter>("all");
  const shown = filterAll(rows, f);
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-1.5">
        {ALL_FILTERS.map(([k, v]) => (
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
            {v} <span className="tabular-nums opacity-70">{filterAll(rows, k).length}</span>
          </button>
        ))}
      </div>
      {shown.length === 0 ? (
        <div>
          <EmptyArt name="bookings-passport-boarding-pass" />
          <Empty title="مفيش حجوزات هنا" />
        </div>
      ) : (
        <div className="overflow-x-auto rounded-2xl border bg-card">
          <table className="w-full min-w-[56rem] text-sm">
            <thead className="bg-primary/8 text-xs text-muted-foreground">
              <tr>
                <th className="p-2.5 text-start font-medium">الحجز</th>
                <th className="p-2.5 text-start font-medium">هو فيه</th>
                <th className="p-2.5 text-start font-medium">الخدمة</th>
                <th className="p-2.5 text-start font-medium">لمين</th>
                <th className="p-2.5 text-start font-medium">التاريخ</th>
                <th className="p-2.5 text-start font-medium">المرحلة</th>
                <th className="p-2.5 text-start font-medium">المبلغ</th>
                <th className="p-2.5 text-start font-medium">اتدفع</th>
                <th className="p-2.5 text-start font-medium">باقي</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((b) => (
                <tr
                  key={`${b.side}-${b.reservation_id}`}
                  className={cn("border-t even:bg-muted/30", b.cancelled && "opacity-60")}
                >
                  <td className="p-2.5">
                    <Link
                      {...bookingLink(b.reservation_id)}
                      className="font-mono text-xs text-primary hover:underline"
                    >
                      {b.ref}
                    </Link>
                  </td>
                  <td className="p-2.5">
                    <span
                      className={cn(
                        "rounded-full px-2 py-0.5 text-xs",
                        b.side === "customer"
                          ? "bg-sky-500/12 text-sky-700 dark:text-sky-300"
                          : "bg-violet-500/12 text-violet-700 dark:text-violet-300",
                      )}
                    >
                      {b.side === "customer" ? "عميل" : "مورد"}
                    </span>
                  </td>
                  <td className="p-2.5">
                    <p className="max-w-56 truncate">{b.title ?? "—"}</p>
                    <p className="text-[11px] text-muted-foreground">
                      {BOOK_KIND[b.kind] ?? b.kind}
                    </p>
                  </td>
                  <td className="p-2.5 text-xs">{b.who ?? "—"}</td>
                  <td className="p-2.5 text-xs whitespace-nowrap">
                    {b.start ? dateAr(b.start) : "—"}
                    {b.end && b.end !== b.start ? ` ← ${dateAr(b.end)}` : ""}
                  </td>
                  <td className="p-2.5 text-xs">
                    {b.cancelled ? "ملغي" : (STAGE_LABEL[b.stage] ?? b.stage)}
                  </td>
                  <td className="p-2.5 whitespace-nowrap tabular-nums">
                    {formatMoney(b.amount, b.currency)}
                    <p className="text-[11px] text-muted-foreground">
                      {b.side === "customer" ? "سعره" : "تكلفتنا"}
                    </p>
                  </td>
                  <td className="p-2.5 whitespace-nowrap tabular-nums text-good">
                    {formatMoney(b.paid, b.currency)}
                  </td>
                  <td className="p-2.5 whitespace-nowrap tabular-nums">
                    {b.left > 0.005 ? (
                      <span className="font-semibold text-bad">
                        {formatMoney(b.left, b.currency)}
                        <span className="block text-[11px] font-normal text-muted-foreground">
                          {b.side === "customer" ? "عليه" : "علينا"}
                        </span>
                      </span>
                    ) : (
                      <span className="text-muted-foreground">خالص</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function DataTab({
  c,
  s,
}: {
  c: Parameters<typeof partyTotals>[0];
  s: Parameters<typeof partyTotals>[1];
}) {
  const seen = new Set<string>();
  const contacts = [...c.contacts, ...s.contacts].filter((x) => {
    const k = `${x.name}|${x.phone}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Block title="البيانات" icon={<UserRound className="size-4" />}>
        <dl>
          <Row k="الاسم" v={c.party.name} />
          <Row k="الاسم القانوني" v={c.party.legal_name} />
          <Row k="الكود" v={c.party.code} ltr />
          <Row k="السجل التجاري" v={c.party.commercial_registration} ltr />
          <Row k="البطاقة الضريبية" v={c.party.tax_id} ltr />
          <Row k="العنوان" v={c.party.address} />
          <Row
            k="بيدفع لينا"
            v={
              c.party.payment_mode === "credit"
                ? `كريديت — حد ${formatMoney(Number(c.party.credit_limit), c.party.default_currency)}`
                : "كاش"
            }
          />
          <Row
            k="بندفعله قبل الوصول بـ"
            v={s.party.payment_due_days != null ? `${s.party.payment_due_days} يوم` : ""}
          />
          <Row k="ملاحظات" v={c.party.notes || s.party.notes} />
        </dl>
      </Block>
      <Block title="جهات الاتصال" icon={<Users className="size-4" />}>
        {contacts.length === 0 ? (
          <Empty title="مفيش جهات اتصال" />
        ) : (
          <ul className="divide-y">
            {contacts.map((x) => (
              <li key={`${x.name}|${x.phone}`} className="flex flex-wrap items-center gap-2 py-2">
                <span className="font-medium">{x.name || "—"}</span>
                {x.department && (
                  <span className="text-xs text-muted-foreground">{x.department}</span>
                )}
                {x.phone && (
                  <a
                    href={`tel:${x.phone}`}
                    dir="ltr"
                    className="ms-auto text-sm text-primary hover:underline"
                  >
                    {x.phone}
                  </a>
                )}
              </li>
            ))}
          </ul>
        )}
      </Block>
    </div>
  );
}
