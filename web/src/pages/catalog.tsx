// Home, hotels list and offers lists — all from web_catalog() (published items only).
import { useEffect, useMemo, useState, type FormEvent } from "react";
import {
  SUPABASE_URL,
  getCatalog,
  type Catalog,
  type CatalogHotel,
  type CatalogOffer,
} from "../api";
import { Crumbs, Link, Loading, Stars, navigate, useLang } from "../app";
import {
  GROUPS,
  img,
  addDays,
  fold,
  kindImage,
  kindLabel,
  mealLabel,
  money,
  photoUrl,
  todayCairo,
  type Group,
} from "../lib";

let cache: Promise<Catalog> | null = null;
export function useCatalog() {
  const [data, setData] = useState<Catalog | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    cache ??= getCatalog().catch((e: unknown) => {
      cache = null;
      throw e;
    });
    cache.then(setData).catch((e: unknown) => setError(e instanceof Error ? e.message : "error"));
  }, []);
  return { data, error };
}

export function HotelCard({ h }: { h: CatalogHotel }) {
  const { lang, t } = useLang();
  return (
    <Link to={`/hotels/${h.slug}`} className="lt-card">
      <div className="lt-card-img">
        <img src={photoUrl(SUPABASE_URL, "hotel-photos", h.cover)} alt="" loading="lazy" />
      </div>
      <div className="lt-card-b">
        <p className="lt-card-meta">
          {h.city} <Stars n={h.stars} />
        </p>
        <p className="lt-h lt-card-t">{h.name}</p>
        {h.highlights && <p className="lt-muted lt-clamp">{h.highlights}</p>}
        <p className="lt-price">
          {h.from ? (
            <>
              <span className="lt-muted">{t("من", "From")}</span>{" "}
              <strong>{money(h.from.price, h.from.currency, lang)}</strong>{" "}
              <span className="lt-muted">
                {t("للغرفة في الليلة", "per room / night")} · {mealLabel(h.from.meal_plan, lang)}
              </span>
            </>
          ) : (
            t("اطلب عرض سعر", "Ask for a quote")
          )}
        </p>
      </div>
    </Link>
  );
}

export function OfferCard({ o }: { o: CatalogOffer }) {
  const { lang, t } = useLang();
  const len = o.days ? `${o.days} ${t("يوم", "days")}` : o.start_time ? o.start_time : "";
  return (
    <Link to={`/offer/${o.slug}`} className="lt-card">
      <div className="lt-card-img">
        <img
          src={o.cover ? photoUrl(SUPABASE_URL, "offer-photos", o.cover) : kindImage(o.kind)}
          alt=""
          loading="lazy"
        />
      </div>
      <div className="lt-card-b">
        <p className="lt-card-meta">
          {[kindLabel(o.kind, lang), o.destination, len].filter(Boolean).join(" · ")}
        </p>
        <p className="lt-h lt-card-t">{o.title}</p>
        {o.description && <p className="lt-muted lt-clamp">{o.description}</p>}
        <p className="lt-price">
          {o.from_price !== null ? (
            <>
              <span className="lt-muted">{t("من", "From")}</span>{" "}
              <strong>{money(o.from_price, o.currency, lang)}</strong>{" "}
              <span className="lt-muted">
                {o.pricing === "booking" ? t("للحجز", "per booking") : t("للفرد", "per person")}
              </span>
            </>
          ) : (
            t("اطلب عرض سعر", "Ask for a quote")
          )}
        </p>
      </div>
    </Link>
  );
}

