// Outside transport in «حجز جديد», made for the phone call: route → the companies that run it
// (cards with a call button) → one way / round trip → seat prices → who sits where → pickup points.
import { SupplierLink } from "@/features/suppliers/SupplierLink";
import { QuickAddCompany } from "@/features/suppliers/CompanyForm";
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import {
  ArrowLeftRight,
  ArrowRight,
  Bus,
  CalendarDays,
  Check,
  Filter,
  MapPin,
  Minus,
  Phone,
  Plus,
  Search,
  Star,
  Zap,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Loading, NativeSelect } from "@/components/app/ui";
import { useDebounced } from "@/features/master-data/components";
import { destinationsQuery, governoratesQuery } from "@/features/master-data/api";
import { formatMoney, todayIso } from "@/features/operations/model";
import { serviceSuppliersQuery, servicesOf } from "@/features/hotel-bookings/api";
import { routeServes, routeStops, transportTotals, type Pax, type ServiceLine, onlyPicked } from "./model";
import type { TransportStop } from "@/features/hotel-bookings/api";
import { Label, Money, Step } from "./trip-parts";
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
  const update = (patch: { details?: D; supplierId?: string; date?: string; seats?: string[] }) => {
    const next: ServiceLine = {
      ...line,
      ...(patch.supplierId !== undefined ? { supplierId: patch.supplierId } : {}),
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
  const exact = Boolean(route.data && route.data.length > 0);
  const picked =
    companies.find((c) => c.party_id === line.supplierId) ??
    route.data?.find((c) => c.party_id === line.supplierId);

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

  return (
    <div className="space-y-5">
      <div className="space-y-3 text-[var(--t-text)]" style={TRANSPORT_LOOK}>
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
                <Chip on={sort === "fav"} onClick={() => setSort("fav")} icon={<Star className="size-3.5" />}>
                  المفضلة
                </Chip>
                <Chip on={sort === "stops"} onClick={() => setSort("stops")} icon={<Bus className="size-3.5" />}>
                  الأقل توقفاً
                </Chip>
                <Chip on={sort === "fast"} onClick={() => setSort("fast")} icon={<Zap className="size-3.5" />}>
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
                const all = servicesOf(c).filter(
                  (s) => s.kind === "transport" && (s.route_from || s.route_to),
                );
                const hits = all.filter((r) => routeServes(r, d["from"] ?? "", d["to"] ?? ""));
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
                          ? "border-[var(--t-glow)] shadow-[0_0_0_1px_var(--t-glow),0_0_22px_-4px_rgba(19,215,197,0.45)]"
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
                            <p dir="ltr" className="truncate text-end text-[11px] text-[var(--t-text2)] rtl:text-start">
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
                          aria-label={starred ? `شيل ${c.name} من المفضلة` : `ضيف ${c.name} للمفضلة`}
                          onClick={() => setFav((f) => toggleFav(f, c.party_id))}
                          className="grid size-7 shrink-0 place-items-center rounded-full text-[var(--t-text2)] hover:text-[var(--t-gold2)]"
                        >
                          <Star className={cn("size-4", starred && "fill-[var(--t-gold2)] text-[var(--t-gold2)]")} />
                        </button>
                      </div>

                      <div className="flex gap-3">
                        <div className="min-w-0 flex-1 space-y-1.5">
                          <div className="flex flex-wrap gap-1.5" aria-label={`خطوط ${c.name}`}>
                            {routes.map((r, i) => (
                              <span
                                key={r.id ?? i}
                                className="rounded-full bg-[var(--t-gold)]/35 px-2.5 py-0.5 text-xs font-bold text-[#F3E3A0]"
                              >
                                {r.route_from} ← {r.route_to}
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
                              <p key={t} dir="ltr" className="text-sm font-semibold leading-5 tabular-nums">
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

      {line.supplierId && (
        <>
          <Step
            n={1}
            title={`الرحلة${picked ? ` مع ${picked.name}` : ""}`}
            done={Boolean(line.date)}
          >
            <div className="flex flex-wrap items-end gap-3">
              <div
                className="inline-flex h-9 rounded-md border p-0.5 text-sm"
                role="radiogroup"
                aria-label="نوع الرحلة"
              >
                {(
                  [
                    ["one_way", "ذهاب بس"],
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
                      "rounded px-3",
                      (d["trip"] ?? "one_way") === k
                        ? "bg-primary text-primary-foreground"
                        : "hover:bg-muted",
                    )}
                  >
                    {v}
                  </button>
                ))}
              </div>
              <label>
                <Label>تاريخ الذهاب</Label>
                <Input
                  type="date"
                  dir="ltr"
                  aria-label="تاريخ الذهاب"
                  min={todayIso()}
                  value={line.date}
                  onChange={(e) => update({ date: e.target.value })}
                />
              </label>
              {round && (
                <label>
                  <Label>تاريخ العودة</Label>
                  <Input
                    type="date"
                    dir="ltr"
                    aria-label="تاريخ العودة"
                    min={line.date}
                    value={d["return_date"] ?? ""}
                    onChange={(e) => setD("return_date", e.target.value)}
                  />
                </label>
              )}
            </div>
          </Step>

          <Step n={2} title="الكراسي والأسعار" done={t.ready}>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
              <label>
                <Label>عدد الكراسي</Label>
                <div className="flex h-9 items-center gap-1">
                  <Button
                    type="button"
                    size="icon"
                    variant="outline"
                    className="size-9"
                    aria-label="كرسي أقل"
                    disabled={seats.length <= 1}
                    onClick={() => setSeatCount(seats.length - 1)}
                  >
                    <Minus className="size-4" />
                  </Button>
                  <CountInput
                    value={seats.length}
                    onChange={setSeatCount}
                    min={1}
                    label="عدد الكراسي"
                    className="h-9"
                  />
                  <Button
                    type="button"
                    size="icon"
                    variant="outline"
                    className="size-9"
                    aria-label="كرسي زيادة"
                    onClick={() => setSeatCount(seats.length + 1)}
                  >
                    <Plus className="size-4" />
                  </Button>
                </div>
              </label>
              <Money
                label="سعر الكرسي"
                hint={round ? "سعر الشركة · ذهاب وعودة" : "سعر الشركة"}
                value={d["seat_price"] ?? ""}
                onChange={(v) => setD("seat_price", v)}
              />
              <Money
                label="الكرسي المتفق عليه"
                hint="فاضي = سعر الشركة"
                value={d["seat_cost"] ?? ""}
                placeholder={d["seat_price"] ?? ""}
                onChange={(v) => setD("seat_cost", v)}
              />
              <Money
                label="سعر البيع للكرسي"
                hint="للعميل"
                value={d["seat_sell"] ?? ""}
                onChange={(v) => setD("seat_sell", v)}
              />
              <div className="col-span-2 rounded-lg bg-muted/60 px-3 py-2 sm:col-span-1">
                <p className="text-xs text-muted-foreground">{seats.length} كرسي</p>
                <p className="text-xs tabular-nums">
                  تكلفة {t.costN !== null ? formatMoney(t.costN, line.currency) : "—"}
                </p>
                <p className="font-semibold tabular-nums">
                  بيع {t.sellN !== null ? formatMoney(t.sellN, line.currency) : "—"}
                </p>
                {t.costN !== null && t.sellN !== null && (
                  <p
                    className={cn(
                      "text-xs tabular-nums",
                      t.sellN - t.costN >= 0 ? "text-good" : "text-bad",
                    )}
                  >
                    ربح {formatMoney(t.sellN - t.costN, line.currency)}
                  </p>
                )}
              </div>
            </div>
          </Step>

          <Step
            n={3}
            title="الكراسي بأسماء مين (اختياري)"
            done={seats.some((n) => n.trim() !== "")}
          >
            <datalist id={`seat-names-${line.key}`}>
              {pax
                .filter((p) => p.name.trim())
                .map((p) => (
                  <option key={p.key} value={p.name.trim()} />
                ))}
            </datalist>
            <ol className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {seats.map((name, i) => (
                <li key={i} className="flex items-center gap-2">
                  <span className="grid size-8 shrink-0 place-items-center rounded-md bg-amber-500/14 text-xs font-bold text-amber-800 tabular-nums dark:text-amber-200">
                    {i + 1}
                  </span>
                  <Input
                    aria-label={`اسم كرسي ${i + 1}`}
                    list={`seat-names-${line.key}`}
                    maxLength={120}
                    placeholder="اسم الراكب"
                    className="h-9"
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
            <p className="mt-1 text-xs text-muted-foreground">
              اكتب أي اسم — مش لازم يكون من المسافرين أو العميل.
            </p>
          </Step>

          <Step n={4} title="مكان وميعاد التحرك" done={Boolean(d["go_place"] && d["go_time"])}>
            <div className="space-y-2">
              <Pickup
                label={`الذهاب — من ${d["from"] || "…"}`}
                place={d["go_place"] ?? ""}
                time={d["go_time"] ?? ""}
                onPlace={(v) => setD("go_place", v)}
                onTime={(v) => update({ details: { go_time: v, time: v } })}
                options={stops.go}
                onPick={(t) =>
                  update({ details: { go_place: t.place, go_time: t.time, time: t.time } })
                }
                placeholder="مدينة نصر — ميدان الحجاز"
              />
              {round && (
                <Pickup
                  label={`العودة — من ${d["to"] || "…"}`}
                  place={d["back_place"] ?? ""}
                  time={d["back_time"] ?? ""}
                  onPlace={(v) => setD("back_place", v)}
                  onTime={(v) => setD("back_time", v)}
                  options={stops.back}
                  onPick={(t) => update({ details: { back_place: t.place, back_time: t.time } })}
                  placeholder="الغردقة — موقف الشركة بالدهار"
                />
              )}
            </div>
          </Step>
        </>
      )}
    </div>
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
}: {
  label: string;
  place: string;
  time: string;
  onPlace: (v: string) => void;
  onTime: (v: string) => void;
  options: TransportStop[];
  onPick: (t: TransportStop) => void;
  placeholder: string;
}) {
  const known = options.findIndex((t) => t.place === place);
  // the company's own pickup points come first; typing is only for a place it didn't register
  const [other, setOther] = useState(false);
  const typing = options.length === 0 || other || (place !== "" && known < 0);
  return (
    <div className="space-y-1.5 rounded-lg border border-dashed p-2.5">
      <div className="grid grid-cols-[minmax(0,1fr)_7.5rem] items-end gap-2 sm:grid-cols-[10rem_minmax(0,1fr)_8rem]">
        <p className="col-span-2 flex items-center gap-1.5 text-sm font-medium sm:col-span-1 sm:self-center">
          <ArrowRight className="size-4 text-primary rtl:rotate-180" /> {label}
        </p>
        {typing ? (
          <label className="relative block">
            <span className="sr-only">مكان التحرك</span>
            <MapPin className="pointer-events-none absolute end-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              aria-label={`مكان ${label}`}
              className="pe-8"
              maxLength={150}
              placeholder={placeholder}
              value={place}
              onChange={(e) => onPlace(e.target.value)}
            />
          </label>
        ) : (
          <NativeSelect
            aria-label={`مكان ${label}`}
            className="h-9"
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
          </NativeSelect>
        )}
        <label className="relative block">
          <span className="sr-only">الساعة</span>
          <Input
            type="time"
            dir="ltr"
            aria-label={`ساعة ${label}`}
            value={time}
            onChange={(e) => onTime(e.target.value)}
          />
        </label>
      </div>
      {options.length === 0 ? (
        <p className="text-[11px] text-muted-foreground">
          الشركة مالهاش مواقف متسجلة للطريق ده — ضيفها مرة واحدة من{" "}
          <Link to="/service-suppliers" className="text-primary hover:underline">
            موردو الخدمات
          </Link>{" "}
          وهتظهر هنا للاختيار.
        </p>
      ) : (
        typing && (
          <button
            type="button"
            className="text-[11px] text-primary hover:underline"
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
