// A supplier's full profile («الموردين» → a card): who they are, how to reach and pay them, what they
// give us (hotels, services, offers, terms, requirements), every booking with them and the money.
// Costs, payables and balances only show to the people allowed to see them (server decides).
import { CustomerLink } from "@/features/customers/CustomerLink";
import { OffsetBlock } from "./OffsetBlock";
import { SupplierActions, nextPayable } from "./SupplierActions";
import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import {
  ArrowDownToLine,
  ArrowRight,
  ArrowUpFromLine,
  BedDouble,
  Briefcase,
  CalendarClock,
  Coins,
  HandCoins,
  LayoutGrid,
  ShieldCheck,
  TrendingUp,
  UserRound,
  BookOpen,
  Building2,
  CalendarDays,
  ChevronDown,
  Copy,
  CreditCard,
  FileText,
  Hotel,
  Mail,
  MapPin,
  Phone,
  Plane,
  ReceiptText,
  Star,
  Wallet,
  Repeat,
  Pencil,
  Percent,
  Scale,
  Zap,
  FileSpreadsheet,
} from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { getLang } from "@/lib/i18n";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { KeyContactsCard } from "@/features/customers/KeyContacts";
import { Empty, ErrorBox, Loading } from "@/components/app/ui";
import { CONTACT_DEPARTMENTS } from "@/features/master-data/model";
import { STAGE_LABEL } from "@/features/hotel-bookings/model";
import { coverUrl } from "@/features/hotel-bookings/api";
import { dateAr, formatMoney, todayIso } from "@/features/operations/model";
import { scheduleText } from "@/features/payments/model";
import { supplierKeys, supplierProfileQuery, supplierGroupSettlementsQuery } from "./api";
import { CompanyDialog } from "./CompanyForm";
import { OfferDialog } from "@/features/services/OfferForm";
import { offerCanEditQuery, offersQuery } from "@/features/new-booking/api";
import { useAuth } from "@/lib/auth";
import { CONFIRM_VIA, companyFromProfile, confirmText, type RoleContact } from "./company";
import { contactsQuery } from "@/features/master-data/api";
import { PartyTypeDialog, usePartyTypePerms } from "@/features/customers/PartyTypeDialog";
import { ArchivePartyButton } from "@/features/party-archive/ArchiveParty";
import { PayoutAccountsPanel } from "@/features/hotels/PayoutAccounts";
import { NewRequestDialog } from "@/features/transfer-requests/components";
import {
  KIND_LABEL,
  TAG_LABEL,
  commercialBookings,
  filterBookings,
  owedToUsParts,
  PENALTY_STATE,
  poolTotals,
  supplierTags,
  type BookFilter,
  type SupplierProfile as Profile,
  owedAfterCheckIn,
} from "./model";
import { SupplierAvatar, TAG_TONE } from "./SuppliersPage";
import { PoolRequestDialog, PoolsBlock } from "./SupplierMoney";
import { SupplierMoves } from "./SupplierMoves";
import { SupplierWhtBlock } from "@/features/wht/SupplierWhtBlock";
import { WhtRemitTile } from "@/features/wht/WhtRemitTile";
import { PartyDocumentsPanel } from "./SupplierDocs";
import { StatementView } from "@/features/statements/StatementView";
import { statementDetailQuery } from "@/features/statements/api";
import { StatementDialog } from "@/features/statements/StatementDialog";
import { statementQuery } from "@/features/finance/api";
import { useCompany } from "@/features/company/api";
import { PartyEmailButton } from "@/features/email/PartyEmail";
import { PartyDiscounts } from "@/features/discounts/PartyDiscounts";
import { discountsQuery } from "@/features/discounts/api";
import { additionTotals, discountTotals, netProfit } from "@/features/discounts/model";
import { nextStart, volumeQuery } from "@/features/customers/summary";
import { DecorArt, EmptyArt, PartyCover, type ArtName } from "@/features/customers/ProfileArt";
import { PartyNetBar } from "@/features/party-net/PartyNetBar";
import { PartyAdjustButton } from "@/features/discounts/PartyDiscounts";
import { OpeningButton, OpeningsStrip } from "@/features/openings/PartyOpenings";
import { PriceCompareBlock } from "@/features/party-net/PriceCompare";
import { CollectionRequestButton } from "@/features/collection-request/CollectionRequestButton";

const copy = (v: string) => {
  void navigator.clipboard
    ?.writeText(v)
    .then(() => toast.success("اتنسخ"))
    .catch(() => toast.error("مقدرتش أنسخ"));
};
const moneyList = (m: { currency: string; v: number | null }[]) =>
  m
    .filter((x) => x.v !== null)
    .map((x) => formatMoney(Number(x.v), x.currency))
    .join(" + ") || "—";
const HOTEL_PAY: Record<string, string> = {
  none: "العميل مش بيدفع في الفندق",
  part: "العميل ممكن يدفع جزء في الفندق",
  full: "العميل ممكن يدفع كله في الفندق",
};

/** a labelled row of tiles (الحجوزات / الفلوس) — same look as the customer page (owner 2026-11-22) */
export function TileRow({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section aria-label={title}>
      <p className="mb-1 text-[11px] font-normal text-muted-foreground/70">{title}</p>
      <div className="grid grid-cols-2 gap-2.5 md:grid-cols-3 xl:grid-cols-6">{children}</div>
    </section>
  );
}

