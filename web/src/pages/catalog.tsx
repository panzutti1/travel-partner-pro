// Home, hotels list and offers lists — all from web_catalog() (published items only).
import { useEffect, useMemo, useState, type FormEvent } from "react";
import { ListHero } from "../detail";
import {
  SUPABASE_URL,
  getCatalog,
  type Catalog,
  type CatalogHotel,
  type CatalogOffer,
} from "../api";
import { EMAIL, Link, Loading, PHONE, navigate, useLang } from "../app";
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
        {h.stars ? <span className="lx-card-tag">{h.stars}★</span> : null}
      </div>
      <div className="lt-card-b">
        <p className="lt-card-meta">{h.city}</p>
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

type Scene = { pic: string; ar: string; en: string; tagAr: string; tagEn: string; to: string };
const SCENES: Scene[] = [
  { pic: "giza.jpg", ar: "الأهرامات", en: "The Pyramids", tagAr: "الجيزة · رحلات اليوم", tagEn: "Giza · Day trips", to: "/offers/trips" },
  { pic: "hurghada.jpg", ar: "البحر الأحمر", en: "The Red Sea", tagAr: "الغردقة · فنادق ومنتجعات", tagEn: "Hurghada · Resorts", to: "/hotels" },
  { pic: "makkah.jpg", ar: "مكة المكرمة", en: "Makkah", tagAr: "حج وعمرة", tagEn: "Hajj & Umrah", to: "/offers/pilgrimage" },
  { pic: "nile.jpg", ar: "نيل الأقصر", en: "Luxor's Nile", tagAr: "الأقصر · نقل وخدمات", tagEn: "Luxor · Transport", to: "/offers/transport" },
  { pic: "sahel.jpg", ar: "الساحل", en: "North Coast", tagAr: "الساحل الشمالي · منتجعات", tagEn: "North Coast · Resorts", to: "/hotels" },
];
const SCENE_MS = 6500;

/** Adds `is-in` to `.lx-rise` blocks as they scroll into view (once). */
function useReveal(dep: unknown) {
  useEffect(() => {
    const els = [...document.querySelectorAll<HTMLElement>(".lx-rise:not(.is-in)")];
    if (!("IntersectionObserver" in window)) {
      els.forEach((e) => e.classList.add("is-in"));
      return;
    }
    const io = new IntersectionObserver(
      (es) =>
        es.forEach((e) => {
          if (e.isIntersecting) {
            e.target.classList.add("is-in");
            io.unobserve(e.target);
          }
        }),
      { rootMargin: "0px 0px -8% 0px" },
    );
    els.forEach((e) => io.observe(e));
    return () => io.disconnect();
  }, [dep]);
}

