// Outside transport in «حجز جديد», made for the phone call: route → the companies that run it
// (cards with a call button) → one way / round trip → seat prices → who sits where → pickup points.
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import {
  ArrowLeftRight,
  ArrowRight,
  Bus,
  Check,
  MapPin,
  Minus,
  Phone,
  Plus,
  Search,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Loading, NativeSelect } from "@/components/app/ui";
import { useDebounced } from "@/features/master-data/components";
import { destinationsQuery, governoratesQuery } from "@/features/master-data/api";
import { formatMoney, todayIso } from "@/features/operations/model";
import { serviceSuppliersQuery, servicesOf } from "@/features/hotel-bookings/api";
import { routeServes, routeStops, transportTotals, type Pax, type ServiceLine } from "./model";
import type { TransportStop } from "@/features/hotel-bookings/api";

type D = Record<string, string>;

const Label = ({ children }: { children: React.ReactNode }) => (
  <span className="mb-1 block text-[0.8rem] font-medium text-foreground/80">{children}</span>
);

function Step({
  n,
  title,
  children,
  done,
}: {
  n: number;
  title: string;
  children: React.ReactNode;
  done?: boolean;
}) {
  return (
    <div className="relative ps-9">
      <span
        className={cn(
          "absolute start-0 top-0 grid size-6 place-items-center rounded-full text-xs font-bold",
          done ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground",
        )}
      >
        {done ? <Check className="size-3.5" /> : n}
      </span>
      <p className="mb-2 text-sm font-semibold leading-6">{title}</p>
      {children}
    </div>
  );
}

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
    const k = Math.max(1, Math.min(99, n));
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
      <Step n={1} title="الطريق" done={Boolean(d["from"] && d["to"])}>
        <datalist id={`places-${line.key}`}>
          {places.map((p) => (
            <option key={p} value={p} />
          ))}
        </datalist>
        <div className="flex flex-wrap items-end gap-2">
          <label className="min-w-36 flex-1">
            <Label>من</Label>
            <Input
              list={`places-${line.key}`}
              placeholder="القاهرة"
              aria-label="من"
              value={d["from"] ?? ""}
              onChange={(e) => setD("from", e.target.value)}
            />
          </label>
          <Button
            type="button"
            size="icon"
            variant="outline"
            className="mb-0.5 size-9"
            aria-label="اعكس الاتجاه"
            onClick={() => update({ details: { from: d["to"] ?? "", to: d["from"] ?? "" } })}
          >
            <ArrowLeftRight className="size-4" />
          </Button>
          <label className="min-w-36 flex-1">
            <Label>إلى</Label>
            <Input
              list={`places-${line.key}`}
              placeholder="الغردقة"
              aria-label="إلى"
              value={d["to"] ?? ""}
              onChange={(e) => setD("to", e.target.value)}
            />
          </label>
        </div>
      </Step>

      <Step n={2} title="شركات النقل — اتصل وخد السعر واختار" done={Boolean(line.supplierId)}>
        {!route.data ? (
          <Loading label="بندوّر على الشركات" />
        ) : companies.length === 0 ? (
          <p className="rounded-lg border border-dashed p-4 text-center text-sm text-muted-foreground">
            مفيش شركات نقل متسجلة — ضيفها من «موردو الخدمات».
          </p>
        ) : (
          <>
            {!exact && (from || to) && (
              <p className="mb-2 flex items-center gap-1.5 text-xs text-muted-foreground">
                <Search className="size-3.5" /> مفيش شركة متسجلة على الطريق ده بالظبط — دي كل شركات
                النقل:
              </p>
            )}
            <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2 [&>li]:min-w-0">
              {companies.map((c) => {
                const on = c.party_id === line.supplierId;
                const routes = servicesOf(c).filter(
                  (s) => s.kind === "transport" && (s.route_from || s.route_to),
                );
                const st = stopsOf(c);
                return (
                  <li key={c.party_id}>
                    <div
                      className={cn(
                        "flex h-full flex-col gap-2 rounded-xl border p-3 transition-colors",
                        on
                          ? "border-primary bg-primary/6 ring-1 ring-primary/40"
                          : "hover:border-primary/40",
                      )}
                    >
                      <div className="flex items-start gap-2">
                        <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-amber-500/14 text-amber-700 dark:text-amber-300">
                          <Bus className="size-4" />
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className="font-semibold leading-snug">{c.name}</p>
                          {c.email && (
                            <p
                              dir="ltr"
                              className="truncate text-end text-[11px] text-muted-foreground rtl:text-start"
                            >
                              {c.email}
                            </p>
                          )}
                        </div>
                        {on && <Check className="size-5 shrink-0 text-primary" />}
                      </div>
                      {routes.length > 0 && (
                        <ul className="flex flex-wrap gap-1" aria-label={`خطوط ${c.name}`}>
                          {routes.map((r, i) => {
                            const hit = routeServes(r, d["from"] ?? "", d["to"] ?? "");
                            return (
                              <li
                                key={r.id ?? i}
                                className={cn(
                                  "rounded-md px-2 py-0.5 text-xs",
                                  hit
                                    ? "bg-amber-500/16 font-medium text-amber-800 dark:text-amber-200"
                                    : "bg-muted text-muted-foreground",
                                )}
                              >
                                {r.route_from} ← {r.route_to}
                                {(r.stops ?? []).length > 0 && (
                                  <span className="ms-1 opacity-70">
                                    · {(r.stops ?? []).length} مواقف
                                  </span>
                                )}
                              </li>
                            );
                          })}
                        </ul>
                      )}
                      {st.go.length > 0 && (
                        <ul className="space-y-0.5 text-[11px] text-muted-foreground">
                          {st.go.map((x, i) => (
                            <li key={i} className="flex items-center gap-1">
                              <MapPin className="size-3 shrink-0" />
                              <span className="min-w-0 flex-1 truncate">{x.place}</span>
                              {x.time && (
                                <span
                                  dir="ltr"
                                  className="font-medium tabular-nums text-foreground/70"
                                >
                                  {x.time}
                                </span>
                              )}
                            </li>
                          ))}
                        </ul>
                      )}
                      <div className="mt-auto flex items-center gap-2">
                        {c.phone ? (
                          <a
                            href={`tel:${c.phone}`}
                            dir="ltr"
                            className="inline-flex h-8 flex-1 items-center justify-center gap-1.5 rounded-md border bg-background px-2 text-sm font-medium tabular-nums hover:bg-muted"
                          >
                            <Phone className="size-3.5 text-primary" /> {c.phone}
                          </a>
                        ) : (
                          <span className="flex-1 text-xs text-muted-foreground">مفيش تليفون</span>
                        )}
                        <Button
                          type="button"
                          size="sm"
                          variant={on ? "default" : "outline"}
                          onClick={() => pickCompany(c, on)}
                        >
                          {on ? "مختارة" : "اختار"}
                        </Button>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </Step>

      {line.supplierId && (
        <>
          <Step
            n={3}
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

          <Step n={4} title="الكراسي والأسعار" done={t.ready}>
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
                  <span className="w-8 text-center font-semibold tabular-nums">{seats.length}</span>
                  <Button
                    type="button"
                    size="icon"
                    variant="outline"
                    className="size-9"
                    aria-label="كرسي زيادة"
                    disabled={seats.length >= 99}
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

          <Step n={5} title="الكراسي بأسماء مين" done={seats.every((n) => n.trim() !== "")}>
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

          <Step n={6} title="مكان وميعاد التحرك" done={Boolean(d["go_place"] && d["go_time"])}>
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

function Money({
  label,
  hint,
  value,
  placeholder,
  onChange,
}: {
  label: string;
  hint: string;
  value: string;
  placeholder?: string;
  onChange: (v: string) => void;
}) {
  return (
    <label>
      <Label>{label}</Label>
      <Input
        type="number"
        dir="ltr"
        min={0}
        step="0.01"
        inputMode="decimal"
        aria-label={label}
        className="tabular-nums"
        value={value}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
      />
      <span className="mt-1 block text-[11px] text-muted-foreground">{hint}</span>
    </label>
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
