// «الكل» — the whole relationship with a party that is customer AND supplier on one page (owner 2026-11-22):
// who he is, what we sold him, what we bought from him, our profit on both, the net, every booking on both sides
// and his contacts. Same look as the customer / supplier pages. Finance and the GM only (it shows our costs).
import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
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
import { supplierProfileQuery } from "@/features/suppliers/api";
import { KIND_LABEL } from "@/features/suppliers/model";
import { SupplierAvatar } from "@/features/suppliers/SuppliersPage";
import { Block, Row, Tile, TileRow } from "@/features/suppliers/SupplierProfile";
import { partyNetQuery } from "./api";
import { PartyNetButton } from "./PartyNetBar";
import { PartySideSwitch } from "./PartySideSwitch";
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
  const [tab, setTab] = useState("overview");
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

  return (
    <div className="space-y-4">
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

      <header className="vx-card flex flex-wrap items-center gap-4 overflow-hidden rounded-2xl border bg-card p-4 shadow-sm">
        <SupplierAvatar name={c.party.name} cover={null} className="size-20 text-2xl" />
        <div className="min-w-[11rem] flex-1">
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="font-display text-2xl font-semibold">{c.party.name}</h1>
            <PartySideSwitch party={id} view="all" both />
          </div>
          <p className="text-sm text-muted-foreground">
            <span dir="ltr">{c.party.code}</span>
            {c.party.legal_name ? ` · ${c.party.legal_name}` : ""}
            {c.party.category ? ` · ${c.party.category}` : ""}
          </p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            <span className="rounded-full bg-primary px-2 py-0.5 text-xs font-medium text-primary-foreground">
              عميل ومورد
            </span>
            <span className="rounded-full bg-muted px-2 py-0.5 text-xs">
              {CUST_KIND_LABEL[custKind(c.party)]}
            </span>
            <span className="rounded-full bg-muted px-2 py-0.5 text-xs">
              {c.party.payment_mode === "credit"
                ? `كريديت — حد ${formatMoney(Number(c.party.credit_limit), c.party.default_currency)}`
                : "كاش"}
            </span>
            {services.map((x) => (
              <span key={x} className="rounded-full bg-violet-500/12 px-2 py-0.5 text-xs">
                {x}
              </span>
            ))}
            {c.party.is_demo && (
              <span className="rounded-full border px-2 py-0.5 text-xs">تجريبي</span>
            )}
          </div>
          {since && (
            <p className="mt-1 text-xs text-muted-foreground">
              بنتعامل معاه من {dateAr(since)}
              {last ? ` · آخر حجز ${dateAr(last)}` : ""}
            </p>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          <PartyNetButton party={id} view="all" both />
          {phone && (
            <Button asChild variant="outline">
              <a href={`tel:${phone}`} dir="ltr">
                <Phone className="size-4" /> {phone}
              </a>
            </Button>
          )}
        </div>
        <PartyCover />
      </header>

      <div className="space-y-2.5">
        <TileRow title="الشغل معاه كله">
          <Tile
            label="حجوزات (من غير تكرار)"
            icon={<Briefcase />}
            value={nq.data?.counts?.distinct ?? c.stats.total + s.stats.total}
            hint={`${c.stats.total} كعميل · ${s.stats.total} كمورد${nq.data?.counts ? "" : " (ممكن حجز يتعد مرتين)"}`}
          />
          <Tile
            label="شغالة دلوقتي"
            icon={<LayoutGrid />}
            value={live}
            hint={next ? `أقرب وصول ${dateAr(next)}` : "مفيش وصول جاي"}
          />
          <Tile
            label="حجم التعامل"
            icon={<Coins />}
            value={list(t.volume)}
            hint="اتباعله + اشترينا منه"
          />
          <Tile
            label="مجمل ربح الحجوزات معاه"
            icon={<TrendingUp />}
            value={list(t.profit)}
            hint="البيع − التكلفة (محقق + متوقع) — قبل المصاريف، مش صافي ربح"
            tone="good"
          />
        </TileRow>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <SideCard
          title="كعميل — بنبيعله"
          icon={<ShoppingBag className="size-4" />}
          to="/customer"
          id={id}
          rows={[
            ["حجوزاته", `${c.stats.total} (${c.stats.live} شغالة · ${c.stats.cancelled} ملغية)`],
            ["اتباعله بـ", list(t.sold)],
            ["دفع لينا", list(t.paidUs)],
            [
              "لسه عليه على حجوزاته",
              list(t.owesUs),
              Object.keys(t.owesUs).length ? "bad" : undefined,
            ],
            ...(unspent.length
              ? ([
                  [
                    "رصيده عندنا (لسه ما اتخصمش)",
                    list(Object.fromEntries(unspent.map((u) => [u.currency, u.balance]))),
                    "good",
                  ],
                  [
                    "عليه بعد خصم رصيده",
                    list(Object.fromEntries(unspent.map((u) => [u.currency, u.after]))),
                    "bad",
                  ],
                ] as [string, string, "good" | "bad"][])
              : []),
            ["مجمل ربح حجوزاته", list(t.custProfit), "good"],
            ["آخر حجز", c.stats.last ? dateAr(c.stats.last) : "—"],
          ]}
        />
        <SideCard
          title="كمورد — بنشتري منه"
          icon={<Truck className="size-4" />}
          to="/suppliers"
          id={id}
          rows={[
            [
              "خدماته لينا",
              `${s.stats.total} (${s.stats.live} شغالة · ${s.stats.cancelled} ملغية)`,
            ],
            ["اشترينا منه بـ", list(t.bought)],
            ["بعناها لعملائنا بـ", list(t.resold)],
            ["دفعناله", list(t.paidHim)],
            ["مجمل ربح خدماته", list(t.supProfit), "good"],
            ["آخر حجز", s.stats.last ? dateAr(s.stats.last) : "—"],
          ]}
        />
      </div>

      <Tabs value={tab} onValueChange={setTab} dir={getLang() === "ar" ? "rtl" : "ltr"}>
        <TabsList className="h-auto w-full flex-wrap justify-start gap-1 rounded-xl border bg-card p-1.5">
          <TabsTrigger value="overview" className={TAB_CLS}>
            <LayoutGrid aria-hidden="true" className="size-4" /> نظرة عامة
          </TabsTrigger>
          <TabsTrigger value="bookings" className={TAB_CLS}>
            <CalendarDays aria-hidden="true" className="size-4" /> كل الحجوزات ({rows.length})
          </TabsTrigger>
          <TabsTrigger value="data" className={TAB_CLS}>
            <UserRound aria-hidden="true" className="size-4" /> البيانات والتواصل
          </TabsTrigger>
        </TabsList>
        <TabsContent value="overview" className="mt-4">
          <Overview c={c} s={s} t={t} rows={rows} today={today} />
        </TabsContent>
        <TabsContent value="bookings" className="mt-4">
          <AllBookingsTab rows={rows} />
        </TabsContent>
        <TabsContent value="data" className="mt-4">
          <DataTab c={c} s={s} />
        </TabsContent>
      </Tabs>
    </div>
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
