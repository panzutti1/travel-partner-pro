// «حجز فنادق» — hotel cards with search tools, hotel details and the booking form.
import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { HotelDetailsDialog } from "@/features/hotels/HotelDetails";
import {
  BedDouble,
  Building2,
  CalendarRange,
  Hotel,
  Images,
  MapPin,
  Minus,
  Phone,
  Plus,
  Search,
  SlidersHorizontal,
  Star,
  UserPlus,
  Users,
} from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { ErrorBox, Field, Loading, SelectField, TextField } from "@/components/app/ui";
import { governoratesQuery, destinationsQuery, roomTypesQuery } from "@/features/master-data/api";
import { FormError, TextAreaField, useDebounced } from "@/features/master-data/components";
import { CustomerPicker, type PickedCustomer } from "@/features/operations/components";
import { CustomerCreditHint } from "./CustomerCredit";
import { GROUP_ROOMS } from "./rooming";
import { MEAL_PLANS, addDays, formatMoney, nights, todayIso } from "@/features/operations/model";
import { roomSummary } from "@/features/operations/api";
import {
  catalogQuery,
  coverUrl,
  createBooking,
  hbKeys,
  offersOf,
  quoteChildren,
  quoteHotel,
  roomTypesOf,
  type CatalogHotel,
  type ChildQuoteLine,
  type NewCustomer,
} from "./api";
import { bookingTotal, fitNames } from "./model";
import { ChildrenPicker, readyAges, type KidAges } from "./ChildrenPicker";

/** Price note per child of one room, from the quote (children are matched by age within the room). */
function kidPrices(
  lines: ChildQuoteLine[] | undefined,
  typeId: string,
  roomNo: number,
  ages: KidAges,
  currency: string,
): (string | null)[] {
  if (!lines) return ages.map(() => null);
  const pool = lines.filter((l) => l.room_type_id === typeId && l.room_no === roomNo);
  return ages.map((a) => {
    const i = pool.findIndex((l) => l.age === a);
    if (a === null || i < 0) return null;
    const l = pool.splice(i, 1)[0]!;
    if (!l.complete || l.sell === null) return "بدون سعر";
    return l.sell === 0 ? "مجاني" : formatMoney(l.sell, currency);
  });
}

const mealLabel = (m: string) =>
  MEAL_PLANS[(m in MEAL_PLANS ? m : "") as keyof typeof MEAL_PLANS] || m || "بدون وجبات";

export function Stars({ n, className }: { n: number | null | undefined; className?: string }) {
  if (!n) return null;
  return (
    <span
      className={cn("inline-flex items-center gap-0.5 text-[oklch(0.72_0.15_80)]", className)}
      aria-label={`${n} نجوم`}
    >
      {Array.from({ length: n }, (_, i) => (
        <Star key={i} className="size-3.5 fill-current" />
      ))}
    </span>
  );
}

export function HotelCover({
  path,
  name,
  className,
}: {
  path: string | null | undefined;
  name: string;
  className?: string;
}) {
  const url = coverUrl(path);
  const [broken, setBroken] = useState(false);
  return (
    <div className={cn("relative overflow-hidden bg-muted", className)}>
      {url && !broken ? (
        <img
          src={url}
          alt={name}
          loading="lazy"
          onError={() => setBroken(true)}
          className="size-full object-cover transition-transform duration-500 group-hover:scale-[1.04]"
        />
      ) : (
        <div className="flex size-full items-center justify-center bg-[linear-gradient(135deg,oklch(0.93_0.03_220),oklch(0.88_0.05_200))] dark:bg-[linear-gradient(135deg,oklch(0.3_0.03_220),oklch(0.25_0.04_200))]">
          <Hotel className="size-12 text-primary/40" />
        </div>
      )}
    </div>
  );
}

type Filters = {
  q: string;
  governorate: string;
  destination: string;
  stars: string;
  maxFrom: string;
  sort: string;
  priced: boolean;
};

