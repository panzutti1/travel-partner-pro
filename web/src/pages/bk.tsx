// Hotels laid out like a big booking site (owner 2026-11-19: «زي بوكينج دوت كوم بالظبط، الهيرو بس زي ما هو»):
// a results page (search bar, filters with counts and a budget histogram, sort, list / grid, map) and a
// property page (tabs, gallery mosaic, highlights, availability table with «select rooms» → «هحجز» → details
// step, facilities, house rules, fine print, area info, questions). Everything comes from the system; there
// are no guest reviews here because the company has none yet — nothing is invented.
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  ArrowDownUp,
  BedDouble,
  Check,
  ChevronDown,
  ChevronLeft,
  CircleCheck,
  Clock,
  Coffee,
  CreditCard,
  Grid2x2,
  Heart,
  Info,
  LayoutList,
  LogIn,
  LogOut,
  MapPin,
  Maximize2,
  PawPrint,
  Plane,
  Search,
  Share2,
  Sparkles,
  Star,
  Trees,
  Umbrella,
  User,
  Users,
  UtensilsCrossed,
  Waves,
  X,
  Baby,
  CigaretteOff,
  PartyPopper,
  Moon,
  Bus,
  Landmark,
  type LucideIcon,
} from "lucide-react";
import {
  SUPABASE_URL,
  getHotelQuote,
  getItem,
  type CatalogHotel,
  type HotelItem,
  type Quote,
  type QuoteRoom,
} from "../api";
import { Link, Loading, NotFound, PHONE, navigate, useLang } from "../app";
import { ListHero } from "../detail";
import { addDays, fold, mealLabel, money, nightsBetween, photoUrl, shortDate, todayCairo } from "../lib";
import { Field, RequestForm, Stepper } from "../request";
import { AMENITY_ICON } from "../../../src/features/hotels/amenity-icons";
import { AMENITY_LABEL, groupAmenities } from "../../../src/features/hotels/profile";
import { useCatalog } from "./catalog";

type T = (ar: string, en: string) => string;

const PTYPE: Record<string, [string, string]> = {
  hotel: ["فندق", "Hotel"],
  resort: ["منتجع", "Resort"],
  apartment: ["شقة فندقية", "Apartment"],
  aparthotel: ["أبارت أوتيل", "Aparthotel"],
  villa: ["فيلا", "Villa"],
  camp: ["كامب", "Camp"],
  boat: ["مركب نيلي", "Nile cruise"],
  guesthouse: ["بيت ضيافة", "Guest house"],
};
const ptype = (k: string | null | undefined, t: T) => (k && PTYPE[k] ? t(PTYPE[k][0], PTYPE[k][1]) : t("فندق", "Hotel"));
const coverOf = (p: string | null) => photoUrl(SUPABASE_URL, "hotel-photos", p);
const nightsWord = (n: number, t: T) => (n === 1 ? t("ليلة", "night") : n === 2 ? t("ليلتين", "2 nights") : `${n} ${t("ليالي", "nights")}`);

function useSaved() {
  const [saved, setSaved] = useState<string[]>(() => {
    try {
      return JSON.parse(localStorage.getItem("lt.saved.h") ?? "[]") as string[];
    } catch {
      return [];
    }
  });
  const toggle = (slug: string) => {
    const next = saved.includes(slug) ? saved.filter((s) => s !== slug) : [...saved, slug];
    setSaved(next);
    try {
      localStorage.setItem("lt.saved.h", JSON.stringify(next));
    } catch {
      /* private mode */
    }
  };
  return { saved, toggle };
}

function StarRow({ n }: { n: number | null | undefined }) {
  if (!n) return null;
  return (
    <span className="bk-stars" aria-label={`${n} ★`}>
      {Array.from({ length: n }, (_, i) => (
        <Star key={i} size={14} fill="currentColor" strokeWidth={0} />
      ))}
    </span>
  );
}

// ------------------------------------------------------------------ search bar (shared)
type Occ = { adults: number; kids: number; rooms: number };
function SearchBar({
  q,
  setQ,
  ci,
  co,
  setDates,
  occ,
  setOcc,
  onGo,
  compact,
  noPlace,
}: {
  q?: string;
  setQ?: (s: string) => void;
  ci: string;
  co: string;
  setDates: (a: string, b: string) => void;
  occ: Occ;
  setOcc: (o: Occ) => void;
  onGo: () => void;
  compact?: boolean;
  noPlace?: boolean;
}) {
  const { lang, t } = useLang();
  const [open, setOpen] = useState(false);
  const today = todayCairo();
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const off = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener("mousedown", off);
    return () => document.removeEventListener("mousedown", off);
  }, [open]);
  return (
    <form
      className={`bk-search ${compact ? "compact" : ""}`}
      role="search"
      onSubmit={(e) => {
        e.preventDefault();
        setOpen(false);
        onGo();
      }}
    >
      {!noPlace && setQ && (
        <label className="bk-sf bk-sf-place">
          <BedDouble size={22} />
          <span>
            <small>{t("رايح فين؟", "Destination")}</small>
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("الغردقة، السخنة، اسم الفندق…", "Hurghada, Sokhna, hotel name…")} />
          </span>
          {q && (
            <button type="button" className="bk-clear" aria-label={t("امسح", "Clear")} onClick={() => setQ("")}>
              <X size={16} />
            </button>
          )}
        </label>
      )}
      <div className="bk-sf bk-sf-dates">
        <Clock size={22} />
        <label>
          <small>{t("الوصول", "Check-in")}</small>
          <span className="bk-date-v">{shortDate(ci, lang)}</span>
          <input type="date" value={ci} min={today} onChange={(e) => e.target.value && setDates(e.target.value, co > e.target.value ? co : addDays(e.target.value, 1))} />
        </label>
        <span className="bk-dash">—</span>
        <label>
          <small>{t("المغادرة", "Check-out")}</small>
          <span className="bk-date-v">{shortDate(co, lang)}</span>
          <input type="date" value={co} min={addDays(ci, 1)} onChange={(e) => e.target.value && setDates(ci, e.target.value)} />
        </label>
      </div>
      <div className="bk-sf bk-sf-occ" ref={box}>
        <button type="button" className="bk-occ-btn" aria-expanded={open} onClick={() => setOpen(!open)}>
          <User size={22} />
          <span>
            <small>{t("الأفراد والغرف", "Occupancy")}</small>
            {occ.adults} {t("كبار", "adults")} · {occ.kids} {t("أطفال", "children")} · {occ.rooms} {t("غرفة", "room")}
          </span>
          <ChevronDown size={18} />
        </button>
        {open && (
          <div className="bk-occ-pop">
            {(
              [
                ["adults", t("كبار", "Adults"), 1],
                ["kids", t("أطفال", "Children"), 0],
                ["rooms", t("غرف", "Rooms"), 1],
              ] as const
            ).map(([k, l, min]) => (
              <div key={k} className="bk-occ-row">
                <span>{l}</span>
                <Stepper label={l} value={occ[k]} min={min} max={k === "rooms" ? 50 : 200} onChange={(n) => setOcc({ ...occ, [k]: n })} />
              </div>
            ))}
            <button type="button" className="bk-btn bk-btn-line" onClick={() => setOpen(false)}>
              {t("تمام", "Done")}
            </button>
          </div>
        )}
      </div>
      <button type="submit" className="bk-btn bk-go">
        {compact ? t("غيّر البحث", "Change search") : t("ابحث", "Search")}
      </button>
    </form>
  );
}

// ------------------------------------------------------------------ results page
type Sort = "top" | "low" | "high" | "stars_hi" | "stars_lo";
type View = "list" | "grid";
const POP_FILTERS: { key: string; ar: string; en: string; test: (h: CatalogHotel) => boolean }[] = [
  { key: "beach", ar: "على البحر", en: "Beachfront", test: (h) => !!h.beach_note || !!h.amenities?.includes("beach") },
  { key: "pool", ar: "حمام سباحة", en: "Swimming pool", test: (h) => !!h.amenities?.includes("pool") },
  { key: "aqua", ar: "أكوا بارك", en: "Aqua park", test: (h) => !!h.amenities?.includes("aqua_park") },
  { key: "ai", ar: "شامل كليًا", en: "All-inclusive", test: (h) => h.from?.meal_plan === "AI" },
  { key: "s5", ar: "5 نجوم", en: "5 stars", test: (h) => h.stars === 5 },
  { key: "parking", ar: "جراج", en: "Parking", test: (h) => !!h.amenities?.includes("parking") },
  { key: "wifi", ar: "واي فاي مجاني", en: "Free WiFi", test: (h) => !!h.amenities?.includes("wifi") },
  { key: "spa", ar: "سبا", en: "Spa", test: (h) => !!h.amenities?.includes("spa") },
];
const FACILITY_KEYS = ["wifi", "pool", "beach", "parking", "spa", "aqua_park", "kids_pool", "gym", "restaurant", "airport_shuttle", "family_rooms", "accessible"];

