// Outside transport in «حجز جديد», made for the phone call: route → the companies that run it
// (cards with a call button) → one way / round trip → seat prices → who sits where → pickup points.
import { SupplierLink } from "@/features/suppliers/SupplierLink";
import { QuickAddCompany } from "@/features/suppliers/CompanyForm";
import "@fontsource/cairo/400.css";
import "@fontsource/cairo/600.css";
import "@fontsource/cairo/700.css";
import "@fontsource/cairo/800.css";
import "@fontsource/inter/400.css";
import "@fontsource/inter/600.css";
import { useMemo, useState, type CSSProperties, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import {
  ArrowLeft,
  ArrowLeftRight,
  Bus,
  BusFront,
  Calculator,
  CalendarDays,
  Check,
  ChevronDown,
  Clock,
  Coins,
  Filter,
  Handshake,
  Headset,
  Info,
  MapPin,
  Minus,
  Phone,
  Plus,
  Search,
  Star,
  Tag,
  UserRound,
  Zap,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { Input } from "@/components/ui/input";
import { Loading } from "@/components/app/ui";
import { useDebounced } from "@/features/master-data/components";
import { destinationsQuery, governoratesQuery } from "@/features/master-data/api";
import { formatMoney, earliestBookDate } from "@/features/operations/model";
import { serviceSuppliersQuery, servicesOf } from "@/features/hotel-bookings/api";
import {
  transportServes,
  transportRouteLabel,
  routeStops,
  transportTotals,
  type NewCompany,
  type Pax,
  type ServiceLine,
  onlyPicked,
} from "./model";
import { TransportCompanySearch } from "./TransportCompanySearch";
import type { TransportStop } from "@/features/hotel-bookings/api";
import { CountInput } from "@/components/app/CountInput";
import {
  Chip,
  departures,
  readFav,
  sortCompanies,
  toggleFav,
  TRANSPORT_LOOK,
  type TransportSort,
} from "./transport-look";

type D = Record<string, string>;

export function TransportBooking({
  line,
  pax,
  onChange,
}: {
  line: ServiceLine;
  pax: readonly Pax[];
  onChange: (l: ServiceLine) => void;
}) {
  const d: D = line.details;
  const seats = line.seatNames ?? pax.map((p) => p.name);
  const update = (patch: {
    details?: D;
    supplierId?: string;
    date?: string;
    seats?: string[];
    newCompany?: NewCompany | undefined;
  }) => {
    const next: ServiceLine = {
      ...line,
      ...(patch.supplierId !== undefined ? { supplierId: patch.supplierId } : {}),
      // picking a registered company drops a typed new one
      ...("newCompany" in patch || patch.supplierId ? { newCompany: patch.newCompany } : {}),
      ...(patch.date !== undefined ? { date: patch.date } : {}),
      pax: null,
      seatNames: patch.seats ?? seats,
      details: { ...d, ...(patch.details ?? {}) },
    };
    const t = transportTotals(next);
    onChange({ ...next, cost: t.cost, sell: t.sell, title: t.title });
  };
  const setD = (k: string, v: string) => update({ details: { [k]: v } });

  // ------------------------------------------------ 1. route + companies
  const governorates = useQuery(governoratesQuery);
  const destinations = useQuery(destinationsQuery);
  const places = useMemo(
    () =>
      [
        ...new Set([
          ...(governorates.data ?? []).filter((g) => g.is_active).map((g) => g.name),
          ...(destinations.data ?? []).filter((x) => x.is_active).map((x) => x.name),
        ]),
      ].sort((a, b) => a.localeCompare(b, "ar")),
    [governorates.data, destinations.data],
  );
  const from = useDebounced(d["from"] ?? "", 250).trim();
  const to = useDebounced(d["to"] ?? "", 250).trim();
  const route = useQuery(
    serviceSuppliersQuery({ kind: "transport", q: "", country: "", from, to }),
  );
  const anyRoute = useQuery({
    ...serviceSuppliersQuery({ kind: "transport", q: "", country: "", from: "", to: "" }),
    enabled: Boolean(route.data && route.data.length === 0),
  });
  const companies = route.data && route.data.length > 0 ? route.data : (anyRoute.data ?? []);
  // every transport company, for the search by name (owner 2026-12-02)
  const allCompanies = useQuery(
    serviceSuppliersQuery({ kind: "transport", q: "", country: "", from: "", to: "" }),
  );
  const exact = Boolean(route.data && route.data.length > 0);
  const picked =
    companies.find((c) => c.party_id === line.supplierId) ??
    route.data?.find((c) => c.party_id === line.supplierId) ??
    allCompanies.data?.find((c) => c.party_id === line.supplierId);

  const stopsOf = (c: (typeof companies)[number] | undefined) =>
    c ? routeStops(servicesOf(c), d["from"] ?? "", d["to"] ?? "") : { go: [], back: [] };
  const stops = stopsOf(picked);
  const [sort, setSort] = useState<TransportSort>("all");
  const [fav, setFav] = useState<string[]>(() => readFav());
  // once one is picked only its card shows; «إلغاء الاختيار» brings the rest back (owner 2026-11-25)
  const shown = onlyPicked(
    picked ? companies : sortCompanies(companies, sort, fav, (c) => stopsOf(c).go),
    line.supplierId,
  );
  /** picking a company fills its first pickup point each way (the agent can change it) */
  const pickCompany = (c: (typeof companies)[number], on: boolean) => {
    if (on) return update({ supplierId: "" });
    const st = stopsOf(c);
    const g = st.go[0];
    const r = st.back[0];
    update({
      supplierId: c.party_id,
      details: {
        // another company: its own pickup points (or empty to type)
        go_place: g?.place ?? "",
        go_time: g?.time ?? "",
        time: g?.time ?? "",
        back_place: r?.place ?? "",
        back_time: r?.time ?? "",
      },
    });
  };

  // ------------------------------------------------ 3. seats
  const t = transportTotals(line);
  const setSeatCount = (n: number) => {
    const k = Math.max(1, n);
    const next = seats.slice(0, k);
    // a new seat takes the next passenger not seated yet, else stays blank for any name
    while (next.length < k) {
      const free = pax.find((p) => p.name.trim() && !next.includes(p.name));
      next.push(free?.name ?? "");
    }
    update({ seats: next, details: { seats: String(next.length) } });
  };
  const round = d["trip"] === "round";
  const confirmed = Boolean(line.supplierConfirmed || line.confirmationNo?.trim());

  return (
    <div className="space-y-5">
      <div className="vx-tl space-y-3 text-[var(--t-text)]" style={TRANSPORT_LOOK}>
        <datalist id={`places-${line.key}`}>
          {places.map((p) => (
            <option key={p} value={p} />
          ))}
        </datalist>
        {/* the route, over the bus illustration */}
        <div className="relative overflow-hidden rounded-[20px] border border-[var(--t-line)] bg-[var(--t-surf)]">
          <img
            src="/illustrations/transport-hero.webp"
            alt=""
            aria-hidden
            className="pointer-events-none absolute inset-y-0 end-0 hidden h-full w-[36%] object-cover sm:block ltr:[mask-image:linear-gradient(to_left,black_60%,transparent)] rtl:[mask-image:linear-gradient(to_right,black_60%,transparent)]"
          />
          <div className="relative space-y-2.5 p-3 sm:w-[66%] sm:p-4">
            <div className="flex items-end gap-2">
              <label className="min-w-0 flex-1">
                <span className="mb-1 block text-xs text-[var(--t-text2)]">من</span>
                <span className="relative block">
                  <MapPin className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-[var(--t-text2)]" />
                  <Input
                    list={`places-${line.key}`}
                    placeholder="القاهرة"
                    aria-label="من"
                    value={d["from"] ?? ""}
                    onChange={(e) => setD("from", e.target.value)}
                    className="h-10 rounded-2xl border-[var(--t-line)] bg-[var(--t-bg)] ps-9 font-semibold text-[var(--t-text)] placeholder:text-[var(--t-muted)]"
                  />
                </span>
              </label>
              <button
                type="button"
                aria-label="اعكس الاتجاه"
                onClick={() => update({ details: { from: d["to"] ?? "", to: d["from"] ?? "" } })}
                className="grid size-10 shrink-0 place-items-center rounded-2xl border border-[var(--t-line)] bg-[var(--t-bg)] text-[var(--t-text)] hover:border-[var(--t-mint)]"
              >
                <ArrowLeftRight className="size-4" />
              </button>
              <label className="min-w-0 flex-1">
                <span className="mb-1 block text-xs text-[var(--t-text2)]">إلى</span>
                <span className="relative block">
                  <MapPin className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-[var(--t-text2)]" />
                  <Input
                    list={`places-${line.key}`}
                    placeholder="الغردقة"
                    aria-label="إلى"
                    value={d["to"] ?? ""}
                    onChange={(e) => setD("to", e.target.value)}
                    className="h-10 rounded-2xl border-[var(--t-line)] bg-[var(--t-bg)] ps-9 font-semibold text-[var(--t-text)] placeholder:text-[var(--t-muted)]"
                  />
                </span>
              </label>
            </div>
            <p className="flex items-center gap-2 text-sm font-bold">
              <span className="grid size-7 place-items-center rounded-full border border-[var(--t-mint)]/50 bg-[var(--t-bg)]">
                <Phone className="size-3.5 text-[var(--t-mint)]" />
              </span>
              شركات النقل
              <span className="font-normal text-[var(--t-text2)]">— اتصل وخد السعر واختار</span>
            </p>
          </div>
        </div>

        <TransportCompanySearch
          companies={allCompanies.data ?? []}
          supplierId={line.supplierId}
          newCompany={line.newCompany}
          onPick={(id) => {
            const c = allCompanies.data?.find((x) => x.party_id === id);
            if (c) pickCompany(c, false);
          }}
          onNew={(c) => update({ newCompany: c, supplierId: "" })}
        />

        {!route.data ? (
          <Loading label="بندوّر على الشركات" />
        ) : companies.length === 0 ? (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-[20px] border border-dashed border-[var(--t-line)] p-3 text-sm text-[var(--t-text2)]">
            مفيش شركات نقل متسجلة — التعاقدات بتضيفها من «إضافة خدمة» أو من هنا.
            <QuickAddCompany
              offer="transport"
              preset={{ from: d["from"] ?? "", to: d["to"] ?? "" }}
              onAdded={(id) => update({ supplierId: id })}
            />
          </div>
        ) : (
          <>
            {/* filter and sort — hidden once a company is picked (only its card stays) */}
            {!picked && (
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="me-1 flex items-center gap-1 text-xs font-semibold text-[var(--t-text2)]">
                  <Filter className="size-3.5" /> فلترة وترتيب
                </span>
                <Chip on={sort === "all"} onClick={() => setSort("all")}>
                  الكل ({companies.length})
                </Chip>
                <Chip
                  on={sort === "fav"}
                  onClick={() => setSort("fav")}
                  icon={<Star className="size-3.5" />}
                >
                  المفضلة
                </Chip>
                <Chip
                  on={sort === "stops"}
                  onClick={() => setSort("stops")}
                  icon={<Bus className="size-3.5" />}
                >
                  الأقل توقفاً
                </Chip>
                <Chip
                  on={sort === "fast"}
                  onClick={() => setSort("fast")}
                  icon={<Zap className="size-3.5" />}
                >
                  الأسرع
                </Chip>
                <QuickAddCompany
                  offer="transport"
                  preset={{ from: d["from"] ?? "", to: d["to"] ?? "" }}
                  onAdded={(id) => update({ supplierId: id })}
                  className="ms-auto"
                />
              </div>
            )}
            {!exact && (from || to) && !picked && (
              <p className="flex items-center gap-1.5 text-xs text-[var(--t-text2)]">
                <Search className="size-3.5" /> مفيش شركة متسجلة على الطريق ده بالظبط — دي كل شركات
                النقل:
              </p>
            )}
            {shown.length === 0 && (
              <p className="rounded-[20px] border border-dashed border-[var(--t-line)] p-3 text-center text-xs text-[var(--t-text2)]">
                مفيش شركات في المفضلة لسه — دوس على النجمة في كارت الشركة.
              </p>
            )}
            <ul className="grid grid-cols-1 gap-2.5 lg:grid-cols-2 [&>li]:min-w-0">
              {shown.map((c) => {
                const on = c.party_id === line.supplierId;
                const all = servicesOf(c).filter((s) => s.kind === "transport");
                const hits = all.filter((r) => transportServes(r, d["from"] ?? "", d["to"] ?? ""));
                const routes = hits.length ? hits : all.slice(0, 1);
                const st = stopsOf(c);
                const times = departures(st.go);
                const starred = fav.includes(c.party_id);
                return (
                  <li key={c.party_id}>
                    <div
                      className={cn(
                        "flex h-full flex-col gap-2.5 rounded-[20px] border bg-gradient-to-b from-[var(--t-surf)] to-[var(--t-bg)] p-3 transition-shadow",
                        on
                          ? "border-[var(--t-glow)] shadow-[0_0_0_1px_var(--t-glow),0_0_22px_-4px_color-mix(in_oklab,var(--t-glow)_45%,transparent)]"
                          : "border-[var(--t-line)] hover:border-[var(--t-mint)]/50",
                      )}
                    >
                      <div className="flex items-start gap-2.5">
                        <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-[var(--t-gold)]/25 text-[var(--t-gold2)]">
                          <Bus className="size-4" />
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className="truncate font-bold leading-snug">
                            <SupplierLink id={c.party_id} name={c.name} newTab />
                          </p>
                          {c.email && (
                            <p
                              dir="ltr"
                              className="truncate text-end text-[11px] text-[var(--t-text2)] rtl:text-start"
                            >
                              {c.email}
                            </p>
                          )}
                        </div>
                        {on && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-[var(--t-mint)] px-2 py-0.5 text-[11px] font-bold text-[var(--t-bg)]">
                            <Check className="size-3" /> مختارة
                          </span>
                        )}
                        <button
                          type="button"
                          aria-pressed={starred}
                          aria-label={
                            starred ? `شيل ${c.name} من المفضلة` : `ضيف ${c.name} للمفضلة`
                          }
                          onClick={() => setFav((f) => toggleFav(f, c.party_id))}
                          className="grid size-7 shrink-0 place-items-center rounded-full text-[var(--t-text2)] hover:text-[var(--t-gold2)]"
                        >
                          <Star
                            className={cn(
                              "size-4",
                              starred && "fill-[var(--t-gold2)] text-[var(--t-gold2)]",
                            )}
                          />
                        </button>
                      </div>

                      <div className="flex gap-3">
                        <div className="min-w-0 flex-1 space-y-1.5">
                          <div className="flex flex-wrap gap-1.5" aria-label={`خطوط ${c.name}`}>
                            {routes.map((r, i) => (
                              <span
                                key={r.id ?? i}
                                className="rounded-full bg-[var(--t-gold)]/35 px-2.5 py-0.5 text-xs font-bold text-[var(--t-gold-ink,#F3E3A0)]"
                              >
                                {transportRouteLabel(r)}
                              </span>
                            ))}
                            {st.go.length > 0 && (
                              <span className="inline-flex items-center gap-1 rounded-full border border-[var(--t-line)] px-2 py-0.5 text-xs text-[var(--t-text2)]">
                                <Bus className="size-3" /> {st.go.length} مواقف
                              </span>
                            )}
                          </div>
                          {st.go.length > 0 && (
                            <ul className="space-y-0.5 text-xs text-[var(--t-text)]/90">
                              {st.go.map((x, i) => (
                                <li key={i} className="flex items-center gap-1.5">
                                  <MapPin className="size-3.5 shrink-0 text-[var(--t-text2)]" />
                                  <span className="min-w-0 truncate">{x.place}</span>
                                </li>
                              ))}
                            </ul>
                          )}
                        </div>
                        {times.length > 0 && (
                          <div className="w-28 shrink-0 self-start rounded-xl border border-[var(--t-line)] bg-[var(--t-surf2)] px-2 py-1.5 text-center">
                            <p className="mb-0.5 flex items-center justify-center gap-1 text-[11px] text-[var(--t-text2)]">
                              <CalendarDays className="size-3.5" /> مواعيد المغادرة
                            </p>
                            {times.map((t) => (
                              <p
                                key={t}
                                dir="ltr"
                                className="text-sm font-semibold leading-5 tabular-nums"
                              >
                                {t}
                              </p>
                            ))}
                          </div>
                        )}
                      </div>

                      <div className="mt-auto flex items-center gap-2">
                        {c.phone ? (
                          <a
                            href={`tel:${c.phone}`}
                            dir="ltr"
                            className="inline-flex h-9 flex-1 items-center justify-center gap-2 rounded-full border border-[var(--t-line)] bg-[var(--t-bg)] px-3 text-sm font-bold tabular-nums hover:border-[var(--t-mint)]/60"
                          >
                            <Phone className="size-4 text-[var(--t-mint)]" /> {c.phone}
                          </a>
                        ) : (
                          <span className="flex-1 text-xs text-[var(--t-text2)]">مفيش تليفون</span>
                        )}
                        <button
                          type="button"
                          onClick={() => pickCompany(c, on)}
                          title={on ? "دوس تاني عشان تلغي الاختيار" : undefined}
                          className={cn(
                            "inline-flex h-9 min-w-24 items-center justify-center gap-1.5 rounded-full px-4 text-sm font-bold",
                            on
                              ? "bg-gradient-to-l from-[var(--t-mint)] to-[var(--t-glow)] text-[var(--t-bg)]"
                              : "border border-[var(--t-line)] bg-[var(--t-bg)] text-[var(--t-text)] hover:border-[var(--t-mint)]/60",
                          )}
                        >
                          {on && <Check className="size-4" />}
                          {on ? "مختارة" : "اختار"}
                        </button>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
            {picked && companies.length > 1 && (
              <button
                type="button"
                onClick={() => update({ supplierId: "" })}
                className="text-xs font-semibold text-[var(--t-mint)] hover:underline"
              >
                إلغاء الاختيار واعرض باقي الشركات ({companies.length - 1})
              </button>
            )}
          </>
        )}
      </div>

      {(line.supplierId || (line.newCompany?.name.trim().length ?? 0) >= 2) && (
        <div
          className="space-y-6 rounded-[24px] border border-[var(--f-line)] bg-[var(--f-bg)] p-4 text-[var(--f-text)] sm:p-6"
          style={{ ...TRIP_LOOK, fontFamily: '"Cairo", "Inter", var(--font-sans)' }}
        >
          {/* 1. trip type and dates */}
          <section className="space-y-4">
            <SecHead
              n={1}
              done={Boolean(line.date)}
              title={`الرحلة${picked ? ` مع ${picked.name}` : line.newCompany?.name.trim() ? ` مع ${line.newCompany.name.trim()}` : ""}`}
            />
            <div className="flex flex-wrap items-end gap-4">
              <div className="flex gap-2" role="radiogroup" aria-label="نوع الرحلة">
                {(
                  [
                    ["one_way", "ذهاب فقط"],
                    ["round", "ذهاب وعودة"],
                  ] as const
                ).map(([k, v]) => {
                  const on = (d["trip"] ?? "one_way") === k;
                  return (
                    <button
                      key={k}
                      type="button"
                      role="radio"
                      aria-checked={on}
                      onClick={() => setD("trip", k)}
                      className={cn(
                        "h-12 rounded-[14px] px-6 text-base font-bold transition-colors",
                        on
                          ? "bg-[var(--f-act)] text-[var(--f-bg)]"
                          : "border border-[var(--f-line)] bg-[var(--f-input)] text-[var(--f-text)] hover:border-[var(--f-act)]",
                      )}
                    >
                      {v}
                    </button>
                  );
                })}
              </div>
              <TripField label="تاريخ الذهاب">
                <FieldBox icon={<CalendarDays className={ICON} />}>
                  <input
                    type="date"
                    dir="ltr"
                    aria-label="تاريخ الذهاب"
                    min={earliestBookDate()}
                    value={line.date}
                    onChange={(e) => update({ date: e.target.value })}
                    className={INPUT}
                  />
                </FieldBox>
              </TripField>
              <TripField label="الدرجة">
                <span className="relative block">
                  <input
                    aria-label="الدرجة"
                    list={`classes-${line.key}`}
                    maxLength={40}
                    placeholder="عادي"
                    className={cn(INPUT, BOX, "w-36 pe-10")}
                    value={d["class"] ?? ""}
                    onChange={(e) => setD("class", e.target.value)}
                  />
                  <ChevronDown className="pointer-events-none absolute end-3 top-1/2 size-5 -translate-y-1/2 text-[var(--f-text2)]" />
                </span>
                <datalist id={`classes-${line.key}`}>
                  {TRANSPORT_CLASSES.map((c) => (
                    <option key={c} value={c} />
                  ))}
                </datalist>
              </TripField>
              {round && (
                <TripField label="تاريخ العودة">
                  <FieldBox icon={<CalendarDays className={ICON} />}>
                    <input
                      type="date"
                      dir="ltr"
                      aria-label="تاريخ العودة"
                      min={line.date}
                      value={d["return_date"] ?? ""}
                      onChange={(e) => setD("return_date", e.target.value)}
                      className={INPUT}
                    />
                  </FieldBox>
                </TripField>
              )}
            </div>
          </section>

          {/* 2. seats and prices */}
          <section className="space-y-4">
            <SecHead n={2} done={t.ready} title="الكراسي والأسعار" />
            <div className="grid grid-cols-2 items-start gap-4 lg:grid-cols-[auto_repeat(3,minmax(0,1fr))_minmax(11rem,auto)]">
              <TripField label="عدد الكراسي">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    aria-label="كرسي أقل"
                    disabled={seats.length <= 1}
                    onClick={() => setSeatCount(seats.length - 1)}
                    className={STEP_BTN}
                  >
                    <Minus className="size-5" strokeWidth={2} />
                  </button>
                  <CountInput
                    value={seats.length}
                    onChange={setSeatCount}
                    min={1}
                    label="عدد الكراسي"
                    className="h-12 w-14 rounded-[14px] border-[var(--f-line)] bg-[var(--f-input)] text-center text-lg font-bold text-[var(--f-text)]"
                  />
                  <button
                    type="button"
                    aria-label="كرسي زيادة"
                    onClick={() => setSeatCount(seats.length + 1)}
                    className={STEP_BTN}
                  >
                    <Plus className="size-5" strokeWidth={2} />
                  </button>
                </div>
              </TripField>
              <PriceField
                label="سعر الكرسي"
                hint={round ? "سعر الشركة · ذهاب وعودة" : "سعر الشركة"}
                icon={<Coins className={GOLD} strokeWidth={2} />}
                value={d["seat_price"] ?? ""}
                onChange={(v) => setD("seat_price", v)}
              />
              <PriceField
                label="الكرسي المتفق عليه"
                hint="(اختياري) — فاضي = سعر الشركة"
                icon={<Handshake className={GOLD} strokeWidth={2} />}
                value={d["seat_cost"] ?? ""}
                placeholder={d["seat_price"] ?? ""}
                onChange={(v) => setD("seat_cost", v)}
              />
              <PriceField
                label="سعر البيع للكرسي"
                hint="للعميل"
                icon={<Tag className={GOLD} strokeWidth={2} />}
                value={d["seat_sell"] ?? ""}
                onChange={(v) => setD("seat_sell", v)}
              />
              <div className="col-span-2 flex items-center gap-3 rounded-[18px] border border-[var(--f-line)] bg-[var(--f-sum)] p-3 lg:col-span-1">
                <div className="min-w-0 flex-1 space-y-0.5">
                  <p className="text-sm font-bold">إجمالي التكلفة</p>
                  <p className="text-xs text-[var(--f-text2)]">{seats.length} كرسي</p>
                  <p className="text-lg font-extrabold tabular-nums" dir="ltr">
                    {t.costN !== null ? formatMoney(t.costN, line.currency) : `— ${line.currency}`}
                  </p>
                  <p className="text-xs text-[var(--f-text2)]">
                    البيع{" "}
                    <b className="tabular-nums text-[var(--f-text)]" dir="ltr">
                      {t.sellN !== null ? formatMoney(t.sellN, line.currency) : "—"}
                    </b>
                    {t.costN !== null && t.sellN !== null && t.sellN < t.costN && (
                      <span className="ms-1.5 text-red-300">· البيع أقل من التكلفة</span>
                    )}
                  </p>
                </div>
                <span className="grid size-12 shrink-0 place-items-center rounded-full bg-[var(--f-badge)]">
                  <Calculator className={GOLD} strokeWidth={2} />
                </span>
              </div>
            </div>
          </section>

          {/* 3. who sits where (optional) */}
          <section className="space-y-4">
            <SecHead
              n={3}
              done={seats.some((n) => n.trim() !== "")}
              title="الكراسي بأسماء مين"
              optional
            />
            <datalist id={`seat-names-${line.key}`}>
              {pax
                .filter((p) => p.name.trim())
                .map((p) => (
                  <option key={p.key} value={p.name.trim()} />
                ))}
            </datalist>
            <ol className="grid grid-cols-1 gap-3 lg:grid-cols-2">
              {seats.map((name, i) => (
                <li key={i} className="flex items-center gap-3">
                  <span className="relative grid size-12 shrink-0 place-items-center rounded-[14px] bg-[var(--f-badge)]">
                    <UserRound className={GOLD} strokeWidth={2} />
                    {seats.length > 1 && (
                      <span className="absolute -top-1 -end-1 grid size-5 place-items-center rounded-full bg-[var(--f-act)] text-[10px] font-bold text-[var(--f-bg)] tabular-nums">
                        {i + 1}
                      </span>
                    )}
                  </span>
                  <input
                    aria-label={`اسم كرسي ${i + 1}`}
                    list={`seat-names-${line.key}`}
                    maxLength={120}
                    placeholder="اسم الراكب"
                    className={cn(INPUT, BOX)}
                    value={name}
                    onChange={(e) => {
                      const next = [...seats];
                      next[i] = e.target.value;
                      update({ seats: next });
                    }}
                  />
                </li>
              ))}
            </ol>
            <p className="text-sm text-[var(--f-text2)]">
              اكتب أي اسم — مش لازم يكون من المسافرين أو العميل.
            </p>
          </section>

          {/* 4. driver and vehicle (optional, owner 2026-11-25) */}
          <section className="space-y-4 rounded-[20px] border border-[var(--f-driver)] p-4 sm:p-5">
            <SecHead
              n={4}
              done={DRIVER_KEYS.some((k) => (d[k] ?? "").trim() !== "")}
              title="بيانات السائق والمركبة"
              optional
            />
            <datalist id={`vehicles-${line.key}`}>
              {VEHICLES.map((v) => (
                <option key={v} value={v} />
              ))}
            </datalist>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <TripField
                label="اسم السائق"
                optional
                icon={<UserRound className={GOLD} strokeWidth={2} />}
              >
                <input
                  aria-label="اسم السائق"
                  maxLength={120}
                  placeholder="اسم السائق"
                  className={cn(INPUT, BOX)}
                  value={d["driver_name"] ?? ""}
                  onChange={(e) => setD("driver_name", e.target.value)}
                />
              </TripField>
              <TripField
                label="رقم تليفون السائق"
                optional
                icon={<Phone className={GOLD} strokeWidth={2} />}
              >
                <input
                  type="tel"
                  dir="ltr"
                  inputMode="tel"
                  aria-label="رقم تليفون السائق"
                  maxLength={30}
                  placeholder="01001234567"
                  className={cn(INPUT, BOX, "text-end tabular-nums rtl:text-right")}
                  value={d["driver_phone"] ?? ""}
                  onChange={(e) => setD("driver_phone", e.target.value)}
                />
              </TripField>
              <TripField
                label="نوع السيارة"
                optional
                icon={<BusFront className={GOLD} strokeWidth={2} />}
              >
                <span className="relative block">
                  <input
                    aria-label="نوع السيارة"
                    list={`vehicles-${line.key}`}
                    maxLength={60}
                    placeholder="اختر نوع السيارة"
                    className={cn(INPUT, BOX, "pe-10")}
                    value={d["vehicle_type"] ?? ""}
                    onChange={(e) => setD("vehicle_type", e.target.value)}
                  />
                  <ChevronDown className="pointer-events-none absolute end-3 top-1/2 size-5 -translate-y-1/2 text-[var(--f-text2)]" />
                </span>
              </TripField>
              <div className="lg:border-s lg:border-[var(--f-line)] lg:ps-4">
                <TripField
                  label="رقم تليفون المسؤول"
                  optional
                  icon={<Headset className={GOLD} strokeWidth={2} />}
                >
                  <input
                    type="tel"
                    dir="ltr"
                    inputMode="tel"
                    aria-label="رقم تليفون المسؤول"
                    maxLength={30}
                    placeholder="01001234567"
                    className={cn(INPUT, BOX, "text-end tabular-nums rtl:text-right")}
                    value={d["supervisor_phone"] ?? ""}
                    onChange={(e) => setD("supervisor_phone", e.target.value)}
                  />
                </TripField>
              </div>
            </div>
          </section>

          {/* 5. where and when it leaves */}
          <section className="space-y-4">
            <SecHead
              n={5}
              done={Boolean(d["go_place"] && d["go_time"])}
              title="مكان التحرك ومكان الوصول"
            />
            <Pickup
              label={`التحرك من ${d["from"] || "…"}`}
              place={d["go_place"] ?? ""}
              time={d["go_time"] ?? ""}
              onPlace={(v) => setD("go_place", v)}
              onTime={(v) => update({ details: { go_time: v, time: v } })}
              options={stops.go}
              onPick={(t) =>
                update({ details: { go_place: t.place, go_time: t.time, time: t.time } })
              }
              placeholder="مدينة نصر — ميدان الحجاز"
              arrive={d["go_arrive"] ?? ""}
              onArrive={(v) => setD("go_arrive", v)}
              arriveLabel={`الوصول في ${d["to"] || "…"}`}
              arrivePlaceholder="الغردقة — فندق العميل / موقف الشركة"
            />
            {round && (
              <Pickup
                label={`العودة — التحرك من ${d["to"] || "…"}`}
                place={d["back_place"] ?? ""}
                time={d["back_time"] ?? ""}
                onPlace={(v) => setD("back_place", v)}
                onTime={(v) => setD("back_time", v)}
                options={stops.back}
                onPick={(t) => update({ details: { back_place: t.place, back_time: t.time } })}
                placeholder="الغردقة — موقف الشركة بالدهار"
                arrive={d["back_arrive"] ?? ""}
                onArrive={(v) => setD("back_arrive", v)}
                arriveLabel={`الوصول في ${d["from"] || "…"}`}
                arrivePlaceholder="القاهرة — التحرير"
              />
            )}
          </section>

          {/* 6. the supplier confirmed */}
          <section className="flex flex-wrap items-center gap-4 rounded-[20px] border border-dashed border-[var(--f-line)] p-4">
            <label className="flex cursor-pointer items-center gap-2 text-base font-bold">
              <input
                type="checkbox"
                className="size-5 accent-[var(--t-mint)]"
                checked={confirmed}
                onChange={(e) =>
                  onChange(
                    e.target.checked
                      ? {
                          ...line,
                          supplierConfirmed: true,
                          confirmationNo: line.confirmationNo ?? "",
                        }
                      : { ...line, supplierConfirmed: false, confirmationNo: "" },
                  )
                }
              />
              تأكد من المورد
              <Info className="size-4 text-[var(--f-text2)]" strokeWidth={2} />
            </label>
            <input
              aria-label="رقم تأكيد الحجز من المورد"
              placeholder="رقم التأكيد (اختياري)"
              dir="ltr"
              maxLength={80}
              className={cn(INPUT, BOX, "w-full max-w-72 tabular-nums")}
              value={line.confirmationNo ?? ""}
              onChange={(e) =>
                onChange({
                  ...line,
                  supplierConfirmed: line.supplierConfirmed || e.target.value.trim() !== "",
                  confirmationNo: e.target.value,
                })
              }
            />
            <p className="text-sm text-[var(--f-text2)]">لو مش متأكد سيبه — يفضل «مستني المورد».</p>
          </section>
        </div>
      )}
    </div>
  );
}

/** The owner's palette for the trip form (2026-11-25). */
const TRIP_LOOK = {
  "--f-bg": "#141414",
  "--f-input": "#141414",
  "--f-sum": "#1F1F1F",
  "--f-line": "#404040",
  "--f-driver": "#FF6A3D",
  "--f-act": "#FF6A3D",
  "--f-gold": "#FFC342",
  "--f-badge": "#303C25",
  "--f-text": "#F8F8F8",
  "--f-text2": "#A8A8A8",
} as CSSProperties;
const ICON = "size-[22px] shrink-0 text-[var(--f-text2)]";
const GOLD = "size-[22px] shrink-0 text-[var(--f-gold)]";
const BOX =
  "h-12 w-full rounded-[14px] border border-[var(--f-line)] bg-[var(--f-input)] px-4 focus:border-[var(--f-act)]";
const INPUT =
  "min-w-0 bg-transparent text-base text-[var(--f-text)] outline-none placeholder:text-[var(--f-text2)]/70 [color-scheme:dark]";
const STEP_BTN =
  "grid size-12 place-items-center rounded-[14px] border border-[var(--f-line)] bg-[var(--f-input)] text-[var(--f-text)] hover:border-[var(--f-act)] disabled:opacity-40";
export const DRIVER_KEYS = [
  "driver_name",
  "driver_phone",
  "vehicle_type",
  "supervisor_phone",
] as const;
const VEHICLES = ["ميكروباص", "هاي إس", "ميني باص", "باص", "سيارة 7 راكب", "سيارة ملاكي"];
/** the class of the ride (owner 2026-11-25: «عادي · VIP · بيزنس»; another can be typed) */
export const TRANSPORT_CLASSES = ["عادي", "VIP", "بيزنس"];

function SecHead({
  n,
  done,
  title,
  optional,
}: {
  n?: number;
  done: boolean;
  title: string;
  optional?: boolean;
}) {
  return (
    <h4 className="flex items-center gap-2.5 text-lg font-extrabold">
      <span
        className={cn(
          "grid size-8 shrink-0 place-items-center rounded-full text-sm font-bold",
          done
            ? "bg-[var(--f-act)] text-[var(--f-bg)]"
            : "border border-[var(--f-line)] text-[var(--f-text2)]",
        )}
      >
        {done ? <Check className="size-[18px]" strokeWidth={2.5} /> : n}
      </span>
      {title}
      {optional && <span className="text-base font-normal text-[var(--f-text2)]">(اختياري)</span>}
    </h4>
  );
}

function TripField({
  label,
  optional,
  icon,
  children,
}: {
  label: string;
  optional?: boolean;
  icon?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="min-w-0 space-y-2">
      <p className="flex items-center gap-1.5 text-base font-bold">
        {icon}
        {label}
        {optional && <span className="text-sm font-normal text-[var(--f-text2)]">(اختياري)</span>}
      </p>
      {children}
    </div>
  );
}

function FieldBox({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return (
    <span className="flex h-12 items-center gap-3 rounded-[14px] border border-[var(--f-line)] bg-[var(--f-input)] px-4 focus-within:border-[var(--f-act)]">
      {children}
      {icon}
    </span>
  );
}

function PriceField({
  label,
  hint,
  icon,
  value,
  placeholder,
  onChange,
}: {
  label: string;
  hint: string;
  icon: ReactNode;
  value: string;
  placeholder?: string;
  onChange: (v: string) => void;
}) {
  return (
    <TripField label={label}>
      <span className="flex h-12 items-center gap-3 rounded-[14px] border border-[var(--f-line)] bg-[var(--f-input)] px-4 focus-within:border-[var(--f-act)]">
        {icon}
        <input
          type="number"
          dir="ltr"
          min={0}
          step="0.01"
          inputMode="decimal"
          aria-label={label}
          className={cn(INPUT, "w-full tabular-nums")}
          value={value}
          placeholder={placeholder}
          onChange={(e) => onChange(e.target.value)}
        />
      </span>
      <span className="block text-sm text-[var(--f-text2)]">{hint}</span>
    </TripField>
  );
}

function Pickup({
  label,
  place,
  time,
  onPlace,
  onTime,
  options,
  onPick,
  placeholder,
  arrive,
  onArrive,
  arriveLabel,
  arrivePlaceholder,
}: {
  label: string;
  place: string;
  time: string;
  onPlace: (v: string) => void;
  onTime: (v: string) => void;
  options: TransportStop[];
  onPick: (t: TransportStop) => void;
  placeholder: string;
  /** where it arrives (owner 2026-11-28: «مكان التحرك ومكان الوصول» instead of «مكان الاستلام») */
  arrive: string;
  onArrive: (v: string) => void;
  arriveLabel: string;
  arrivePlaceholder: string;
}) {
  const known = options.findIndex((t) => t.place === place);
  // the company's own pickup points come first; typing is only for a place it didn't register
  const [other, setOther] = useState(false);
  const typing = options.length === 0 || other || (place !== "" && known < 0);
  return (
    <div className="space-y-2 rounded-[20px] border border-[var(--f-line)] p-3">
      <div className="grid grid-cols-1 items-center gap-3 sm:grid-cols-[auto_minmax(0,1fr)_11rem]">
        <p className="flex h-12 items-center gap-2 rounded-[14px] border border-[var(--f-line)] bg-[var(--f-input)] px-4 text-base font-bold">
          <ArrowLeft className="size-[22px] text-[var(--f-act)] ltr:rotate-180" strokeWidth={2} />
          {label}
        </p>
        {typing ? (
          <label className="relative block">
            <span className="sr-only">مكان التحرك</span>
            <MapPin className="pointer-events-none absolute end-4 top-1/2 size-5 -translate-y-1/2 text-[var(--f-text2)]" />
            <input
              aria-label={`مكان ${label}`}
              className={cn(INPUT, BOX, "pe-11")}
              maxLength={150}
              placeholder={placeholder}
              value={place}
              onChange={(e) => onPlace(e.target.value)}
            />
          </label>
        ) : (
          <span className="relative block">
            <select
              aria-label={`مكان ${label}`}
              className={cn(INPUT, BOX, "appearance-none pe-11 font-semibold")}
              value={known >= 0 ? String(known) : ""}
              onChange={(e) => {
                if (e.target.value === "other") {
                  setOther(true);
                  onPlace("");
                  return;
                }
                const t = options[Number(e.target.value)];
                if (t) onPick(t);
              }}
            >
              <option value="" disabled>
                اختار موقف الشركة…
              </option>
              {options.map((t, i) => (
                <option key={i} value={i}>
                  {t.place}
                  {t.time ? ` — ${t.time}` : ""}
                </option>
              ))}
              <option value="other">مكان تاني (اكتبه)</option>
            </select>
            <ChevronDown className="pointer-events-none absolute end-4 top-1/2 size-5 -translate-y-1/2 text-[var(--f-text2)]" />
          </span>
        )}
        <span className="flex h-12 items-center gap-2 rounded-[14px] border border-[var(--f-line)] bg-[var(--f-input)] px-4 focus-within:border-[var(--f-act)]">
          <input
            type="time"
            dir="ltr"
            aria-label={`ساعة ${label}`}
            className={cn(INPUT, "w-full font-bold tabular-nums")}
            value={time}
            onChange={(e) => onTime(e.target.value)}
          />
          <Clock className="size-[22px] shrink-0 text-[var(--f-text2)]" strokeWidth={2} />
        </span>
      </div>
      <div className="grid grid-cols-1 items-center gap-3 sm:grid-cols-[auto_minmax(0,1fr)]">
        <p className="flex h-12 items-center gap-2 rounded-[14px] border border-[var(--f-line)] bg-[var(--f-input)] px-4 text-base font-bold">
          <MapPin className="size-[22px] text-[var(--f-act)]" strokeWidth={2} />
          {arriveLabel}
        </p>
        <label className="relative block">
          <span className="sr-only">مكان الوصول</span>
          <MapPin className="pointer-events-none absolute end-4 top-1/2 size-5 -translate-y-1/2 text-[var(--f-text2)]" />
          <input
            aria-label={`مكان ${arriveLabel}`}
            className={cn(INPUT, BOX, "pe-11")}
            maxLength={150}
            placeholder={arrivePlaceholder}
            value={arrive}
            onChange={(e) => onArrive(e.target.value)}
          />
        </label>
      </div>
      {options.length === 0 ? (
        <p className="text-xs text-[var(--f-text2)]">
          الشركة مالهاش مواقف متسجلة للطريق ده — ضيفها مرة واحدة من{" "}
          <Link to="/service-suppliers" className="text-[var(--f-act)] hover:underline">
            موردو الخدمات
          </Link>{" "}
          وهتظهر هنا للاختيار.
        </p>
      ) : (
        typing && (
          <button
            type="button"
            className="text-xs text-[var(--f-act)] hover:underline"
            onClick={() => {
              setOther(false);
              const t = options[0];
              if (t) onPick(t);
            }}
          >
            ارجع لمواقف الشركة
          </button>
        )
      )}
    </div>
  );
}
