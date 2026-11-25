// Outside flight in «حجز جديد», made for the phone call like transport: route → the ticketing
// companies (cards with a call button) → one way / round trip → flight details → ticket prices →
// a passport name per ticket.
import { SupplierLink } from "@/features/suppliers/SupplierLink";
import { QuickAddCompany } from "@/features/suppliers/CompanyForm";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowLeftRight,
  Check,
  Minus,
  Phone,
  Plane,
  PlaneLanding,
  PlaneTakeoff,
  Plus,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Loading, NativeSelect } from "@/components/app/ui";
import { formatMoney, todayIso } from "@/features/operations/model";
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
import { Label, Money, Step } from "./trip-parts";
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
    <div className="col-span-2 flex flex-wrap gap-1.5 sm:col-span-4" role="radiogroup">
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
              "rounded-lg border px-2.5 py-1.5 text-start text-xs transition-colors",
              on
                ? "border-primary bg-primary text-primary-foreground"
                : ok
                  ? "hover:border-primary/50 hover:bg-primary/5"
                  : "cursor-not-allowed opacity-45",
            )}
          >
            <span dir="auto" className="block font-semibold">
              {flightText(f)}
            </span>
            <span className={cn("block", on ? "opacity-80" : "text-muted-foreground")}>
              {daysText(f.days)}
              {!ok && " — مش اليوم ده"}
            </span>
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
  const field = (
    k: string,
    label: string,
    opts: { ph?: string; ltr?: boolean; type?: string; list?: string } = {},
  ) => (
    <label>
      <Label>{label}</Label>
      <Input
        aria-label={label}
        type={opts.type ?? "text"}
        dir={opts.ltr ? "ltr" : undefined}
        list={opts.list}
        placeholder={opts.ph}
        maxLength={80}
        value={d[k] ?? ""}
        onChange={(e) => setD(k, e.target.value)}
      />
    </label>
  );

  return (
    <div className="space-y-5">
      <Step n={1} title="خط الطيران" done={Boolean(d["from"] && d["to"])}>
        <datalist id={`airports-${line.key}`}>
          {AIRPORTS.map((a) => (
            <option key={a} value={a} />
          ))}
        </datalist>
        <div className="flex flex-wrap items-end gap-2">
          <label className="min-w-36 flex-1">
            <Label>من مطار</Label>
            <Input
              list={`airports-${line.key}`}
              placeholder="القاهرة (CAI)"
              aria-label="من مطار"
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
            <Label>إلى مطار</Label>
            <Input
              list={`airports-${line.key}`}
              placeholder="جدة (JED)"
              aria-label="إلى مطار"
              value={d["to"] ?? ""}
              onChange={(e) => setD("to", e.target.value)}
            />
          </label>
        </div>
      </Step>

      <Step
        n={2}
        title="شركات الطيران والحجز — اتصل وخد السعر واختار"
        done={Boolean(line.supplierId)}
      >
        <QuickAddCompany
          offer="flight"
          preset={{ from: d["from"] ?? "", to: d["to"] ?? "" }}
          onAdded={(id) => update({ supplierId: id })}
          className="mb-2"
        />
        {!companies.data ? (
          <Loading label="بندوّر على الشركات" />
        ) : companies.data.length === 0 ? (
          <p className="rounded-lg border border-dashed p-4 text-center text-sm text-muted-foreground">
            مفيش شركات طيران متسجلة — التعاقدات بتضيفها من «إضافة خدمة» أو زرار «شركة مش موجودة».
          </p>
        ) : (
          <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2 [&>li]:min-w-0">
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
                      <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-sky-500/12 text-sky-700 dark:text-sky-300">
                        <Plane className="size-4" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="font-semibold leading-snug">
                          <SupplierLink id={c.party_id} name={c.name} newTab />
                        </p>
                        {c.email && (
                          <p
                            dir="ltr"
                            className="truncate text-end text-[11px] text-muted-foreground rtl:text-start"
                          >
                            {c.email}
                          </p>
                        )}
                      </div>
                      {mine && (
                        <span className="shrink-0 rounded-full bg-good/12 px-2 py-0.5 text-[11px] font-medium text-good">
                          على خطك
                        </span>
                      )}
                      {on && <Check className="size-5 shrink-0 text-primary" />}
                    </div>
                    {fl.length > 0 && (
                      <ul className="space-y-0.5 rounded-md bg-sky-500/6 px-2 py-1.5 text-xs">
                        {fl.slice(0, 4).map((f, i) => (
                          <li key={i} className="flex items-center gap-1.5">
                            <PlaneTakeoff className="size-3.5 shrink-0 text-sky-600" />
                            <span className="min-w-0 truncate">{flightText(f)}</span>
                            <span className="ms-auto shrink-0 text-muted-foreground">
                              {daysText(f.days)}
                            </span>
                          </li>
                        ))}
                        {fl.length > 4 && (
                          <li className="text-muted-foreground">+ {fl.length - 4} رحلات تانية</li>
                        )}
                      </ul>
                    )}
                    {what.length > 0 && (
                      <ul className="flex flex-wrap gap-1">
                        {what.map((w, i) => (
                          <li
                            key={i}
                            className="rounded-md bg-muted px-2 py-0.5 text-xs text-muted-foreground"
                          >
                            {w}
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
                        onClick={() => update({ supplierId: on ? "" : c.party_id })}
                      >
                        {on ? "إلغاء الاختيار" : "اختار"}
                      </Button>
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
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
                <Label>تاريخ السفر</Label>
                <Input
                  type="date"
                  dir="ltr"
                  aria-label="تاريخ السفر"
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

          <Step n={4} title="بيانات الطيران" done={Boolean(d["airline"] && d["time"])}>
            <datalist id={`airlines-${line.key}`}>
              {AIRLINES.map((a) => (
                <option key={a} value={a} />
              ))}
            </datalist>
            <div className="space-y-2">
              <div className="grid grid-cols-2 gap-3 rounded-lg border border-dashed p-2.5 sm:grid-cols-4">
                <p className="col-span-2 flex items-center gap-1.5 text-sm font-medium sm:col-span-4">
                  <PlaneTakeoff className="size-4 text-sky-600" /> الذهاب — {d["from"] || "…"} ←{" "}
                  {d["to"] || "…"}
                </p>
                <FlightPicks
                  flights={flights.go}
                  date={line.date}
                  chosen={
                    d["flight_no"] || d["time"] ? `${d["flight_no"] ?? ""}|${d["time"] ?? ""}` : ""
                  }
                  onPick={(f) =>
                    update({
                      details: {
                        airline: f.airline,
                        flight_no: f.flight_no,
                        time: f.time,
                        arrival_time: f.arrival_time,
                      },
                    })
                  }
                />
                {field("airline", "شركة الطيران", {
                  ph: "مصر للطيران",
                  list: `airlines-${line.key}`,
                })}
                {field("flight_no", "رقم الرحلة", { ph: "MS 671", ltr: true })}
                {field("time", "ساعة الإقلاع", { type: "time", ltr: true })}
                {field("arrival_time", "ساعة الوصول", { type: "time", ltr: true })}
              </div>
              {round && (
                <div className="grid grid-cols-2 gap-3 rounded-lg border border-dashed p-2.5 sm:grid-cols-4">
                  <p className="col-span-2 flex items-center gap-1.5 text-sm font-medium sm:col-span-4">
                    <PlaneLanding className="size-4 text-sky-600" /> العودة — {d["to"] || "…"} ←{" "}
                    {d["from"] || "…"}
                  </p>
                  <FlightPicks
                    flights={flights.back}
                    date={d["return_date"] ?? ""}
                    chosen={
                      d["return_flight_no"] || d["return_time"]
                        ? `${d["return_flight_no"] ?? ""}|${d["return_time"] ?? ""}`
                        : ""
                    }
                    onPick={(f) =>
                      update({
                        details: {
                          return_airline: f.airline,
                          return_flight_no: f.flight_no,
                          return_time: f.time,
                          return_arrival_time: f.arrival_time,
                        },
                      })
                    }
                  />
                  {field("return_airline", "شركة الطيران", {
                    ph: d["airline"] || "نفس الذهاب",
                    list: `airlines-${line.key}`,
                  })}
                  {field("return_flight_no", "رقم الرحلة", { ph: "MS 672", ltr: true })}
                  {field("return_time", "ساعة الإقلاع", { type: "time", ltr: true })}
                  {field("return_arrival_time", "ساعة الوصول", { type: "time", ltr: true })}
                </div>
              )}
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <label>
                  <Label>الدرجة</Label>
                  <NativeSelect
                    aria-label="الدرجة"
                    className="h-9"
                    value={d["class"] ?? "سياحية"}
                    onChange={(e) => setD("class", e.target.value)}
                  >
                    {CLASSES.map((c) => (
                      <option key={c}>{c}</option>
                    ))}
                  </NativeSelect>
                </label>
                {field("baggage", "الشنط", { ph: "2 × 23 كجم" })}
                {field("pnr", "رقم الحجز (PNR)", { ph: "ABC123", ltr: true })}
              </div>
            </div>
          </Step>

          <Step n={5} title="التذاكر والأسعار" done={t.ready}>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
              <label>
                <Label>عدد التذاكر</Label>
                <div className="flex h-9 items-center gap-1">
                  <Button
                    type="button"
                    size="icon"
                    variant="outline"
                    className="size-9"
                    aria-label="تذكرة أقل"
                    disabled={tickets.length <= 1}
                    onClick={() => setCount(tickets.length - 1)}
                  >
                    <Minus className="size-4" />
                  </Button>
                  <CountInput
                    value={tickets.length}
                    onChange={setCount}
                    min={1}
                    label="عدد التذاكر"
                    className="h-9"
                  />
                  <Button
                    type="button"
                    size="icon"
                    variant="outline"
                    className="size-9"
                    aria-label="تذكرة زيادة"
                    onClick={() => setCount(tickets.length + 1)}
                  >
                    <Plus className="size-4" />
                  </Button>
                </div>
              </label>
              <Money
                label="سعر التذكرة"
                hint={round ? "سعر الشركة · ذهاب وعودة" : "سعر الشركة"}
                value={d["seat_price"] ?? ""}
                onChange={(v) => setD("seat_price", v)}
              />
              <Money
                label="التذكرة المتفق عليها"
                hint="فاضي = سعر الشركة"
                value={d["seat_cost"] ?? ""}
                placeholder={d["seat_price"] ?? ""}
                onChange={(v) => setD("seat_cost", v)}
              />
              <Money
                label="سعر البيع للتذكرة"
                hint="للعميل"
                value={d["seat_sell"] ?? ""}
                onChange={(v) => setD("seat_sell", v)}
              />
              <div className="col-span-2 rounded-lg bg-muted/60 px-3 py-2 sm:col-span-1">
                <p className="text-xs text-muted-foreground">
                  {tickets.length} {tickets.length === 1 ? "تذكرة" : "تذاكر"}
                </p>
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
            n={6}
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
            <ol className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {tickets.map((name, i) => (
                <li key={i} className="flex items-center gap-2">
                  <span className="grid size-8 shrink-0 place-items-center rounded-md bg-sky-500/12 text-xs font-bold text-sky-800 tabular-nums dark:text-sky-200">
                    {i + 1}
                  </span>
                  <Input
                    aria-label={`اسم تذكرة ${i + 1}`}
                    list={`ticket-names-${line.key}`}
                    maxLength={120}
                    placeholder="الاسم زي الباسبور"
                    className="h-9"
                    value={name}
                    onChange={(e) => {
                      const next = [...tickets];
                      next[i] = e.target.value;
                      update({ tickets: next });
                    }}
                  />
                </li>
              ))}
            </ol>
            <p className="mt-1 text-xs text-muted-foreground">
              اكتب أي اسم — مش لازم يكون من المسافرين أو العميل. راجع الهجاء مع الباسبور.
            </p>
          </Step>
        </>
      )}
    </div>
  );
}