export function BkHotelsPage({ params }: { params: URLSearchParams }) {
  const { lang, t } = useLang();
  const { data, error } = useCatalog();
  const today = todayCairo();
  const { saved, toggle } = useSaved();
  const [q, setQ] = useState(params.get("q") ?? params.get("city") ?? "");
  const [applied, setApplied] = useState(q);
  const [ci, setCi] = useState(params.get("in") && params.get("in")! >= today ? params.get("in")! : addDays(today, 14));
  const [co, setCo] = useState(params.get("out") && params.get("out")! > ci ? params.get("out")! : addDays(ci, 3));
  const [occ, setOcc] = useState<Occ>({ adults: 2, kids: 0, rooms: 1 });
  const [sort, setSort] = useState<Sort>("top");
  const [sortOpen, setSortOpen] = useState(false);
  const [view, setView] = useState<View>("list");
  const [on, setOn] = useState<Set<string>>(new Set());
  const [budget, setBudget] = useState<[number, number] | null>(null);
  const [mapOpen, setMapOpen] = useState<string | null>(null);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [quotes, setQuotes] = useState<Record<string, Quote | null>>({});
  const nights = nightsBetween(ci, co);
  const hotels = useMemo(() => data?.hotels ?? [], [data]);

  // live price for the dates (cheapest room per hotel)
  useEffect(() => {
    if (!hotels.length) return;
    let alive = true;
    setQuotes({});
    hotels.slice(0, 40).forEach((h) =>
      getHotelQuote(h.slug, ci, co).then(
        (r) => alive && setQuotes((m) => ({ ...m, [h.slug]: r })),
        () => alive && setQuotes((m) => ({ ...m, [h.slug]: null })),
      ),
    );
    return () => {
      alive = false;
    };
  }, [hotels, ci, co]);

  const best = (slug: string) => {
    const qq = quotes[slug];
    if (!qq) return null;
    // cheapest room that sleeps the adults per room; else the cheapest at all
    const per = Math.ceil(occ.adults / Math.max(1, occ.rooms));
    type Pick = { room: QuoteRoom; meal: string; cur: string; total: number };
    let b: Pick | null = null as Pick | null;
    let any: Pick | null = null as Pick | null;
    for (const o of qq.options)
      for (const r of o.rooms) {
        if (r.on_request || r.total === null) continue;
        const c = { room: r, meal: o.meal_plan, cur: o.currency, total: r.total };
        if (!any || r.total < any.total) any = c;
        if (r.occupancy >= per && (!b || r.total < b.total)) b = c;
      }
    return b ?? any;
  };
  const night = (h: CatalogHotel) => {
    const b = best(h.slug);
    return b ? b.total / Math.max(1, nights) : (h.from?.price ?? null);
  };

  const prices = hotels.map(night).filter((x): x is number => x !== null);
  const pMin = prices.length ? Math.floor(Math.min(...prices) / 100) * 100 : 0;
  const pMax = prices.length ? Math.ceil(Math.max(...prices) / 100) * 100 : 0;
  const [bLo, bHi] = budget ?? [pMin, pMax];

  const tests: Record<string, (h: CatalogHotel) => boolean> = {};
  POP_FILTERS.forEach((f) => (tests[`p:${f.key}`] = f.test));
  [3, 4, 5].forEach((n) => (tests[`s:${n}`] = (h) => h.stars === n));
  FACILITY_KEYS.forEach((k) => (tests[`f:${k}`] = (h) => !!h.amenities?.includes(k)));
  const cities = [...new Set(hotels.map((h) => h.city).filter(Boolean))] as string[];
  cities.forEach((c) => (tests[`c:${c}`] = (h) => h.city === c));
  const ptypes = [...new Set(hotels.map((h) => h.property_type ?? "hotel"))];
  ptypes.forEach((p) => (tests[`t:${p}`] = (h) => (h.property_type ?? "hotel") === p));
  const meals = [...new Set(hotels.map((h) => h.from?.meal_plan).filter(Boolean))] as string[];
  meals.forEach((m) => (tests[`m:${m}`] = (h) => h.from?.meal_plan === m));

  const base = useMemo(() => {
    const words = fold(applied).split(/\s+/).filter(Boolean);
    return hotels.filter((h) => {
      const hay = fold(`${h.name} ${h.city ?? ""} ${h.address ?? ""} ${h.highlights ?? ""}`);
      return words.every((w) => hay.includes(w));
    });
  }, [hotels, applied]);

  const passes = (h: CatalogHotel, skipGroup?: string) => {
    const groups = new Map<string, string[]>();
    on.forEach((k) => {
      const g = k.split(":")[0]!;
      if (g === skipGroup) return;
      groups.set(g, [...(groups.get(g) ?? []), k]);
    });
    for (const [g, keys] of groups) {
      // popular / facilities: all must match; stars, cities, types, meals: any
      const all = g === "p" || g === "f";
      const ok = all ? keys.every((k) => tests[k]?.(h)) : keys.some((k) => tests[k]?.(h));
      if (!ok) return false;
    }
    const n = night(h);
    if (budget && n !== null && (n < bLo || n > bHi)) return false;
    return true;
  };
  const list = base.filter((h) => passes(h));
  const count = (k: string) => base.filter((h) => passes(h, k.split(":")[0]) && tests[k]?.(h)).length;
  const sorted = [...list].sort((a, b) => {
    const na = night(a) ?? Infinity;
    const nb = night(b) ?? Infinity;
    if (sort === "low") return na - nb;
    if (sort === "high") return (nb === Infinity ? -1 : nb) - (na === Infinity ? -1 : na);
    if (sort === "stars_hi") return (b.stars ?? 0) - (a.stars ?? 0);
    if (sort === "stars_lo") return (a.stars ?? 0) - (b.stars ?? 0);
    return Number(b.featured) - Number(a.featured);
  });
  const flip = (k: string) => {
    const n = new Set(on);
    if (n.has(k)) n.delete(k);
    else n.add(k);
    setOn(n);
  };
  const sortLabel: Record<Sort, string> = {
    top: t("اختياراتنا ليك", "Our top picks"),
    low: t("السعر (الأقل الأول)", "Price (lowest first)"),
    high: t("السعر (الأعلى الأول)", "Price (highest first)"),
    stars_hi: t("النجوم (الأعلى الأول)", "Stars (highest first)"),
    stars_lo: t("النجوم (الأقل الأول)", "Stars (lowest first)"),
  };
  const place = applied.trim() || t("كل الوجهات", "All destinations");
  const go = () => {
    setApplied(q);
    const p = new URLSearchParams({ in: ci, out: co });
    if (q.trim()) p.set("q", q.trim());
    navigate(`/hotels?${p}`, true);
  };
  const hotelUrl = (h: CatalogHotel) => `/hotels/${h.slug}?${new URLSearchParams({ in: ci, out: co, a: String(occ.adults), k: String(occ.kids), r: String(occ.rooms) })}`;

  // histogram of night prices
  const bins = 24;
  const hist = Array.from({ length: bins }, () => 0);
  prices.forEach((p) => {
    const i = pMax > pMin ? Math.min(bins - 1, Math.floor(((p - pMin) / (pMax - pMin)) * bins)) : 0;
    hist[i]!++;
  });
  const hMax = Math.max(1, ...hist);
  const cur = hotels.find((h) => h.from)?.from?.currency ?? "EGP";

  const Group = ({ title, keys }: { title: string; keys: [string, string][] }) =>
    keys.length ? (
      <div className="bk-fgroup">
        <p className="bk-fgroup-t">{title}</p>
        {keys.map(([k, l]) => {
          const c = count(k);
          return (
            <label key={k} className={`bk-check ${c === 0 && !on.has(k) ? "dim" : ""}`}>
              <input type="checkbox" checked={on.has(k)} onChange={() => flip(k)} />
              <span>{l}</span>
              <small>{c}</small>
            </label>
          );
        })}
      </div>
    ) : null;

  const mapHotel = hotels.find((h) => h.slug === mapOpen) ?? sorted.find((h) => h.latitude) ?? null;

  return (
    <>
      <ListHero
        pic="hurghada.jpg"
        crumbs={[
          [t("الرئيسية", "Home"), "/"],
          [t("الفنادق", "Hotels"), null],
        ]}
        title={t("الفنادق والمنتجعات", "Hotels & resorts")}
        line={t("كل الأسعار هنا أسعار شركات. اختار الفندق والتواريخ وابعت الطلب.", "Every price here is a company rate. Pick a hotel and dates, then send a request.")}
        count={data ? `${hotels.length} ${t("فندق", hotels.length === 1 ? "hotel" : "hotels")}` : null}
      >
        <SearchBar q={q} setQ={setQ} ci={ci} co={co} setDates={(a, b) => (setCi(a), setCo(b))} occ={occ} setOcc={setOcc} onGo={go} />
      </ListHero>

      <div className="bk-page">
        <div className="lt-wrap">
          <nav className="bk-crumbs" aria-label={t("مكانك", "Breadcrumb")}>
            <Link to="/">{t("الرئيسية", "Home")}</Link>
            <ChevronLeft size={14} />
            <Link to="/hotels">{t("الفنادق", "Hotels")}</Link>
            {applied.trim() && (
              <>
                <ChevronLeft size={14} />
                <span>{applied}</span>
              </>
            )}
            <ChevronLeft size={14} />
            <span>{t("نتايج البحث", "Search results")}</span>
          </nav>

          <div className="bk-results">
            <aside className={`bk-side ${filtersOpen ? "open" : ""}`}>
              <div className="bk-mapbox">
                <iframe title={t("الخريطة", "Map")} tabIndex={-1} loading="lazy" src={`https://maps.google.com/maps?q=${encodeURIComponent(mapHotel?.latitude ? `${mapHotel.latitude},${mapHotel.longitude}` : applied || "Egypt")}&z=${mapHotel?.latitude ? 10 : 5}&output=embed`} />
                <button type="button" className="bk-btn" onClick={() => setMapOpen(sorted[0]?.slug ?? "")}>
                  <MapPin size={16} /> {t("اعرض على الخريطة", "Show on map")}
                </button>
              </div>
              <div className="bk-filters">
                <div className="bk-filters-h">
                  <span>{t("فلتر حسب:", "Filter by:")}</span>
                  {(on.size > 0 || budget) && (
                    <button type="button" className="bk-link" onClick={() => (setOn(new Set()), setBudget(null))}>
                      {t("امسح الكل", "Clear all")}
                    </button>
                  )}
                  <button type="button" className="bk-filters-x" onClick={() => setFiltersOpen(false)} aria-label={t("اقفل", "Close")}>
                    <X size={18} />
                  </button>
                </div>
                {prices.length > 1 && pMax > pMin && (
                  <div className="bk-fgroup">
                    <p className="bk-fgroup-t">{t("ميزانيتك (لليلة)", "Your budget (per night)")}</p>
                    <p className="bk-budget-v">
                      {money(bLo, cur, lang)} – {money(bHi, cur, lang)}
                      {bHi >= pMax ? "+" : ""}
                    </p>
                    <div className="bk-hist" aria-hidden="true">
                      {hist.map((v, i) => {
                        const at = pMin + ((pMax - pMin) * (i + 0.5)) / bins;
                        return <span key={i} className={at >= bLo && at <= bHi ? "in" : ""} style={{ height: `${(v / hMax) * 100}%` }} />;
                      })}
                    </div>
                    <div className="bk-range">
                      <input type="range" min={pMin} max={pMax} step={50} value={bLo} aria-label={t("أقل سعر", "Minimum")} onChange={(e) => setBudget([Math.min(Number(e.target.value), bHi - 50), bHi])} />
                      <input type="range" min={pMin} max={pMax} step={50} value={bHi} aria-label={t("أعلى سعر", "Maximum")} onChange={(e) => setBudget([bLo, Math.max(Number(e.target.value), bLo + 50)])} />
                    </div>
                  </div>
                )}
                <Group title={t("فلاتر شائعة", "Popular filters")} keys={POP_FILTERS.map((f) => [`p:${f.key}`, t(f.ar, f.en)])} />
                <Group title={t("المدينة", "City")} keys={cities.map((c) => [`c:${c}`, c])} />
                <Group title={t("تصنيف النجوم", "Property rating")} keys={[5, 4, 3].map((n) => [`s:${n}`, `${n} ${t("نجوم", "stars")}`])} />
                <Group title={t("الوجبات", "Meals")} keys={meals.map((m) => [`m:${m}`, mealLabel(m, lang)])} />
                <Group title={t("نوع المكان", "Property type")} keys={ptypes.map((p) => [`t:${p}`, ptype(p, t)])} />
                <Group title={t("المرافق", "Facilities")} keys={FACILITY_KEYS.filter((k) => AMENITY_LABEL[k]).map((k) => [`f:${k}`, AMENITY_LABEL[k]!])} />
              </div>
            </aside>

            <section className="bk-main">
              <div className="bk-main-head">
                <h1 className="bk-h1">
                  {place}: {list.length} {t("مكان متاح", list.length === 1 ? "property found" : "properties found")}
                </h1>
                <div className="bk-views" role="group" aria-label={t("طريقة العرض", "View")}>
                  <button type="button" className={view === "list" ? "on" : ""} aria-pressed={view === "list"} onClick={() => setView("list")}>
                    <LayoutList size={16} /> {t("قايمة", "List")}
                  </button>
                  <button type="button" className={view === "grid" ? "on" : ""} aria-pressed={view === "grid"} onClick={() => setView("grid")}>
                    <Grid2x2 size={16} /> {t("مربعات", "Grid")}
                  </button>
                </div>
              </div>
              <div className="bk-tools">
                <div className="bk-sort">
                  <button type="button" className="bk-pill" aria-expanded={sortOpen} onClick={() => setSortOpen(!sortOpen)}>
                    <ArrowDownUp size={16} /> {t("رتّب حسب:", "Sort by:")} {sortLabel[sort]} <ChevronDown size={16} />
                  </button>
                  {sortOpen && (
                    <ul className="bk-menu" role="listbox">
                      {(Object.keys(sortLabel) as Sort[]).map((s) => (
                        <li key={s}>
                          <button type="button" role="option" aria-selected={sort === s} className={sort === s ? "on" : ""} onClick={() => (setSort(s), setSortOpen(false))}>
                            {sortLabel[s]}
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
                <button type="button" className="bk-pill bk-only-sm" onClick={() => setFiltersOpen(true)}>
                  {t("الفلاتر", "Filters")} {on.size ? `(${on.size})` : ""}
                </button>
              </div>

              {error && <p className="lt-err">{error}</p>}
              {!data && !error && <Loading />}
              {data && list.length === 0 && (
                <div className="bk-empty">
                  <p className="bk-h3">{t("مفيش أماكن بالاختيارات دي", "No properties match these filters")}</p>
                  <p>{t("شيل فلتر أو غيّر الوجهة. ولو عايز فندق مش موجود، فريقنا يجيبلك سعره.", "Remove a filter or change the destination. Need a hotel that isn't listed? Our team will get you a price.")}</p>
                  <a className="bk-btn" href={`https://wa.me/2${PHONE}`} target="_blank" rel="noreferrer">
                    {t("اطلبه على واتساب", "Ask on WhatsApp")}
                  </a>
                </div>
              )}

              <div className={view === "grid" ? "bk-grid" : "bk-list"}>
                {sorted.map((h) => {
                  const b = best(h.slug);
                  const loading = quotes[h.slug] === undefined;
                  const url = hotelUrl(h);
                  return (
                    <article key={h.slug} className={`bk-card ${h.featured ? "featured" : ""}`}>
                      <div className="bk-card-pic">
                        <Link to={url}>
                          <img src={coverOf(h.cover)} alt="" loading="lazy" />
                        </Link>
                        {h.featured && <span className="bk-ribbon">{t("مميز", "Featured")}</span>}
                        <button type="button" className={`bk-heart ${saved.includes(h.slug) ? "on" : ""}`} aria-pressed={saved.includes(h.slug)} aria-label={t("احفظه", "Save")} onClick={() => toggle(h.slug)}>
                          <Heart size={18} fill={saved.includes(h.slug) ? "currentColor" : "none"} />
                        </button>
                      </div>
                      <div className="bk-card-body">
                        <div className="bk-card-top">
                          <div>
                            <h3 className="bk-card-t">
                              <Link to={url}>{h.name}</Link> <StarRow n={h.stars} />
                            </h3>
                            <p className="bk-card-loc">
                              {h.city && (
                                <Link to={`/hotels?q=${encodeURIComponent(h.city)}`} className="bk-link">
                                  {h.city}
                                </Link>
                              )}
                              {h.latitude ? (
                                <button type="button" className="bk-link" onClick={() => setMapOpen(h.slug)}>
                                  {t("اعرض على الخريطة", "Show on map")}
                                </button>
                              ) : null}
                              {h.center_distance && <span>{h.center_distance}</span>}
                            </p>
                            {(h.beach_note || h.location_note) && (
                              <p className="bk-tags">
                                {h.beach_note && (
                                  <span className="bk-tag">
                                    <Umbrella size={13} /> {h.beach_note}
                                  </span>
                                )}
                                {h.location_note && <span className="bk-tag">{h.location_note}</span>}
                              </p>
                            )}
                          </div>
                          <div className="bk-score" title={ptype(h.property_type, t)}>
                            <span>
                              <strong>{ptype(h.property_type, t)}</strong>
                              <small>{h.stars ? `${h.stars} ${t("نجوم", "stars")}` : ""}</small>
                            </span>
                            <b>{h.stars ? `${h.stars}★` : <BedDouble size={16} />}</b>
                          </div>
                        </div>
                        <div className="bk-card-bottom">
                          <div className="bk-room">
                            {b ? (
                              <>
                                <p className="bk-room-n">
                                  {t("غرفة", "Room")} {b.room.name}
                                </p>
                                <p className="bk-muted">
                                  {t("تكفي", "Sleeps")} {b.room.occupancy} {t("كبار", "adults")}
                                  {b.room.max_children ? ` + ${b.room.max_children} ${t("أطفال", "children")}` : ""}
                                </p>
                                <p className="bk-green">
                                  <UtensilsCrossed size={14} /> {mealLabel(b.meal, lang)}
                                </p>
                              </>
                            ) : (
                              h.highlights && <p className="bk-muted bk-clamp">{h.highlights}</p>
                            )}
                            <p className="bk-green bk-strong">
                              <Check size={15} /> {t("من غير دفع أونلاين", "No online payment")}
                            </p>
                            <p className="bk-green">
                              <Check size={15} /> {t("فريق الحجوزات بيأكدلك التوفر", "Our team confirms availability")}
                            </p>
                          </div>
                          <div className="bk-price">
                            {b ? (
                              <>
                                <small>
                                  {nightsWord(nights, t)}، {occ.adults} {t("كبار", "adults")}
                                </small>
                                <strong>{money(b.total * occ.rooms, b.cur, lang)}</strong>
                                <small>{t("سعر الشركات", "Company rate")}</small>
                              </>
                            ) : loading && h.from ? (
                              <small>{t("بنحسب السعر…", "Checking price…")}</small>
                            ) : h.from ? (
                              <>
                                <small>{t("يبدأ من", "From")}</small>
                                <strong>{money(h.from.price, h.from.currency, lang)}</strong>
                                <small>{t("لليلة · سعر الشركات", "per night · company rate")}</small>
                              </>
                            ) : (
                              <strong className="bk-req">{t("السعر عند الطلب", "Price on request")}</strong>
                            )}
                            <Link to={url} className="bk-btn">
                              {t("شوف الغرف المتاحة", "See availability")} <ChevronLeft size={16} className="bk-flip" />
                            </Link>
                          </div>
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            </section>
          </div>
        </div>
      </div>

      {mapOpen !== null && (
        <div className="bk-modal" role="dialog" aria-modal="true" aria-label={t("الخريطة", "Map")}>
          <div className="bk-modal-box bk-mapmodal">
            <button type="button" className="bk-modal-x" onClick={() => setMapOpen(null)} aria-label={t("اقفل", "Close")}>
              <X size={20} />
            </button>
            <ul className="bk-maplist">
              {sorted.map((h) => (
                <li key={h.slug}>
                  <button type="button" className={mapHotel?.slug === h.slug ? "on" : ""} onClick={() => setMapOpen(h.slug)}>
                    <img src={coverOf(h.cover)} alt="" />
                    <span>
                      <strong>{h.name}</strong>
                      <StarRow n={h.stars} />
                      <small>{h.city}</small>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
            <div className="bk-mapframe">
              {mapHotel?.latitude ? (
                <iframe title={mapHotel.name} src={`https://maps.google.com/maps?q=${mapHotel.latitude},${mapHotel.longitude}&z=14&output=embed`} />
              ) : (
                <p className="bk-muted">{t("الفندق ده لسه مكانه مش متسجل على الخريطة.", "This hotel's location isn't set yet.")}</p>
              )}
              {mapHotel && (
                <Link to={hotelUrl(mapHotel)} className="bk-btn bk-mapgo">
                  {mapHotel.name} — {t("شوف الغرف", "See rooms")}
                </Link>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}

// ------------------------------------------------------------------ property page
const NEAR: Record<string, [string, string, LucideIcon]> = {
  nearby: ["إيه اللي جنبه", "What's nearby", MapPin],
  food: ["مطاعم وكافيهات", "Restaurants & cafes", UtensilsCrossed],
  beach: ["شواطئ", "Beaches", Umbrella],
  attraction: ["أماكن سياحية", "Top attractions", Landmark],
  transport: ["مواصلات", "Public transit", Bus],
  airport: ["أقرب مطارات", "Closest airports", Plane],
};
const CARD: Record<string, string> = {
  visa: "VISA",
  mastercard: "Mastercard",
  meeza: "ميزة",
  amex: "AMEX",
  cash: "كاش",
  transfer: "تحويل بنكي",
  instapay: "InstaPay",
};

function Gallery({ pics, alt, onOpen }: { pics: string[]; alt: string; onOpen: (i: number) => void }) {
  const { t } = useLang();
  const p = (i: number) => pics[i % pics.length]!;
  const more = pics.length - 8;
  return (
    <div className="bk-gal">
      <button type="button" className="bk-gal-big" onClick={() => onOpen(0)}>
        <img src={p(0)} alt={alt} />
      </button>
      <button type="button" className="bk-gal-s1" onClick={() => onOpen(1)}>
        <img src={p(1)} alt="" />
      </button>
      <button type="button" className="bk-gal-s2" onClick={() => onOpen(2)}>
        <img src={p(2)} alt="" />
      </button>
      <div className="bk-gal-row">
        {[3, 4, 5, 6, 7].map((i) => (
          <button key={i} type="button" onClick={() => onOpen(i % pics.length)}>
            <img src={p(i)} alt="" loading="lazy" />
            {i === 7 && more > 0 && <span className="bk-gal-more">+{more} {t("صورة", "photos")}</span>}
          </button>
        ))}
      </div>
    </div>
  );
}

function PhotoViewer({ pics, start, title, onClose }: { pics: string[]; start: number; title: string; onClose: () => void }) {
  const { lang, t } = useLang();
  const [i, setI] = useState(start);
  useEffect(() => {
    const rtl = lang === "ar";
    const on = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      if (e.key === "ArrowLeft") setI((n) => (n + (rtl ? 1 : -1) + pics.length) % pics.length);
      if (e.key === "ArrowRight") setI((n) => (n + (rtl ? -1 : 1) + pics.length) % pics.length);
    };
    window.addEventListener("keydown", on);
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", on);
      document.body.style.overflow = "";
    };
  }, [lang, onClose, pics.length]);
  return (
    <div className="bk-viewer" role="dialog" aria-modal="true" aria-label={title}>
      <div className="bk-viewer-top">
        <strong>{title}</strong>
        <span>
          {i + 1} / {pics.length}
        </span>
        <button type="button" onClick={onClose} aria-label={t("اقفل", "Close")}>
          {t("اقفل", "Close")} <X size={18} />
        </button>
      </div>
      <div className="bk-viewer-stage">
        <button type="button" className="prev" onClick={() => setI((i - 1 + pics.length) % pics.length)} aria-label={t("اللي قبلها", "Previous")}>
          ‹
        </button>
        <img src={pics[i]} alt="" key={pics[i]} />
        <button type="button" className="next" onClick={() => setI((i + 1) % pics.length)} aria-label={t("اللي بعدها", "Next")}>
          ›
        </button>
      </div>
      <div className="bk-viewer-strip">
        {pics.map((p, n) => (
          <button key={p + n} type="button" className={n === i ? "on" : ""} onClick={() => setI(n)}>
            <img src={p} alt="" loading="lazy" />
          </button>
        ))}
      </div>
    </div>
  );
}

function Accordion({ items }: { items: { q: string; a: string }[] }) {
  const [open, setOpen] = useState(-1);
  return (
    <div className="bk-acc">
      {items.map((f, i) => (
        <div key={i} className={open === i ? "on" : ""}>
          <button type="button" aria-expanded={open === i} onClick={() => setOpen(open === i ? -1 : i)}>
            <span>{f.q}</span>
            <ChevronDown size={18} />
          </button>
          {open === i && <p>{f.a}</p>}
        </div>
      ))}
    </div>
  );
}

const childRule = (r: { age_from: number; age_to: number; kind: string; pct?: number; child_no: number }, t: T) => {
  const who = r.child_no === 0 ? t("أي طفل زيادة", "Any extra child") : `${t("الطفل", "Child")} ${r.child_no}`;
  const what =
    r.kind === "free"
      ? t("مجانًا", "free")
      : r.kind === "pct"
        ? `${r.pct ?? 0}% ${t("من سعر الغرفة", "of the room rate")}`
        : r.kind === "full"
          ? t("بسعر الكبار", "charged as an adult")
          : t("سعر ثابت لليلة", "a fixed nightly rate");
  return { who, ages: `${r.age_from}–${r.age_to} ${t("سنة", "years")}`, what };
};

export function BkHotelPage({ slug, params }: { slug: string; params: URLSearchParams }) {
  const { lang, t } = useLang();
  const today = todayCairo();
  const { saved, toggle } = useSaved();
  const [h, setH] = useState<HotelItem | null | undefined>(undefined);
  const [ci, setCi] = useState(params.get("in") && params.get("in")! >= today ? params.get("in")! : addDays(today, 14));
  const [co, setCo] = useState(params.get("out") && params.get("out")! > ci ? params.get("out")! : addDays(ci, 3));
  const [occ, setOcc] = useState<Occ>({
    adults: Math.max(1, Number(params.get("a")) || 2),
    kids: Math.max(0, Number(params.get("k")) || 0),
    rooms: Math.max(1, Number(params.get("r")) || 1),
  });
  const [qd, setQd] = useState({ ci, co });
  const [quote, setQuote] = useState<Quote | null | undefined>(undefined);
  const [qty, setQty] = useState<Record<string, number>>({});
  const [meal, setMeal] = useState<string>("");
  const [step, setStep] = useState<"pick" | "details">("pick");
  const [viewer, setViewer] = useState<number | null>(null);
  const [roomInfo, setRoomInfo] = useState<string | null>(null);
  const [mapOpen, setMapOpen] = useState(false);
  const [kidsAges, setKidsAges] = useState<number[]>([]);
  const [shared, setShared] = useState(false);
  const [tab, setTab] = useState("overview");
  const nights = nightsBetween(qd.ci, qd.co);

  useEffect(() => {
    getItem<HotelItem>("hotel", slug).then(setH, () => setH(null));
  }, [slug]);
  useEffect(() => {
    if (h) document.title = `${h.name} — Location Travel B2B`;
  }, [h]);
  useEffect(() => {
    let alive = true;
    setQuote(undefined);
    setQty({});
    getHotelQuote(slug, qd.ci, qd.co).then(
      (r) => alive && setQuote(r),
      () => alive && setQuote(null),
    );
    return () => {
      alive = false;
    };
  }, [slug, qd]);
  useEffect(() => {
    setKidsAges((a) => Array.from({ length: occ.kids }, (_, i) => a[i] ?? 5));
  }, [occ.kids]);
  useEffect(() => {
    const ids = ["overview", "rooms", "facilities", "rules", "fine", "faq"];
    if (!("IntersectionObserver" in window)) return;
    const io = new IntersectionObserver((es) => es.forEach((e) => e.isIntersecting && setTab(e.target.id)), { rootMargin: "-25% 0px -65% 0px" });
    ids.forEach((id) => {
      const el = document.getElementById(id);
      if (el) io.observe(el);
    });
    return () => io.disconnect();
  }, [h, step]);

  if (h === undefined) return <Loading />;
  if (h === null) return <NotFound />;

  const x = h.web_extra ?? {};
  const pics = (h.photos.length ? h.photos : [{ path: h.cover, caption: null, room_type_id: null }]).map((p) => coverOf(p.path));
  const roomPics = (id: string) => h.photos.filter((p) => p.room_type_id === id).map((p) => coverOf(p.path));
  const popular = (x.popular?.length ? x.popular : h.amenities).filter((a) => AMENITY_LABEL[a]).slice(0, 10);
  const grouped = groupAmenities(h.amenities);
  const options = quote?.options ?? [];
  const mealOpts = options.map((o) => o.meal_plan);
  const shownOpts = meal ? options.filter((o) => o.meal_plan === meal) : options;
  const key = (m: string, id: string) => `${m}|${id}`;
  const chosen = Object.entries(qty).filter(([, n]) => n > 0);
  const chosenMeal = chosen[0]?.[0].split("|")[0] ?? "";
  const chosenOpt = options.find((o) => o.meal_plan === chosenMeal);
  const lines = chosen
    .map(([k, n]) => {
      const id = k.split("|")[1]!;
      const r = chosenOpt?.rooms.find((rr) => rr.room_type_id === id);
      return r ? { r, n } : null;
    })
    .filter((l): l is { r: QuoteRoom; n: number } => l !== null);
  const roomsCount = lines.reduce((s, l) => s + l.n, 0);
  const total = lines.some((l) => l.r.total === null) ? null : lines.reduce((s, l) => s + (l.r.total ?? 0) * l.n, 0);
  const capacity = lines.reduce((s, l) => s + l.r.occupancy * l.n, 0);
  const pickQty = (m: string, id: string, n: number) => {
    // one meal plan per request: picking in another plan starts over
    const next: Record<string, number> = m === chosenMeal || !chosenMeal ? { ...qty } : {};
    next[key(m, id)] = n;
    setQty(next);
  };
  const problem = !roomsCount
    ? t("اختار غرفة واحدة على الأقل", "Select at least one room")
    : capacity < occ.adults
      ? t(`الغرف دي تكفي ${capacity} كبار بس — زوّد غرف`, `These rooms sleep ${capacity} adults — add rooms`)
      : "";
  const cards = x.rules?.cards ?? [];
  const policyRules = (h.child_policy?.rules ?? []).filter((r) => r.active !== false);
  const goRooms = () => document.getElementById("rooms")?.scrollIntoView({ behavior: "smooth" });
  const share = async () => {
    try {
      if (navigator.share) await navigator.share({ title: h.name, url: location.href });
      else {
        await navigator.clipboard.writeText(location.href);
        setShared(true);
        setTimeout(() => setShared(false), 2000);
      }
    } catch {
      /* closed */
    }
  };
  const mapSrc = h.latitude !== null && h.longitude !== null ? `https://maps.google.com/maps?q=${h.latitude},${h.longitude}&z=14&output=embed` : h.address ? `https://maps.google.com/maps?q=${encodeURIComponent(`${h.name} ${h.address}`)}&z=13&output=embed` : null;

  const tabs: [string, string][] = [
    ["overview", t("نظرة عامة", "Overview")],
    ["rooms", t("المعلومات والأسعار", "Info & prices")],
    ["facilities", t("المرافق", "Facilities")],
    ["rules", t("قواعد الفندق", "House rules")],
    ["fine", t("معلومات مهمة", "The fine print")],
    ...(x.faq?.length ? [["faq", t("أسئلة متكررة", "FAQs")] as [string, string]] : []),
  ];

  if (step === "details")
    return (
      <div className="bk-page bk-checkout">
        <div className="lt-wrap">
          <ol className="bk-steps">
            <li className="done">
              <span>
                <Check size={14} />
              </span>
              {t("اختيارك", "Your selection")}
            </li>
            <li className="on">
              <span>2</span>
              {t("بياناتك", "Your details")}
            </li>
            <li>
              <span>3</span>
              {t("تأكيد الحجز", "Finish booking")}
            </li>
          </ol>
          <div className="bk-co">
            <aside className="bk-co-side">
              <div className="bk-box">
                <p className="bk-muted">{ptype(x.property_type, t)} <StarRow n={h.stars} /></p>
                <p className="bk-h3">{h.name}</p>
                <p className="bk-muted">{h.address}</p>
                {x.location_note && <p className="bk-green">{x.location_note}</p>}
                {popular.length > 0 && (
                  <p className="bk-mini-amen">
                    {popular.slice(0, 4).map((a) => {
                      const I = AMENITY_ICON[a] ?? Check;
                      return (
                        <span key={a}>
                          <I size={14} /> {AMENITY_LABEL[a]}
                        </span>
                      );
                    })}
                  </p>
                )}
              </div>
              <div className="bk-box">
                <p className="bk-h4">{t("تفاصيل حجزك", "Your booking details")}</p>
                <div className="bk-co-dates">
                  <div>
                    <small>{t("الوصول", "Check-in")}</small>
                    <strong>{shortDate(qd.ci, lang)}</strong>
                    {h.check_in_time && <small>{t("من", "From")} {h.check_in_time}</small>}
                  </div>
                  <div>
                    <small>{t("المغادرة", "Check-out")}</small>
                    <strong>{shortDate(qd.co, lang)}</strong>
                    {h.check_out_time && <small>{t("لحد", "Until")} {h.check_out_time}</small>}
                  </div>
                </div>
                <p>
                  {t("مدة الإقامة:", "Total length of stay:")} <strong>{nightsWord(nights, t)}</strong>
                </p>
                <hr />
                <p className="bk-h4">{t("اخترت:", "You selected:")}</p>
                {lines.map((l) => (
                  <p key={l.r.room_type_id}>
                    {l.n} × {t("غرفة", "Room")} {l.r.name} · {mealLabel(chosenMeal, lang)}
                  </p>
                ))}
                <button type="button" className="bk-link" onClick={() => (setStep("pick"), setTimeout(goRooms, 50))}>
                  {t("غيّر اختيارك", "Change your selection")}
                </button>
              </div>
              <div className="bk-box bk-co-price">
                <p className="bk-h4">{t("ملخص السعر", "Your price summary")}</p>
                <div className="bk-co-total">
                  <span>{t("الإجمالي", "Price")}</span>
                  <strong>{total === null ? t("عند الطلب", "On request") : money(total, chosenOpt?.currency ?? "EGP", lang)}</strong>
                </div>
                <p className="bk-muted">{t("سعر شركات وقت الطلب. السعر النهائي بيأكده فريق الحجوزات.", "Company rate when sent. Our team confirms the final price.")}</p>
              </div>
              <div className="bk-box">
                <p className="bk-h4">{t("هتدفع إمتى؟", "How much will it cost to cancel?")}</p>
                <p className="bk-green">
                  <Check size={15} /> {t("مفيش دفع دلوقتي", "No payment today")}
                </p>
                <p className="bk-muted">{x.rules?.prepayment ?? t("بعد ما فريق الحجوزات يأكد التوفر، بيبعتلك طريقة الدفع.", "After our team confirms availability they send you how to pay.")}</p>
                {x.rules?.cancellation && <p className="bk-muted">{x.rules.cancellation}</p>}
              </div>
            </aside>
            <section className="bk-co-main">
              <div className="bk-box bk-signin-note">
                <Info size={18} /> {t("مش محتاج حساب — اكتب بيانات شركتك وفريقنا هيكلمك.", "No account needed — enter your company details and our team will call you.")}
              </div>
              <div className="bk-box bk-co-form">
                <p className="bk-h3">{t("اكتب بياناتك", "Enter your details")}</p>
                <RequestForm
                  kind="hotel"
                  slug={h.slug}
                  problem={problem}
                  details={() =>
                    chosenOpt
                      ? {
                          hotel: {
                            check_in: qd.ci,
                            check_out: qd.co,
                            meal_plan: chosenOpt.meal_plan,
                            currency: chosenOpt.currency,
                            rooms: lines.map((l) => ({ room_type_id: l.r.room_type_id, qty: l.n })),
                            adults: occ.adults,
                            children: kidsAges,
                          },
                        }
                      : null
                  }
                  summary={
                    <div className="bk-co-people">
                      <div className="lt-row lt-between">
                        <span>{t("الكبار", "Adults")}</span>
                        <Stepper label={t("الكبار", "Adults")} value={occ.adults} min={1} max={200} onChange={(n) => setOcc({ ...occ, adults: n })} />
                      </div>
                      <div className="lt-row lt-between">
                        <span>{t("الأطفال", "Children")}</span>
                        <Stepper label={t("الأطفال", "Children")} value={occ.kids} min={0} max={60} onChange={(n) => setOcc({ ...occ, kids: n })} />
                      </div>
                      {occ.kids > 0 && (
                        <div className="bk-ages">
                          {kidsAges.map((a, i) => (
                            <Field key={i} label={`${t("سن الطفل", "Age of child")} ${i + 1}`}>
                              <select value={a} onChange={(e) => setKidsAges(kidsAges.map((v, j) => (j === i ? Number(e.target.value) : v)))}>
                                {Array.from({ length: 18 }, (_, n) => (
                                  <option key={n} value={n}>
                                    {n === 0 ? t("أقل من سنة", "Under 1") : `${n} ${t("سنة", "years")}`}
                                  </option>
                                ))}
                              </select>
                            </Field>
                          ))}
                        </div>
                      )}
                    </div>
                  }
                />
              </div>
            </section>
          </div>
        </div>
      </div>
    );

  return (
    <>
      <div className="bk-page bk-prop">
        <div className="lt-wrap">
          <nav className="bk-crumbs" aria-label={t("مكانك", "Breadcrumb")}>
            <Link to="/">{t("الرئيسية", "Home")}</Link>
            <ChevronLeft size={14} />
            <Link to="/hotels">{t("الفنادق", "Hotels")}</Link>
            {h.city && (
              <>
                <ChevronLeft size={14} />
                <Link to={`/hotels?q=${encodeURIComponent(h.city)}`}>{h.city}</Link>
              </>
            )}
            <ChevronLeft size={14} />
            <span>{h.name}</span>
          </nav>
        </div>
        <nav className="bk-tabs" aria-label={t("أجزاء الصفحة", "On this page")}>
          <div className="lt-wrap bk-tabs-in">
            {tabs.map(([id, l]) => (
              <a
                key={id}
                href={`#${id}`}
                className={tab === id ? "on" : ""}
                onClick={(e) => {
                  e.preventDefault();
                  document.getElementById(id)?.scrollIntoView({ behavior: "smooth" });
                }}
              >
                {l}
              </a>
            ))}
          </div>
        </nav>

        <div className="lt-wrap" id="overview">
          <div className="bk-title">
            <div>
              <p className="bk-title-pre">
                <StarRow n={h.stars} />
                <span className="bk-chip">{ptype(x.property_type, t)}</span>
                {x.beach_note && (
                  <span className="bk-chip">
                    <Umbrella size={13} /> {x.beach_note}
                  </span>
                )}
              </p>
              <h1 className="bk-h1 bk-name">{h.name}</h1>
              <p className="bk-addr">
                <MapPin size={18} />
                <span>{h.address || h.city}</span>
                {mapSrc && (
                  <button type="button" className="bk-link bk-strong" onClick={() => setMapOpen(true)}>
                    {x.location_note ? `${x.location_note} — ` : ""}
                    {t("اعرض الخريطة", "show map")}
                  </button>
                )}
              </p>
            </div>
            <div className="bk-title-act">
              <button type="button" className={`bk-icon-btn ${saved.includes(h.slug) ? "on" : ""}`} aria-pressed={saved.includes(h.slug)} aria-label={t("احفظه", "Save")} onClick={() => toggle(h.slug)}>
                <Heart size={20} fill={saved.includes(h.slug) ? "currentColor" : "none"} />
              </button>
              <button type="button" className="bk-icon-btn" aria-label={t("شارك", "Share")} onClick={share}>
                <Share2 size={20} />
              </button>
              <button type="button" className="bk-btn" onClick={goRooms}>
                {t("احجز", "Reserve")}
              </button>
              {shared && <span className="bk-toast">{t("اتنسخ اللينك", "Link copied")}</span>}
            </div>
          </div>

          <div className="bk-top">
            <Gallery pics={pics} alt={h.name} onOpen={setViewer} />
            <aside className="bk-top-side">
              <div className="bk-box bk-why">
                <div className="bk-score big">
                  <span>
                    <strong>{ptype(x.property_type, t)}</strong>
                    <small>{h.stars ? `${h.stars} ${t("نجوم", "stars")}` : h.city}</small>
                  </span>
                  <b>{h.stars ? `${h.stars}★` : <BedDouble size={18} />}</b>
                </div>
                {h.highlights && <p className="bk-why-q">«{h.highlights}»</p>}
                {x.languages?.length ? (
                  <p className="bk-muted">
                    {t("بيتكلموا:", "Languages spoken:")} {x.languages.join("، ")}
                  </p>
                ) : null}
                {x.center_distance && (
                  <p className="bk-why-row">
                    <span>{t("المسافة من وسط البلد", "Distance from centre")}</span>
                    <b>{x.center_distance}</b>
                  </p>
                )}
              </div>
              {mapSrc && (
                <div className="bk-mapbox">
                  <iframe title={t("الخريطة", "Map")} tabIndex={-1} loading="lazy" src={mapSrc} />
                  <button type="button" className="bk-btn" onClick={() => setMapOpen(true)}>
                    <MapPin size={16} /> {t("اعرض على الخريطة", "Show on map")}
                  </button>
                </div>
              )}
            </aside>
          </div>

          {(x.stay_highlights?.length || popular.length) ? (
            <section className="bk-sec">
              <h2 className="bk-h2">{t("مميزات المكان", "Property highlights")}</h2>
              <div className="bk-hl">
                {(x.stay_highlights?.length
                  ? x.stay_highlights.map((s) => ({ icon: Sparkles as LucideIcon, title: s.title, text: s.text }))
                  : popular.slice(0, 6).map((a) => ({ icon: AMENITY_ICON[a] ?? Check, title: AMENITY_LABEL[a]!, text: "" }))
                ).map((s, i) => {
                  const I = s.icon;
                  return (
                    <div key={i} className="bk-hl-i">
                      <span>
                        <I size={20} />
                      </span>
                      <div>
                        <strong>{s.title}</strong>
                        {s.text && <small>{s.text}</small>}
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          ) : null}

          <section className="bk-about">
            <div>
              {h.description && (
                <div className="bk-desc">
                  {h.description.split(/\n+/).map((p, i) => (
                    <p key={i}>{p}</p>
                  ))}
                </div>
              )}
              {popular.length > 0 && (
                <>
                  <h3 className="bk-h3">{t("أشهر المرافق", "Most popular facilities")}</h3>
                  <ul className="bk-pop">
                    {popular.map((a) => {
                      const I = AMENITY_ICON[a] ?? Check;
                      return (
                        <li key={a}>
                          <I size={20} /> {AMENITY_LABEL[a]}
                        </li>
                      );
                    })}
                  </ul>
                </>
              )}
            </div>
            <aside className="bk-perfect">
              <p className="bk-h4">{t(`مثالي لإقامة ${nightsWord(nights, t)}!`, `Perfect for a ${nights}-night stay!`)}</p>
              {x.location_note && (
                <p className="bk-perfect-row">
                  <MapPin size={18} /> {x.location_note}
                </p>
              )}
              {h.seasons.length > 0 && (
                <>
                  <p className="bk-h5">{t("أنظمة الوجبات", "Meal options")}</p>
                  <p>{[...new Set(h.seasons.map((s) => mealLabel(s.meal_plan, lang)))].join("، ")}</p>
                </>
              )}
              {(h.amenities.includes("sea_view") || h.amenities.includes("parking") || x.beach_note) && (
                <>
                  <p className="bk-h5">{t("اختيارات فيها:", "Options with:")}</p>
                  {h.amenities.includes("sea_view") && (
                    <p className="bk-perfect-row">
                      <Waves size={18} /> {AMENITY_LABEL["sea_view"] ?? t("إطلالة على البحر", "Sea view")}
                    </p>
                  )}
                  {x.beach_note && (
                    <p className="bk-perfect-row">
                      <Umbrella size={18} /> {x.beach_note}
                    </p>
                  )}
                  {h.amenities.includes("parking") && (
                    <p className="bk-perfect-row">
                      <Trees size={18} /> {AMENITY_LABEL["parking"]}
                    </p>
                  )}
                </>
              )}
              <button type="button" className="bk-btn bk-wide" onClick={goRooms}>
                {t("احجز", "Reserve")}
              </button>
            </aside>
          </section>

          <section className="bk-sec" id="rooms">
            <div className="bk-sec-head">
              <div>
                <h2 className="bk-h2">{t("الغرف المتاحة", "Availability")}</h2>
                <p className="bk-muted">{t("الأسعار بسعر الشركات", "Prices shown at company rates")}</p>
              </div>
            </div>
            <SearchBar
              noPlace
              compact
              ci={ci}
              co={co}
              setDates={(a, b) => (setCi(a), setCo(b))}
              occ={occ}
              setOcc={setOcc}
              onGo={() => setQd({ ci, co })}
            />
            {mealOpts.length > 1 && (
              <div className="bk-mealf">
                <span>{t("فلتر حسب:", "Filter by:")}</span>
                <label className="bk-check">
                  <input type="checkbox" checked={!meal} onChange={() => setMeal("")} />
                  <span>{t("كل الأنظمة", "All")}</span>
                </label>
                {mealOpts.map((m) => (
                  <label key={m} className="bk-check">
                    <input type="checkbox" checked={meal === m} onChange={() => setMeal(meal === m ? "" : m)} />
                    <span>{mealLabel(m, lang)}</span>
                  </label>
                ))}
              </div>
            )}

            {quote === undefined && <Loading />}
            {quote === null && <p className="lt-err">{t("مش قادرين نجيب الأسعار دلوقتي — جرّب تاني.", "We couldn't load prices — try again.")}</p>}
            {quote && options.length === 0 && (
              <div className="bk-empty">
                <p className="bk-h3">{t("مفيش أسعار للتواريخ دي", "No rates for these dates")}</p>
                <p>{t("جرّب تواريخ تانية أو كلّمنا ونجيبلك السعر.", "Try other dates or contact us for a price.")}</p>
                <a className="bk-btn" href={`https://wa.me/2${PHONE}`} target="_blank" rel="noreferrer">
                  {t("اطلب على واتساب", "Ask on WhatsApp")}
                </a>
              </div>
            )}
            {quote && options.length > 0 && (
              <div className="bk-avail">
                <table className="bk-table">
                  <thead>
                    <tr>
                      <th>{t("نوع الغرفة", "Room type")}</th>
                      <th>{t("عدد الأفراد", "Number of guests")}</th>
                      <th className="bk-th-price">{t(`السعر لـ ${nightsWord(nights, t)}`, `Price for ${nights} nights`)}</th>
                      <th>{t("اختياراتك", "Your choices")}</th>
                      <th>{t("اختار العدد", "Select rooms")}</th>
                      <th className="bk-th-res" />
                    </tr>
                  </thead>
                  <tbody>
                    {(() => {
                      // group by room: one room cell spanning its meal options
                      const ids = [...new Set(shownOpts.flatMap((o) => o.rooms.map((r) => r.room_type_id)))];
                      let first = true;
                      return ids.flatMap((id) => {
                        const rows = shownOpts.flatMap((o) => o.rooms.filter((r) => r.room_type_id === id).map((r) => ({ o, r })));
                        const info = x.rooms?.[id];
                        return rows.map(({ o, r }, ri) => {
                          const k = key(o.meal_plan, id);
                          const isFirst = first;
                          first = false;
                          return (
                            <tr key={k} className={ri === 0 ? "bk-room-first" : ""}>
                              {ri === 0 && (
                                <td rowSpan={rows.length} className="bk-td-room">
                                  <button type="button" className="bk-room-link" onClick={() => setRoomInfo(id)}>
                                    {t("غرفة", "Room")} {r.name}
                                  </button>
                                  <p className="bk-muted">
                                    <Users size={15} /> {t("تكفي:", "Sleeps:")} <strong>{r.occupancy} {t("كبار", "adults")}</strong>
                                    {r.max_children ? ` + ${r.max_children} ${t("أطفال", "children")}` : ""}
                                  </p>
                                  {info?.beds && (
                                    <p className="bk-beds">
                                      <BedDouble size={16} /> {info.beds}
                                    </p>
                                  )}
                                  {info?.description && <p className="bk-muted bk-room-d">{info.description}</p>}
                                  <p className="bk-feat">
                                    {info?.size_m2 ? (
                                      <span>
                                        <Maximize2 size={13} /> {info.size_m2} {t("م²", "m²")}
                                      </span>
                                    ) : null}
                                    {info?.view && <span>{info.view}</span>}
                                    {info?.smoking === false && (
                                      <span>
                                        <CigaretteOff size={13} /> {t("لغير المدخنين", "Non-smoking")}
                                      </span>
                                    )}
                                    {(info?.facilities ?? []).map((f) => (
                                      <span key={f}>
                                        <Check size={13} /> {f}
                                      </span>
                                    ))}
                                  </p>
                                  {roomPics(id).length > 0 && (
                                    <button type="button" className="bk-room-pic" onClick={() => setRoomInfo(id)}>
                                      <img src={roomPics(id)[0]} alt="" loading="lazy" />
                                      <small>{roomPics(id).length} {t("صور", "photos")}</small>
                                    </button>
                                  )}
                                </td>
                              )}
                              <td className="bk-td-occ">
                                {ri > 0 && <span className="bk-m-room">{t("غرفة", "Room")} {r.name}</span>}
                                <span className="bk-occ-icons" aria-label={`${r.occupancy}`}>
                                  {r.occupancy <= 4 ? Array.from({ length: r.occupancy }, (_, i) => <User key={i} size={16} />) : (
                                    <>
                                      <User size={16} /> × {r.occupancy}
                                    </>
                                  )}
                                </span>
                              </td>
                              <td className="bk-td-price">
                                {r.on_request || r.total === null ? (
                                  <strong className="bk-req">{t("السعر عند الطلب", "On request")}</strong>
                                ) : (
                                  <>
                                    <strong>{money(r.total, o.currency, lang)}</strong>
                                    <small>
                                      {money(r.per_night ?? r.total / Math.max(1, nights), o.currency, lang)} {t("لليلة", "per night")}
                                    </small>
                                    <span className="bk-badge">{t("سعر شركات", "Company rate")}</span>
                                  </>
                                )}
                              </td>
                              <td className="bk-td-ch">
                                <p className="bk-green bk-strong">
                                  <Coffee size={15} /> {mealLabel(o.meal_plan, lang)}
                                </p>
                                <p className="bk-green">
                                  <Check size={15} /> <b>{t("من غير دفع أونلاين", "No online payment")}</b>
                                </p>
                                <p className="bk-green">
                                  <Check size={15} /> {t("فريق الحجوزات بيأكد التوفر ويكلمك", "Our team confirms and calls you")}
                                </p>
                                {x.rules?.cancellation && <p className="bk-muted bk-small">• {x.rules.cancellation}</p>}
                              </td>
                              <td className="bk-td-sel">
                                <select aria-label={`${t("عدد غرف", "Rooms of")} ${r.name}`} value={qty[k] ?? 0} onChange={(e) => pickQty(o.meal_plan, id, Number(e.target.value))}>
                                  {Array.from({ length: 11 }, (_, n) => (
                                    <option key={n} value={n}>
                                      {n}
                                      {n > 0 && r.total !== null ? `  (${money(r.total * n, o.currency, lang)})` : ""}
                                    </option>
                                  ))}
                                </select>
                              </td>
                              {isFirst && (
                                <td className="bk-td-res" rowSpan={999}>
                                  <div className="bk-res">
                                    {roomsCount > 0 && (
                                      <div className="bk-res-sum">
                                        <p>
                                          {roomsCount} {t("غرفة", roomsCount === 1 ? "room" : "rooms")} {t("بـ", "for")}
                                        </p>
                                        <strong>{total === null ? t("عند الطلب", "On request") : money(total, chosenOpt?.currency ?? "EGP", lang)}</strong>
                                        <small>{mealLabel(chosenMeal, lang)}</small>
                                      </div>
                                    )}
                                    <button
                                      type="button"
                                      className="bk-btn bk-wide"
                                      onClick={() => {
                                        if (!roomsCount) return;
                                        setStep("details");
                                        window.scrollTo({ top: 0 });
                                      }}
                                      aria-disabled={!roomsCount}
                                    >
                                      {t("هحجز", "I'll reserve")}
                                    </button>
                                    {problem && roomsCount > 0 && <p className="bk-red bk-small">{problem}</p>}
                                    <ul className="bk-small">
                                      <li>{t("مش هتدفع حاجة دلوقتي", "You won't be charged yet")}</li>
                                      <li>{t("هتحتاج دقيقتين بس", "It only takes 2 minutes")}</li>
                                    </ul>
                                  </div>
                                </td>
                              )}
                            </tr>
                          );
                        });
                      });
                    })()}
                  </tbody>
                </table>
                {roomsCount > 0 && (
                  <div className="bk-res-bar">
                    <span>
                      {roomsCount} {t("غرفة", "rooms")} · <strong>{total === null ? t("عند الطلب", "On request") : money(total, chosenOpt?.currency ?? "EGP", lang)}</strong>
                    </span>
                    <button type="button" className="bk-btn" onClick={() => (setStep("details"), window.scrollTo({ top: 0 }))}>
                      {t("هحجز", "I'll reserve")}
                    </button>
                  </div>
                )}
              </div>
            )}
          </section>

          {grouped.length > 0 && (
            <section className="bk-sec" id="facilities">
              <div className="bk-sec-head">
                <div>
                  <h2 className="bk-h2">{t(`مرافق ${h.name}`, `Facilities of ${h.name}`)}</h2>
                  <p className="bk-muted">{t("كل اللي موجود في المكان", "Everything the property offers")}</p>
                </div>
                <button type="button" className="bk-btn" onClick={goRooms}>
                  {t("شوف الغرف المتاحة", "See availability")}
                </button>
              </div>
              {popular.length > 0 && (
                <>
                  <p className="bk-h4">{t("أشهر المرافق", "Most popular facilities")}</p>
                  <ul className="bk-pop">
                    {popular.map((a) => {
                      const I = AMENITY_ICON[a] ?? Check;
                      return (
                        <li key={a}>
                          <I size={20} /> {AMENITY_LABEL[a]}
                        </li>
                      );
                    })}
                  </ul>
                </>
              )}
              <div className="bk-fac">
                {grouped.map((g) => {
                  const I = AMENITY_ICON[g.items[0]!.key] ?? Check;
                  return (
                    <div key={g.key} className="bk-fac-g">
                      <p className="bk-h4">
                        <I size={20} /> {g.label}
                      </p>
                      <ul>
                        {g.items.map((i) => (
                          <li key={i.key}>
                            <Check size={16} /> {i.label}
                          </li>
                        ))}
                      </ul>
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          <section className="bk-sec" id="rules">
            <div className="bk-sec-head">
              <div>
                <h2 className="bk-h2">{t("قواعد الفندق", "House rules")}</h2>
                <p className="bk-muted">{t(`${h.name} بيقبل الطلبات الخاصة — اكتبها في الخطوة الجاية.`, `${h.name} takes special requests — add them in the next step.`)}</p>
              </div>
              <button type="button" className="bk-btn" onClick={goRooms}>
                {t("شوف الغرف المتاحة", "See availability")}
              </button>
            </div>
            <div className="bk-rules">
              <Rule icon={LogIn} title={t("الدخول", "Check-in")}>
                {h.check_in_time ? `${t("من الساعة", "From")} ${h.check_in_time}` : t("حسب الفندق", "As per the property")}
                <small>{t("لازم بطاقة شخصية أو باسبور لكل نزيل وقت الدخول.", "Guests show a photo ID at check-in.")}</small>
              </Rule>
              <Rule icon={LogOut} title={t("الخروج", "Check-out")}>
                {h.check_out_time ? `${t("لحد الساعة", "Until")} ${h.check_out_time}` : t("حسب الفندق", "As per the property")}
              </Rule>
              <Rule icon={Info} title={t("الإلغاء / الدفع المسبق", "Cancellation / prepayment")}>
                {x.rules?.cancellation ?? t("سياسة الإلغاء بتختلف حسب نوع الغرفة والموسم — فريق الحجوزات بيبلغك بيها مع التأكيد.", "Cancellation policies vary by room and season — our team tells you with the confirmation.")}
                {x.rules?.prepayment && <small>{x.rules.prepayment}</small>}
              </Rule>
              <Rule icon={Baby} title={t("الأطفال والسراير", "Children & beds")}>
                <p className="bk-h5">{t("سياسة الأطفال", "Child policies")}</p>
                {x.rules?.children && <p>{x.rules.children}</p>}
                {policyRules.length > 0 ? (
                  <>
                    {h.child_policy?.max_age ? <p>{t(`من سن ${h.child_policy.max_age} وفوق بيتحسب فرد كبير.`, `Children ${h.child_policy.max_age} and above are charged as adults.`)}</p> : null}
                    <table className="bk-kids">
                      <tbody>
                        {policyRules.map((r, i) => {
                          const c = childRule(r, t);
                          return (
                            <tr key={i}>
                              <td>{c.who}</td>
                              <td>{c.ages}</td>
                              <td className={r.kind === "free" ? "bk-green bk-strong" : ""}>{c.what}</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </>
                ) : (
                  !x.rules?.children && <p>{t("الأطفال من كل الأعمار مرحب بيهم. اكتب سن كل طفل في الطلب وإحنا بنحسب سعره حسب سياسة الفندق.", "Children of all ages are welcome. Add each child's age and we price them under the hotel's policy.")}</p>
                )}
              </Rule>
              <Rule icon={User} title={x.rules?.age_restriction ? t("السن", "Age restriction") : t("مفيش سن معين", "No age restriction")}>
                {x.rules?.age_restriction ?? t("مفيش سن مطلوب للدخول.", "There's no age requirement for check-in.")}
              </Rule>
              {x.rules?.pets && (
                <Rule icon={PawPrint} title={t("الحيوانات الأليفة", "Pets")}>
                  {x.rules.pets === "allowed" ? t("مسموح بالحيوانات الأليفة.", "Pets are allowed.") : x.rules.pets === "on_request" ? t("الحيوانات الأليفة بالطلب.", "Pets allowed on request.") : t("مش مسموح بالحيوانات الأليفة.", "Pets are not allowed.")}
                  {x.rules.pets_note && <small>{x.rules.pets_note}</small>}
                </Rule>
              )}
              {x.rules?.groups && (
                <Rule icon={Users} title={t("المجموعات", "Groups")}>
                  {x.rules.groups}
                </Rule>
              )}
              {x.rules?.smoking && (
                <Rule icon={CigaretteOff} title={t("التدخين", "Smoking")}>
                  {x.rules.smoking}
                </Rule>
              )}
              {x.rules?.parties && (
                <Rule icon={PartyPopper} title={t("الحفلات", "Parties")}>
                  {x.rules.parties}
                </Rule>
              )}
              {x.rules?.quiet_hours && (
                <Rule icon={Moon} title={t("ساعات الهدوء", "Quiet hours")}>
                  {x.rules.quiet_hours}
                </Rule>
              )}
              {cards.length > 0 && (
                <Rule icon={CreditCard} title={t("طرق الدفع المقبولة", "Accepted payment methods")}>
                  <span className="bk-cards">
                    {cards.map((c) => (
                      <span key={c} className={`bk-cardlogo c-${c}`}>
                        {CARD[c] ?? c}
                      </span>
                    ))}
                  </span>
                </Rule>
              )}
            </div>
          </section>

          <section className="bk-sec" id="fine">
            <div className="bk-sec-head">
              <div>
                <h2 className="bk-h2">{t("معلومات مهمة", "The fine print")}</h2>
                <p className="bk-muted">{t("لازم تعرفها قبل الحجز", "Must-know information for guests")}</p>
              </div>
            </div>
            <div className="bk-box bk-fine">
              {(x.fine_print || h.rules_text) ? (
                (x.fine_print ?? h.rules_text ?? "").split(/\n+/).map((p, i) => <p key={i}>{p}</p>)
              ) : (
                <p>{t("ده طلب حجز مش تأكيد. فريق الحجوزات بيراجع التوفر مع الفندق ويكلمك بالسعر النهائي وطريقة الدفع.", "This is a booking request, not a confirmation. Our team checks availability with the hotel and calls you with the final price and how to pay.")}</p>
              )}
            </div>
          </section>

          {x.nearby?.length ? (
            <section className="bk-sec">
              <div className="bk-sec-head">
                <h2 className="bk-h2">{t("المنطقة حوالين الفندق", "Hotel surroundings")}</h2>
                {mapSrc && (
                  <button type="button" className="bk-link bk-strong" onClick={() => setMapOpen(true)}>
                    {t("اعرض على الخريطة", "Show on map")}
                  </button>
                )}
              </div>
              <div className="bk-area">
                {Object.keys(NEAR)
                  .filter((k) => x.nearby!.some((n) => n.kind === k))
                  .map((k) => {
                    const [ar, en, I] = NEAR[k]!;
                    return (
                      <div key={k}>
                        <p className="bk-h4">
                          <I size={20} /> {t(ar, en)}
                        </p>
                        <ul>
                          {x.nearby!
                            .filter((n) => n.kind === k)
                            .map((n, i) => (
                              <li key={i}>
                                <span>{n.name}</span>
                                <small>{n.distance}</small>
                              </li>
                            ))}
                        </ul>
                      </div>
                    );
                  })}
              </div>
            </section>
          ) : null}

          {x.faq?.length ? (
            <section className="bk-sec" id="faq">
              <div className="bk-faq">
                <div>
                  <h2 className="bk-h2">{t(`أسئلة متكررة عن ${h.name}`, `FAQs about ${h.name}`)}</h2>
                  <div className="bk-box bk-faq-ask">
                    <p className="bk-h4">{t("عندك سؤال تاني؟", "Still looking?")}</p>
                    <p className="bk-muted">{t("فريق الحجوزات بيرد عليك بسرعة على واتساب.", "Our reservations team replies fast on WhatsApp.")}</p>
                    <a className="bk-btn" href={`https://wa.me/2${PHONE}`} target="_blank" rel="noreferrer">
                      {t("اسأل سؤال", "Ask a question")}
                    </a>
                  </div>
                </div>
                <Accordion items={x.faq} />
              </div>
            </section>
          ) : null}
        </div>
      </div>

      {viewer !== null && <PhotoViewer pics={pics} start={viewer} title={h.name} onClose={() => setViewer(null)} />}
      {roomInfo && (
        <RoomModal
          h={h}
          id={roomInfo}
          pics={roomPics(roomInfo).length ? roomPics(roomInfo) : pics.slice(0, 4)}
          onClose={() => setRoomInfo(null)}
        />
      )}
      {mapOpen && mapSrc && (
        <div className="bk-modal" role="dialog" aria-modal="true" aria-label={h.name}>
          <div className="bk-modal-box bk-mapmodal one">
            <button type="button" className="bk-modal-x" onClick={() => setMapOpen(false)} aria-label={t("اقفل", "Close")}>
              <X size={20} />
            </button>
            <div className="bk-mapframe">
              <iframe title={h.name} src={mapSrc} />
              {h.map_url && (
                <a className="bk-btn bk-mapgo" href={h.map_url} target="_blank" rel="noreferrer">
                  {t("افتح على خرائط جوجل", "Open in Google Maps")}
                </a>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}

function Rule({ icon: I, title, children }: { icon: LucideIcon; title: string; children: ReactNode }) {
  return (
    <div className="bk-rule">
      <p className="bk-rule-t">
        <I size={20} /> {title}
      </p>
      <div className="bk-rule-v">{children}</div>
    </div>
  );
}

function RoomModal({ h, id, pics, onClose }: { h: HotelItem; id: string; pics: string[]; onClose: () => void }) {
  const { t } = useLang();
  const [i, setI] = useState(0);
  const r = h.rooms.find((x) => x.id === id);
  const info = h.web_extra?.rooms?.[id];
  useEffect(() => {
    const on = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  }, [onClose]);
  return (
    <div className="bk-modal" role="dialog" aria-modal="true" aria-label={r?.name ?? ""} onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="bk-modal-box bk-roommodal">
        <button type="button" className="bk-modal-x" onClick={onClose} aria-label={t("اقفل", "Close")}>
          <X size={20} />
        </button>
        <div className="bk-rm-pics">
          <img src={pics[i]} alt="" />
          <div>
            {pics.map((p, n) => (
              <button key={p + n} type="button" className={n === i ? "on" : ""} onClick={() => setI(n)}>
                <img src={p} alt="" />
              </button>
            ))}
          </div>
        </div>
        <div className="bk-rm-info">
          <p className="bk-h2">
            {t("غرفة", "Room")} {r?.name}
          </p>
          <p className="bk-feat">
            {info?.size_m2 ? (
              <span>
                <Maximize2 size={13} /> {info.size_m2} {t("م²", "m²")}
              </span>
            ) : null}
            {info?.view && <span>{info.view}</span>}
            {r && (
              <span>
                <Users size={13} /> {r.occupancy} {t("كبار", "adults")}
                {r.max_children ? ` + ${r.max_children} ${t("أطفال", "children")}` : ""}
              </span>
            )}
          </p>
          {info?.beds && (
            <p className="bk-beds">
              <BedDouble size={16} /> {info.beds}
            </p>
          )}
          {info?.description && <p>{info.description}</p>}
          {info?.facilities?.length ? (
            <>
              <p className="bk-h4">{t("في الغرفة:", "In the room:")}</p>
              <ul className="bk-rm-fac">
                {info.facilities.map((f) => (
                  <li key={f}>
                    <CircleCheck size={15} /> {f}
                  </li>
                ))}
              </ul>
            </>
          ) : null}
        </div>
      </div>
    </div>
  );
}