function Arrow() {
  return (
    <svg className="lx-arrow" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
      <path d="M19 12H5m6-6-6 6 6 6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function Hero() {
  const { t } = useLang();
  const today = todayCairo();
  const [q, setQ] = useState("");
  const [ci, setCi] = useState(addDays(today, 14));
  const [co, setCo] = useState(addDays(today, 17));
  const [i, setI] = useState(0);
  const [paused, setPaused] = useState(false);
  const still =
    typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  useEffect(() => {
    if (paused || still) return;
    const id = window.setTimeout(() => setI((n) => (n + 1) % SCENES.length), SCENE_MS);
    return () => window.clearTimeout(id);
  }, [i, paused, still]);
  const search = (e: FormEvent) => {
    e.preventDefault();
    navigate(`/hotels?${new URLSearchParams({ q, in: ci, out: co })}`);
  };
  const s = SCENES[i]!;
  return (
    <section className="lx-hero" aria-label={t("الواجهة", "Intro")}>
      <div className="lx-hero-bg" aria-hidden="true">
        {SCENES.map((sc, n) => (
          <img
            key={sc.pic}
            src={img(sc.pic)}
            alt=""
            className={n === i ? "on" : ""}
            decoding="async"
            {...(n === 0 ? { fetchPriority: "high" as const } : {})}
          />
        ))}
      </div>
      <div className="lx-hero-shade" aria-hidden="true" />
      <div className="lt-wrap lx-hero-in">
        <div className="lx-hero-copy">
          <p className="lx-pill lx-in" style={{ ["--d" as string]: "0ms" }}>
            <span className="lx-dot" />
            {t("بوابة الحجز للشركات ووكالات السفر", "The booking portal for companies & travel agencies")}
          </p>
          <h1 className="lt-h lx-hero-h">
            <span className="lx-in" style={{ ["--d" as string]: "120ms" }}>
              {t("كل سفر شركتك", "All your company travel")}
            </span>
            <span className="lx-in lx-sun-t" style={{ ["--d" as string]: "240ms" }}>
              {t("بسعر الشركات.", "at company rates.")}
            </span>
          </h1>
          <p className="lx-hero-lead lx-in" style={{ ["--d" as string]: "380ms" }}>
            {t(
              "فنادق ومنتجعات، رحلات اليوم، حج وعمرة ونقل — في مكان واحد. اختار الخدمة، ابعت طلب الحجز، وفريق حجوزاتنا بيأكدلك التوفر ويكلمك.",
              "Hotels and resorts, day trips, Hajj, Umrah and transport — in one place. Pick the service, send a request, and our reservations team confirms availability and calls you.",
            )}
          </p>
          <div className="lx-hero-ctas lx-in" style={{ ["--d" as string]: "500ms" }}>
            <Link to="/hotels" className="lt-btn lx-btn-sun lx-btn-lg">
              {t("شوف أسعار الشركات", "See company rates")} <Arrow />
            </Link>
            <a className="lt-btn lx-btn-glass lx-btn-lg" href={`https://wa.me/2${PHONE}`} target="_blank" rel="noreferrer">
              {t("واتساب فريق الحجوزات", "WhatsApp reservations")}
            </a>
          </div>
        </div>

        <div
          className="lx-strip lx-in"
          style={{ ["--d" as string]: "620ms" }}
          onMouseEnter={() => setPaused(true)}
          onMouseLeave={() => setPaused(false)}
          role="tablist"
          aria-label={t("وجهات", "Destinations")}
        >
          {SCENES.map((sc, n) => (
            <button
              key={sc.pic}
              type="button"
              role="tab"
              aria-selected={n === i}
              className={`lx-arch-card ${n === i ? "on" : ""}`}
              onClick={() => setI(n)}
            >
              <img src={img(sc.pic)} alt="" />
              <span className="lx-arch-n">0{n + 1}</span>
              <span className="lx-arch-name lt-h">{t(sc.ar, sc.en)}</span>
              {n === i && !still && (
                <span className={`lx-arch-bar ${paused ? "paused" : ""}`} style={{ ["--ms" as string]: `${SCENE_MS}ms` }} />
              )}
            </button>
          ))}
        </div>
      </div>

      <div className="lt-wrap lx-hero-foot">
        <div className="lx-now" aria-live="polite">
          <span className="lx-now-n">0{i + 1}<small>/0{SCENES.length}</small></span>
          <span>
            <span className="lt-h lx-now-t">{t(s.ar, s.en)}</span>
            <Link to={s.to} className="lx-now-l">
              {t(s.tagAr, s.tagEn)} <Arrow />
            </Link>
          </span>
        </div>
        <form className="lx-search" onSubmit={search} role="search">
          <label className="lx-sf lx-sf-grow">
            <span>{t("رايح فين؟", "Where to?")}</span>
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("الغردقة، السخنة، اسم الفندق…", "Hurghada, Sokhna, hotel name…")} />
          </label>
          <label className="lx-sf">
            <span>{t("الوصول", "Check-in")}</span>
            <input type="date" value={ci} min={today} onChange={(e) => setCi(e.target.value)} />
          </label>
          <label className="lx-sf">
            <span>{t("المغادرة", "Check-out")}</span>
            <input type="date" value={co} min={addDays(ci, 1)} onChange={(e) => setCo(e.target.value)} />
          </label>
          <button className="lt-btn lx-btn-sun lx-search-go" type="submit">
            {t("ابحث", "Search")}
          </button>
        </form>
      </div>
    </section>
  );
}

