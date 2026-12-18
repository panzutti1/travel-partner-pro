// Outside flight in «حجز جديد», made for the phone call like transport: route → the ticketing
// companies (cards with a call button) → one way / round trip → flight details → ticket prices →
// a passport name per ticket.
import { SupplierLink } from "@/features/suppliers/SupplierLink";
import { QuickAddCompany } from "@/features/suppliers/CompanyForm";
import { useQuery } from "@tanstack/react-query";
import {
  Armchair,
  ArrowLeftRight,
  BookOpen,
  Building2,
  CalendarDays,
  Calculator,
  Clock,
  Coins,
  Handshake,
  Info,
  Luggage,
  Tag,
  Ticket,
  UserRound,
  Check,
  CheckCircle,
  ChevronDown,
  Circle,
  Mail,
  Minus,
  Phone,
  Plane,
  PlaneLanding,
  PlaneTakeoff,
  Plus,
  UserRoundPlus,
} from "lucide-react";
import type { ReactNode } from "react";
import { FL_BTN, FL_FOCUS, FlField, FlSection } from "./flight-look";
import { cn } from "@/lib/utils";
import { Loading } from "@/components/app/ui";
import { formatMoney, earliestBookDate } from "@/features/operations/model";
import {
  serviceSuppliersQuery,
  servicesOf,
  type FlightSchedule,
} from "@/features/hotel-bookings/api";
import { daysText } from "@/features/hotel-bookings/SchedulesEditor";
import {
  fliesOn,
  routeFlights,
  routeServes,
  transportTotals,
  type Pax,
  type ServiceLine,
  onlyPicked,
} from "./model";
import { CountInput } from "@/components/app/CountInput";

type D = Record<string, string>;

/** Common airports for the route suggestions (city — code). */
export const AIRPORTS = [
  "القاهرة (CAI)",
  "الغردقة (HRG)",
  "شرم الشيخ (SSH)",
  "مرسى علم (RMF)",
  "الأقصر (LXR)",
  "أسوان (ASW)",
  "برج العرب — الإسكندرية (HBE)",
  "سفنكس (SPX)",
  "جدة (JED)",
  "المدينة المنورة (MED)",
  "الرياض (RUH)",
  "الدمام (DMM)",
  "دبي (DXB)",
  "أبوظبي (AUH)",
  "الشارقة (SHJ)",
  "الدوحة (DOH)",
  "الكويت (KWI)",
  "عمّان (AMM)",
  "بيروت (BEY)",
  "إسطنبول (IST)",
  "صبيحة — إسطنبول (SAW)",
  "لندن (LHR)",
  "باريس (CDG)",
  "كوالالمبور (KUL)",
];
const AIRLINES = [
  "مصر للطيران",
  "إير كايرو",
  "نسما",
  "الخطوط السعودية",
  "طيران ناس",
  "فلاي دبي",
  "طيران الإمارات",
  "العربية للطيران",
  "القطرية",
  "الخطوط التركية",
  "بيجاسوس",
];
const CLASSES = ["سياحية", "سياحية مميزة", "رجال أعمال", "أولى"];

const flightText = (f: FlightSchedule) =>
  [
    [f.flight_no, f.airline].filter(Boolean).join(" · "),
    f.time ? `${f.time}${f.arrival_time ? ` ← ${f.arrival_time}` : ""}` : "",
  ]
    .filter(Boolean)
    .join(" — ");

