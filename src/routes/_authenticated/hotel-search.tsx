import { useMemo, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { CalendarDays, MapPin, Search, Star } from "lucide-react";
import { cn } from "@/lib/utils";
import { useAuth } from "@/lib/auth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ErrorBox, Loading, PageHeader, SelectField, TextField } from "@/components/app/ui";
import { currenciesQuery, governoratesQuery } from "@/features/master-data/api";
import { CheckField, NoAccess, useDebounced } from "@/features/master-data/components";
import { hotelSearchQuery, reservationQuery, type HotelOffer } from "@/features/operations/api";
import { MEAL_PLANS, addDays, formatMoney, nights, todayIso } from "@/features/operations/model";
import { CustomerPicker, NumberField, type PickedCustomer } from "@/features/operations/components";
import { DestinationOptions } from "@/features/operations/hotel-components";
import { destinationsQuery } from "@/features/master-data/api";

type SearchParams = { reservation?: string; ci?: string; co?: string };

export const Route = createFileRoute("/_authenticated/hotel-search")({
  validateSearch: (s: Record<string, unknown>): SearchParams => ({
    ...(typeof s["reservation"] === "string" && s["reservation"]
      ? { reservation: s["reservation"] }
      : {}),
    ...(typeof s["ci"] === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s["ci"]) ? { ci: s["ci"] } : {}),
    ...(typeof s["co"] === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s["co"]) ? { co: s["co"] } : {}),
  }),
  head: () => ({
    meta: [
      { title: "البحث عن فندق — Valley X" },
      {
        name: "description",
        content: "ابحث عن الفنادق بالمحافظة والمدينة والتاريخ والسعر والغرف المتاحة.",
      },
      { property: "og:title", content: "البحث عن فندق — Valley X" },
      {
        property: "og:description",
        content: "ابحث عن الفنادق بالمحافظة والمدينة والتاريخ والسعر والغرف المتاحة.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: HotelSearchPage,
});

const mealLabel = (m: string) => MEAL_PLANS[(m in MEAL_PLANS ? m : "") as keyof typeof MEAL_PLANS];

function HotelSearchPage() {
  const { allows } = useAuth();
  const params = Route.useSearch();
  const res = useQuery({
    ...reservationQuery(params.reservation ?? ""),
    enabled: Boolean(params.reservation) && allows("reservations.view"),
  });
  const reservation = res.data?.reservation;
  const governorates = useQuery(governoratesQuery);
  const destinations = useQuery(destinationsQuery);
  const currencies = useQuery(currenciesQuery);
  const start = params.ci ?? addDays(todayIso(), 7);
  const [f, setF] = useState({
    checkIn: start,
    checkOut: params.co && params.co > start ? params.co : addDays(start, 2),
    governorate: "",
    destination: "",
    q: "",
    stars: "",
    meal: "",
    currency: "EGP",
    rooms: "1",
    maxAvg: "",
    onlyAvailable: false,
  });
  const [picked, setPicked] = useState<PickedCustomer | null>(null);
  const customer: PickedCustomer | null = reservation?.customer
    ? {
        id: reservation.customer.id,
        code: reservation.customer.code,
        name: reservation.customer.name,
      }
    : picked;
  const q = useDebounced(f.q, 300);
  const n = nights(f.checkIn, f.checkOut);
  const valid = n > 0 && n <= 60;
  const results = useQuery({
    ...hotelSearchQuery({
      checkIn: f.checkIn,
      checkOut: f.checkOut,
      governorate: f.governorate,
      destination: f.destination,
      q,
      stars: f.stars ? Number(f.stars) : null,
      meal: f.meal,
      currency: f.currency,
      customer: customer?.id ?? null,
      rooms: Math.max(1, Math.floor(Number(f.rooms) || 1)),
      maxAvg: Number(f.maxAvg) > 0 ? Number(f.maxAvg) : null,
      onlyAvailable: f.onlyAvailable,
    }),
    enabled: valid && (allows("rates.view") || allows("reservations.create")),
  });
  const hotels = useMemo(() => group(results.data ?? []), [results.data]);
  if (!allows("rates.view") && !allows("reservations.create"))
    return <NoAccess what="البحث عن الفنادق" />;
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((s) => ({ ...s, [k]: v }));
  const visibleDestinations = (destinations.data ?? []).filter(
    (d) => !f.governorate || d.governorate_id === f.governorate,
  );
  return (
    <>
      <PageHeader
        title="البحث عن فندق"
        description="اختر التاريخ والمحافظة أو المدينة لترى الفنادق وسعر الإقامة لكل نوع غرفة والغرف المتاحة، ثم احجز مباشرة."
      />
      {reservation && (
        <p className="mb-3 rounded-md border border-primary/30 bg-primary/5 p-2 text-sm">
          تضيف إقامة إلى الحجز{" "}
          <Link
            to="/reservation"
            search={{ id: reservation.id }}
            dir="ltr"
            className="font-medium text-primary hover:underline"
          >
            {reservation.ref}
          </Link>{" "}
          — الأسعار المعروضة هي أسعار العميل {reservation.customer?.name}.
        </p>
      )}
      <div className="mb-4 grid gap-3 rounded-lg border bg-card p-3 sm:grid-cols-2 lg:grid-cols-4">
        <TextField
          label="الوصول"
          type="date"
          dir="ltr"
          value={f.checkIn}
          onChange={(e) => {
            const v = e.target.value;
            setF((s) => ({
              ...s,
              checkIn: v,
              checkOut: s.checkOut > v ? s.checkOut : addDays(v, 1),
            }));
          }}
        />
        <TextField
          label="المغادرة"
          type="date"
          dir="ltr"
          min={addDays(f.checkIn, 1)}
          value={f.checkOut}
          onChange={(e) => set("checkOut", e.target.value)}
          hint={valid ? `${n} ليالٍ` : "حتى 60 ليلة"}
        />
        <SelectField
          label="المحافظة"
          value={f.governorate}
          onChange={(e) => setF((s) => ({ ...s, governorate: e.target.value, destination: "" }))}
        >
          <option value="">كل المحافظات</option>
          {(governorates.data ?? [])
            .filter((g) => g.is_active)
            .map((g) => (
              <option key={g.id} value={g.id}>
                {g.name}
              </option>
            ))}
        </SelectField>
        <SelectField
          label="المدينة / الوجهة"
          value={f.destination}
          onChange={(e) => set("destination", e.target.value)}
        >
          <option value="">كل المدن</option>
          {f.governorate ? (
            visibleDestinations
              .filter((d) => d.is_active)
              .map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))
          ) : (
            <DestinationOptions selected={f.destination} />
          )}
        </SelectField>
        <label className="space-y-1.5 text-sm">
          <span className="font-medium">اسم الفندق</span>
          <div className="relative">
            <Search className="pointer-events-none absolute end-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={f.q}
              onChange={(e) => set("q", e.target.value)}
              placeholder="جزء من الاسم"
              className="pe-8"
            />
          </div>
        </label>
        <SelectField label="الوجبات" value={f.meal} onChange={(e) => set("meal", e.target.value)}>
          <option value="">كل الأنظمة</option>
          {Object.entries(MEAL_PLANS)
            .filter(([k]) => k)
            .map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
        </SelectField>
        <SelectField label="التصنيف" value={f.stars} onChange={(e) => set("stars", e.target.value)}>
          <option value="">أي تصنيف</option>
          {[3, 4, 5].map((s) => (
            <option key={s} value={String(s)}>
              {s} نجوم
            </option>
          ))}
        </SelectField>
        <SelectField
          label="العملة"
          value={f.currency}
          onChange={(e) => set("currency", e.target.value)}
        >
          {(currencies.data ?? [])
            .filter((c) => c.is_active)
            .map((c) => (
              <option key={c.code} value={c.code}>
                {c.code}
              </option>
            ))}
        </SelectField>
        <NumberField
          label="عدد الغرف المطلوبة"
          step="1"
          min={1}
          value={f.rooms}
          onChange={(v) => set("rooms", v)}
        />
        <NumberField
          label={`أقصى متوسط لليلة (${f.currency})`}
          value={f.maxAvg}
          onChange={(v) => set("maxAvg", v)}
          hint="فارغ = بدون حد"
        />
        {!reservation && (
          <CustomerPicker label="سعر عميل محدد (اختياري)" value={picked} onChange={setPicked} />
        )}
        <div className="flex items-end pb-1">
          <CheckField
            label="المتاح فقط"
            hint="إخفاء الممتلئ والموقوف"
            checked={f.onlyAvailable}
            onChange={(v) => set("onlyAvailable", v)}
          />
        </div>
      </div>

      {!valid ? (
        <p className="rounded-lg border border-dashed py-10 text-center text-muted-foreground">
          اختر تاريخ وصول ومغادرة صحيحين (حتى 60 ليلة).
        </p>
      ) : results.error ? (
        <ErrorBox error={results.error} />
      ) : !results.data ? (
        <Loading label="جارٍ البحث" />
      ) : hotels.length === 0 ? (
        <p className="rounded-lg border border-dashed py-10 text-center text-muted-foreground">
          لا توجد فنادق مطابقة. جرّب مدينة أخرى أو ألغِ حد السعر.
        </p>
      ) : (
        <div className={cn("space-y-3", results.isFetching && "opacity-70")}>
          <p className="text-sm text-muted-foreground">
            {hotels.length} فندق · السعر للغرفة الواحدة عن {n} ليالٍ، مرتب من الأرخص.
          </p>
          {hotels.map((h) => (
            <HotelCard
              key={h.id}
              hotel={h}
              n={n}
              qty={Math.max(1, Math.floor(Number(f.rooms) || 1))}
              currency={f.currency}
              checkIn={f.checkIn}
              checkOut={f.checkOut}
              reservationId={reservation?.id ?? null}
              customerId={customer?.id ?? null}
              canCreate={allows("reservations.create")}
            />
          ))}
          {results.data.length >= 300 && (
            <p className="text-sm text-muted-foreground">
              تم عرض أول 300 نتيجة؛ حدّد المدينة أو الاسم لنتائج أدق.
            </p>
          )}
        </div>
      )}
    </>
  );
}

type HotelGroup = {
  id: string;
  name: string;
  stars: number | null;
  destination: string | null;
  governorate: string | null;
  contractMode: string;
  priced: boolean;
  best: number | null;
  rows: HotelOffer[];
};

function group(rows: HotelOffer[]): HotelGroup[] {
  const m = new Map<string, HotelGroup>();
  for (const r of rows) {
    const g =
      m.get(r.accommodation_id) ??
      ({
        id: r.accommodation_id,
        name: r.hotel_name,
        stars: r.stars,
        destination: r.destination,
        governorate: r.governorate,
        contractMode: r.contract_mode,
        priced: false,
        best: null,
        rows: [],
      } satisfies HotelGroup);
    if (r.priced) {
      g.priced = true;
      g.rows.push(r);
      if (r.complete && r.avg_per_night !== null && (g.best === null || r.avg_per_night < g.best))
        g.best = r.avg_per_night;
    }
    m.set(r.accommodation_id, g);
  }
  return [...m.values()].sort((a, b) => {
    if (a.priced !== b.priced) return a.priced ? -1 : 1;
    return (
      (a.best ?? Number.MAX_VALUE) - (b.best ?? Number.MAX_VALUE) || a.name.localeCompare(b.name)
    );
  });
}

function HotelCard({
  hotel: h,
  n,
  qty,
  currency,
  checkIn,
  checkOut,
  reservationId,
  customerId,
  canCreate,
}: {
  hotel: HotelGroup;
  n: number;
  qty: number;
  currency: string;
  checkIn: string;
  checkOut: string;
  reservationId: string | null;
  customerId: string | null;
  canCreate: boolean;
}) {
  const stay = (r: HotelOffer) => ({
    hotel: h.id,
    ci: checkIn,
    co: checkOut,
    meal: r.meal_plan,
    cur: currency,
    room: r.room_type_id,
    qty,
  });
  return (
    <article className="rounded-lg border bg-card">
      <header className="flex flex-wrap items-start justify-between gap-2 border-b px-4 py-3">
        <div>
          <h2 className="font-semibold">
            {h.name}
            {h.stars ? (
              <span className="ms-2 inline-flex items-center gap-0.5 text-xs text-[oklch(0.6_0.13_80)]">
                {Array.from({ length: h.stars }, (_, i) => (
                  <Star key={i} className="size-3 fill-current" />
                ))}
              </span>
            ) : null}
          </h2>
          <p className="flex items-center gap-1 text-sm text-muted-foreground">
            <MapPin className="size-3.5" />
            {[h.destination, h.governorate].filter(Boolean).join("، ") || "بدون مدينة"}
            <span className="mx-1">·</span>
            {h.contractMode === "contracted" ? "متعاقد" : "بالطلب"}
          </p>
        </div>
        <div className="flex items-center gap-2">
          {h.best !== null && (
            <p className="text-end">
              <span className="block text-xs text-muted-foreground">يبدأ من</span>
              <span className="text-lg font-semibold tabular-nums">
                {formatMoney(h.best, currency)}
              </span>
              <span className="text-xs text-muted-foreground"> / ليلة</span>
            </p>
          )}
          <Button variant="ghost" size="icon" asChild title="تقويم الفندق">
            <Link
              to="/hotel"
              search={{ id: h.id, tab: "calendar", month: checkIn.slice(0, 7) }}
              aria-label={`تقويم ${h.name}`}
            >
              <CalendarDays className="size-4" />
            </Link>
          </Button>
        </div>
      </header>
      {!h.priced ? (
        <p className="px-4 py-3 text-sm text-muted-foreground">
          لا يوجد سعر لهذه التواريخ.{" "}
          <Link to="/pricing-requests" className="text-primary hover:underline">
            أرسل طلب تسعير
          </Link>
        </p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-xs text-muted-foreground">
              <tr>
                <th className="px-4 py-2 text-start font-medium">الغرفة</th>
                <th className="px-4 py-2 text-start font-medium">الوجبات</th>
                <th className="px-4 py-2 text-start font-medium">متوسط الليلة</th>
                <th className="px-4 py-2 text-start font-medium">إجمالي {n} ليالٍ</th>
                <th className="px-4 py-2 text-start font-medium">الإتاحة</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {h.rows.map((r) => {
                const full = r.stop_sale || (r.tracked && r.available < qty);
                return (
                  <tr key={`${r.room_type_id}-${r.meal_plan}`} className="border-t">
                    <td className="px-4 py-2">
                      <span dir="ltr" className="font-medium">
                        {r.room_code}
                      </span>{" "}
                      <span className="text-muted-foreground">{r.room_name}</span>
                    </td>
                    <td className="px-4 py-2">{mealLabel(r.meal_plan)}</td>
                    <td className="px-4 py-2 tabular-nums">
                      {r.complete ? formatMoney(r.avg_per_night, currency) : "—"}
                    </td>
                    <td className="px-4 py-2 font-medium tabular-nums">
                      {r.complete ? (
                        formatMoney(r.total, currency)
                      ) : (
                        <span className="text-xs font-normal text-bad">بعض الليالي بدون سعر</span>
                      )}
                    </td>
                    <td
                      className={cn(
                        "px-4 py-2 text-xs",
                        r.stop_sale || (r.tracked && r.available <= 0)
                          ? "text-bad"
                          : r.tracked && r.available < qty
                            ? "text-[oklch(0.45_0.11_65)]"
                            : r.tracked
                              ? "text-good"
                              : "text-muted-foreground",
                      )}
                    >
                      {r.stop_sale
                        ? "موقوف البيع"
                        : r.tracked
                          ? r.available > 0
                            ? `متاح ${r.available}`
                            : "ممتلئ"
                          : "بالطلب (يُؤكد من الفندق)"}
                    </td>
                    <td className="px-4 py-2 text-end">
                      {reservationId ? (
                        <Button size="sm" variant={full ? "outline" : "default"} asChild>
                          <Link to="/reservation" search={{ id: reservationId, ...stay(r) }}>
                            أضف للحجز
                          </Link>
                        </Button>
                      ) : (
                        canCreate && (
                          <Button size="sm" variant={full ? "outline" : "default"} asChild>
                            <Link to="/reservations" search={{ new: customerId ?? "", ...stay(r) }}>
                              احجز
                            </Link>
                          </Button>
                        )
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </article>
  );
}