const SERVICES: { to: string; pic: string; ar: string; en: string; subAr: string; subEn: string }[] = [
  { to: "/hotels", pic: "sahel.jpg", ar: "فنادق ومنتجعات", en: "Hotels & resorts", subAr: "البحر الأحمر، الساحل، السخنة، القاهرة", subEn: "Red Sea, North Coast, Sokhna, Cairo" },
  { to: "/offers/trips", pic: "day_yacht.jpg", ar: "رحلات اليوم", en: "Day trips", subAr: "يخوت، سفاري، غطس، داي يوز", subEn: "Yachts, safari, diving, day use" },
  { to: "/offers/pilgrimage", pic: "day_makkah.jpg", ar: "حج وعمرة", en: "Hajj & Umrah", subAr: "برامج بالفنادق والطيران والتأشيرة", subEn: "Programs with hotels, flights and visa" },
  { to: "/offers/transport", pic: "nile.jpg", ar: "النقل والخدمات", en: "Transport & services", subAr: "أتوبيسات، ليموزين، طيران، تأشيرات", subEn: "Coaches, limousine, flights, visas" },
];

export function HomePage() {
  const { t } = useLang();
  const { data, error } = useCatalog();
  useReveal(data);
  const cities = useMemo(() => {
    const m = new Map<string, number>();
    for (const h of data?.hotels ?? []) if (h.city) m.set(h.city, (m.get(h.city) ?? 0) + 1);
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  }, [data]);
  const hotels = (data?.hotels ?? []).slice(0, 8);
  const offers = (g: Group) =>
    (data?.offers ?? []).filter((o) => (GROUPS[g] as readonly string[]).includes(o.kind)).slice(0, 3);
  const words = [
    t("فنادق ومنتجعات", "Hotels & resorts"),
    t("رحلات اليوم", "Day trips"),
    t("حج وعمرة", "Hajj & Umrah"),
    t("ليموزين وأتوبيسات", "Limousine & coaches"),
    t("طيران", "Flights"),
    t("تأشيرات", "Visas"),
    t("سعر شركات", "Company rates"),
  ];
  return (
    <>
      <Hero />

      <div className="lx-ticker" aria-hidden="true">
        <div className="lx-ticker-in">
          {[0, 1].map((k) => (
            <span key={k}>
              {words.map((w) => (
                <span key={w}>
                  {w}
                  <i>✦</i>
                </span>
              ))}
            </span>
          ))}
        </div>
      </div>

      <section className="lt-wrap lx-sec">
        <div className="lx-sec-head lx-rise">
          <h2 className="lt-h lx-sec-t">
            {t("أربع أبواب،", "Four doors,")} <span className="lx-sun-t">{t("وفريق واحد.", "one team.")}</span>
          </h2>
        </div>
        <div className="lx-doors">
          {SERVICES.map((sv) => (
            <Link key={sv.to} to={sv.to} className="lx-door lx-rise" >
              <span className="lx-door-pic">
                <img src={img(sv.pic)} alt="" loading="lazy" />
              </span>
              <span className="lt-h lx-door-t">{t(sv.ar, sv.en)}</span>
              <span className="lx-door-s">{t(sv.subAr, sv.subEn)}</span>
              <span className="lx-door-go">{t("شوف العروض", "See offers")}</span>
            </Link>
          ))}
        </div>
      </section>

      <section className="lx-why">
        <div className="lt-wrap lx-why-in">
          <div className="lx-rise">
            <p className="lx-kicker">{t("ليه الشركات بتحجز معانا", "Why companies book with us")}</p>
            <h2 className="lt-h lx-why-t">
              {t("مش موقع حجز.", "Not a booking site.")}
              <br />
              <span className="lx-sun-t">{t("فريق حجوزات شغّال لشركتك.", "A reservations team working for your company.")}</span>
            </h2>
          </div>
          <ol className="lx-why-list">
            {[
              [t("سعر شركات منفصل", "Separate company rates"), t("أسعار B2B متسعّرة للشركات والوكالات، مش سعر الأفراد.", "B2B prices set for companies and agencies — not the walk-in rate.")],
              [t("طلب في دقيقة", "A request in a minute"), t("اختار الخدمة والتواريخ، وابعت طلبك ببيانات شركتك.", "Pick the service and dates, send it with your company details.")],
              [t("تأكيد من بني آدم", "Confirmed by a person"), t("فريق حجوزاتنا يراجع التوفر مع الفندق أو المورد ويكلمك.", "Our team checks availability with the hotel or supplier and calls you.")],
              [t("كل الخدمات في مكان واحد", "Everything in one place"), t("فندق ونقل وطيران وتأشيرة في نفس الطلب، ومع نفس الفريق.", "Hotel, transport, flights and visa in one request, with one team.")],
            ].map(([h, p], n) => (
              <li key={n} className="lx-rise">
                <span className="lx-why-n" aria-hidden="true" />
                <span>
                  <strong className="lt-h">{h}</strong>
                  <span>{p}</span>
                </span>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {error && <p className="lt-wrap lt-err">{error}</p>}
      {!data && !error && <Loading />}

      {hotels.length > 0 && (
        <section className="lx-sec lx-rail-sec">
          <div className="lt-wrap lx-sec-head lx-split lx-rise">
            <div>
              <h2 className="lt-h lx-sec-t">{t("إقامات بسعر الشركات", "Stays at company rates")}</h2>
            </div>
            <Link to="/hotels" className="lx-more">
              {t("كل الفنادق", "All hotels")} <Arrow />
            </Link>
          </div>
          {cities.length > 0 && (
            <div className="lt-wrap lx-cities lx-rise">
              {cities.map(([c, n]) => (
                <Link key={c} to={`/hotels?city=${encodeURIComponent(c)}`} className="lx-city">
                  {c} <small>{n}</small>
                </Link>
              ))}
            </div>
          )}
          <div className="lx-rail">
            {hotels.map((h) => (
              <HotelCard key={h.slug} h={h} />
            ))}
          </div>
        </section>
      )}

      {(["pilgrimage", "trips", "transport"] as Group[]).map((g) =>
        offers(g).length ? (
          <section key={g} className="lt-wrap lx-sec">
            <div className="lx-sec-head lx-split lx-rise">
              <h2 className="lt-h lx-sec-t">{groupTitle(g, t)}</h2>
              <Link to={`/offers/${g}`} className="lx-more">
                {t("الكل", "See all")} <Arrow />
              </Link>
            </div>
            <div className="lt-cards">
              {offers(g).map((o) => (
                <OfferCard key={o.slug} o={o} />
              ))}
            </div>
          </section>
        ) : null,
      )}

      <section className="lt-wrap lx-sec">
        <div className="lx-sec-head lx-rise">
          <h2 className="lt-h lx-sec-t">{t("تلات محطات وتوصل.", "Three stops, and you're there.")}</h2>
        </div>
        <ol className="lx-route">
          {[
            [t("اختار الخدمة", "Pick the service"), t("شوف سعر الشركات للفندق أو الرحلة أو البرنامج.", "See the company rate for the hotel, trip or program.")],
            [t("ابعت الطلب", "Send the request"), t("بيانات شركتك والتواريخ وعدد الأفراد — من غير دفع أونلاين.", "Your company details, dates and people — no online payment.")],
            [t("فريقنا يأكد", "We confirm"), t("بنأكد التوفر ونكلمك، ويوصلك رقم الطلب فورًا.", "We confirm availability and call you; you get a request number right away.")],
          ].map(([h, p], n) => (
            <li key={n} className="lx-rise" style={{ ["--d" as string]: `${n * 120}ms` }}>
              <span className="lx-route-dot">{n + 1}</span>
              <strong className="lt-h">{h}</strong>
              <span>{p}</span>
            </li>
          ))}
        </ol>
      </section>

      <section className="lt-wrap lx-cta-wrap">
        <div className="lx-cta lx-rise">
          <img src={img("aswan.jpg")} alt="" loading="lazy" />
          <div className="lx-cta-in">
            <h2 className="lt-h">{t("عندك سفرية لفريقك؟", "Planning a trip for your team?")}</h2>
            <p>{t("مؤتمر، تحفيز موظفين، عمرة جماعية أو إقامة عمل — ابعتلنا التفاصيل ونرجعلك بعرض.", "A conference, incentive trip, group Umrah or business stay — send the details and we'll come back with an offer.")}</p>
            <div className="lx-hero-ctas">
              <a className="lt-btn lx-btn-sun lx-btn-lg" href={`https://wa.me/2${PHONE}`} target="_blank" rel="noreferrer">
                {t("واتساب", "WhatsApp")} <Arrow />
              </a>
              <a className="lt-btn lx-btn-glass lx-btn-lg" href={`mailto:${EMAIL}`}>
                {EMAIL}
              </a>
            </div>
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
    <>
      <ListHero
        pic="hurghada.jpg"
        crumbs={[
          [t("الرئيسية", "Home"), "/"],
          [t("الفنادق", "Hotels"), null],
        ]}
        title={t("الفنادق والمنتجعات", "Hotels & resorts")}
        line={t(
          "كل الأسعار هنا أسعار شركات. اختار الفندق والتواريخ وابعت الطلب.",
          "Every price here is a company rate. Pick a hotel and dates, then send a request.",
        )}
        count={data ? `${list.length} ${t("فندق", list.length === 1 ? "hotel" : "hotels")}` : null}
      >
        <div className="lx-filter">
          <label className="lx-sf lx-sf-grow">
            <span>{t("دوّر", "Search")}</span>
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("اسم الفندق أو المدينة", "Hotel or city")} />
          </label>
          <div className="lx-stars" role="radiogroup" aria-label={t("النجوم", "Stars")}>
            {[0, 3, 4, 5].map((n) => (
              <button
                key={n}
                type="button"
                role="radio"
                aria-checked={stars === n}
                className={stars === n ? "on" : ""}
                onClick={() => setStars(n)}
              >
                {n === 0
                  ? t("كل النجوم", "Any stars")
                  : n === 5
                    ? t("5 نجوم", "5 stars")
                    : t(`${n} نجوم وأكتر`, `${n} stars & up`)}
              </button>
            ))}
          </div>
        </div>
      </ListHero>
      <div className="lt-wrap lx-list">
      {cities.length > 1 && (
        <div className="lx-cities lx-cities-pick">
          <button type="button" className={`lx-city ${city ? "" : "on"}`} onClick={() => setCity("")}>
            {t("كل المدن", "All cities")}
          </button>
          {cities.map((c) => (
            <button type="button" key={c} className={`lx-city ${city === c ? "on" : ""}`} onClick={() => setCity(c)}>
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
    </>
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
    <>
      <ListHero
        pic={GROUP_PIC[group]}
        crumbs={[
          [t("الرئيسية", "Home"), "/"],
          [groupTitle(group, t), null],
        ]}
        title={groupTitle(group, t)}
        line={groupLine(group, t)}
        count={data ? `${list.length} ${t("عرض", list.length === 1 ? "offer" : "offers")}` : null}
      />
      <div className="lt-wrap lx-list">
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
    </>
  );
}

const GROUP_PIC: Record<Group, string> = {
  pilgrimage: "makkah.jpg",
  trips: "day_yacht.jpg",
  transport: "nile.jpg",
};
const groupLine = (g: Group, t: (a: string, e: string) => string) =>
  g === "pilgrimage"
    ? t("برامج عمرة وحج كاملة بالطيران والفنادق والتأشيرة، بسعر الشركات.", "Full Umrah and Hajj programs with flights, hotels and visa, at company rates.")
    : g === "trips"
      ? t("يخوت وسفاري وغطس وداي يوز — يوم كامل لفريقك من غير ما تشيل هم.", "Yachts, safari, diving and day use — a full day out for your team.")
      : t("أتوبيسات وليموزين وطيران وتأشيرات لشغل شركتك.", "Coaches, limousines, flights and visas for your company's travel.")