/** The company's fixed flights for one direction, as chips; picking one fills the fields. */
function FlightPicks({
  flights,
  date,
  chosen,
  onPick,
}: {
  flights: FlightSchedule[];
  date: string;
  chosen: string;
  onPick: (f: FlightSchedule) => void;
}) {
  if (flights.length === 0) return null;
  return (
    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3" role="radiogroup">
      {flights.map((f, i) => {
        const ok = fliesOn(f, date);
        const on = chosen !== "" && chosen === `${f.flight_no}|${f.time}`;
        return (
          <button
            key={i}
            type="button"
            role="radio"
            aria-checked={on}
            disabled={!ok}
            onClick={() => onPick(f)}
            title={ok ? "" : `الرحلة دي مش بتطير اليوم ده (${daysText(f.days)})`}
            className={cn(
              "flex items-center gap-3 rounded-[14px] border bg-[var(--fl-sug)] px-3 py-2.5 text-start transition-colors",
              FL_FOCUS,
              on
                ? "border-2 border-[var(--fl-act)]"
                : ok
                  ? "border-[var(--fl-line)] hover:border-[var(--fl-act)]/60"
                  : "cursor-not-allowed border-[var(--fl-line)] opacity-45",
            )}
          >
            <Plane className="size-6 shrink-0 text-[var(--fl-sky)]" strokeWidth={2} />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[14px] font-semibold text-[var(--fl-text)]">
                {f.airline || "—"}
              </span>
              <span
                dir="ltr"
                className="block text-end text-[13px] tabular-nums text-[var(--fl-text2)]"
              >
                {[
                  f.flight_no,
                  f.time ? `${f.time}${f.arrival_time ? ` → ${f.arrival_time}` : ""}` : "",
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </span>
              <span className="block text-[12px] text-[var(--fl-muted)]">
                {daysText(f.days)}
                {!ok && " — مش اليوم ده"}
              </span>
            </span>
            {on && <Check className="size-5 shrink-0 text-[var(--fl-act)]" strokeWidth={2.5} />}
          </button>
        );
      })}
    </div>
  );
}

export function FlightBooking({
  line,
  pax,
  onChange,
}: {
  line: ServiceLine;
  pax: readonly Pax[];
  onChange: (l: ServiceLine) => void;
}) {
  const d: D = line.details;
  const tickets = line.seatNames ?? pax.map((p) => p.name);
  const update = (patch: {
    details?: D;
    supplierId?: string;
    date?: string;
    tickets?: string[];
  }) => {
    const next: ServiceLine = {
      ...line,
      ...(patch.supplierId !== undefined ? { supplierId: patch.supplierId } : {}),
      ...(patch.date !== undefined ? { date: patch.date } : {}),
      pax: null,
      seatNames: patch.tickets ?? tickets,
      details: { ...d, ...(patch.details ?? {}) },
    };
    const t = transportTotals(next);
    onChange({ ...next, cost: t.cost, sell: t.sell, title: t.title });
  };
  const setD = (k: string, v: string) => update({ details: { [k]: v } });

  const companies = useQuery(
    serviceSuppliersQuery({ kind: "flight", q: "", country: "", from: "", to: "" }),
  );
  const from = d["from"] ?? "";
  const to = d["to"] ?? "";
  const serves = (c: { services: unknown }) =>
    servicesOf(c as never).some((s) => s.kind === "flight" && routeServes(s, from, to));
  const list = [...(companies.data ?? [])].sort((a, b) => Number(serves(b)) - Number(serves(a)));
  const picked = companies.data?.find((c) => c.party_id === line.supplierId);
  const flights = picked ? routeFlights(servicesOf(picked), from, to) : { go: [], back: [] };
  const t = transportTotals(line);
  const round = d["trip"] === "round";
  const setCount = (n: number) => {
    const k = Math.max(1, n);
    const next = tickets.slice(0, k);
    while (next.length < k) {
      const free = pax.find((p) => p.name.trim() && !next.includes(p.name));
      next.push(free?.name ?? "");
    }
    update({ tickets: next });
  };

  return (
    <div className="space-y-5">
      <FlSection
        n={1}
        icon={<Plane className="size-6" strokeWidth={2} />}
        title="خط الطيران"
        done={Boolean(d["from"] && d["to"])}
      >
        <datalist id={`airports-${line.key}`}>
          {AIRPORTS.map((a) => (
            <option key={a} value={a} />
          ))}
        </datalist>
        <div className="grid grid-cols-1 items-end gap-3 md:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]">
          <AirportInput
            label="من مطار"
            icon={<PlaneTakeoff className="size-6" strokeWidth={2} />}
            listId={`airports-${line.key}`}
            placeholder="اكتب المدينة أو كود المطار"
            value={d["from"] ?? ""}
            onChange={(v) => setD("from", v)}
          />
          <button
            type="button"
            aria-label="بدّل المطارين"
            title="بدّل المطارين"
            onClick={() => update({ details: { from: d["to"] ?? "", to: d["from"] ?? "" } })}
            className={cn(
              "mx-auto grid size-[52px] place-items-center rounded-[14px] border border-[var(--fl-line)] bg-[var(--fl-input)] text-[var(--fl-text)] hover:border-[var(--fl-mint)]",
              FL_FOCUS,
            )}
          >
            <ArrowLeftRight className="size-6" strokeWidth={2} />
          </button>
          <AirportInput
            label="إلى مطار"
            icon={<PlaneLanding className="size-6" strokeWidth={2} />}
            listId={`airports-${line.key}`}
            placeholder="اكتب المدينة أو كود المطار"
            value={d["to"] ?? ""}
            onChange={(v) => setD("to", v)}
          />
        </div>
      </FlSection>

      <FlSection
        n={2}
        icon={<Building2 className="size-6" strokeWidth={2} />}
        title="شركات الطيران والحجز — اتصل وخد السعر واختار"
        done={Boolean(line.supplierId)}
      >
        <QuickAddCompany
          offer="flight"
          preset={{ from: d["from"] ?? "", to: d["to"] ?? "" }}
          onAdded={(id) => update({ supplierId: id })}
          className={cn(
            "mb-4 h-10 rounded-[14px] border-[var(--fl-mint)] bg-transparent px-4 text-[14px] font-semibold text-[var(--fl-text)] hover:bg-[var(--fl-card)] hover:text-[var(--fl-text)]",
            FL_FOCUS,
          )}
          label={
            <>
              <UserRoundPlus className="size-5 text-[var(--fl-mint)]" strokeWidth={2} />
              شركة غير موجودة؟
              <span className="inline-flex items-center gap-1 text-[var(--fl-mint)]">
                <Plus className="size-4" strokeWidth={2} /> إضافة شركة
              </span>
            </>
          }
        />
        {!companies.data ? (
          <Loading label="بندوّر على الشركات" />
        ) : companies.data.length === 0 ? (
          <p className="rounded-[18px] border border-dashed border-[var(--fl-line)] p-4 text-center text-[13px] text-[var(--fl-text2)]">
            مفيش شركات طيران متسجلة — التعاقدات بتضيفها من «إضافة خدمة» أو زرار «إضافة شركة».
          </p>
        ) : (
          <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 [&>li]:min-w-0">
            {onlyPicked(list, line.supplierId).map((c) => {
              const on = c.party_id === line.supplierId;
              const fl = from.trim() || to.trim() ? routeFlights(servicesOf(c), from, to).go : [];
              const mine = serves(c);
              const what = servicesOf(c)
                .filter((s) => s.kind === "flight" || s.kind === "umrah" || s.kind === "hajj")
                .map(
                  (s) =>
                    s.title || (s.kind === "flight" ? "طيران" : s.kind === "umrah" ? "عمرة" : "حج"),
                );
              return (
                <li key={c.party_id} className="h-full">
                  <div
                    className={cn(
                      "flex h-full min-h-[150px] flex-col gap-3 rounded-[18px] p-4",
                      on
                        ? "border-2 border-[var(--fl-mint)] bg-[var(--fl-card-on)]"
                        : "border border-[var(--fl-line)] bg-[var(--fl-card)]",
                    )}
                  >
                    <div className="flex items-start gap-3">
                      <span className="grid size-12 shrink-0 place-items-center rounded-full bg-[var(--fl-sky-bg)] text-[var(--fl-sky)]">
                        <Plane className="size-6" strokeWidth={2} />
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="text-[18px] font-bold leading-snug text-[var(--fl-text)] [&_a]:text-inherit">
                          <SupplierLink id={c.party_id} name={c.name} newTab />
                        </p>
                        {c.email && (
                          <p
                            dir="ltr"
                            className="mt-0.5 flex items-center justify-end gap-1.5 truncate text-[13px] text-[var(--fl-text2)]"
                          >
                            <span className="truncate">{c.email}</span>
                            <Mail
                              className="size-4 shrink-0 text-[var(--fl-mint)]"
                              strokeWidth={2}
                            />
                          </p>
                        )}
                        {what.length > 0 && (
                          <p className="mt-1 text-[13px] text-[var(--fl-text2)]">
                            {what.join(" — ")}
                          </p>
                        )}
                        {mine && (
                          <span className="mt-1.5 inline-flex items-center gap-1 rounded-full border border-[var(--fl-mint)]/50 px-2 py-0.5 text-[12px] font-semibold text-[var(--fl-mint)]">
                            <Check className="size-3.5" /> على خطك
                          </span>
                        )}
                      </div>
                      <span className="shrink-0" aria-hidden>
                        {on ? (
                          <CheckCircle
                            className="size-7 fill-[var(--fl-mint)] text-[var(--fl-card-on)]"
                            strokeWidth={2}
                          />
                        ) : (
                          <Circle className="size-7 text-[var(--fl-text2)]" strokeWidth={2} />
                        )}
                      </span>
                    </div>
                    {fl.length > 0 && (
                      <ul className="space-y-1 rounded-[14px] bg-[var(--fl-input)] px-3 py-2 text-[13px] text-[var(--fl-text2)]">
                        {fl.slice(0, 4).map((f, i) => (
                          <li key={i} className="flex items-center gap-1.5">
                            <PlaneTakeoff
                              className="size-4 shrink-0 text-[var(--fl-sky)]"
                              strokeWidth={2}
                            />
                            <span className="min-w-0 truncate">{flightText(f)}</span>
                            <span className="ms-auto shrink-0 text-[var(--fl-muted)]">
                              {daysText(f.days)}
                            </span>
                          </li>
                        ))}
                        {fl.length > 4 && (
                          <li className="text-[var(--fl-muted)]">+ {fl.length - 4} رحلات تانية</li>
                        )}
                      </ul>
                    )}
                    <div className="mt-auto flex items-center gap-3">
                      {c.phone ? (
                        <a
                          href={`tel:${c.phone}`}
                          dir="ltr"
                          className={cn(
                            "inline-flex h-10 min-w-0 flex-1 items-center justify-center gap-2 rounded-full border border-[var(--fl-line)] bg-[var(--fl-input)] px-3 text-[16px] font-semibold tabular-nums text-[var(--fl-text)] hover:border-[var(--fl-mint)]",
                            FL_FOCUS,
                          )}
                        >
                          <Phone className="size-5 text-[var(--fl-mint)]" strokeWidth={2} />{" "}
                          {c.phone}
                        </a>
                      ) : (
                        <span className="flex-1 text-[13px] text-[var(--fl-muted)]">
                          مفيش تليفون
                        </span>
                      )}
                      <button
                        type="button"
                        aria-pressed={on}
                        onClick={() => update({ supplierId: on ? "" : c.party_id })}
                        title={on ? "دوس تاني عشان تلغي الاختيار" : undefined}
                        className={cn(
                          "h-10 w-28 shrink-0 rounded-full text-[15px] font-bold",
                          FL_FOCUS,
                          on
                            ? FL_BTN
                            : "border border-[var(--fl-text2)]/60 text-[var(--fl-text)] hover:border-[var(--fl-mint)]",
                        )}
                      >
                        {on ? "مختارة" : "اختيار"}
                      </button>
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </FlSection>

      {line.supplierId && (
        <>
          {/* the trip with the picked company (owner 2026-11-28, «Flight Details & Ticket Pricing») */}
          <div className="space-y-3">
            <p className="flex items-center gap-2.5 text-[22px] font-bold text-[var(--fl-text)]">
              <span className={cn("grid size-7 place-items-center rounded-full", FL_BTN)}>
                <Check className="size-4" strokeWidth={3} />
              </span>
              الرحلة
              {picked ? (
                <>
                  {" "}
                  مع <bdi>{picked.name}</bdi>
                </>
              ) : (
                ""
              )}
            </p>
            <div className="flex flex-wrap items-end gap-3">
              <div
                className="inline-flex h-11 rounded-[12px] border border-[var(--fl-line)] bg-[var(--fl-in2)] p-1"
                role="radiogroup"
                aria-label="نوع الرحلة"
              >
                {(
                  [
                    ["one_way", "ذهاب فقط"],
                    ["round", "ذهاب وعودة"],
                  ] as const
                ).map(([k, v]) => (
                  <button
                    key={k}
                    type="button"
                    role="radio"
                    aria-checked={(d["trip"] ?? "one_way") === k}
                    onClick={() => setD("trip", k)}
                    className={cn(
                      "rounded-[9px] px-5 text-[14px] font-semibold",
                      FL_FOCUS,
                      (d["trip"] ?? "one_way") === k
                        ? FL_BTN
                        : "text-[var(--fl-text2)] hover:bg-[var(--fl-sug)]",
                    )}
                  >
                    {v}
                  </button>
                ))}
              </div>
              <FlField
                label="تاريخ السفر"
                type="date"
                ltr
                className="w-48"
                icon={<CalendarDays className="size-5 text-[var(--fl-sky)]" strokeWidth={2} />}
                min={earliestBookDate()}
                value={line.date}
                onChange={(e) => update({ date: e.target.value })}
              />
              {round && (
                <FlField
                  label="تاريخ العودة"
                  type="date"
                  ltr
                  className="w-48"
                  icon={<CalendarDays className="size-5 text-[var(--fl-sky)]" strokeWidth={2} />}
                  min={line.date}
                  value={d["return_date"] ?? ""}
                  onChange={(e) => setD("return_date", e.target.value)}
                />
              )}
            </div>
          </div>

          <FlSection
            n={3}
            icon={<Plane className="size-6" strokeWidth={2} />}
            title="بيانات الطيران"
            done={Boolean(d["airline"] && d["time"])}
          >
            <datalist id={`airlines-${line.key}`}>
              {AIRLINES.map((a) => (
                <option key={a} value={a} />
              ))}
            </datalist>
            <div className="space-y-4">
              {(
                [
                  {
                    k: "go",
                    title: `الذهاب — ${d["from"] || "…"} ← ${d["to"] || "…"}`,
                    icon: <PlaneTakeoff className="size-5 text-[var(--fl-sky)]" strokeWidth={2} />,
                    list: flights.go,
                    date: line.date,
                    p: "",
                    ph: "MS 671",
                    airlinePh: "مصر للطيران",
                  },
                  ...(round
                    ? [
                        {
                          k: "back",
                          title: `العودة — ${d["to"] || "…"} ← ${d["from"] || "…"}`,
                          icon: (
                            <PlaneLanding className="size-5 text-[var(--fl-sky)]" strokeWidth={2} />
                          ),
                          list: flights.back,
                          date: d["return_date"] ?? "",
                          p: "return_",
                          ph: "MS 672",
                          airlinePh: d["airline"] || "نفس الذهاب",
                        },
                      ]
                    : []),
                ] as const
              ).map((leg) => (
                <div
                  key={leg.k}
                  className="space-y-3 rounded-[16px] border border-dashed border-[var(--fl-line)] p-3 sm:p-4"
                >
                  <p className="flex items-center gap-2 text-[15px] font-semibold text-[var(--fl-text)]">
                    {leg.icon} {leg.title}
                  </p>
                  <FlightPicks
                    flights={leg.list}
                    date={leg.date}
                    chosen={
                      d[`${leg.p}flight_no`] || d[`${leg.p}time`]
                        ? `${d[`${leg.p}flight_no`] ?? ""}|${d[`${leg.p}time`] ?? ""}`
                        : ""
                    }
                    onPick={(f) =>
                      update({
                        details: {
                          [`${leg.p}airline`]: f.airline,
                          [`${leg.p}flight_no`]: f.flight_no,
                          [`${leg.p}time`]: f.time,
                          [`${leg.p}arrival_time`]: f.arrival_time,
                        },
                      })
                    }
                  />
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                    <FlField
                      label="شركة الطيران"
                      icon={<Plane className="size-5 text-[var(--fl-sky)]" strokeWidth={2} />}
                      list={`airlines-${line.key}`}
                      maxLength={80}
                      placeholder={leg.airlinePh}
                      value={d[`${leg.p}airline`] ?? ""}
                      onChange={(e) => setD(`${leg.p}airline`, e.target.value)}
                    />
                    <FlField
                      label="رقم الرحلة"
                      ltr
                      icon={<Ticket className="size-5 text-[var(--fl-sky)]" strokeWidth={2} />}
                      maxLength={80}
                      placeholder={leg.ph}
                      value={d[`${leg.p}flight_no`] ?? ""}
                      onChange={(e) => setD(`${leg.p}flight_no`, e.target.value)}
                    />
                    <FlField
                      label="ساعة الإقلاع"
                      type="time"
                      ltr
                      icon={<Clock className="size-5 text-[var(--fl-text2)]" strokeWidth={2} />}
                      value={d[`${leg.p}time`] ?? ""}
                      onChange={(e) => setD(`${leg.p}time`, e.target.value)}
                    />
                    <FlField
                      label="ساعة الوصول"
                      type="time"
                      ltr
                      icon={<Clock className="size-5 text-[var(--fl-text2)]" strokeWidth={2} />}
                      value={d[`${leg.p}arrival_time`] ?? ""}
                      onChange={(e) => setD(`${leg.p}arrival_time`, e.target.value)}
                    />
                  </div>
                </div>
              ))}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <label className="block min-w-0">
                  <span className="mb-1.5 block text-[14px] font-semibold text-[var(--fl-text)]">
                    الدرجة
                  </span>
                  <span className="relative block">
                    <Armchair
                      className="pointer-events-none absolute right-3.5 top-1/2 size-5 -translate-y-1/2 text-[var(--fl-sky)]"
                      strokeWidth={2}
                    />
                    <select
                      aria-label="الدرجة"
                      value={d["class"] ?? "سياحية"}
                      onChange={(e) => setD("class", e.target.value)}
                      className={cn(
                        "h-[46px] w-full appearance-none rounded-[12px] border border-[var(--fl-line)] bg-[var(--fl-in2)] pl-10 pr-11 text-[14px] font-medium text-[var(--fl-text)] [color-scheme:dark]",
                        FL_FOCUS,
                      )}
                    >
                      {CLASSES.map((c) => (
                        <option key={c}>{c}</option>
                      ))}
                    </select>
                    <ChevronDown
                      className="pointer-events-none absolute left-3.5 top-1/2 size-5 -translate-y-1/2 text-[var(--fl-text2)]"
                      strokeWidth={2}
                    />
                  </span>
                </label>
                <FlField
                  label="الشنط"
                  icon={<Luggage className="size-5 text-[var(--fl-sky)]" strokeWidth={2} />}
                  maxLength={80}
                  placeholder="2 × 23 كجم"
                  value={d["baggage"] ?? ""}
                  onChange={(e) => setD("baggage", e.target.value)}
                />
                <FlField
                  label="رقم الحجز (PNR)"
                  ltr
                  icon={<Ticket className="size-5 text-[var(--fl-sky)]" strokeWidth={2} />}
                  maxLength={80}
                  placeholder="ABC123"
                  value={d["pnr"] ?? ""}
                  onChange={(e) => setD("pnr", e.target.value)}
                />
              </div>
            </div>
          </FlSection>

          <FlSection
            n={4}
            icon={<Ticket className="size-6" strokeWidth={2} />}
            title="التذاكر والأسعار"
            done={t.ready}
          >
            <div className="grid grid-cols-1 items-start gap-3 sm:grid-cols-2 lg:grid-cols-[auto_repeat(3,minmax(0,1fr))_minmax(12rem,auto)]">
              <div>
                <span className="mb-1.5 block text-[14px] font-semibold text-[var(--fl-text)]">
                  عدد التذاكر
                </span>
                <div className="flex h-[46px] items-center gap-1.5">
                  <button
                    type="button"
                    aria-label="تذكرة زيادة"
                    onClick={() => setCount(tickets.length + 1)}
                    className={cn(
                      "grid size-11 shrink-0 place-items-center rounded-[12px] border border-[var(--fl-line)] bg-[var(--fl-in2)] text-[var(--fl-text)] hover:border-[var(--fl-act)]",
                      FL_FOCUS,
                    )}
                  >
                    <Plus className="size-5" strokeWidth={2} />
                  </button>
                  <CountInput
                    value={tickets.length}
                    onChange={setCount}
                    min={1}
                    label="عدد التذاكر"
                    className="h-11 w-16 rounded-[12px] border-[var(--fl-line)] bg-[var(--fl-in2)] text-center text-[16px] font-bold text-[var(--fl-text)]"
                  />
                  <button
                    type="button"
                    aria-label="تذكرة أقل"
                    disabled={tickets.length <= 1}
                    onClick={() => setCount(tickets.length - 1)}
                    className={cn(
                      "grid size-11 shrink-0 place-items-center rounded-[12px] border border-[var(--fl-line)] bg-[var(--fl-in2)] text-[var(--fl-text)] hover:border-[var(--fl-act)] disabled:opacity-40",
                      FL_FOCUS,
                    )}
                  >
                    <Minus className="size-5" strokeWidth={2} />
                  </button>
                </div>
              </div>
              <FlField
                label="سعر التذكرة"
                ltr
                type="number"
                min={0}
                step="0.01"
                inputMode="decimal"
                icon={<Coins className="size-5 text-[var(--fl-gold)]" strokeWidth={2} />}
                hint={round ? "سعر الشركة · ذهاب وعودة" : "سعر الشركة"}
                value={d["seat_price"] ?? ""}
                onChange={(e) => setD("seat_price", e.target.value)}
              />
              <FlField
                label="التذكرة المتفق عليها"
                ltr
                type="number"
                min={0}
                step="0.01"
                inputMode="decimal"
                icon={<Handshake className="size-5 text-[var(--fl-gold)]" strokeWidth={2} />}
                hint="فاضي = سعر الشركة"
                placeholder={d["seat_price"] ?? ""}
                value={d["seat_cost"] ?? ""}
                onChange={(e) => setD("seat_cost", e.target.value)}
              />
              <FlField
                label="سعر البيع للتذكرة"
                ltr
                type="number"
                min={0}
                step="0.01"
                inputMode="decimal"
                icon={<Tag className="size-5 text-[var(--fl-gold)]" strokeWidth={2} />}
                hint="للعميل"
                value={d["seat_sell"] ?? ""}
                onChange={(e) => setD("seat_sell", e.target.value)}
              />
              <div className="rounded-[16px] border border-[var(--fl-act)]/60 bg-[var(--fl-sug)] px-4 py-3 sm:col-span-2 lg:col-span-1">
                <p className="flex items-center gap-2 text-[13px] text-[var(--fl-text2)]">
                  <Calculator className="size-5 text-[var(--fl-gold)]" strokeWidth={2} />
                  {tickets.length} {tickets.length === 1 ? "تذكرة" : "تذاكر"}
                </p>
                <p className="mt-1 flex items-baseline justify-between gap-2 text-[13px] text-[var(--fl-text2)]">
                  التكلفة
                  <bdi className="tabular-nums text-[var(--fl-text)]">
                    {t.costN !== null ? formatMoney(t.costN, line.currency) : "—"}
                  </bdi>
                </p>
                <p className="flex items-baseline justify-between gap-2 text-[13px] text-[var(--fl-text2)]">
                  إجمالي البيع
                  <bdi className="text-[22px] font-bold tabular-nums text-[var(--fl-text)]">
                    {t.sellN !== null ? formatMoney(t.sellN, line.currency) : "—"}
                  </bdi>
                </p>
                {t.costN !== null && t.sellN !== null && t.sellN < t.costN && (
                  <p className="text-[12px] font-semibold text-[var(--fl-req)]">
                    البيع أقل من التكلفة
                  </p>
                )}
              </div>
            </div>
          </FlSection>

          <FlSection
            n={5}
            icon={<BookOpen className="size-6" strokeWidth={2} />}
            title="الأسماء على التذاكر (زي الباسبور)"
            done={tickets.every((n) => n.trim().length >= 2)}
          >
            <datalist id={`ticket-names-${line.key}`}>
              {pax
                .filter((p) => p.name.trim())
                .map((p) => (
                  <option key={p.key} value={p.name.trim()} />
                ))}
            </datalist>
            <ol className="grid grid-cols-1 gap-3 lg:grid-cols-2">
              {tickets.map((name, i) => (
                <li key={i} className="flex items-center gap-3">
                  <span className="grid size-10 shrink-0 place-items-center rounded-full bg-[var(--fl-sky-bg)] text-[15px] font-bold tabular-nums text-[var(--fl-text)]">
                    {i + 1}
                  </span>
                  <span className="relative block min-w-0 flex-1">
                    <UserRound
                      className="pointer-events-none absolute right-3.5 top-1/2 size-5 -translate-y-1/2 text-[var(--fl-text2)]"
                      strokeWidth={2}
                    />
                    <input
                      aria-label={`اسم تذكرة ${i + 1}`}
                      list={`ticket-names-${line.key}`}
                      maxLength={120}
                      placeholder="الاسم زي الباسبور"
                      value={name}
                      onChange={(e) => {
                        const next = [...tickets];
                        next[i] = e.target.value;
                        update({ tickets: next });
                      }}
                      className={cn(
                        "h-[46px] w-full rounded-[12px] border border-[var(--fl-line)] bg-[var(--fl-in2)] pl-3.5 pr-11 text-[14px] font-medium text-[var(--fl-text)] placeholder:text-[var(--fl-muted)]",
                        FL_FOCUS,
                      )}
                    />
                  </span>
                </li>
              ))}
            </ol>
            <p className="mt-3 flex items-center gap-2 text-[12px] text-[var(--fl-text2)]">
              <Info className="size-4 shrink-0" strokeWidth={2} />
              اكتب أي اسم — مش لازم يكون من المسافرين أو العميل. راجع الهجاء مع الباسبور.
            </p>
          </FlSection>
        </>
      )}
    </div>
  );
}

/** «من مطار» / «إلى مطار»: free typing with the airports list (city + IATA code), 52 px. */
function AirportInput({
  label,
  icon,
  listId,
  placeholder,
  value,
  onChange,
}: {
  label: string;
  icon: ReactNode;
  listId: string;
  placeholder: string;
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <label className="block min-w-0">
      <span className="mb-1.5 block text-[14px] font-semibold text-[var(--fl-text)]">
        {label} <span className="text-[var(--fl-req)]">*</span>
      </span>
      <span className="relative block">
        <span className="pointer-events-none absolute start-4 top-1/2 -translate-y-1/2 text-[var(--fl-text2)]">
          {icon}
        </span>
        <input
          list={listId}
          aria-label={label}
          placeholder={placeholder}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className={cn(
            "h-[52px] w-full rounded-[14px] border border-[var(--fl-line)] bg-[var(--fl-input)] ps-14 pe-11 text-[18px] text-[var(--fl-text)] placeholder:text-[15px] placeholder:text-[var(--fl-muted)] [&::-webkit-calendar-picker-indicator]:opacity-0",
            FL_FOCUS,
          )}
        />
        <ChevronDown
          className="pointer-events-none absolute end-4 top-1/2 size-5 -translate-y-1/2 text-[var(--fl-text2)]"
          strokeWidth={2}
        />
      </span>
    </label>
  );
}
