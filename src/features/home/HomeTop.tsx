// The top of «الرئيسية»: a cinematic banner with today's chips, the booking river (every stage as a
// station on one flowing line), today's arrivals with their hotel photos, top destinations and quick
// actions. Reads the same cached booking_board as the menu badges.
import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowLeft,
  BedDouble,
  ClipboardList,
  HandCoins,
  PlaneTakeoff,
  UserPlus,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { boardQuery, coverUrl } from "@/features/hotel-bookings/api";
import { groupBoard, type SheetRow } from "@/features/hotel-bookings/sheet";
import { todayCairo } from "@/features/finance/model";
import { dateAr } from "@/features/operations/model";
import {
  PLACES,
  arrivals,
  datesAr,
  destinations,
  greeting,
  owed,
  placeOf,
  river,
  type RiverStation,
} from "./model";

const fmt = (n: number) => new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 }).format(n);
const TONE: Record<RiverStation["tone"], string> = {
  gold: "var(--gold)",
  teal: "var(--nile)",
  red: "var(--bad)",
  green: "var(--good)",
};

export function HomeTop({ name }: { name: string }) {
  const { allows } = useAuth();
  const canBoard =
    allows("hotel_bookings.manage") || allows("receipts.create") || allows("finance.view");
  const board = useQuery({ ...boardQuery("all", ""), enabled: canBoard, staleTime: 60_000 });
  const groups = groupBoard(board.data ?? []);
  const today = todayCairo();
  const now = new Date();
  const hour = Number(
    new Intl.DateTimeFormat("en-GB", {
      hour: "numeric",
      hour12: false,
      timeZone: "Africa/Cairo",
    }).format(now),
  );
  const { greg, hijri } = datesAr(now);
  const first = name.split(/\s+/)[0] ?? name;
  const st = river(groups);
  const count = (k: string) => st.find((s) => s.key === k)?.count ?? 0;
  const arr = arrivals(groups, today);
  const debt = owed(groups);
  const debtText = Object.entries(debt)
    .map(([c, v]) => `${fmt(v)} ${c === "EGP" ? "ج" : c}`)
    .join(" + ");

  return (
    <div className="space-y-5">
      <Hero
        hello={`${greeting(hour)} يا ${first}`}
        dates={[greg, hijri].filter(Boolean)}
        lead={
          canBoard && board.data
            ? arr.today
              ? `النهارده فيه ${arr.total} ${arr.total === 1 ? "حجز واصل" : "حجوزات واصلة"}، و${count("hotel")} مستنيين رد المورد.`
              : `مفيش وصول النهارده. عندك ${count("awaiting")} حجز مبدئي و${count("hotel")} مستنيين رد المورد.`
            : "يوم جديد في Valley X."
        }
        chips={
          canBoard
            ? [
                { n: arr.today ? arr.total : 0, label: "وصول النهارده", to: "checkin" },
                { n: count("awaiting"), label: "حجز مبدئي", to: "awaiting" },
                { n: count("hotel"), label: "مستني المورد", to: "hotel" },
                { n: count("collect"), label: "عليهم فلوس", to: "collect", warn: true },
              ]
            : []
        }
      />

      {canBoard && <River stations={st} debt={debtText} />}

      {canBoard && (
        <div className="grid gap-5 xl:grid-cols-12">
          <div className="space-y-5 xl:col-span-8">
            <Arrivals rows={arr.rows} today={arr.today} total={arr.total} />
            <Destinations groups={groups} />
          </div>
          <div className="xl:col-span-4">
            <Quick />
          </div>
        </div>
      )}
    </div>
  );
}