export function Tile({
  label,
  value,
  hint,
  tone,
  icon,
}: {
  label: string;
  value: React.ReactNode;
  hint?: string | undefined;
  tone?: "good" | "bad" | undefined;
  icon?: React.ReactNode;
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

/** Confirmed booking liability and a separate forecast; never call a planned amount paid. */
function BalanceHero({ value, hint, net }: { value: string; hint: string; net?: string }) {
  return (
    <div className="relative col-span-2 flex flex-col justify-center overflow-hidden rounded-xl border border-white/10 bg-[oklch(0.22_0.045_225)] px-4 py-3 text-white shadow-sm">
      <DecorArt
        name="overview-teal-wave"
        className="inset-0 size-full opacity-40 mix-blend-screen"
      />
      <div className="relative flex items-center justify-between gap-2">
        <p className="text-xs text-white/80">مستحق خدمات الحجوزات المؤكد على الشركة</p>
        <Coins aria-hidden="true" className="size-5 text-amber-300" />
      </div>
      <p className="relative mt-1 font-display text-2xl font-semibold tabular-nums">{value}</p>
      <p className="relative text-[11px] text-white/70">{hint}</p>
      {net && (
        <p
          className="relative mt-1.5 rounded-md bg-white/10 px-2 py-1 text-xs"
          data-testid="net-owed"
        >
          المتوقع بعد التحصيل المباشر المخطط: <b className="tabular-nums">{net}</b>
          <span className="block text-[10px] text-white/70">
            توقع فقط — مبالغ لم يؤكد تحصيلها المورد لا تُعد مدفوعة
          </span>
        </p>
      )}
    </div>
  );
}

export function Block({
  title,
  icon,
  children,
  actions,
  art,
}: {
  title: string;
  icon: React.ReactNode;
  children: React.ReactNode;
  actions?: React.ReactNode;
  /** a faint decorative picture (visual only) */
  art?: React.ReactNode;
}) {
  return (
    <section className="vx-card relative overflow-hidden rounded-2xl border bg-card p-4 shadow-sm">
      {art}
      <header className="relative mb-3 flex flex-wrap items-center gap-2">
        <span className="grid size-8 place-items-center rounded-lg bg-primary/10 text-primary">
          {icon}
        </span>
        <h2 className="font-semibold">{title}</h2>
        <div className="ms-auto flex flex-wrap gap-2">{actions}</div>
      </header>
      <div className="relative">{children}</div>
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

export function Row({ k, v, ltr }: { k: string; v: React.ReactNode; ltr?: boolean }) {
  if (v === "" || v === null || v === undefined) return null;
  return (
    <div className="flex justify-between gap-3 border-b py-1.5 text-sm last:border-0">
      <dt className="text-muted-foreground">{k}</dt>
      <dd className="text-end font-medium" dir={ltr ? "ltr" : undefined}>
        {v}
      </dd>
    </div>
  );
}

/** An offer from the supplier page, opened in the shared offer form (needs the full offer row). */
function EditOffer({ id, onClose }: { id: string; onClose: () => void }) {
  const q = useQuery(offersQuery({ kind: "", on: "", all: true, q: "" }));
  const offer = q.data?.find((o) => o.id === id);
  if (!offer) return null;
  return <OfferDialog offer={offer} kind={offer.kind} onClose={onClose} />;
}

function Overview({ p }: { p: Profile }) {
  const canOffers = useQuery(offerCanEditQuery).data === true;
  const { allows } = useAuth();
  const [offer, setOffer] = useState<string | null>(null);
  const canAdd = canOffers || allows("suppliers.edit") || allows("suppliers.create");
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      {offer && <EditOffer id={offer} onClose={() => setOffer(null)} />}
      <Block
        art={corner("overview-flight-routes", "h-24 w-52")}
        title="اللي بيقدمه لنا"
        icon={<BedDouble className="size-4" />}
        actions={
          canAdd && (
            <Button asChild size="sm" variant="outline">
              <Link to="/add-service">ضيف خدمة</Link>
            </Button>
          )
        }
      >
        {p.hotels.length === 0 && p.services.length === 0 && p.offers.length === 0 ? (
          <p className="text-sm text-muted-foreground">مفيش فنادق أو خدمات متسجلة عليه لسه.</p>
        ) : (
          <div className="space-y-3">
            {p.hotels.map((h) => (
              <div key={h.id} className="flex items-center gap-3 rounded-xl border p-2">
                {coverUrl(h.cover_path) ? (
                  <img
                    src={coverUrl(h.cover_path)!}
                    alt=""
                    className="size-14 shrink-0 rounded-lg object-cover"
                  />
                ) : (
                  <span className="grid size-14 shrink-0 place-items-center rounded-lg bg-muted">
                    <Hotel className="size-5 text-muted-foreground" />
                  </span>
                )}
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium">{h.name}</p>
                  <p className="flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
                    {h.city && (
                      <span className="flex items-center gap-0.5">
                        <MapPin className="size-3" /> {h.city}
                      </span>
                    )}
                    {h.stars ? (
                      <span className="flex items-center gap-0.5">
                        {h.stars} <Star className="size-3" />
                      </span>
                    ) : null}
                    <span>{h.contract_mode === "contracted" ? "متعاقد" : "عند الطلب"}</span>
                    <span>
                      {h.role === "owner"
                        ? h.agent
                          ? `بنشتري عن طريق ${h.agent}`
                          : "بنشتري منه مباشر"
                        : "هو الوسيط بتاعه"}
                    </span>
                    {h.status === "inactive" && <span className="text-bad">موقوف</span>}
                  </p>
                </div>
                <Button asChild size="sm" variant="ghost">
                  <Link to="/hotel" search={{ id: h.id }}>
                    فتح الفندق
                  </Link>
                </Button>
              </div>
            ))}
            {p.services.map((s, i) => (
              <div key={i} className="rounded-xl border p-2 text-sm">
                <p className="font-medium">
                  <span className="me-1.5 rounded bg-primary/10 px-1.5 py-0.5 text-[11px] text-primary">
                    {KIND_LABEL[s.kind] ?? s.kind}
                  </span>
                  <span className="me-1.5 rounded bg-muted px-1.5 py-0.5 text-[11px]">خارجي</span>
                  {s.title}
                </p>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  {[
                    s.from || s.to ? `${s.from} ← ${s.to}` : "",
                    s.countries?.length ? `الدول: ${s.countries.join("، ")}` : "",
                    s.stops.length ? `${s.stops.length} نقطة تجمع` : "",
                    s.schedules.length ? `${s.schedules.length} رحلة ثابتة` : "",
                    s.notes,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
              </div>
            ))}
            {p.offers.length > 0 && (
              <div>
                <p className="mb-1 text-sm font-medium">داخلي — عروض بأسعارها عندنا</p>
                <ul className="divide-y rounded-xl border text-sm">
                  {p.offers.map((o) => (
                    <li key={o.id} className="flex flex-wrap items-center gap-2 px-3 py-2">
                      <span className="rounded bg-muted px-1.5 py-0.5 text-[11px]">
                        {KIND_LABEL[o.kind] ?? o.kind}
                      </span>
                      <span
                        className={cn("min-w-0 flex-1", !o.active && "line-through opacity-60")}
                      >
                        {o.title}
                      </span>
                      <span className="tabular-nums">
                        {formatMoney(o.sell, o.currency)}
                        {o.pricing === "person" ? " / فرد" : ""}
                      </span>
                      {o.cost !== null && (
                        <span className="text-xs text-muted-foreground tabular-nums">
                          تكلفة {formatMoney(o.cost, o.currency)}
                        </span>
                      )}
                      {canOffers && (
                        <Button size="sm" variant="ghost" onClick={() => setOffer(o.id)}>
                          تعديل
                        </Button>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}
      </Block>

      <div className="space-y-4">
        <Block
          title="شروط التعامل والدفع"
          icon={<CreditCard className="size-4" />}
          art={strip("money-topographic")}
        >
          {p.terms ? (
            <dl>
              <Row
                k="بندفعله إمتى"
                v={
                  scheduleText(p.terms.schedule) ||
                  `قبل الوصول بـ${p.party.payment_due_days ?? 3} أيام`
                }
              />
              <Row k="الدفع في الفندق" v={HOTEL_PAY[p.terms.hotel_pay] ?? ""} />
              <Row k="خزنة تحصيل الوصول" v={p.terms.arrival_account ?? ""} />
              <Row k="ملاحظات" v={p.terms.notes} />
            </dl>
          ) : (
            <p className="text-sm text-muted-foreground">
              مفيش شروط دفع متسجلة عليه — بندفعله قبل الوصول بـ{p.party.payment_due_days ?? 3} أيام.
            </p>
          )}
        </Block>
        <Block
          title="الحجوزات بالأرقام"
          icon={<CalendarDays className="size-4" />}
          art={strip("overview-luggage")}
        >
          <div className="flex flex-wrap gap-1.5 text-xs">
            {Object.entries(p.stats.by_kind).map(([k, n]) => (
              <span key={k} className="rounded-full border px-2 py-0.5">
                {KIND_LABEL[k] ?? k} <b className="tabular-nums">{n}</b>
              </span>
            ))}
          </div>
          {p.stats.by_year.length > 0 && (
            <div className="mt-3 space-y-1">
              {p.stats.by_year.map((y) => {
                const max = Math.max(...p.stats.by_year.map((x) => x.bookings));
                return (
                  <div key={y.year} className="flex items-center gap-2 text-xs">
                    <span className="w-10 tabular-nums">{y.year}</span>
                    <span className="h-2 flex-1 overflow-hidden rounded-full bg-muted">
                      <span
                        className="block h-full rounded-full bg-primary"
                        style={{ width: `${(y.bookings / max) * 100}%` }}
                      />
                    </span>
                    <span className="w-8 text-end tabular-nums">{y.bookings}</span>
                  </div>
                );
              })}
            </div>
          )}
          <dl className="mt-3">
            <Row k="أول حجز" v={p.stats.first ? dateAr(p.stats.first) : ""} />
            <Row k="آخر حجز" v={p.stats.last ? dateAr(p.stats.last) : ""} />
            <Row k="ليالي غرف" v={p.stats.nights ? String(p.stats.nights) : ""} />
            <Row k="اتلغى" v={p.stats.cancelled ? String(p.stats.cancelled) : ""} />
          </dl>
        </Block>
        {p.requirements.length > 0 && (
          <Block title="بيطلب من العميل" icon={<FileText className="size-4" />}>
            <ul className="space-y-1 text-sm">
              {p.requirements.map((q, i) => (
                <li key={i}>
                  • {q.label}
                  <span className="text-xs text-muted-foreground">
                    {" "}
                    ({KIND_LABEL[q.kind] ?? q.kind} · {q.per === "person" ? "لكل فرد" : "للحجز"}
                    {q.required ? "" : " · اختياري"})
                  </span>
                </li>
              ))}
            </ul>
          </Block>
        )}
      </div>
    </div>
  );
}

const BOOK_FILTERS: [BookFilter, string][] = [
  ["all", "الكل"],
  ["live", "شغالة"],
  ["upcoming", "جاية"],
  ["done", "خلصت"],
  ["cancelled", "ملغية"],
];

function Bookings({ p }: { p: Profile }) {
  const [f, setF] = useState<BookFilter>("all");
  const [open, setOpen] = useState<Set<string>>(() => new Set());
  // one row per commercial booking (booking group); its periods open under it (owner 2026-11-24)
  const list = useMemo(
    () => commercialBookings(filterBookings(p.bookings, f, todayIso())),
    [p.bookings, f],
  );
  const total = p.stats.commercial?.total ?? p.stats.total;
  const toggle = (k: string) =>
    setOpen((s) => {
      const n = new Set(s);
      if (n.has(k)) n.delete(k);
      else n.add(k);
      return n;
    });
  const stageChip = (stage: string, cancelled: boolean) => (
    <span
      className={cn(
        "rounded-full px-2 py-0.5 text-xs",
        cancelled ? "bg-bad/10 text-bad" : "bg-muted",
      )}
    >
      {cancelled ? "ملغى" : (STAGE_LABEL[stage] ?? stage)}
    </span>
  );
  const dates = (a: string | null, b: string | null) => (
    <>
      {a ? dateAr(a) : "—"}
      {b && b !== a && <span className="block text-xs text-muted-foreground">← {dateAr(b)}</span>}
    </>
  );
  return (
    <Block title={`الحجوزات معاه (${total})`} icon={<BookOpen className="size-4" />}>
      <div className="mb-3 flex flex-wrap gap-1.5">
        {BOOK_FILTERS.map(([k, v]) => (
          <button
            key={k}
            type="button"
            onClick={() => setF(k)}
            className={cn(
              "rounded-full border px-3 py-1 text-xs",
              f === k
                ? "border-primary bg-primary-solid text-primary-foreground"
                : "hover:bg-muted",
            )}
          >
            {v}{" "}
            <span className="tabular-nums opacity-70">
              {commercialBookings(filterBookings(p.bookings, k, todayIso())).length}
            </span>
          </button>
        ))}
      </div>
      {(p.bookings_total ?? 0) > p.bookings.length && (
        <p className="mb-2 rounded-md bg-amber-500/10 p-2 text-xs text-amber-900 dark:text-amber-200">
          بيظهر آخر {p.bookings.length} فترة من {p.bookings_total} — الأرقام فوق محسوبة على كل
          الحجوزات.
        </p>
      )}
      {list.length === 0 ? (
        <div>
          <EmptyArt name="bookings-passport-boarding-pass" />
          <Empty title="مفيش حجوزات هنا" />
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-xs text-muted-foreground">
              <tr className="border-b">
                <th className="px-2 py-2 text-start font-medium">الحجز</th>
                <th className="px-2 py-2 text-start font-medium">الخدمة</th>
                <th className="px-2 py-2 text-start font-medium">العميل</th>
                <th className="px-2 py-2 text-start font-medium">التاريخ</th>
                <th className="px-2 py-2 text-start font-medium">المرحلة</th>
                <th className="px-2 py-2 text-end font-medium">البيع</th>
                {p.can.money && <th className="px-2 py-2 text-end font-medium">التكلفة / اتدفع</th>}
              </tr>
            </thead>
            {list.map((g) => {
              const many = g.periods.length > 1;
              const isOpen = open.has(g.key);
              const b = g.first;
              return (
                <tbody key={g.key} className="border-b last:border-0">
                  <tr className={cn("hover:bg-muted/40", many && "bg-primary/[0.03]")}>
                    <td className="px-2 py-2">
                      {many ? (
                        <button
                          type="button"
                          onClick={() => toggle(g.key)}
                          aria-expanded={isOpen}
                          className="inline-flex items-center gap-1 text-start font-medium text-primary hover:underline"
                        >
                          <ChevronDown
                            className={cn(
                              "size-4 shrink-0 transition-transform",
                              !isOpen && "rtl:rotate-90 ltr:-rotate-90",
                            )}
                          />
                          <span>
                            حجز مجمّع
                            <span className="block text-[11px] font-normal text-muted-foreground">
                              {g.periods.length} فترات · <span dir="ltr">{b.ref}</span>
                            </span>
                          </span>
                        </button>
                      ) : (
                        <Link
                          to="/booking-stages"
                          search={{ open: b.reservation_id } as never}
                          className="font-medium text-primary hover:underline"
                          dir="ltr"
                        >
                          {b.ref}
                        </Link>
                      )}
                    </td>
                    <td className="px-2 py-2">
                      <span className="me-1 rounded bg-muted px-1 py-0.5 text-[10px]">
                        {KIND_LABEL[b.kind] ?? b.kind}
                      </span>
                      {b.title}
                    </td>
                    <td className="px-2 py-2">
                      <CustomerLink reservation={b.reservation_id} name={b.customer} />
                      {b.guest && b.guest !== b.customer && (
                        <span className="block text-xs text-muted-foreground">{b.guest}</span>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-2 py-2 tabular-nums">
                      {dates(g.start, g.end)}
                    </td>
                    <td className="px-2 py-2">{stageChip(g.stage, g.cancelled)}</td>
                    <td className="whitespace-nowrap px-2 py-2 text-end tabular-nums">
                      {formatMoney(g.sell, g.currency)}
                    </td>
                    {p.can.money && (
                      <td className="whitespace-nowrap px-2 py-2 text-end tabular-nums">
                        {g.cost === null ? "—" : formatMoney(g.cost, g.currency)}
                        <span className="block text-xs text-muted-foreground">
                          اتدفع {formatMoney(Number(g.paid ?? 0), g.currency)}
                          {!many && (b.lines ?? 1) > 1 ? ` · على الحجز كله (${b.lines} خدمات)` : ""}
                        </span>
                      </td>
                    )}
                  </tr>
                  {many &&
                    isOpen &&
                    g.periods.map((x) => (
                      <tr key={x.reservation_id} className="bg-muted/20 text-[13px]">
                        <td className="py-1.5 pe-2 ps-8">
                          <Link
                            to="/booking-stages"
                            search={{ open: x.reservation_id } as never}
                            className="font-medium text-primary hover:underline"
                            dir="ltr"
                          >
                            {x.ref}
                          </Link>
                        </td>
                        <td className="px-2 py-1.5 text-muted-foreground">{x.title}</td>
                        <td className="px-2 py-1.5 text-muted-foreground">
                          {x.guest && x.guest !== x.customer ? x.guest : ""}
                        </td>
                        <td className="whitespace-nowrap px-2 py-1.5 tabular-nums">
                          {dates(x.start, x.end)}
                        </td>
                        <td className="px-2 py-1.5">{stageChip(x.stage, x.cancelled)}</td>
                        <td className="whitespace-nowrap px-2 py-1.5 text-end tabular-nums">
                          {formatMoney(x.sell, x.currency)}
                        </td>
                        {p.can.money && (
                          <td className="whitespace-nowrap px-2 py-1.5 text-end tabular-nums">
                            {formatMoney(Number(x.cost ?? 0), x.currency)}
                            <span className="block text-xs text-muted-foreground">
                              اتدفع {formatMoney(Number(x.paid ?? 0), x.currency)}
                            </span>
                          </td>
                        )}
                      </tr>
                    ))}
                </tbody>
              );
            })}
          </table>
          {p.bookings.length >= 200 && (
            <p className="mt-2 text-xs text-muted-foreground">بيظهر آخر 200 فترة بس.</p>
          )}
        </div>
      )}
    </Block>
  );
}

/** «كشف الحساب» right on the profile: as a supplier and, when he is a customer too, as a customer. */
function StatementTab({ p }: { p: Profile }) {
  const sides: ["supplier" | "customer", string][] = [];
  if (p.can.money) sides.push(["supplier", "كمورد"]);
  if (p.party.is_customer) sides.push(["customer", "كعميل"]);
  const [side, setSide] = useState<"supplier" | "customer">(sides[0]?.[0] ?? "supplier");
  const currencies = Array.from(
    new Set(
      [
        ...(p.balances?.[side] ?? []).map((b) => b.currency),
        ...(side === "supplier" ? p.stats.money.map((m) => m.currency) : []),
        ...(side === "supplier" ? (p.insurance ?? []).map((i) => i.currency) : []),
        p.party.default_currency ?? "EGP",
      ].filter(Boolean),
    ),
  );
  const [currency, setCurrency] = useState(currencies[0] ?? "EGP");
  const cur = currencies.includes(currency) ? currency : (currencies[0] ?? "EGP");
  if (sides.length === 0)
    return <p className="text-sm text-muted-foreground">كشف الحساب للحسابات بس.</p>;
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
      <div className="flex flex-wrap items-center gap-2 print:hidden">
        {sides.length > 1 &&
          sides.map(([k, v]) => (
            <button
              key={k}
              type="button"
              onClick={() => setSide(k)}
              className={cn(
                "rounded-full border px-3 py-1 text-sm",
                side === k
                  ? "border-primary bg-primary-solid text-primary-foreground"
                  : "hover:bg-muted",
              )}
            >
              {v}
            </button>
          ))}
        {currencies.length > 1 &&
          currencies.map((c) => (
            <button
              key={c}
              type="button"
              onClick={() => setCurrency(c)}
              className={cn(
                "rounded-full border px-3 py-1 text-sm tabular-nums",
                cur === c
                  ? "border-primary bg-primary-solid text-primary-foreground"
                  : "hover:bg-muted",
              )}
            >
              {c}
            </button>
          ))}
      </div>
      <StatementView
        key={`${side}-${cur}`}
        party={p.party.id}
        side={side}
        currency={cur}
        embedded
      />
    </div>
  );
}

function MoneyTab({ p, onStatement }: { p: Profile; onStatement: () => void }) {
  const qc = useQueryClient();
  const [payFor, setPayFor] = useState<{ ref: string; amount: number } | null>(null);
  return (
    <div className="space-y-4">
      {payFor && (
        <NewRequestDialog
          payFor={payFor.ref}
          payAmount={payFor.amount}
          onClose={() => setPayFor(null)}
          onSent={() => void qc.invalidateQueries({ queryKey: supplierKeys.one(p.party.id) })}
        />
      )}
      {p.can.money && <PartyDiscounts party={p.party.id} side="supplier" />}
      {p.can.money && <PoolsBlock p={p} />}
      {p.balances && (
        <Block
          art={strip("money-globe")}
          title="الرصيد"
          icon={<Wallet className="size-4" />}
          actions={
            <Button size="sm" variant="outline" onClick={onStatement}>
              كشف الحساب
            </Button>
          }
        >
          <div className="grid gap-3 sm:grid-cols-2">
            {p.balances.supplier.map((s) => (
              <div key={`s-${s.currency}`} className="rounded-xl border p-3 text-sm">
                <p className="mb-1 text-xs text-muted-foreground">كمورد ({s.currency})</p>
                <dl>
                  <Row k="تكلفة خدماته" v={formatMoney(Number(s.owed), s.currency)} />
                  <Row k="دفعناله" v={formatMoney(Number(s.paid), s.currency)} />
                  <Row
                    k="الباقي علينا"
                    v={
                      <span className="text-bad">
                        {formatMoney(Number(s.remaining), s.currency)}
                      </span>
                    }
                  />
                  {Number(s.at_supplier ?? 0) > 0 && (
                    <>
                      <Row
                        k="منها يحصّلها من العميل مباشرة"
                        v={formatMoney(Number(s.at_supplier), s.currency)}
                      />
                      <Row
                        k="الباقي علينا فعلاً"
                        v={
                          <span className="font-semibold text-bad">
                            {formatMoney(
                              Math.max(0, Number(s.remaining) - Number(s.at_supplier)),
                              s.currency,
                            )}
                          </span>
                        }
                      />
                    </>
                  )}
                </dl>
              </div>
            ))}
            {p.balances.customer.map((c) => (
              <div key={`c-${c.currency}`} className="rounded-xl border p-3 text-sm">
                <p className="mb-1 text-xs text-muted-foreground">كعميل ({c.currency})</p>
                <dl>
                  <Row k="حجوزاته" v={formatMoney(Number(c.charged), c.currency)} />
                  <Row k="دفع" v={formatMoney(Number(c.received), c.currency)} />
                  <Row
                    k="الباقي عليه"
                    v={
                      <span className="text-good">
                        {formatMoney(Number(c.remaining), c.currency)}
                      </span>
                    }
                  />
                  {Number(c.at_supplier ?? 0) > 0 && (
                    <Row
                      k="منها يدفعها للفندق / المورد مباشرة"
                      v={formatMoney(Number(c.at_supplier), c.currency)}
                    />
                  )}
                </dl>
              </div>
            ))}
            {p.balances.supplier.length + p.balances.customer.length === 0 && (
              <p className="text-sm text-muted-foreground">مفيش حركة فلوس معاه لسه.</p>
            )}
          </div>
        </Block>
      )}
      {p.payables && (
        <Block
          title={`مستحق ندفعه (${p.payables.length})`}
          icon={<CreditCard className="size-4" />}
        >
          {p.payables.length === 0 ? (
            <p className="text-sm text-muted-foreground">مفيش حاجة مستحقة عليه دلوقتي.</p>
          ) : (
            <ul className="divide-y rounded-xl border text-sm">
              {p.payables.map((x) => {
                const ok = (x.status ?? "ok") === "ok";
                const room = Number(x.request_room ?? (ok ? x.remaining - x.requested : 0));
                const planned = Number(x.direct_collection_planned ?? 0);
                return (
                  <li
                    key={`${x.group_id ?? x.reservation_id}:${x.currency}`}
                    className="flex flex-wrap items-center gap-2 px-3 py-2"
                  >
                    <Link
                      to="/booking-stages"
                      search={{ open: x.reservation_id } as never}
                      className="font-medium text-primary"
                      dir="ltr"
                    >
                      {x.ref}
                    </Link>
                    {(x.periods ?? 1) > 1 && (
                      <span
                        className="rounded-full bg-primary/10 px-2 py-0.5 text-[11px] text-primary"
                        title={(x.refs ?? []).join(" · ")}
                      >
                        حجز مجمّع · {x.periods} فترات
                      </span>
                    )}
                    <span className="min-w-0 flex-1 truncate">
                      {x.title} · <CustomerLink reservation={x.reservation_id} name={x.customer} />
                    </span>
                    <span className="text-xs text-muted-foreground">
                      {x.due_date ? `ميعاده ${dateAr(x.due_date)}` : ""}
                    </span>
                    <span className="text-end">
                      <span className="block font-semibold tabular-nums">
                        {ok ? formatMoney(x.remaining, x.currency) : "—"}
                      </span>
                      {ok && planned > 0 && (
                        <span className="block text-[11px] text-muted-foreground">
                          العميل يدفع لـ {x.hotel_name || x.title || "الفندق"} مباشرة{" "}
                          {formatMoney(planned, x.currency)} (مش علينا)
                        </span>
                      )}
                      {x.status === "incomplete_cost" && (
                        <span className="block text-[11px] text-bad">تكلفة ناقصة</span>
                      )}
                      {x.status === "mixed_customers" && (
                        <span className="block text-[11px] text-bad">
                          أكتر من عميل — راجع الحسابات
                        </span>
                      )}
                    </span>
                    {x.requested > 0 ? (
                      <span className="text-xs text-muted-foreground">
                        فيه طلب مفتوح {formatMoney(x.requested, x.currency)}
                      </span>
                    ) : (
                      ok &&
                      room > 0.005 && (
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-7"
                          onClick={() => setPayFor({ ref: x.ref, amount: room })}
                        >
                          اطلب تحويل
                        </Button>
                      )
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </Block>
      )}
      <CollectDirectBlock p={p} />
      {p.can.money && (
        <OffsetBlock
          supplier={p.party.id}
          currencies={Array.from(
            new Set([...p.stats.money.map((m) => m.currency), p.party.default_currency ?? "EGP"]),
          )}
        />
      )}
      {p.penalties && p.penalties.length > 0 && (
        <Block
          title={`غرامات الإلغاء (${p.penalties.length})`}
          icon={<HandCoins className="size-4" />}
        >
          <p className="mb-2 text-xs text-muted-foreground">
            الغرامة بتتسجل أول ما الحجز يتلغي، وبتبقى مستحقة الدفع (وتدخل المقاصة) بعد ما الحسابات
            أو المدير العام يعتمدوها في «الإلغاء».
          </p>
          <ul className="divide-y rounded-xl border text-sm">
            {p.penalties.map((x) => {
              const ok = ["approved", "adjusted", "waived"].includes(x.state);
              return (
                <li key={x.reservation_id} className="flex flex-wrap items-center gap-2 px-3 py-2">
                  <Link
                    to="/booking-stages"
                    search={{ open: x.reservation_id } as never}
                    className="font-medium text-primary"
                    dir="ltr"
                  >
                    {x.ref}
                  </Link>
                  <span className="min-w-0 flex-1 truncate">{x.title}</span>
                  <span
                    className={`rounded-full px-2 py-0.5 text-xs ${ok ? "bg-good/10 text-good" : "bg-amber-500/15 text-amber-800 dark:text-amber-200"}`}
                  >
                    {PENALTY_STATE[x.state] ?? x.state}
                  </span>
                  <span className="text-xs text-muted-foreground">
                    مسجلة {formatMoney(x.registered, x.currency)}
                    {x.final != null && x.final !== x.registered
                      ? ` · المعتمدة ${formatMoney(x.final, x.currency)}`
                      : ""}
                  </span>
                  <span className="font-semibold tabular-nums">
                    {ok ? `باقي ${formatMoney(x.owed, x.currency)}` : "مش مستحقة لسه"}
                  </span>
                </li>
              );
            })}
          </ul>
        </Block>
      )}
      {p.bills && p.bills.length > 0 && (
        <Block title="فواتيره" icon={<FileText className="size-4" />}>
          <ul className="divide-y rounded-xl border text-sm">
            {p.bills.map((b) => (
              <li key={b.ref} className="flex flex-wrap items-center gap-2 px-3 py-2">
                <span dir="ltr">{b.ref}</span>
                <span className="text-muted-foreground">رقم {b.invoice_no}</span>
                <span className="text-xs text-muted-foreground">{dateAr(b.date)}</span>
                <span className="ms-auto tabular-nums">{formatMoney(b.total, b.currency)}</span>
                {b.status === "cancelled" && <span className="text-xs text-bad">ملغية</span>}
              </li>
            ))}
          </ul>
        </Block>
      )}
    </div>
  );
}

function DataTab({ p }: { p: Profile }) {
  const x = p.party;
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Block
        art={strip("data-luggage")}
        title="البيانات"
        icon={<Building2 className="size-4" />}
        actions={
          p.can.edit && (
            <Button asChild size="sm" variant="outline">
              <Link to="/parties">تعديل في العملاء والموردون</Link>
            </Button>
          )
        }
      >
        <dl>
          <Row k="الكود" v={x.code} ltr />
          <Row k="الاسم القانوني" v={x.legal_name} />
          <Row k="التصنيف" v={x.category ?? ""} />
          <Row k="العنوان" v={x.address} />
          <Row k="الرقم الضريبي" v={x.tax_id} ltr />
          <Row k="السجل التجاري" v={x.commercial_registration} ltr />
          <Row k="العملة" v={x.default_currency ?? ""} />
          <Row
            k="التعامل"
            v={
              x.deal_mode === "contracted"
                ? "متعاقدين معاه"
                : x.deal_mode === "external"
                  ? "خارجي — بنسأل على السعر كل مرة"
                  : ""
            }
          />
          <Row
            k="التأكيد"
            v={
              x.confirm_via || x.confirm_hours != null
                ? `${CONFIRM_VIA.find(([k]) => k === x.confirm_via)?.[1] ?? ""}${x.confirm_hours != null ? ` — في حدود ${x.confirm_hours} ساعة` : ""}`
                : ""
            }
          />
          <Row k="ميعاد الدفع الافتراضي" v={`قبل الوصول بـ${x.payment_due_days ?? 3} أيام`} />
          {x.is_customer && (
            <Row
              k="كعميل"
              v={
                x.payment_mode === "credit"
                  ? `كريديت${x.credit_limit ? ` (حد ${formatMoney(x.credit_limit, x.default_currency ?? "EGP")})` : ""}`
                  : "كاش"
              }
            />
          )}
          <Row k="الحالة" v={x.status === "active" ? "شغال" : "موقوف"} />
          <Row
            k="اتسجل"
            v={`${dateAr(x.created_at.slice(0, 10))}${x.created_by ? ` — ${x.created_by}` : ""}`}
          />
          <Row k="آخر تعديل" v={dateAr(x.updated_at.slice(0, 10))} />
        </dl>
        {x.notes && (
          <p className="mt-3 whitespace-pre-line rounded-lg bg-muted/50 p-2 text-sm">{x.notes}</p>
        )}
      </Block>
      <div className="space-y-4">
        <Block
          title="ورق المورد"
          icon={<FileText className="size-4" />}
          art={strip("data-passport")}
        >
          <PartyDocumentsPanel party={p.party.id} canUpload={Boolean(p.can.docs)} />
          {p.hotels.some((h) => h.role === "owner") && (
            <p className="mt-2 text-xs text-muted-foreground">
              ورق الفندق نفسه (السجل والبطاقة والعقد) بيترفع من صفحة الفندق.
            </p>
          )}
        </Block>
        <Block
          title="التواصل"
          icon={<Phone className="size-4" />}
          art={strip("activity-network-map")}
        >
          {p.contacts.length === 0 ? (
            <p className="text-sm text-muted-foreground">مفيش حد تواصل متسجل.</p>
          ) : (
            <ul className="space-y-2">
              {p.contacts.map((c, i) => (
                <li key={i} className="rounded-xl border p-2 text-sm">
                  <p className="font-medium">
                    {c.name || "—"}
                    <span className="ms-1.5 text-xs text-muted-foreground">
                      {CONTACT_DEPARTMENTS[c.department as keyof typeof CONTACT_DEPARTMENTS] ??
                        c.department}
                      {c.is_primary ? " · الأساسي" : ""}
                    </span>
                  </p>
                  <div className="mt-1 flex flex-wrap items-center gap-2">
                    {c.phone && (
                      <>
                        <a
                          href={`tel:${c.phone}`}
                          className="flex items-center gap-1 text-primary"
                          dir="ltr"
                        >
                          <Phone className="size-3.5" /> {c.phone}
                        </a>
                        <button type="button" aria-label="انسخ الرقم" onClick={() => copy(c.phone)}>
                          <Copy className="size-3.5 text-muted-foreground" />
                        </button>
                      </>
                    )}
                    {c.email && (
                      <a
                        href={`mailto:${c.email}`}
                        className="flex items-center gap-1 text-primary"
                        dir="ltr"
                      >
                        <Mail className="size-3.5" /> {c.email}
                      </a>
                    )}
                  </div>
                  {c.notes && <p className="mt-1 text-xs text-muted-foreground">{c.notes}</p>}
                </li>
              ))}
            </ul>
          )}
        </Block>
        <Block
          title="حسابات التحويل له"
          icon={<Wallet className="size-4" />}
          art={strip("money-globe")}
        >
          {p.can.edit ? (
            <PayoutAccountsPanel
              partyId={p.party.id}
              defaultCurrency={p.party.default_currency ?? "EGP"}
            />
          ) : p.payout_accounts.length === 0 ? (
            <p className="text-sm text-muted-foreground">مفيش حساب تحويل متسجل.</p>
          ) : (
            <ul className="space-y-2">
              {p.payout_accounts.map((a, i) => (
                <li key={i} className="rounded-xl border p-2 text-sm">
                  <p className="font-medium">
                    {a.label || a.bank || a.kind} · {a.currency}
                    {a.is_default ? (
                      <span className="ms-1 text-xs text-primary">الأساسي</span>
                    ) : null}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {[a.holder, a.bank, a.branch].filter(Boolean).join(" · ")}
                  </p>
                  {a.account && (
                    <p className="mt-0.5 flex items-center gap-2 tabular-nums" dir="ltr">
                      {a.account}
                      {p.can.accounts && (
                        <button
                          type="button"
                          aria-label="انسخ الحساب"
                          onClick={() => copy(a.account!)}
                        >
                          <Copy className="size-3.5 text-muted-foreground" />
                        </button>
                      )}
                    </p>
                  )}
                  {a.swift && (
                    <p className="text-xs text-muted-foreground" dir="ltr">
                      SWIFT {a.swift}
                    </p>
                  )}
                </li>
              ))}
            </ul>
          )}
        </Block>
      </div>
    </div>
  );
}

export function SupplierProfilePage({ id }: { id: string }) {
  const q = useQuery(supplierProfileQuery(id));
  const [editing, setEditing] = useState(false);
  const [typing, setTyping] = useState(false);
  // the dashboard's folded sections and the panels in the middle of the page (owner 2026-12-07)
  const [sections, setSections] = useState<Set<string>>(() => new Set());
  const [panel, setPanel] = useState<"all" | "collect" | "wht" | "bookings" | null>(null);
  const [pay, setPay] = useState<{ wht: boolean } | null>(null);
  const [excelBusy, setExcelBusy] = useState(false);
  const [stmtPdf, setStmtPdf] = useState(false);
  const [stmtXlsBusy, setStmtXlsBusy] = useState(false);
  const companyInfo = useCompany();
  const qc = useQueryClient();
  const toggleSection = (k: string) =>
    setSections((s) => {
      const n = new Set(s);
      if (n.has(k)) n.delete(k);
      else n.add(k);
      return n;
    });
  const typePerms = usePartyTypePerms();
  const disc = useQuery({ ...discountsQuery(id), enabled: Boolean(id), retry: false });
  const vol = useQuery({ ...volumeQuery(id, "supplier"), enabled: Boolean(id), retry: false });
  const groupSettlements = useQuery({
    ...supplierGroupSettlementsQuery(id),
    enabled: Boolean(q.data?.can.money && q.data.bookings.length),
  });
  if (q.isLoading) return <Loading label="بنحمّل صفحة المورد" />;
  if (q.error) return <ErrorBox error={q.error} />;
  const p = q.data!;
  const tags = supplierTags({
    types: p.party.types,
    hotels: p.hotels,
    services: p.services.map((s) => s.kind),
    is_customer: p.party.is_customer,
  });
  const contracted = p.party.deal_mode
    ? p.party.deal_mode === "contracted"
    : p.hotels.some((h) => h.contract_mode === "contracted") || p.offers.some((o) => o.active);
  // a hotel's own supplier record is edited from the hotel page, not as a company
  const company =
    p.services.length > 0 ||
    p.party.types.includes("agency") ||
    p.hotels.every((h) => h.role !== "owner");
  const confirm = confirmText(p.party.confirm_via, p.party.confirm_hours);
  const phone =
    p.contacts.find((c) => c.phone)?.phone ?? p.hotels.find((h) => h.phone)?.phone ?? "";
  const money = p.stats.money;
  const parts = owedToUsParts(p);
  const asList2 = (m: Record<string, number>) =>
    Object.entries(m).map(([c, v]) => ({ currency: c, v }));
  const pk = (k: "profit_expected" | "penalties" | "penalties_unapproved") =>
    money
      .filter((m) => Number(m[k] ?? 0) > 0)
      .map((m) => ({ currency: m.currency, v: Number(m[k] ?? 0) }));
  const pools = poolTotals(p);
  const today = todayIso();
  const next = nextStart(p.bookings, today);
  const late: Record<string, number> = {};
  let lateN = 0;
  for (const x of p.payables ?? [])
    if (Number(x.remaining) > 0 && x.due_date && x.due_date < today) {
      late[x.currency] = (late[x.currency] ?? 0) + Number(x.remaining);
      lateN += 1;
    }
  const paidHim = (p.balances?.supplier ?? []).map((b) => ({ currency: b.currency, v: b.paid }));
  const discounts = discountTotals(disc.data, "supplier");
  const additions = additionTotals(disc.data, "supplier");
  // Aggregate only the server-authorized (booking-group, supplier, currency) results. One number
  // (owner 2026-11-24): what the customer pays the hotel directly is not ours from day one; «لينا
  // عنده» only from money actually recorded.
  const grouped = groupSettlements.data ?? [];
  const groupedOwed: Record<string, number> = {};
  const incompleteCurrencies = new Set<string>();
  for (const x of grouped) {
    const payable = x.supplier_payable ?? x.supplier_remaining_expected;
    if (x.status !== "ok" || payable === null || payable === undefined) {
      incompleteCurrencies.add(x.currency);
      continue;
    }
    groupedOwed[x.currency] =
      (groupedOwed[x.currency] ?? 0) +
      Number(payable) -
      Number(x.our_credit ?? x.our_credit_confirmed ?? 0);
  }
  for (const cur of incompleteCurrencies) delete groupedOwed[cur];
  // + what we still owe him of the opening balance / additions (owner 2026-11-29)
  const opening = p.opening ?? [];
  for (const o of opening)
    if (!incompleteCurrencies.has(o.currency))
      groupedOwed[o.currency] = (groupedOwed[o.currency] ?? 0) + Number(o.owed);
  // every payment to him comes off at once; a booking counts only after check-in (owner 2026-12-07)
  const after = owedAfterCheckIn(groupedOwed, p.bookings);
  const listOf = (m: Record<string, number>) =>
    moneyList(Object.entries(m).map(([currency, v]) => ({ currency, v })));
  const futureHint = Object.keys(after.future).length
    ? `حجوزات جاية لسه ما اتسكنتش (${after.refs.join("، ")}): ${listOf(after.future)} — مش محسوبة لحد التسكين` +
      (Object.keys(after.ahead).length ? ` · دفعنا مقدم عليها ${listOf(after.ahead)}` : "")
    : "";
  const owedText =
    !p.bookings.length && !opening.length
      ? "—"
      : p.bookings.length && groupSettlements.isPending
        ? "جار حساب المستحق…"
        : groupSettlements.isError
          ? "تعذر حساب المستحق"
          : moneyList(
              Object.entries(after.now).map(([currency, v]) => ({
                currency,
                v: Math.max(0, v),
              })),
            );

  // ---- the dashboard (owner 2026-12-07, «Supplier Details Dashboard UX Redesign»): identity, four money cards,
  // the bookings in one line, quick actions, the last bookings; everything else folded below and every action
  // opens in the middle of the page. Every number below is one the page already had — nothing recomputed.
  const listOrDash = (m: Record<string, number>) => (Object.keys(m).length ? listOf(m) : "—");
  const pendingMoney = Boolean(p.bookings.length && groupSettlements.isPending);
  const netWeOwe = Object.values(after.now).some((v) => v > 0.005);
  const theyOweParts = [
    Object.keys(parts.balance).length ? `رصيدنا المتاح عنده ${listOf(parts.balance)}` : "",
    Object.keys(parts.overpaid).length ? `دفعنا زيادة على حجوزات ${listOf(parts.overpaid)}` : "",
    Object.keys(parts.asCustomer).length ? `عليه لينا كعميل ${listOf(parts.asCustomer)}` : "",
  ].filter(Boolean);
  const profitList = netProfit(
    money.map((m) => ({ currency: m.currency, profit: m.profit_realized ?? m.profit })),
    disc.data,
    "supplier",
  );
  // «إجمالي الرصيد»: what went in only, signed — minus = we owe him, plus = he owes us (owner 2026-12-07)
  const balanceText =
    !p.bookings.length && !opening.length
      ? "—"
      : pendingMoney
        ? "جار الحساب…"
        : groupSettlements.isError
          ? "تعذر الحساب"
          : moneyList(
              Array.from(new Set([...Object.keys(after.now), ...Object.keys(after.ahead)])).map(
                (currency) => ({
                  currency,
                  v:
                    Math.round(((after.ahead[currency] ?? 0) - (after.now[currency] ?? 0)) * 100) /
                    100,
                }),
              ),
            );
  const futureSmall = Object.keys(after.future).length
    ? `(على حجوزات مستقبلية ${listOf(after.future)} — بتدخل لما يبدأ تنفيذها)`
    : undefined;
  // the bookings line: what went in; the coming ones (not checked in yet) apart
  const comingRows = p.bookings.filter((b) => b.checked_in === false && !b.cancelled);
  const comingCount = new Set(comingRows.map((b) => b.group_id ?? b.reservation_id)).size;
  const sumBy = (k: "cost" | "sell") => {
    const m: Record<string, number> = {};
    for (const b of comingRows) m[b.currency] = (m[b.currency] ?? 0) + Number(b[k] ?? 0);
    return m;
  };
  const cCost = sumBy("cost");
  const cSell = sumBy("sell");
  const asRows = (m: Record<string, number>) =>
    Object.entries(m)
      .filter(([, v]) => Math.abs(v) > 0.005)
      .map(([currency, v]) => ({ currency, v: Math.round(v * 100) / 100 }));
  const comingCost = asRows(cCost);
  const comingSell = asRows(cSell);
  const comingProfit = asRows(
    Object.fromEntries(Object.keys(cSell).map((c) => [c, (cSell[c] ?? 0) - (cCost[c] ?? 0)])),
  );
  const doneMoney = money.map((m) => ({
    currency: m.currency,
    cost: Number(m.cost ?? 0) - (cCost[m.currency] ?? 0),
    sell: Number(m.sell ?? 0) - (cSell[m.currency] ?? 0),
  }));
  const doneCount = Math.max(0, (p.stats.commercial?.total ?? p.stats.total) - comingCount);
  const latest = commercialBookings(p.bookings)
    .slice()
    .sort((a, b) => (b.start ?? "").localeCompare(a.start ?? ""))
    .slice(0, 5);
  const email = p.contacts.find((c) => c.email)?.email ?? "";
  const person = (p.contacts.find((c) => c.is_primary) ?? p.contacts[0])?.name ?? "";
  const city = p.hotels.find((h) => h.city)?.city ?? p.party.address ?? "";
  const nextPay = p.can.money ? nextPayable(p.payables) : null;
  const openSection = (k: string) => {
    setSections((s) => new Set(s).add(k));
    setTimeout(
      () => document.getElementById(`sec-${k}`)?.scrollIntoView({ behavior: "smooth" }),
      60,
    );
  };
  // «نزّل كل الحجوزات Excel» (owner 2026-12-07): the money from this page, the stay from the supplier statement
  async function bookingsExcel() {
    setExcelBusy(true);
    try {
      const currencies = Array.from(new Set(p.bookings.map((b) => b.currency)));
      const details = [];
      for (const currency of currencies) {
        try {
          details.push(
            await qc.fetchQuery(
              statementDetailQuery({
                party: p.party.id,
                side: "supplier",
                currency,
                from: "",
                to: "",
              }),
            ),
          );
        } catch {
          // no right to the statement: the file still has the bookings and the money
        }
      }
      const { downloadSupplierBookings } = await import("./bookings-excel");
      await downloadSupplierBookings(p, details, p.can.money);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "تعذر تجهيز ملف الإكسل");
    } finally {
      setExcelBusy(false);
    }
  }
  // «كشف الحساب PDF» + «Excel» beside «كل الإجراءات» (owner 2026-12-07): the whole statement in the supplier's
  // main currency, the same paper and workbook as the statement section
  const canStatement = p.can.balances && (p.can.money || p.party.is_customer);
  const stmtCurrency =
    p.party.default_currency || money[0]?.currency || p.bookings[0]?.currency || "EGP";
  async function statementExcel() {
    setStmtXlsBusy(true);
    try {
      const s = {
        party: p.party.id,
        side: "supplier" as const,
        currency: stmtCurrency,
        from: "",
        to: "",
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
  const copy = (v: string) =>
    void navigator.clipboard
      ?.writeText(v)
      .then(() => toast.success("اتنسخ"))
      .catch(() => toast.error("تعذر النسخ"));

  return (
    <div className="space-y-3">
      <Link
        to="/suppliers"
        className="inline-flex items-center gap-1 text-sm text-primary print:hidden"
      >
        <ArrowRight className="size-4 ltr:rotate-180" /> كل الموردين
      </Link>

      <PartyNetBar party={p.party.id} view="supplier" both={p.party.is_customer} />
      <OpeningsStrip party={p.party.id} side="supplier" />

      {/* A. who he is */}
      <header className="vx-card flex flex-wrap items-center gap-x-5 gap-y-3 rounded-2xl border bg-card p-3.5 shadow-sm print:hidden">
        <SupplierAvatar
          name={p.party.name}
          cover={p.hotels.find((h) => h.cover_path)?.cover_path}
          className="size-16 text-xl"
        />
        <div className="min-w-[12rem] flex-1">
          <h1 className="font-display text-xl font-semibold">{p.party.name}</h1>
          <p className="text-xs text-muted-foreground">
            <span dir="ltr">{p.party.code}</span>
            {p.party.category ? ` · ${p.party.category}` : ""}
            {city ? ` · ${city}` : ""}
          </p>
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            <span
              className={cn(
                "rounded-full px-2 py-0.5 text-[11px] font-medium",
                contracted ? "bg-good/15 text-good" : "bg-muted",
              )}
            >
              {contracted ? "متعاقد معاه" : "خارجي"}
            </span>
            <span
              className={cn(
                "rounded-full px-2 py-0.5 text-[11px]",
                p.party.status === "active" ? "bg-primary/10 text-primary" : "bg-bad/10 text-bad",
              )}
            >
              {p.party.status === "active" ? "نشط" : "موقوف"}
            </span>
            {confirm && (
              <span className="rounded-full bg-muted px-2 py-0.5 text-[11px]">{confirm}</span>
            )}
            {tags.map((t) => (
              <span key={t} className={cn("rounded-full px-2 py-0.5 text-[11px]", TAG_TONE[t])}>
                {TAG_LABEL[t]}
              </span>
            ))}
            {p.party.is_demo && (
              <span className="rounded-full border px-2 py-0.5 text-[11px]">تجريبي</span>
            )}
          </div>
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
          {company && p.can.edit && (
            <Button size="sm" variant="outline" onClick={() => setEditing(true)}>
              <Pencil className="size-4" /> تعديل المورد
            </Button>
          )}
          {canStatement && (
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
          <Button size="sm" variant="outline" onClick={() => setPanel("all")}>
            <LayoutGrid className="size-4" /> كل الإجراءات
          </Button>
        </div>
      </header>

      {/* B. where we stand with him — what went in only; the coming bookings in small text under it
          (owner 2026-12-07: «لو علينا يظهر بـ − … الحجوزات اللي لسه ما بدأتش تظهر تحت كحجوزات مستقبلية») */}
      {p.can.money && (
        <div className="grid grid-cols-2 gap-2.5 xl:grid-cols-4">
          <MoneyCard
            label="إجمالي الرصيد"
            icon={<Scale />}
            value={<span dir="ltr">{balanceText}</span>}
            hint={
              netWeOwe
                ? "بالسالب = علينا للمورد · الحجوزات اللي اتسكنت بعد كل اللي اتدفعله"
                : "بالموجب = لينا عنده · الحجوزات اللي اتسكنت بعد كل اللي اتدفعله"
            }
            future={futureSmall}
            tone={netWeOwe ? "bad" : undefined}
          />
          <MoneyCard
            label="المورد عليه لينا"
            icon={<ArrowDownToLine />}
            value={listOrDash(after.ahead)}
            hint={
              [
                Object.keys(after.ahead).length ? "دفعنا مقدم على حجوزات لسه ما اتسكنتش" : "",
                ...theyOweParts,
              ]
                .filter(Boolean)
                .join(" · ") || "مفيش فلوس لينا عنده دلوقتي"
            }
            tone="good"
          />
          <MoneyCard
            label="إحنا علينا للمورد"
            icon={<ArrowUpFromLine />}
            value={owedText}
            hint={
              incompleteCurrencies.size
                ? "بعض التكاليف ناقصة — لا يمكن اعتماد إجمالي هذه العملات"
                : lateN
                  ? `منها ${listOf(late)} فات ميعادها (${lateN} حجز)`
                  : "اللي اتسكن بعد خصم كل اللي اتدفعله"
            }
            future={futureSmall}
            tone="bad"
          />
          <MoneyCard
            label="التأمين"
            icon={<ShieldCheck />}
            value={listOrDash(pools.insurance)}
            hint="ضمان عنده — مابيتخصمش غير لما تختار"
            tone="info"
          />
        </div>
      )}

      {/* C. the bookings in one line — what went in; the coming ones in small text under each */}
      <div className="vx-card grid grid-cols-2 gap-3 rounded-2xl border bg-card p-3.5 md:grid-cols-4">
        <Metric
          label="عدد الحجوزات"
          icon={<CalendarDays />}
          value={doneCount}
          future={comingCount ? `+ ${comingCount} حجوزات مستقبلية` : undefined}
        />
        {p.can.money && (
          <Metric
            label="إجمالي التكلفة"
            icon={<HandCoins />}
            value={moneyList(doneMoney.map((m) => ({ currency: m.currency, v: m.cost })))}
            future={comingCost.length ? `حجوزات مستقبلية: ${moneyList(comingCost)}` : undefined}
          />
        )}
        <Metric
          label="إجمالي البيع"
          icon={<Coins />}
          value={moneyList(doneMoney.map((m) => ({ currency: m.currency, v: m.sell })))}
          future={comingSell.length ? `حجوزات مستقبلية: ${moneyList(comingSell)}` : undefined}
        />
        {p.can.money && (
          <Metric
            label="ربح الحجوزات (المحقق)"
            icon={<TrendingUp />}
            value={moneyList(profitList)}
            tone="good"
            future={
              comingProfit.length
                ? `متوقع من حجوزات مستقبلية: ${moneyList(comingProfit)}`
                : undefined
            }
          />
        )}
      </div>

      {/* D. quick actions — each opens in the middle of the page */}
      <div className="vx-card flex flex-wrap items-center gap-2 rounded-2xl border bg-card p-3 print:hidden">
        <button
          type="button"
          onClick={() => setPanel("all")}
          className="me-1 inline-flex items-center gap-1.5 font-semibold hover:text-primary"
          title="كل الإجراءات"
        >
          <Zap className="size-4 text-primary" /> الإجراءات السريعة
        </button>
        {p.can.money && (
          <Button variant="outline" onClick={() => setPay({ wht: false })}>
            <ArrowUpFromLine className="size-4" /> تسجيل دفع للمورد
          </Button>
        )}
        {p.can.money && (
          <Button variant="outline" onClick={() => setPanel("collect")}>
            <ArrowDownToLine className="size-4" /> تسجيل تحصيل من المورد
          </Button>
        )}
        <Button variant="outline" onClick={() => setPanel("wht")}>
          <Percent className="size-4" /> خصم 3%
        </Button>
        {p.can.money && (
          <PartyAdjustButton party={p.party.id} side="supplier" label="خصم وإضافة" solid />
        )}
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
              عرض كل الحجوزات ({p.stats.commercial?.total ?? p.stats.total})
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
                  <th className="px-2 py-1.5 text-start font-medium">العميل</th>
                  <th className="px-2 py-1.5 text-start font-medium">التاريخ</th>
                  {p.can.money && <th className="px-2 py-1.5 text-end font-medium">التكلفة</th>}
                  <th className="px-2 py-1.5 text-end font-medium">البيع</th>
                  {p.can.money && <th className="px-2 py-1.5 text-end font-medium">الربح</th>}
                  <th className="px-2 py-1.5 text-start font-medium">طريقة الدفع</th>
                </tr>
              </thead>
              <tbody>
                {latest.map((g) => (
                  <tr key={g.key} className="border-b last:border-0 hover:bg-muted/40">
                    <td className="px-2 py-1.5">
                      <Link
                        to="/booking-stages"
                        search={{ open: g.first.reservation_id } as never}
                        className="font-medium text-primary hover:underline"
                        dir="ltr"
                      >
                        {g.first.ref}
                      </Link>
                      {g.periods.length > 1 && (
                        <span className="block text-[11px] text-muted-foreground">
                          {g.periods.length} فترات
                        </span>
                      )}
                    </td>
                    <td className="px-2 py-1.5">{g.first.title ?? "—"}</td>
                    <td className="px-2 py-1.5">{g.first.customer ?? "—"}</td>
                    <td className="whitespace-nowrap px-2 py-1.5 tabular-nums">
                      {g.start ? dateAr(g.start) : "—"}
                    </td>
                    {p.can.money && (
                      <td className="whitespace-nowrap px-2 py-1.5 text-end tabular-nums">
                        {g.cost === null ? "—" : formatMoney(g.cost, g.currency)}
                      </td>
                    )}
                    <td className="whitespace-nowrap px-2 py-1.5 text-end tabular-nums">
                      {formatMoney(g.sell, g.currency)}
                    </td>
                    {p.can.money && (
                      <td className="whitespace-nowrap px-2 py-1.5 text-end tabular-nums text-good">
                        {g.cost === null || g.cancelled
                          ? "—"
                          : formatMoney(g.sell - g.cost, g.currency)}
                      </td>
                    )}
                    <td className="px-2 py-1.5">
                      <PayPlace g={g} />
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
        {p.can.balances && (p.can.money || p.party.is_customer) && (
          <Fold
            id="statement"
            title="كشف الحساب والحركات المالية"
            icon={<FileText />}
            open={sections.has("statement")}
            onToggle={toggleSection}
            wide
          >
            <SupplierMoves
              party={p.party.id}
              name={p.party.name}
              code={p.party.code}
              currencies={Array.from(
                new Set([
                  stmtCurrency,
                  ...money.map((m) => m.currency),
                  ...p.bookings.map((b) => b.currency),
                ]),
              )}
            />
          </Fold>
        )}
        {(p.can.money || p.can.balances) && (
          <Fold
            id="money"
            title="رصيد وتأمين المورد"
            icon={<ShieldCheck />}
            open={sections.has("money")}
            onToggle={toggleSection}
            wide
          >
            <div className="space-y-4">
              <div className="space-y-2.5">
                <TileRow title="الفلوس">
                  <WhtRemitTile party={p.party.id} />
                  {p.can.money && (
                    <BalanceHero
                      value={owedText}
                      hint={
                        incompleteCurrencies.size
                          ? "بعض التكاليف ناقصة — لا يمكن اعتماد إجمالي هذه العملات"
                          : futureHint ||
                            "الحجوزات اللي اتسكنت + الرصيد الافتتاحي، بعد خصم كل اللي اتدفعله (من غير التأمين)"
                      }
                    />
                  )}
                  <Tile
                    label="اتباع بـ"
                    icon={<Coins />}
                    value={moneyList(money.map((m) => ({ currency: m.currency, v: m.sell })))}
                    hint="بيعنا لعملائنا على خدماته"
                  />
                  {p.can.money && (
                    <>
                      <Tile
                        label="التكلفة"
                        icon={<HandCoins />}
                        value={moneyList(money.map((m) => ({ currency: m.currency, v: m.cost })))}
                        hint="اللي علينا ليه على الحجوزات"
                      />
                      <Tile
                        label="مجمل ربح الحجوزات المحقق"
                        icon={<TrendingUp />}
                        value={moneyList(
                          netProfit(
                            money.map((m) => ({
                              currency: m.currency,
                              profit: m.profit_realized ?? m.profit,
                            })),
                            disc.data,
                            "supplier",
                          ),
                        )}
                        hint="الخدمات اللي بدأت: البيع − التكلفة + خصومات المدير العام منه − الإضافات له"
                        tone="good"
                      />
                      {pk("profit_expected").length > 0 && (
                        <Tile
                          label="مجمل ربح الحجوزات المتوقع"
                          icon={<TrendingUp />}
                          value={moneyList(pk("profit_expected"))}
                          hint="خدمات لسه ما بدأتش — مش إيراد اتسجل"
                        />
                      )}
                      {(pk("penalties").length > 0 || pk("penalties_unapproved").length > 0) && (
                        <Tile
                          label="غرامات إلغاء علينا (معتمدة)"
                          icon={<HandCoins />}
                          value={moneyList(pk("penalties"))}
                          hint={
                            pk("penalties_unapproved").length
                              ? `+ ${moneyList(pk("penalties_unapproved"))} مسجلة ومستنية اعتماد (مش مستحقة لسه)`
                              : "داخلة في «مستحق دفع علينا»"
                          }
                        />
                      )}
                      <Tile
                        label="مستحق دفع علينا"
                        icon={<ArrowUpFromLine />}
                        value={owedText}
                        hint={[
                          futureHint,
                          lateN
                            ? `منها ${moneyList(Object.entries(late).map(([c, v]) => ({ currency: c, v })))} فات ميعادها (${lateN} حجز)`
                            : futureHint
                              ? ""
                              : "اللي اتسكن بعد خصم كل اللي اتدفعله",
                        ]
                          .filter(Boolean)
                          .join(" — ")}
                        tone={Object.values(after.now).some((v) => v > 0) ? "bad" : undefined}
                      />
                    </>
                  )}
                  {paidHim.some((x) => Number(x.v) > 0) && (
                    <Tile
                      label="اتدفعله"
                      icon={<ArrowDownToLine />}
                      value={moneyList(paidHim)}
                      tone="good"
                    />
                  )}
                  {p.can.money && (
                    <>
                      {Object.keys(parts.overpaid).length > 0 && (
                        <Tile
                          label="دفعنا زيادة على حجوزات"
                          icon={<ArrowDownToLine />}
                          value={moneyList(asList2(parts.overpaid))}
                          hint="فوق تكلفة الحجز — مستحق يرجع أو يتخصم"
                          tone="good"
                        />
                      )}
                      {Object.keys(parts.asCustomer).length > 0 && (
                        <Tile
                          label="عليه لينا كعميل"
                          icon={<ArrowDownToLine />}
                          value={moneyList(asList2(parts.asCustomer))}
                          hint="على حجوزاته معانا، بعد خصم رصيده عندنا"
                          tone="good"
                        />
                      )}
                      {(p.collect_direct ?? []).some(
                        (c) => c.planned_extra + c.recorded_extra > 0,
                      ) && (
                        <Tile
                          label="فرق التحصيل المباشر — لينا عنده"
                          icon={<Wallet />}
                          value={moneyList(
                            (p.collect_direct ?? []).map((c) => ({
                              currency: c.currency,
                              v: c.planned_extra + c.recorded_extra,
                            })),
                          )}
                          hint="العميل بيدفعله أكتر من تكلفته — الفرق بيتخصم من اللي علينا له مع التسكين"
                          tone="good"
                        />
                      )}
                      <Tile
                        label="رصيدنا المتاح عنده"
                        icon={<Wallet />}
                        value={moneyList(
                          Object.entries(pools.balance).map(([c, v]) => ({ currency: c, v })),
                        )}
                        hint="بيتخصم من حجوزاتنا عنده"
                        tone={Object.keys(pools.balance).length ? "good" : undefined}
                      />
                      <Tile
                        label="تأميننا عنده"
                        icon={<ShieldCheck />}
                        value={moneyList(
                          Object.entries(pools.insurance).map(([c, v]) => ({ currency: c, v })),
                        )}
                        hint="ضمان — مابيتخصمش غير لما تختار"
                        tone={Object.keys(pools.insurance).length ? "good" : undefined}
                      />
                    </>
                  )}
                  {Object.keys(discounts).length > 0 && (
                    <Tile
                      label="خصومات منه"
                      icon={<HandCoins />}
                      value={moneyList(
                        Object.entries(discounts).map(([c, v]) => ({ currency: c, v })),
                      )}
                      hint="خصم المدير العام على حسابنا عنده"
                      tone="good"
                    />
                  )}
                  {Object.keys(additions).length > 0 && (
                    <Tile
                      label="إضافات له"
                      icon={<HandCoins />}
                      value={moneyList(
                        Object.entries(additions).map(([c, v]) => ({ currency: c, v })),
                      )}
                      hint="إضافة المدير العام على اللي علينا له"
                    />
                  )}
                </TileRow>
              </div>
              <MoneyTab p={p} onStatement={() => openSection("statement")} />
            </div>
          </Fold>
        )}
        <Fold
          id="wht"
          title="الخصومات والإشعارات"
          icon={<ReceiptText />}
          open={sections.has("wht")}
          onToggle={toggleSection}
          wide
        >
          <SupplierWhtBlock party={p.party.id} />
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
        <Fold
          id="overview"
          title="نظرة عامة والعقود"
          icon={<LayoutGrid />}
          open={sections.has("overview")}
          onToggle={toggleSection}
          wide
        >
          <div className="space-y-4">
            <TileRow title="الحجوزات">
              <Tile
                label="حجوزات"
                icon={<Briefcase />}
                value={p.stats.commercial?.total ?? p.stats.total}
                hint={
                  p.stats.commercial && p.stats.commercial.periods > p.stats.commercial.total
                    ? `${p.stats.commercial.periods} فترة · ${p.stats.commercial.cancelled} ملغية`
                    : `${p.stats.commercial?.cancelled ?? p.stats.cancelled} ملغية`
                }
              />
              <Tile
                label="شغالة دلوقتي"
                icon={<LayoutGrid />}
                value={p.stats.live}
                hint={`${p.stats.in_house} في الإقامة`}
              />
              <Tile
                label="جاية"
                icon={<CalendarClock />}
                value={p.stats.upcoming}
                hint={next ? `أقرب وصول ${dateAr(next)}` : "مفيش وصول جاي"}
              />
              <Tile
                label="غرف"
                icon={<BedDouble />}
                value={vol.data ? vol.data.rooms : "…"}
                hint={vol.data ? `${vol.data.room_nights} ليلة غرفة` : undefined}
              />
              {vol.data && vol.data.persons > 0 && (
                <Tile
                  label="أفراد في الخدمات"
                  icon={<UserRound />}
                  value={vol.data.persons}
                  hint="طيران · نقل · تأشيرات · برامج"
                />
              )}
              <Tile
                label="بنتعامل معاه من"
                icon={<CalendarDays />}
                value={p.stats.first ? dateAr(p.stats.first) : "—"}
                hint={p.stats.last ? `آخر حجز ${dateAr(p.stats.last)}` : undefined}
              />
            </TileRow>
            <Overview p={p} />
            {p.can.money && <PriceCompareBlock party={p.party.id} />}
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
              {panel === "collect" && "تسجيل تحصيل من المورد"}
              {panel === "wht" && "خصم 3% والإشعارات"}
              {panel === "bookings" && "كل الحجوزات"}
            </DialogTitle>
            <DialogDescription>
              {p.party.name} · <span dir="ltr">{p.party.code}</span>
            </DialogDescription>
            {panel === "all" && (
              <div className="space-y-4">
                <div className="flex flex-wrap gap-2">
                  {company && p.can.edit && (
                    <Button variant="outline" onClick={() => setEditing(true)}>
                      <Plane className="size-4" /> عدّل البيانات والخدمات
                    </Button>
                  )}
                  {(typePerms.classify || typePerms.customerAdd) && (
                    <Button variant="outline" onClick={() => setTyping(true)}>
                      <Repeat className="size-4" /> غيّر النوع
                    </Button>
                  )}
                  <ArchivePartyButton id={p.party.id} name={p.party.name} side="supplier" />
                  <PartyEmailButton party={p.party.id} side="supplier" />
                  {p.can.money && <PartyAdjustButton party={p.party.id} side="supplier" />}
                  {p.can.money && <OpeningButton party={p.party.id} side="supplier" />}
                </div>
                <SupplierActions
                  p={p}
                  phone={phone}
                  onStatement={() => {
                    setPanel(null);
                    openSection("statement");
                  }}
                />
              </div>
            )}
            {panel === "collect" && (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center gap-2 rounded-xl border p-3 text-sm">
                  <span className="text-muted-foreground">المورد عليه لينا:</span>
                  <b className="tabular-nums text-good">{listOrDash(after.ahead)}</b>
                  {theyOweParts.length > 0 && (
                    <span className="text-xs text-muted-foreground">
                      · {theyOweParts.join(" · ")}
                    </span>
                  )}
                  <span className="ms-auto">
                    <CollectionRequestButton
                      scope={{ kind: "supplier", party: p.party.id }}
                      size="default"
                    />
                  </span>
                </div>
                <PoolsBlock p={p} />
              </div>
            )}
            {panel === "wht" && <SupplierWhtBlock party={p.party.id} phone={phone} />}
            {panel === "bookings" && <Bookings p={p} />}
          </DialogContent>
        </Dialog>
      )}
      {pay &&
        (nextPay ? (
          <NewRequestDialog
            payFor={nextPay.ref}
            payAmount={Number(nextPay.request_room ?? nextPay.remaining)}
            whtPrefer={pay.wht ? true : undefined}
            onClose={() => setPay(null)}
            onSent={() => void qc.invalidateQueries({ queryKey: supplierKeys.one(p.party.id) })}
          />
        ) : (
          <PoolRequestDialog p={p} pool="balance" onClose={() => setPay(null)} />
        ))}

      {stmtPdf && (
        <StatementDialog
          party={p.party.id}
          side="supplier"
          currency={stmtCurrency}
          name={p.party.name}
          onClose={() => setStmtPdf(false)}
        />
      )}
      {editing && <EditCompany p={p} onClose={() => setEditing(false)} />}
      {typing && (
        <PartyTypeDialog id={p.party.id} from="supplier" onClose={() => setTyping(false)} />
      )}
    </div>
  );
}

/** «طريقة الدفع» in the last bookings: paid to us, at the supplier (collected / still planned), or not yet. */
function PayPlace({ g }: { g: ReturnType<typeof commercialBookings>[number] }) {
  const seen = new Set<string>();
  let us = 0;
  let collected = 0;
  let planned = 0;
  for (const b of g.periods) {
    if (seen.has(b.reservation_id)) continue;
    seen.add(b.reservation_id);
    us += Number(b.paid_us ?? 0);
    collected += Number(b.collected_at_supplier ?? 0);
    planned += Number(b.at_supplier ?? 0);
  }
  if (g.cancelled)
    return <span className="rounded-full bg-bad/10 px-2 py-0.5 text-xs text-bad">ملغى</span>;
  const chips: React.ReactNode[] = [];
  if (us > 0.005)
    chips.push(
      <span key="us" className="rounded-full bg-primary/10 px-2 py-0.5 text-xs text-primary">
        عندنا <span className="tabular-nums">{formatMoney(us, g.currency)}</span>
      </span>,
    );
  if (collected > 0.005)
    chips.push(
      <span key="col" className="rounded-full bg-good/10 px-2 py-0.5 text-xs text-good">
        عند المورد · اتحصّل{" "}
        <span className="tabular-nums">{formatMoney(collected, g.currency)}</span>
      </span>,
    );
  if (planned > 0.005)
    chips.push(
      <span key="plan" className="rounded-full bg-warn/15 px-2 py-0.5 text-xs">
        عند المورد · متفق <span className="tabular-nums">{formatMoney(planned, g.currency)}</span>
      </span>,
    );
  if (!chips.length)
    return <span className="rounded-full bg-muted px-2 py-0.5 text-xs">لسه ما اتدفعش</span>;
  return <span className="flex flex-wrap gap-1">{chips}</span>;
}

/** One of the four money cards (the values come from the page as they were — nothing recomputed). */
function MoneyCard({
  label,
  value,
  hint,
  icon,
  tone,
  future,
}: {
  label: string;
  value: React.ReactNode;
  hint?: string;
  icon: React.ReactNode;
  tone?: "info" | "good" | "bad" | undefined;
  /** the coming bookings, in small text under the card */
  future?: string | undefined;
}) {
  return (
    <div
      className={cn(
        "vx-card flex flex-col rounded-2xl border bg-card px-4 py-3",
        tone === "info" && "border-sky-500/35 bg-sky-500/10",
        tone === "good" && "border-good/30 bg-good/10",
        tone === "bad" && "border-bad/35 bg-bad/10",
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm font-semibold">{label}</p>
        <span
          aria-hidden="true"
          className={cn(
            "shrink-0 [&_svg]:size-5",
            tone === "info" && "text-sky-500",
            tone === "good" && "text-good",
            tone === "bad" && "text-bad",
            !tone && "text-primary",
          )}
        >
          {icon}
        </span>
      </div>
      <p className="mt-1 font-display text-2xl font-semibold tabular-nums">{value}</p>
      {hint && <p className="mt-0.5 text-[11px] text-muted-foreground">{hint}</p>}
      {future && <p className="mt-0.5 text-[11px] text-muted-foreground/80">{future}</p>}
    </div>
  );
}

function Metric({
  label,
  value,
  icon,
  tone,
  future,
}: {
  label: string;
  value: React.ReactNode;
  icon: React.ReactNode;
  tone?: "good";
  future?: string | undefined;
}) {
  return (
    <div className="flex items-center gap-3 md:border-e md:last:border-e-0">
      <span aria-hidden="true" className="text-primary [&_svg]:size-6">
        {icon}
      </span>
      <div>
        <p className="text-xs text-muted-foreground">{label}</p>
        <p
          className={cn(
            "font-display text-lg font-semibold tabular-nums",
            tone === "good" && "text-good",
          )}
        >
          {value}
        </p>
        {future && <p className="text-[11px] text-muted-foreground/80">{future}</p>}
      </div>
    </div>
  );
}

/** A folded section: its content mounts only once opened (no extra loading for what is not looked at). */
function Fold({
  id,
  title,
  icon,
  open,
  onToggle,
  wide,
  children,
}: {
  id: string;
  title: string;
  icon: React.ReactNode;
  open: boolean;
  onToggle: (id: string) => void;
  wide?: boolean;
  children: React.ReactNode;
}) {
  return (
    <section
      id={`sec-${id}`}
      className={cn("vx-card rounded-2xl border bg-card", open && wide && "lg:col-span-2")}
    >
      <button
        type="button"
        aria-expanded={open}
        onClick={() => onToggle(id)}
        className="flex w-full items-center gap-2 px-4 py-3 text-start font-semibold"
      >
        <span aria-hidden="true" className="text-primary [&_svg]:size-4">
          {icon}
        </span>
        {title}
        <ChevronDown
          className={cn(
            "ms-auto size-4 text-muted-foreground transition-transform",
            open && "rotate-180",
          )}
        />
      </button>
      {open && <div className="border-t p-3.5">{children}</div>}
    </section>
  );
}

/** the edit form, filled once the contacts (with their roles) are loaded */
function EditCompany({ p, onClose }: { p: Profile; onClose: () => void }) {
  const contacts = useQuery(contactsQuery(p.party.id));
  if (!contacts.data && !contacts.error) return null;
  return (
    <CompanyDialog
      party={p.party.id}
      initial={companyFromProfile(p, contacts.data as unknown as RoleContact[] | undefined)}
      title={`تعديل ${p.party.name}`}
      onClose={onClose}
    />
  );
}

/** «التحصيل المباشر من عملائنا»: bookings where the customer pays him directly, and what is ours above his cost. */
function CollectDirectBlock({ p }: { p: Profile }) {
  const rows = p.bookings.filter(
    (b) => Number(b.at_supplier ?? 0) > 0.005 || Number(b.collected_extra ?? 0) > 0.005,
  );
  if (!p.can.money || !rows.length) return null;
  return (
    <Block title={`العميل بيدفعله مباشرة (${rows.length})`} icon={<Wallet className="size-4" />}>
      <p className="mb-2 text-xs text-muted-foreground">
        العميل بيدفع للمورد مباشرة. اللي يساوي تكلفته بيتسجل كإنه اتدفعله، واللي فوق تكلفته مكسبنا
        وبيفضل لينا عنده: بيتخصم من اللي علينا له على حجوزات تانية (مقاصة)، والباقي يفضل رصيدنا
        عنده. بيتسجل مع «تم التسكين / التنفيذ».
      </p>
      <ul className="divide-y rounded-xl border text-sm">
        {rows.map((b) => {
          const planned = Number(b.at_supplier ?? 0);
          const extra =
            planned > 0 ? Number(b.at_supplier_extra ?? 0) : Number(b.collected_extra ?? 0);
          return (
            <li key={b.reservation_id} className="flex flex-wrap items-center gap-2 px-3 py-2">
              <Link
                to="/booking-stages"
                search={{ open: b.reservation_id } as never}
                className="font-medium text-primary"
                dir="ltr"
              >
                {b.ref}
              </Link>
              <span className="min-w-0 flex-1 truncate">
                {b.customer ? (
                  <CustomerLink reservation={b.reservation_id} name={b.customer} />
                ) : (
                  b.title
                )}
              </span>
              <span
                className={`rounded-full px-2 py-0.5 text-xs ${planned > 0 ? "bg-amber-500/15 text-amber-800 dark:text-amber-200" : "bg-good/10 text-good"}`}
              >
                {planned > 0 ? "لسه — مع التسكين" : "اتسجل"}
              </span>
              {planned > 0 && (
                <span className="text-xs text-muted-foreground">
                  هيحصّل {formatMoney(planned, b.currency)} · تكلفته{" "}
                  {formatMoney(Number(b.cost ?? 0), b.currency)}
                </span>
              )}
              <span className="font-semibold tabular-nums text-good">
                {extra > 0.005 ? `لينا عنده ${formatMoney(extra, b.currency)}` : "على قد تكلفته"}
              </span>
            </li>
          );
        })}
      </ul>
    </Block>
  );
}