export function HomePage() {
  const { t } = useLang();
  const { data, error } = useCatalog();
  const today = todayCairo();
  const [q, setQ] = useState("");
  const [ci, setCi] = useState(addDays(today, 14));
  const [co, setCo] = useState(addDays(today, 17));
  const search = (e: FormEvent) => {
    e.preventDefault();
    const p = new URLSearchParams({ q, in: ci, out: co });
    navigate(`/hotels?${p}`);
  };
  const cities = useMemo(() => {
    const m = new Map<string, number>();
    for (const h of data?.hotels ?? []) if (h.city) m.set(h.city, (m.get(h.city) ?? 0) + 1);
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  }, [data]);
  const hotels = (data?.hotels ?? []).slice(0, 6);
  const offers = (g: Group) =>
    (data?.offers ?? [])
      .filter((o) => (GROUPS[g] as readonly string[]).includes(o.kind))
      .slice(0, 3);
  return (
    <>
      <section className="lt-hero">
        <div className="lt-wrap lt-hero-in">
          <div className="lt-hero-t">
            <p className="lt-eyebrow">
              {t(
                "سعر شركات لكل خدمة · طلب حجز في دقيقة",
                "Company rates on every service · a request in a minute",
              )}
            </p>
            <h1 className="lt-h lt-hero-h">
              {t(
                "كل خدماتنا السياحية لشركتك، في مكان واحد وبسعر الشركات",
                "All our travel services for your company, in one place at company rates",
              )}
            </h1>
            <p className="lt-lead">
              {t(
                "فنادق ومنتجعات، رحلات اليوم، حج وعمرة ونقل. اختار الخدمة، ابعت طلب الحجز، وفريق حجوزاتنا بيأكدلك التوفر ويكلمك.",
                "Hotels and resorts, day trips, Hajj, Umrah and transport. Pick the service, send a booking request, and our reservations team confirms availability and calls you.",
              )}
            </p>
            <form className="lt-search" onSubmit={search} role="search">
              <label className="lt-field lt-grow">
                <span>{t("الوجهة أو اسم الفندق", "Destination or hotel")}</span>
                <input
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                  placeholder={t("الغردقة، شرم…", "Hurghada, Sharm…")}
                />
              </label>
              <label className="lt-field">
                <span>{t("الوصول", "Check-in")}</span>
                <input type="date" value={ci} min={today} onChange={(e) => setCi(e.target.value)} />
              </label>
              <label className="lt-field">
                <span>{t("المغادرة", "Check-out")}</span>
                <input
                  type="date"
                  value={co}
                  min={addDays(ci, 1)}
                  onChange={(e) => setCo(e.target.value)}
                />
              </label>
              <button className="lt-btn lt-sun" type="submit">
                {t("ابحث", "Search")}
              </button>
            </form>
          </div>
          <div className="lt-hero-art" aria-hidden="true">
            <div className="lt-arch">
              <img src={img("hurghada.jpg")} alt="" />
            </div>
            <div className="lt-arch lt-arch-sm">
              <img src={img("makkah.jpg")} alt="" />
            </div>
          </div>
        </div>
      </section>

      <section className="lt-wrap lt-sec">
        <h2 className="lt-h lt-sec-t">{t("بنقدم لشركتك إيه", "What we offer your company")}</h2>
        <div className="lt-tiles">
          <Link to="/hotels" className="lt-tile">
            <img src={img("sahel.jpg")} alt="" />
            <span className="lt-h">{t("فنادق ومنتجعات", "Hotels & resorts")}</span>
            <small>
              {t("البحر الأحمر، الساحل، السخنة، القاهرة", "Red Sea, North Coast, Sokhna, Cairo")}
            </small>
          </Link>
          <Link to="/offers/trips" className="lt-tile">
            <img src={img("day_yacht.jpg")} alt="" />
            <span className="lt-h">{t("رحلات اليوم", "Day trips")}</span>
            <small>{t("يخوت، سفاري، غطس، داي يوز", "Yachts, safari, diving, day use")}</small>
          </Link>
          <Link to="/offers/pilgrimage" className="lt-tile">
            <img src={img("makkah.jpg")} alt="" />
            <span className="lt-h">{t("حج وعمرة", "Hajj & Umrah")}</span>
            <small>
              {t("برامج بالفنادق والطيران والتأشيرة", "Programs with hotels, flights and visa")}
            </small>
          </Link>
          <Link to="/offers/transport" className="lt-tile">
            <img src={img("nile.jpg")} alt="" />
            <span className="lt-h">{t("النقل والخدمات", "Transport & services")}</span>
            <small>
              {t("أتوبيسات، ليموزين، طيران، تأشيرات", "Coaches, limousine, flights, visas")}
            </small>
          </Link>
        </div>
      </section>

      {error && <p className="lt-wrap lt-err">{error}</p>}
      {!data && !error && <Loading />}
      {data && cities.length > 0 && (
        <section className="lt-wrap lt-sec">
          <h2 className="lt-h lt-sec-t">{t("وجهات بنشتغل فيها", "Destinations we cover")}</h2>
          <div className="lt-chips">
            {cities.map(([c, n]) => (
              <Link key={c} to={`/hotels?city=${encodeURIComponent(c)}`} className="lt-chip">
                {c} <span className="lt-muted">{n}</span>
              </Link>
            ))}
          </div>
        </section>
      )}
      {hotels.length > 0 && (
        <section className="lt-wrap lt-sec">
          <div className="lt-sec-head">
            <h2 className="lt-h lt-sec-t">{t("فنادق مختارة", "Selected hotels")}</h2>
            <Link to="/hotels">{t("كل الفنادق", "All hotels")}</Link>
          </div>
          <div className="lt-cards">
            {hotels.map((h) => (
              <HotelCard key={h.slug} h={h} />
            ))}
          </div>
        </section>
      )}
      {(["pilgrimage", "trips", "transport"] as Group[]).map((g) =>
        offers(g).length ? (
          <section key={g} className="lt-wrap lt-sec">
            <div className="lt-sec-head">
              <h2 className="lt-h lt-sec-t">{groupTitle(g, t)}</h2>
              <Link to={`/offers/${g}`}>{t("الكل", "See all")}</Link>
            </div>
            <div className="lt-cards">
              {offers(g).map((o) => (
                <OfferCard key={o.slug} o={o} />
              ))}
            </div>
          </section>
        ) : null,
      )}
      <section className="lt-band">
        <div className="lt-wrap lt-band-in">
          <div>
            <h2 className="lt-h">{t("إزاي الحجز بيمشي", "How booking works")}</h2>
            <ol className="lt-steps lt-steps-row">
              <li>
                {t("اختار الخدمة وشوف سعر الشركات", "Pick a service and see the company rate")}
              </li>
              <li>
                {t(
                  "ابعت طلب الحجز ببيانات شركتك",
                  "Send a booking request with your company details",
                )}
              </li>
              <li>
                {t(
                  "فريق الحجوزات يأكد التوفر ويكلمك",
                  "Our team confirms availability and calls you",
                )}
              </li>
            </ol>
          </div>
        </div>
      </section>
    </>
  );
}