export function HotelCatalog({ onBooked }: { onBooked: (id: string) => void }) {
  const catalog = useQuery(catalogQuery);
  const governorates = useQuery(governoratesQuery);
  const destinations = useQuery(destinationsQuery);
  const [f, setF] = useState<Filters>({
    q: "",
    governorate: "",
    destination: "",
    stars: "",
    maxFrom: "",
    sort: "price",
    priced: true,
  });
  const [open, setOpen] = useState<CatalogHotel | null>(null);
  const q = useDebounced(f.q, 200).trim().toLowerCase();
  const set = <K extends keyof Filters>(k: K, v: Filters[K]) => setF((s) => ({ ...s, [k]: v }));

  const list = useMemo(() => {
    const max = Number(f.maxFrom) > 0 ? Number(f.maxFrom) : null;
    const rows = (catalog.data ?? []).filter(
      (h) =>
        (!q ||
          h.name.toLowerCase().includes(q) ||
          (h.destination ?? "").toLowerCase().includes(q)) &&
        (!f.governorate || h.governorate_id === f.governorate) &&
        (!f.destination || h.destination_id === f.destination) &&
        (!f.stars || (h.stars ?? 0) >= Number(f.stars)) &&
        (!f.priced || h.from_price !== null) &&
        (max === null || (h.from_price !== null && h.from_price <= max)),
    );
    const price = (h: CatalogHotel) => h.from_price ?? Number.MAX_VALUE;
    return rows.sort((a, b) =>
      f.sort === "name"
        ? a.name.localeCompare(b.name, "ar")
        : f.sort === "stars"
          ? (b.stars ?? 0) - (a.stars ?? 0) || price(a) - price(b)
          : f.sort === "price_desc"
            ? (b.from_price ?? -1) - (a.from_price ?? -1)
            : price(a) - price(b),
    );
  }, [catalog.data, q, f]);

  const dests = (destinations.data ?? []).filter(
    (d) => d.is_active && (!f.governorate || d.governorate_id === f.governorate),
  );
  const filtered = Boolean(
    f.q || f.governorate || f.destination || f.stars || f.maxFrom || !f.priced,
  );

  return (
    <div className="space-y-4">
      <div className="rounded-xl border bg-card p-3 shadow-sm">
        <div className="grid gap-3 md:grid-cols-[minmax(0,2fr)_repeat(3,minmax(0,1fr))]">
          <label className="relative block">
            <span className="sr-only">بحث</span>
            <Search className="pointer-events-none absolute end-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={f.q}
              onChange={(e) => set("q", e.target.value)}
              placeholder="ابحث باسم الفندق أو المدينة"
              className="h-10 pe-9"
            />
          </label>
          <select
            aria-label="المحافظة"
            className="h-10 rounded-md border bg-background px-3 text-sm"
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
          </select>
          <select
            aria-label="المدينة"
            className="h-10 rounded-md border bg-background px-3 text-sm"
            value={f.destination}
            onChange={(e) => set("destination", e.target.value)}
          >
            <option value="">كل المدن</option>
            {dests.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </select>
          <select
            aria-label="الترتيب"
            className="h-10 rounded-md border bg-background px-3 text-sm"
            value={f.sort}
            onChange={(e) => set("sort", e.target.value)}
          >
            <option value="price">الأرخص أولًا</option>
            <option value="price_desc">الأغلى أولًا</option>
            <option value="stars">الأعلى تصنيفًا</option>
            <option value="name">الاسم</option>
          </select>
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
          <SlidersHorizontal className="size-4 text-muted-foreground" />
          {["", "3", "4", "5"].map((s) => (
            <button
              key={s || "all"}
              type="button"
              onClick={() => set("stars", s)}
              className={cn(
                "inline-flex items-center gap-1 rounded-full border px-3 py-1 transition-colors",
                f.stars === s
                  ? "border-primary bg-primary-solid text-primary-foreground"
                  : "hover:bg-muted",
              )}
            >
              {s ? (
                <>
                  {s}+ <Star className="size-3 fill-current" />
                </>
              ) : (
                "كل التصنيفات"
              )}
            </button>
          ))}
          <span className="mx-1 h-5 w-px bg-border" />
          <label className="inline-flex items-center gap-2">
            <span className="text-muted-foreground">يبدأ حتى</span>
            <Input
              type="number"
              dir="ltr"
              min={0}
              value={f.maxFrom}
              onChange={(e) => set("maxFrom", e.target.value)}
              className="h-8 w-28"
              placeholder="أي سعر"
            />
          </label>
          <label className="inline-flex cursor-pointer items-center gap-2">
            <input
              type="checkbox"
              checked={f.priced}
              onChange={(e) => set("priced", e.target.checked)}
              className="size-4 accent-[var(--primary)]"
            />
            <span>الفنادق المسعّرة فقط</span>
          </label>
          {filtered && (
            <button
              type="button"
              className="ms-auto text-primary hover:underline"
              onClick={() =>
                setF({
                  q: "",
                  governorate: "",
                  destination: "",
                  stars: "",
                  maxFrom: "",
                  sort: f.sort,
                  priced: true,
                })
              }
            >
              مسح الفلاتر
            </button>
          )}
        </div>
      </div>

      {catalog.error ? (
        <ErrorBox error={catalog.error} />
      ) : !catalog.data ? (
        <Loading label="جارٍ تحميل الفنادق" />
      ) : list.length === 0 ? (
        <p className="rounded-xl border border-dashed py-14 text-center text-muted-foreground">
          لا توجد فنادق مطابقة. جرّب مدينة أخرى أو امسح الفلاتر.
        </p>
      ) : (
        <>
          <p className="text-sm text-muted-foreground">{list.length} فندق</p>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {list.map((h) => (
              <HotelCard key={h.id} hotel={h} onOpen={() => setOpen(h)} />
            ))}
          </div>
        </>
      )}

      {open && (
        <HotelBookingDialog
          hotel={open}
          onClose={() => setOpen(null)}
          onBooked={(id) => {
            setOpen(null);
            onBooked(id);
          }}
        />
      )}
    </div>
  );
}

function HotelCard({ hotel: h, onOpen }: { hotel: CatalogHotel; onOpen: () => void }) {
  const rooms = roomTypesOf(h);
  const meals = [...new Set(offersOf(h).map((o) => o.meal_plan))];
  return (
    <button
      type="button"
      onClick={onOpen}
      className="group flex flex-col overflow-hidden rounded-xl border bg-card text-start shadow-sm transition-all hover:-translate-y-0.5 hover:shadow-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <div className="relative">
        <HotelCover path={h.cover_path} name={h.name} className="aspect-[16/10] w-full" />
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/70 via-black/10 to-transparent" />
        {h.stars ? (
          <span className="absolute start-3 top-3 rounded-full bg-black/45 px-2 py-1 backdrop-blur-sm">
            <Stars n={h.stars} />
          </span>
        ) : null}
        <div className="absolute inset-x-3 bottom-3 text-white">
          <h3 className="line-clamp-1 text-lg font-semibold drop-shadow">{h.name}</h3>
          <p className="flex items-center gap-1 text-sm text-white/85">
            <MapPin className="size-3.5 shrink-0" />
            <span className="line-clamp-1">
              {[h.destination, h.governorate].filter(Boolean).join("، ") || "بدون مدينة"}
            </span>
          </p>
        </div>
      </div>
      <div className="flex flex-1 flex-col gap-3 p-4">
        <div className="flex flex-wrap gap-1.5">
          {rooms.slice(0, 4).map((r) => (
            <span
              key={r.id}
              className="inline-flex items-center gap-1 rounded-md bg-muted px-2 py-0.5 text-xs"
            >
              <BedDouble className="size-3" />
              {r.name}
            </span>
          ))}
          {rooms.length > 4 && (
            <span className="rounded-md bg-muted px-2 py-0.5 text-xs">+{rooms.length - 4}</span>
          )}
          {meals.slice(0, 2).map((m) => (
            <span key={m} className="rounded-md bg-primary/8 px-2 py-0.5 text-xs text-primary">
              {mealLabel(m)}
            </span>
          ))}
        </div>
        <div className="mt-auto flex items-end justify-between gap-2 border-t pt-3">
          {h.from_price !== null ? (
            <p>
              <span className="block text-xs text-muted-foreground">يبدأ من</span>
              <span className="text-xl font-bold tabular-nums text-foreground">
                {formatMoney(h.from_price, h.from_currency ?? "EGP")}
              </span>
              <span className="text-xs text-muted-foreground"> / ليلة</span>
            </p>
          ) : (
            <p className="text-sm text-muted-foreground">لا توجد أسعار بيع حالية</p>
          )}
          <span className="rounded-md bg-primary px-3 py-1.5 text-sm font-medium text-primary-foreground transition-colors group-hover:bg-primary/90">
            عرض وحجز
          </span>
        </div>
      </div>
    </button>
  );
}

// ------------------------------------------------------------------ details + booking
type Line = { qty: number; names: string[]; kids: KidAges[] };

function HotelBookingDialog({
  hotel: h,
  onClose,
  onBooked,
}: {
  hotel: CatalogHotel;
  onClose: () => void;
  onBooked: (id: string) => void;
}) {
  const qc = useQueryClient();
  const offers = offersOf(h);
  const rooms = roomTypesOf(h);
  const currencies = [...new Set(offers.map((o) => o.currency))];
  const [info, setInfo] = useState(false);
  const [checkIn, setCheckIn] = useState(addDays(todayIso(), 1));
  const [checkOut, setCheckOut] = useState(addDays(todayIso(), 3));
  const [currency, setCurrency] = useState(currencies[0] ?? h.from_currency ?? "EGP");
  const meals = [...new Set(offers.filter((o) => o.currency === currency).map((o) => o.meal_plan))];
  const [meal, setMeal] = useState(meals[0] ?? "");
  const [lines, setLines] = useState<Record<string, Line>>({});
  const [mode, setMode] = useState<"existing" | "new">("existing");
  const [picked, setPicked] = useState<PickedCustomer | null>(null);
  const [nc, setNc] = useState<NewCustomer>({ name: "", kind: "individual", phone: "" });
  const [notes, setNotes] = useState("");
  const [error, setError] = useState("");
  const n = nights(checkIn, checkOut);
  // "" is a real meal plan (بدون تحديد), so check membership rather than truthiness
  const valid = n > 0 && n <= 60 && (meals.length === 0 || meals.includes(meal));
  const customerForPrice = mode === "existing" ? (picked?.id ?? null) : null;

  const roomTypes = useQuery(roomTypesQuery);
  const maxKids = (id: string) => roomTypes.data?.find((t) => t.id === id)?.max_children ?? 2;
  const quote = useQuery({
    queryKey: hbKeys.quote(
      [h.id, checkIn, checkOut, meal, currency, customerForPrice ?? ""].join("|"),
    ),
    queryFn: () =>
      quoteHotel({ hotel: h.id, checkIn, checkOut, meal, currency, customer: customerForPrice }),
    enabled: valid && offers.length > 0,
  });

  const rows = rooms.map((r) => {
    const s = roomSummary(quote.data?.sell, r.code);
    const av = quote.data?.availability[r.code];
    const line = lines[r.id] ?? { qty: 0, names: [], kids: [] };
    return {
      ...r,
      line,
      complete: Boolean(s?.complete && s.total !== null),
      total: s?.complete ? (s.total ?? null) : null,
      avg: s?.complete ? (s.avg ?? null) : null,
      // minimum sell total for one room for the whole stay (finance's minimum; list price if none)
      min: s?.complete ? (s.min_total ?? s.total ?? null) : null,
      available: av?.tracked ? av.available : null,
      stopSale: Boolean(av?.stop_sale),
    };
  });
  const roomCount = rows.reduce((s, r) => s + r.line.qty, 0);
  // children: ages per room → priced by the hotel's policy (age and child order)
  const kidRooms = rows
    .filter((r) => r.line.qty > 0)
    .map((r) => ({ room_type_id: r.id, qty: r.line.qty, kids: r.line.kids.slice(0, r.line.qty) }));
  const kidCount = kidRooms.reduce((s, r) => s + r.kids.reduce((x, k) => x + k.length, 0), 0);
  const kidsMissingAge = kidRooms.some((r) => r.kids.some((k) => k.some((a) => a === null)));
  const kidPayload = kidRooms
    .map((r) => ({ room_type_id: r.room_type_id, qty: r.qty, children: readyAges(r.kids) ?? [] }))
    .filter((r) => r.children.length > 0);
  const kidQuote = useQuery({
    queryKey: hbKeys.quote(
      [
        "kids",
        h.id,
        checkIn,
        checkOut,
        meal,
        currency,
        customerForPrice ?? "",
        JSON.stringify(kidPayload),
      ].join("|"),
    ),
    queryFn: () =>
      quoteChildren({
        hotel: h.id,
        checkIn,
        checkOut,
        meal,
        currency,
        customer: customerForPrice,
        rooms: kidPayload,
      }),
    enabled: valid && kidPayload.length > 0 && !kidsMissingAge,
  });
  const kidsTotal = kidPayload.length ? (kidQuote.data?.total ?? 0) : 0;
  const kidsMin = kidPayload.length ? (kidQuote.data?.min_total ?? 0) : 0;
  const kidsUnpriced = kidPayload.length > 0 && kidQuote.data?.complete === false;
  const total =
    bookingTotal(rows.map((r) => ({ qty: r.line.qty, unitTotal: r.total }))) + kidsTotal;
  const minTotal = bookingTotal(rows.map((r) => ({ qty: r.line.qty, unitTotal: r.min }))) + kidsMin;
  // price agreed with the customer; empty = list price
  const [sold, setSold] = useState("");
  const typed = sold.trim() !== "" ? Number(sold) : null;
  const finalTotal =
    typed !== null && Number.isFinite(typed) ? Math.round(typed * 100) / 100 : total;
  const belowMin = roomCount > 0 && finalTotal < minTotal;

  const setQty = (id: string, qty: number) =>
    setLines((s) => {
      const q = Math.max(0, Math.min(99, qty));
      const cur = s[id] ?? { qty: 0, names: [], kids: [] };
      return {
        ...s,
        [id]: {
          qty: q,
          names: fitNames(cur.names, q),
          kids: Array.from({ length: q }, (_, i) => cur.kids[i] ?? []),
        },
      };
    });
  const setName = (id: string, i: number, v: string) =>
    setLines((s) => {
      const cur = s[id] ?? { qty: 0, names: [], kids: [] };
      const names = fitNames(cur.names, cur.qty);
      names[i] = v;
      return { ...s, [id]: { ...cur, names } };
    });
  const setKids = (id: string, i: number, v: KidAges) =>
    setLines((s) => {
      const cur = s[id] ?? { qty: 0, names: [], kids: [] };
      const kids = Array.from({ length: cur.qty }, (_, j) => cur.kids[j] ?? []);
      kids[i] = v;
      return { ...s, [id]: { ...cur, kids } };
    });

  const create = useMutation({
    mutationFn: () => {
      if (!valid) throw new Error("اختر تاريخ وصول ومغادرة صحيحين");
      if (roomCount === 0) throw new Error("اختر عدد الغرف المطلوبة");
      if (rows.some((r) => r.line.qty > 0 && !r.complete))
        throw new Error("نوع غرفة مختار بدون سعر لكل الليالي");
      if (kidsMissingAge) throw new Error("اختر سن كل طفل");
      if (kidPayload.length && !kidQuote.data)
        throw new Error("لسه بنحسب سعر الأطفال؛ ثانية واحدة");
      if (kidsUnpriced) throw new Error("فيه طفل سنه مالوش سعر في أسعار الفندق؛ تواصل مع الحسابات");
      if (typed !== null && !(typed > 0)) throw new Error("اكتب سعر البيع للعميل");
      if (belowMin)
        throw new Error(`سعر البيع أقل من الحد الأدنى للبيع (${formatMoney(minTotal, currency)})`);
      if (mode === "existing" && !picked) throw new Error("اختر العميل أو أضف عميلًا جديدًا");
      if (mode === "new") {
        if (nc.name.trim().length < 2) throw new Error("اكتب اسم العميل");
        if (nc.phone.replace(/\D/g, "").length < 7) throw new Error("اكتب رقم تليفون صحيح للعميل");
      }
      return createBooking({
        hotel: h.id,
        checkIn,
        checkOut,
        meal,
        currency,
        rooms: rows
          .filter((r) => r.line.qty > 0)
          .map((r) => ({
            room_type_id: r.id,
            qty: r.line.qty,
            guest_names: fitNames(r.line.names, r.line.qty).map((x) => x.trim()),
            children: readyAges(r.line.kids.slice(0, r.line.qty)) ?? [],
          })),
        customer: mode === "existing" ? (picked?.id ?? null) : null,
        newCustomer:
          mode === "new" ? { name: nc.name.trim(), kind: nc.kind, phone: nc.phone.trim() } : null,
        notes: notes.trim(),
        sellTotal: finalTotal === total ? null : finalTotal,
      });
    },
    onSuccess: (r) => {
      toast.success(
        r.auto_sent
          ? `تم إنشاء الحجز ${r.ref} وخصمه من حساب العميل — أُرسل للفندق`
          : `تم إنشاء الحجز ${r.ref} — انتظار التأكيد`,
      );
      void qc.invalidateQueries({ queryKey: hbKeys.all });
      onBooked(r.id);
    },
    onError: (e) => setError(e instanceof Error ? e.message : "تعذر إنشاء الحجز"),
  });

  return (
    <>
      {info && <HotelDetailsDialog hotelId={h.id} onClose={() => setInfo(false)} />}
      <Dialog open onOpenChange={(o) => !o && !create.isPending && onClose()}>
        <DialogContent className="max-h-[94vh] gap-0 overflow-y-auto p-0 sm:max-w-4xl">
          <div className="relative">
            <HotelCover path={h.cover_path} name={h.name} className="h-48 w-full sm:h-60" />
            <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/75 via-black/20 to-transparent" />
            <button
              type="button"
              onClick={() => setInfo(true)}
              className="absolute end-12 top-3 inline-flex items-center gap-1 rounded-full bg-black/55 px-3 py-1 text-sm text-white hover:bg-black/75"
            >
              <Images className="size-4" /> صور وتفاصيل
            </button>
            <div className="absolute inset-x-5 bottom-4 text-white">
              <Stars n={h.stars} />
              <DialogTitle className="mt-1 text-2xl font-bold text-white">{h.name}</DialogTitle>
              <DialogDescription className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-white/85">
                <span className="inline-flex items-center gap-1">
                  <MapPin className="size-4" />
                  {[h.address, h.destination, h.governorate].filter(Boolean).join("، ") ||
                    "بدون عنوان"}
                </span>
                {h.phone && (
                  <a
                    href={`tel:${h.phone}`}
                    dir="ltr"
                    className="inline-flex items-center gap-1 hover:underline"
                  >
                    <Phone className="size-4" />
                    {h.phone}
                  </a>
                )}
              </DialogDescription>
            </div>
          </div>

          <form
            className="space-y-5 p-5"
            onSubmit={(e) => {
              e.preventDefault();
              setError("");
              create.mutate();
            }}
          >
            <section className="grid gap-3 sm:grid-cols-4">
              <TextField
                label="الوصول"
                type="date"
                dir="ltr"
                value={checkIn}
                min={todayIso()}
                onChange={(e) => {
                  const v = e.target.value;
                  setCheckIn(v);
                  if (checkOut <= v) setCheckOut(addDays(v, 1));
                }}
              />
              <TextField
                label="المغادرة"
                type="date"
                dir="ltr"
                value={checkOut}
                min={addDays(checkIn, 1)}
                onChange={(e) => setCheckOut(e.target.value)}
                hint={n > 0 ? `${n} ليالٍ` : "تاريخ غير صالح"}
              />
              <SelectField
                label="الوجبات"
                aria-label="الوجبات"
                value={meal}
                onChange={(e) => setMeal(e.target.value)}
                hint={
                  meals.length === 0
                    ? "لا توجد أسعار بهذه العملة"
                    : `مسعّر: ${meals.map(mealLabel).join("، ")}${meals.length === 1 ? " فقط" : ""}`
                }
              >
                {/* every meal plan is listed; the ones without a price at this hotel can't be picked */}
                {(Object.keys(MEAL_PLANS) as (keyof typeof MEAL_PLANS)[])
                  .filter((m) => m !== "" || meals.includes(""))
                  .map((m) => (
                    <option key={m || "none"} value={m} disabled={!meals.includes(m)}>
                      {mealLabel(m)}
                      {meals.includes(m) ? "" : " — لا يوجد سعر"}
                    </option>
                  ))}
              </SelectField>
              <SelectField
                label="العملة"
                value={currency}
                onChange={(e) => {
                  setCurrency(e.target.value);
                  const m = offers
                    .filter((o) => o.currency === e.target.value)
                    .map((o) => o.meal_plan);
                  if (!m.includes(meal)) setMeal(m[0] ?? "");
                }}
                disabled={currencies.length <= 1}
              >
                {currencies.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </SelectField>
            </section>

            <section className="overflow-hidden rounded-lg border">
              <header className="flex items-center justify-between gap-2 border-b bg-muted/40 px-4 py-2.5">
                <h3 className="flex items-center gap-2 font-semibold">
                  <BedDouble className="size-4" /> الغرف والأسعار
                </h3>
                <span className="text-xs text-muted-foreground">
                  السعر للغرفة الواحدة{customerForPrice ? " · بأسعار هذا العميل" : ""}
                </span>
              </header>
              {offers.length === 0 ? (
                <p className="p-4 text-sm text-muted-foreground">
                  لا توجد أسعار بيع حالية لهذا الفندق؛ تواصل مع المالية/التعاقدات.
                </p>
              ) : !valid ? (
                <p className="p-4 text-sm text-muted-foreground">
                  اختر تاريخين صحيحين لعرض الأسعار.
                </p>
              ) : quote.error ? (
                <div className="p-4">
                  <ErrorBox error={quote.error} />
                </div>
              ) : !quote.data ? (
                <Loading label="جارٍ حساب الأسعار" />
              ) : (
                <ul className="divide-y">
                  {rows.map((r) => (
                    <li key={r.id} className={cn("px-4 py-3", !r.complete && "opacity-60")}>
                      <div className="flex flex-wrap items-center gap-3">
                        <div className="min-w-40 flex-1">
                          <p className="font-medium">
                            {r.name}{" "}
                            <span dir="ltr" className="text-xs text-muted-foreground">
                              {r.code}
                            </span>
                          </p>
                          <p className="flex items-center gap-1 text-xs text-muted-foreground">
                            <Users className="size-3" /> حتى {r.occupancy} أفراد
                            {r.stopSale ? (
                              <span className="ms-2 text-bad">موقوف البيع</span>
                            ) : r.available !== null ? (
                              <span
                                className={cn("ms-2", r.available > 0 ? "text-good" : "text-bad")}
                              >
                                {r.available > 0 ? `متاح ${r.available}` : "ممتلئ"}
                              </span>
                            ) : (
                              <span className="ms-2">يُؤكد من الفندق</span>
                            )}
                          </p>
                        </div>
                        <div className="text-end">
                          {r.complete ? (
                            <>
                              <p className="font-semibold tabular-nums">
                                {formatMoney(r.total, currency)}
                              </p>
                              <p className="text-xs text-muted-foreground tabular-nums">
                                {formatMoney(r.avg, currency)} / ليلة
                              </p>
                              {r.min !== null && r.total !== null && r.min < r.total && (
                                <p className="text-xs text-[oklch(0.5_0.12_65)] tabular-nums">
                                  حد أدنى {formatMoney(r.min, currency)}
                                </p>
                              )}
                            </>
                          ) : (
                            <p className="text-xs text-bad">بدون سعر لكل الليالي</p>
                          )}
                        </div>
                        <div className="flex items-center gap-1" aria-label={`عدد غرف ${r.name}`}>
                          <Button
                            type="button"
                            size="icon"
                            variant="outline"
                            className="size-8"
                            disabled={r.line.qty === 0}
                            onClick={() => setQty(r.id, r.line.qty - 1)}
                            aria-label="أقل"
                          >
                            <Minus className="size-4" />
                          </Button>
                          <Input
                            dir="ltr"
                            inputMode="numeric"
                            className="h-8 w-12 text-center tabular-nums"
                            value={r.line.qty}
                            disabled={!r.complete}
                            onChange={(e) => setQty(r.id, Math.floor(Number(e.target.value) || 0))}
                          />
                          <Button
                            type="button"
                            size="icon"
                            variant="outline"
                            className="size-8"
                            disabled={!r.complete || r.stopSale}
                            onClick={() => setQty(r.id, r.line.qty + 1)}
                            aria-label="أكثر"
                          >
                            <Plus className="size-4" />
                          </Button>
                        </div>
                      </div>
                      {r.line.qty > 0 && roomCount <= GROUP_ROOMS && (
                        <div className="mt-2 grid gap-2 sm:grid-cols-2">
                          {fitNames(r.line.names, r.line.qty).map((v, i) => (
                            <div
                              key={i}
                              className="space-y-1.5 rounded-md border border-dashed p-2"
                            >
                              <Input
                                value={v}
                                maxLength={120}
                                onChange={(e) => setName(r.id, i, e.target.value)}
                                placeholder={`مستلم ${r.name} ${r.line.qty > 1 ? i + 1 : ""} (اختياري الآن)`}
                                className="h-8 text-sm"
                              />
                              <ChildrenPicker
                                ages={r.line.kids[i] ?? []}
                                max={maxKids(r.id)}
                                onChange={(v) => setKids(r.id, i, v)}
                                prices={kidPrices(
                                  kidQuote.data?.lines,
                                  r.id,
                                  i + 1,
                                  r.line.kids[i] ?? [],
                                  currency,
                                )}
                              />
                            </div>
                          ))}
                        </div>
                      )}
                    </li>
                  ))}
                </ul>
              )}
              {roomCount > GROUP_ROOMS && (
                <p className="flex items-start gap-2 border-t bg-lime/20 px-4 py-2.5 text-sm">
                  <Users className="mt-0.5 size-4 shrink-0 text-primary" />
                  <span>
                    حجز مجموعة ({roomCount} غرفة): الأسماء بعدين بـ«شيت المستلمين» من ملف الحجز،
                    والحجز يتبعت للفندق من غير ما يستنى الأسماء.
                  </span>
                </p>
              )}
              {quote.data && quote.data.issues.length > 0 && (
                <p className="border-t bg-warn/10 px-4 py-2 text-xs">
                  {quote.data.issues.join(" ")}
                </p>
              )}
            </section>

            <section className="rounded-lg border p-4">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <h3 className="flex items-center gap-2 font-semibold">
                  <Building2 className="size-4" /> العميل
                </h3>
                <div className="inline-flex rounded-md border p-0.5 text-sm">
                  {(
                    [
                      ["existing", "عميل مسجل"],
                      ["new", "عميل جديد"],
                    ] as const
                  ).map(([k, v]) => (
                    <button
                      key={k}
                      type="button"
                      onClick={() => setMode(k)}
                      className={cn(
                        "rounded px-3 py-1",
                        mode === k ? "bg-primary-solid text-primary-foreground" : "hover:bg-muted",
                      )}
                    >
                      {k === "new" && <UserPlus className="me-1 inline size-3.5" />}
                      {v}
                    </button>
                  ))}
                </div>
              </div>
              {mode === "existing" ? (
                <>
                  <CustomerPicker value={picked} onChange={setPicked} label="ابحث عن العميل" />
                  <CustomerCreditHint party={picked?.id ?? null} amount={finalTotal} />
                </>
              ) : (
                <div className="grid gap-3 sm:grid-cols-3">
                  <TextField
                    label="اسم العميل"
                    value={nc.name}
                    maxLength={200}
                    onChange={(e) => setNc({ ...nc, name: e.target.value })}
                    required
                  />
                  <Field label="النوع">
                    <div className="flex h-9 items-center gap-4 text-sm">
                      {(
                        [
                          ["individual", "أفراد"],
                          ["company", "شركة"],
                        ] as const
                      ).map(([k, v]) => (
                        <label key={k} className="inline-flex cursor-pointer items-center gap-1.5">
                          <input
                            type="radio"
                            name="kind"
                            checked={nc.kind === k}
                            onChange={() => setNc({ ...nc, kind: k })}
                          />
                          {v}
                        </label>
                      ))}
                    </div>
                  </Field>
                  <TextField
                    label="رقم التليفون"
                    dir="ltr"
                    inputMode="tel"
                    value={nc.phone}
                    maxLength={40}
                    onChange={(e) => setNc({ ...nc, phone: e.target.value })}
                    required
                  />
                </div>
              )}
            </section>

            {roomCount > 0 && (
              <section className="rounded-lg border p-4">
                <h3 className="mb-3 font-semibold">سعر البيع للعميل</h3>
                {kidCount > 0 && (
                  <p
                    className={cn(
                      "mb-3 rounded-md px-3 py-2 text-sm",
                      kidsUnpriced ? "bg-bad/10 text-bad" : "bg-lime/25",
                    )}
                  >
                    {kidsMissingAge
                      ? `${kidCount} أطفال — اختر سن كل طفل عشان يتحسب سعرهم`
                      : kidsUnpriced
                        ? "فيه طفل سنه مالوش سعر في أسعار الفندق؛ تواصل مع الحسابات"
                        : kidQuote.isLoading
                          ? "جارٍ حساب سعر الأطفال…"
                          : `الأطفال (${kidCount}): ${kidsTotal === 0 ? "مجانًا" : formatMoney(kidsTotal, currency)} — داخلين في الإجمالي`}
                  </p>
                )}
                <div className="grid gap-3 sm:grid-cols-3">
                  <div className="rounded-md bg-muted/60 px-3 py-2">
                    <p className="text-xs text-muted-foreground">سعر القائمة</p>
                    <p className="font-semibold tabular-nums">{formatMoney(total, currency)}</p>
                  </div>
                  <div className="rounded-md bg-warn/10 px-3 py-2">
                    <p className="text-xs text-muted-foreground">الحد الأدنى للبيع</p>
                    <p className="font-semibold tabular-nums">{formatMoney(minTotal, currency)}</p>
                  </div>
                  <TextField
                    label={`السعر المتفق عليه (${currency}) — إجمالي الحجز`}
                    aria-label="السعر المتفق عليه"
                    type="number"
                    dir="ltr"
                    min={minTotal}
                    step="0.01"
                    value={sold}
                    placeholder={String(total)}
                    onChange={(e) => setSold(e.target.value)}
                    hint="اتركه فارغًا للبيع بسعر القائمة"
                  />
                </div>
                {belowMin && (
                  <p className="mt-2 rounded-md bg-bad/10 p-2 text-sm text-bad">
                    السعر أقل من الحد الأدنى للبيع ({formatMoney(minTotal, currency)})؛ لا يمكن
                    الحجز به.
                  </p>
                )}
                {typed !== null && !belowMin && finalTotal !== total && (
                  <p className="mt-2 text-sm text-muted-foreground">
                    {finalTotal < total
                      ? `خصم ${formatMoney(total - finalTotal, currency)} من سعر القائمة.`
                      : `أعلى من سعر القائمة بـ ${formatMoney(finalTotal - total, currency)}.`}{" "}
                    <button
                      type="button"
                      className="text-primary hover:underline"
                      onClick={() => setSold("")}
                    >
                      رجوع لسعر القائمة
                    </button>
                  </p>
                )}
              </section>
            )}

            <TextAreaField
              label="ملاحظات (اختياري)"
              value={notes}
              rows={2}
              maxLength={2000}
              onChange={(e) => setNotes(e.target.value)}
            />
            <FormError message={error} />

            <footer className="sticky bottom-0 -mx-5 -mb-5 flex flex-wrap items-center justify-between gap-3 border-t bg-card/95 px-5 py-3 backdrop-blur">
              <div>
                <p className="flex items-center gap-1 text-xs text-muted-foreground">
                  <CalendarRange className="size-3.5" />
                  {roomCount} غرفة{kidCount > 0 ? ` · ${kidCount} أطفال` : ""} · {n > 0 ? n : 0}{" "}
                  ليالٍ
                </p>
                <p className="text-2xl font-bold tabular-nums">
                  {formatMoney(finalTotal, currency)}
                </p>
              </div>
              <div className="flex gap-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={onClose}
                  disabled={create.isPending}
                >
                  إغلاق
                </Button>
                <Button
                  type="submit"
                  disabled={create.isPending || roomCount === 0 || belowMin}
                  className="min-w-44"
                >
                  {create.isPending ? "جارٍ الحجز…" : "احجز — انتظار التأكيد"}
                </Button>
              </div>
            </footer>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