function Hero({
  hello,
  dates,
  lead,
  chips,
}: {
  hello: string;
  dates: string[];
  lead: string;
  chips: { n: number; label: string; to: string; warn?: boolean }[];
}) {
  return (
    <section
      className="relative isolate overflow-hidden rounded-[1.75rem] border bg-[oklch(0.2_0.04_210)] bg-cover bg-center shadow-[var(--shadow)]"
      style={{ backgroundImage: "url(/brand/nile.jpg)" }}
    >
      <div className="absolute inset-0 -z-10 bg-gradient-to-l from-[oklch(0.12_0.03_212/0.94)] via-[oklch(0.12_0.03_212/0.62)] to-[oklch(0.12_0.03_212/0.05)] ltr:bg-gradient-to-r" />
      <div className="absolute inset-0 -z-10 bg-gradient-to-t from-[oklch(0.12_0.03_212/0.7)] to-transparent to-50%" />
      <div className="max-w-2xl px-6 pb-6 pt-16 text-white sm:px-8 sm:pt-24">
        <p className="flex flex-wrap gap-x-2 text-sm text-white/70">
          {dates.map((d, i) => (
            <span key={d} className="flex gap-2">
              {i > 0 && <span aria-hidden>·</span>}
              {d}
            </span>
          ))}
        </p>
        <h1 className="mt-1 text-balance font-display text-[clamp(2rem,4.4vw,3rem)] font-bold leading-[1.15]">
          {hello}
        </h1>
        <p className="mt-1 text-[0.98rem] text-white/85">{lead}</p>
        {chips.length > 0 && (
          <div className="mt-4 flex flex-wrap gap-2">
            {chips.map((c) => (
              <Link
                key={c.label}
                to="/booking-stages"
                search={{ tab: c.to as never }}
                className="inline-flex items-center gap-2 rounded-full border border-white/20 bg-[oklch(0.14_0.03_212/0.55)] px-3.5 py-1.5 text-sm backdrop-blur-md transition-colors hover:border-[oklch(0.75_0.12_180)]"
              >
                <b
                  className={cn(
                    "font-display text-base tabular-nums",
                    c.warn && c.n > 0 ? "text-[oklch(0.75_0.15_30)]" : "text-[oklch(0.86_0.12_78)]",
                  )}
                >
                  {c.n}
                </b>
                {c.label}
              </Link>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}

/** Six stations on one river path; x of each station matches the grid column below it. */
function River({ stations, debt }: { stations: RiverStation[]; debt: string }) {
  const path =
    "M1180 70 C1080 20, 1000 120, 900 75 S700 25, 600 72 S400 125, 300 74 S120 30, 20 72";
  const pts = [
    [1100, 47],
    [900, 75],
    [700, 45],
    [500, 96],
    [300, 74],
    [100, 49],
  ];
  return (
    <section className="vx-card overflow-hidden p-5 pb-3">
      <header className="mb-1 flex flex-wrap items-center gap-2">
        <h2 className="font-display text-lg font-semibold">مسار الحجوزات</h2>
        <span className="hidden rounded-full bg-primary/12 px-2.5 py-0.5 text-xs text-primary sm:inline">
          كل حجز ماشي من محطة للي بعدها زي النيل
        </span>
        <Link
          to="/booking-stages"
          className="ms-auto inline-flex items-center gap-1 text-sm text-primary hover:underline"
        >
          افتح المراحل <ArrowLeft className="size-4 ltr:rotate-180" />
        </Link>
      </header>
      <svg
        viewBox="0 0 1200 150"
        preserveAspectRatio="none"
        className="block h-24 w-full overflow-visible sm:h-32 ltr:-scale-x-100"
        aria-hidden
      >
        <defs>
          <linearGradient id="vx-river" x1="1" y1="0" x2="0" y2="0">
            <stop offset="0" stopColor="var(--nile)" />
            <stop offset="0.62" stopColor="var(--nile)" />
            <stop offset="1" stopColor="var(--gold)" />
          </linearGradient>
          <filter id="vx-river-blur">
            <feGaussianBlur stdDeviation="8" />
          </filter>
        </defs>
        <path
          d={path}
          fill="none"
          stroke="var(--nile)"
          strokeWidth="22"
          opacity="0.18"
          filter="url(#vx-river-blur)"
        />
        <path d={path} fill="none" stroke="url(#vx-river)" strokeWidth="10" strokeLinecap="round" />
        <path
          d={path}
          fill="none"
          stroke="var(--foreground)"
          strokeWidth="2"
          opacity="0.45"
          strokeDasharray="6 10"
          className="motion-safe:animate-[vx-drift_2.4s_linear_infinite]"
        />
        {pts.map(([x, y], i) => (
          <circle
            key={i}
            cx={x}
            cy={y}
            r="11"
            fill="var(--background)"
            stroke={TONE[stations[i]!.tone]}
            strokeWidth="3.5"
          />
        ))}
      </svg>
      <div className="-mt-1 grid grid-cols-3 gap-1 sm:grid-cols-6">
        {stations.map((s) => (
          <Link
            key={s.key}
            to="/booking-stages"
            search={{ tab: s.key as never }}
            className="rounded-2xl px-1 py-2 text-center transition-colors hover:bg-muted/60"
          >
            <b
              className="block font-display text-2xl leading-tight tabular-nums sm:text-[1.7rem]"
              style={{ color: s.count > 0 && s.tone !== "teal" ? TONE[s.tone] : undefined }}
            >
              {s.count}
            </b>
            <span className="text-[0.8rem] text-muted-foreground sm:text-sm">{s.label}</span>
            {s.key === "collect" && debt && (
              <span className="block text-[0.7rem] text-muted-foreground/80 tabular-nums">
                {debt}
              </span>
            )}
          </Link>
        ))}
      </div>
    </section>
  );
}

function thumb(g: SheetRow) {
  return coverUrl(g.lead.cover_path) ?? PLACES[placeOf(g.lead)].image;
}

function Arrivals({ rows, today, total }: { rows: SheetRow[]; today: boolean; total: number }) {
  return (
    <section className="vx-card p-5">
      <header className="mb-3 flex flex-wrap items-center gap-2">
        <h2 className="font-display text-lg font-semibold">
          {today ? "واصلين النهارده" : "الوصول الجاي"}
        </h2>
        {total > 0 && (
          <span className="rounded-full bg-gold/20 px-2.5 py-0.5 text-xs tabular-nums text-gold">
            {total} {total === 1 ? "حجز" : "حجوزات"}
          </span>
        )}
        <Link to="/manifest" className="ms-auto text-sm text-primary hover:underline">
          كشف الوصول
        </Link>
      </header>
      {rows.length === 0 ? (
        <p className="py-6 text-center text-sm text-muted-foreground">
          مفيش حجوزات جاية. أول حجز هيظهر هنا بصورة فندقه.
        </p>
      ) : (
        <ul className="space-y-1.5">
          {rows.map((g) => {
            const m = g.money[0];
            const left = g.money.reduce((a, x) => a + Math.max(x.outstanding, 0), 0);
            return (
              <li key={g.key}>
                <Link
                  to="/booking-stages"
                  search={{ open: g.lead.reservation_id } as never}
                  className="grid grid-cols-[5.5rem_minmax(0,1fr)_auto] items-center gap-3.5 rounded-2xl border border-transparent p-2 transition-colors hover:border-border hover:bg-muted/40"
                >
                  <span
                    className="h-16 w-[5.5rem] rounded-xl bg-muted bg-cover bg-center"
                    style={{ backgroundImage: `url(${thumb(g)})` }}
                  />
                  <span className="min-w-0">
                    <span className="block truncate font-medium">{g.lead.customer_name}</span>
                    <span className="block truncate text-sm text-muted-foreground">
                      {g.members.map((x) => x.title).join(" · ")}
                    </span>
                  </span>
                  <span className="text-end text-sm">
                    <span className="block font-display tabular-nums">
                      {today
                        ? g.lead.nights
                          ? `${g.lead.nights} ليالي`
                          : "النهارده"
                        : dateAr(g.start)}
                    </span>
                    {m && (
                      <span
                        className={cn(
                          "mt-0.5 inline-block rounded-full px-2 py-px text-xs",
                          left > 0 ? "bg-bad/15 text-bad" : "bg-good/15 text-good",
                        )}
                      >
                        {left > 0 ? `باقي ${fmt(left)}` : "مدفوع"}
                      </span>
                    )}
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

function Destinations({ groups }: { groups: SheetRow[] }) {
  const list = destinations(groups).slice(0, 6);
  if (list.length === 0) return null;
  return (
    <section className="vx-card p-5">
      <header className="mb-3 flex items-center gap-2">
        <h2 className="font-display text-lg font-semibold">الوجهات</h2>
        <span className="text-xs text-muted-foreground">نسبة الحجوزات الشغالة</span>
      </header>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {list.map((d) => (
          <div
            key={d.place}
            className="group relative aspect-[4/3] max-w-full overflow-hidden rounded-2xl border bg-muted bg-cover bg-center"
            style={{ backgroundImage: `url(${PLACES[d.place].image})` }}
          >
            <span className="absolute inset-0 bg-gradient-to-t from-[oklch(0.12_0.03_212/0.92)] to-transparent to-65%" />
            <span className="absolute inset-x-0 bottom-0 p-3 text-white">
              <b className="block font-display text-base leading-tight sm:text-lg">
                {PLACES[d.place].label}
              </b>
              <span className="text-xs text-white/80 tabular-nums">
                {d.share}% · {d.n} {d.n === 1 ? "حجز" : "حجوزات"}
              </span>
              <span className="mt-1.5 block h-1 overflow-hidden rounded-full bg-white/15">
                <span
                  className="block h-full rounded-full bg-gradient-to-l from-[oklch(0.75_0.12_180)] to-[oklch(0.86_0.12_78)]"
                  style={{ width: `${Math.max(d.share, 4)}%` }}
                />
              </span>
            </span>
          </div>
        ))}
      </div>
    </section>
  );
}

function Quick() {
  const { allows } = useAuth();
  const { t } = useI18n();
  const items: { to: string; icon: LucideIcon; label: string; hint: string; show: boolean }[] = [
    {
      to: "/new-booking",
      icon: BedDouble,
      label: "حجز جديد",
      hint: "فندق، نقل، طيران، عمرة",
      show: allows("hotel_bookings.manage"),
    },
    {
      to: "/manifest",
      icon: ClipboardList,
      label: "كشف الوصول",
      hint: "مين واصل وفين",
      show: allows("hotel_bookings.manage"),
    },
    {
      to: "/collections",
      icon: HandCoins,
      label: "تحصيل الحجوزات",
      hint: "اللي على العملاء",
      show: allows("finance.view") || allows("receipts.create"),
    },
    {
      to: "/add-supplier",
      icon: UserPlus,
      label: "إضافة مورد",
      hint: "فندق أو شركة",
      show: allows("hotels.manage") || allows("suppliers.create"),
    },
    {
      to: "/transfer-requests",
      icon: PlaneTakeoff,
      label: "طلبات التحويل",
      hint: "اطلب أو وافق",
      show: allows("workspace.view"),
    },
  ];
  const shown = items.filter((i) => i.show).slice(0, 4);
  return (
    <section className="vx-card p-5">
      <h2 className="mb-3 font-display text-lg font-semibold">اعمل بسرعة</h2>
      <div className="grid grid-cols-2 gap-2.5">
        {shown.map((q) => (
          <Link
            key={q.to}
            to={q.to}
            className="flex flex-col gap-2.5 rounded-2xl border bg-muted/30 p-3.5 transition-colors hover:border-primary/60 hover:bg-primary/10"
          >
            <span className="grid size-10 place-items-center rounded-xl bg-gold/15 text-gold">
              <q.icon className="size-5" />
            </span>
            <span className="font-medium">{t(q.label)}</span>
            <span className="-mt-2 text-xs text-muted-foreground">{q.hint}</span>
          </Link>
        ))}
      </div>
    </section>
  );
}