export const groupTitle = (g: Group, t: (a: string, e: string) => string) =>
  g === "pilgrimage"
    ? t("حج وعمرة", "Hajj & Umrah")
    : g === "trips"
      ? t("رحلات اليوم", "Day trips")
      : t("نقل وخدمات", "Transport & services");

export function HotelsPage({ params }: { params: URLSearchParams }) {
  const { t } = useLang();
  const { data, error } = useCatalog();
  const [q, setQ] = useState(params.get("q") ?? "");
  const [city, setCity] = useState(params.get("city") ?? "");
  const [stars, setStars] = useState(0);
  const dates =
    params.get("in") && params.get("out") ? `?in=${params.get("in")}&out=${params.get("out")}` : "";
  const all = data?.hotels ?? [];
  const cities = [...new Set(all.map((h) => h.city).filter(Boolean))] as string[];
  const list = all.filter((h) => {
    if (city && h.city !== city) return false;
    if (stars && (h.stars ?? 0) < stars) return false;
    if (!q.trim()) return true;
    const hay = fold(`${h.name} ${h.city ?? ""} ${h.highlights ?? ""}`);
    return fold(q)
      .split(/\s+/)
      .every((w) => hay.includes(w));
  });
  return (
    <div className="lt-wrap lt-sec">
      <Crumbs
        items={[
          [t("الرئيسية", "Home"), "/"],
          [t("الفنادق", "Hotels"), null],
        ]}
      />
      <h1 className="lt-h lt-page-t">{t("الفنادق", "Hotels")}</h1>
      <div className="lt-filters">
        <label className="lt-field lt-grow">
          <span>{t("دوّر", "Search")}</span>
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={t("اسم الفندق أو المدينة", "Hotel or city")}
          />
        </label>
        <label className="lt-field">
          <span>{t("النجوم", "Stars")}</span>
          <select value={stars} onChange={(e) => setStars(Number(e.target.value))}>
            <option value={0}>{t("الكل", "Any")}</option>
            <option value={3}>3+</option>
            <option value={4}>4+</option>
            <option value={5}>5</option>
          </select>
        </label>
      </div>
      {cities.length > 1 && (
        <div className="lt-chips">
          <button
            type="button"
            className={`lt-chip ${city ? "" : "on"}`}
            onClick={() => setCity("")}
          >
            {t("كل المدن", "All cities")}
          </button>
          {cities.map((c) => (
            <button
              type="button"
              key={c}
              className={`lt-chip ${city === c ? "on" : ""}`}
              onClick={() => setCity(c)}
            >
              {c}
            </button>
          ))}
        </div>
      )}
      {error && <p className="lt-err">{error}</p>}
      {!data && !error ? (
        <Loading />
      ) : list.length === 0 ? (
        <p className="lt-empty">
          {t(
            "مفيش فنادق بالاختيار ده. جرّب مدينة تانية أو كلّمنا.",
            "No hotels match. Try another city or contact us.",
          )}
        </p>
      ) : (
        <div className="lt-cards">
          {list.map((h) => (
            <HotelCardWithDates key={h.slug} h={h} dates={dates} />
          ))}
        </div>
      )}
    </div>
  );
}

function HotelCardWithDates({ h, dates }: { h: CatalogHotel; dates: string }) {
  // carry the dates picked on the home search into the hotel page
  return dates ? <HotelCard h={{ ...h, slug: `${h.slug}${dates}` }} /> : <HotelCard h={h} />;
}

export function OffersPage({ group }: { group: Group }) {
  const { t } = useLang();
  const { data, error } = useCatalog();
  const list = (data?.offers ?? []).filter((o) =>
    (GROUPS[group] as readonly string[]).includes(o.kind),
  );
  return (
    <div className="lt-wrap lt-sec">
      <Crumbs
        items={[
          [t("الرئيسية", "Home"), "/"],
          [groupTitle(group, t), null],
        ]}
      />
      <h1 className="lt-h lt-page-t">{groupTitle(group, t)}</h1>
      {error && <p className="lt-err">{error}</p>}
      {!data && !error ? (
        <Loading />
      ) : list.length === 0 ? (
        <p className="lt-empty">
          {t(
            "مفيش عروض هنا دلوقتي. كلّمنا ونجهزلك عرض.",
            "Nothing here right now. Contact us and we will prepare an offer.",
          )}
        </p>
      ) : (
        <div className="lt-cards">
          {list.map((o) => (
            <OfferCard key={o.slug} o={o} />
          ))}
        </div>
      )}
    </div>
  );
}
