// Day trips («رحلات اليوم الواحد»), laid out like a tour catalogue (owner 2026-11-19): a banner with a
// floating search (place · trip type · day · people), results with sort and pages, cards that reveal
// in a stagger as you scroll; and one trip: photo carousel, a facts band, stacked sections (overview,
// included, plan, pick-ups, map, the days it runs as a calendar, features, video, questions), a booking
// card and other trips. Everything shown comes from the system; nothing here is invented.
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { SUPABASE_URL, type CatalogOffer, type OfferItem } from "../api";
import { Crumbs, Link, Loading, PHONE, useLang } from "../app";
import {
  addDays,
  emptyPick,
  fold,
  img,
  kindImage,
  money,
  offerTotal,
  photoUrl,
  pickPeople,
  shortDate,
  todayCairo,
  weekdayName,
  type OfferPick,
} from "../lib";
import { Field, RequestForm, Stepper } from "../request";
import { useCatalog } from "./catalog";

// ---------------------------------------------------------------- small parts
type IconName =
  | "pin"
  | "tag"
  | "clock"
  | "people"
  | "calendar"
  | "search"
  | "sliders"
  | "camera"
  | "video"
  | "heart"
  | "check"
  | "x"
  | "chev"
  | "share"
  | "age"
  | "bus";
const PATHS: Record<IconName, ReactNode> = {
  pin: <path d="M12 21s-7-6.1-7-11.5a7 7 0 0 1 14 0C19 14.9 12 21 12 21Zm0-8.5a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z" />,
  tag: <path d="M3 12V4a1 1 0 0 1 1-1h8l9 9-9 9-9-9Zm5-5.5a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3Z" />,
  clock: <path d="M12 2a10 10 0 1 1 0 20 10 10 0 0 1 0-20Zm0 2a8 8 0 1 0 0 16 8 8 0 0 0 0-16Zm1 3v5.4l3.6 2.1-1 1.7L11 13.6V7h2Z" />,
  people: (
    <path d="M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm7 0a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM1 20c0-3.9 3.6-6 8-6s8 2.1 8 6v1H1v-1Zm17.5 1H23v-1c0-2.7-2-4.4-5-4.9 1.1 1.3 1.5 2.9 1.5 4.9v1Z" />
  ),
  calendar: <path d="M7 2h2v2h6V2h2v2h3a1 1 0 0 1 1 1v15a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1h3V2Zm12 8H5v9h14v-9Z" />,
  search: <path d="M10.5 3a7.5 7.5 0 0 1 6 12l4.3 4.3-1.5 1.5-4.3-4.3A7.5 7.5 0 1 1 10.5 3Zm0 2a5.5 5.5 0 1 0 0 11 5.5 5.5 0 0 0 0-11Z" />,
  sliders: <path d="M4 6h9.2a3 3 0 0 1 5.6 0H20v2h-1.2a3 3 0 0 1-5.6 0H4V6Zm0 10h1.2a3 3 0 0 1 5.6 0H20v2h-9.2a3 3 0 0 1-5.6 0H4v-2Z" />,
  camera: <path d="M9 3h6l1.5 2H20a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1h3.5L9 3Zm3 15a5 5 0 1 0 0-10 5 5 0 0 0 0 10Zm0-2a3 3 0 1 1 0-6 3 3 0 0 1 0 6Z" />,
  video: <path d="M3 6a1 1 0 0 1 1-1h11a1 1 0 0 1 1 1v3.5l5-3v11l-5-3V18a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V6Z" />,
  heart: <path d="M12 21 3.4 12.6A5.3 5.3 0 0 1 12 5.1a5.3 5.3 0 0 1 8.6 7.5L12 21Z" />,
  check: <path d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Zm-1.2 14.2-4.3-4.3 1.4-1.4 2.9 2.9 5.8-5.8 1.4 1.4-7.2 7.2Z" />,
  x: <path d="m6.4 5 5.6 5.6L17.6 5 19 6.4 13.4 12l5.6 5.6-1.4 1.4-5.6-5.6L6.4 19 5 17.6l5.6-5.6L5 6.4 6.4 5Z" />,
  chev: <path d="m12 15.4-6-6L7.4 8l4.6 4.6L16.6 8 18 9.4l-6 6Z" />,
  share: <path d="M14 4v4C7 8 4 13 3 19c2.5-3.5 6-5 11-5v4l7-7-7-7Z" />,
  age: <path d="M12 2a4 4 0 1 1 0 8 4 4 0 0 1 0-8Zm-7 18c0-4 3.1-7 7-7s7 3 7 7v2H5v-2Z" />,
  bus: <path d="M5 3h14a2 2 0 0 1 2 2v12a2 2 0 0 1-1 1.7V21h-3v-2H7v2H4v-2.3A2 2 0 0 1 3 17V5a2 2 0 0 1 2-2Zm0 3v5h14V6H5Zm2 8.5a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3Zm10 0a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3Z" />,
};
export function Icon({ n, size = 18 }: { n: IconName; size?: number }) {
  return (
    <svg className={`tx-i tx-i-${n}`} viewBox="0 0 24 24" width={size} height={size} aria-hidden="true">
      <g fill="currentColor" fillRule="evenodd">
        {PATHS[n]}
      </g>
    </svg>
  );
}

/** Adds `is-in` to `.tx-up` blocks as they scroll into view (once) — the catalogue's fade-in-up. */
function useUp(dep: unknown) {
  useEffect(() => {
    const els = [...document.querySelectorAll<HTMLElement>(".tx-up:not(.is-in)")];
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
      { rootMargin: "0px 0px -6% 0px" },
    );
    els.forEach((e) => io.observe(e));
    return () => io.disconnect();
  }, [dep]);
}

const tripPic = (o: { cover: string | null; kind: string }) =>
  o.cover ? photoUrl(SUPABASE_URL, "offer-photos", o.cover) : kindImage(o.kind);

const timeSpan = (a?: string | null, b?: string | null) => (a ? (b ? `${a} – ${b}` : a) : "");

/** «محفوظة» on this browser only (the heart on a card). */
function useSaved() {
  const [saved, setSaved] = useState<string[]>(() => {
    try {
      return JSON.parse(localStorage.getItem("lt.saved") ?? "[]") as string[];
    } catch {
      return [];
    }
  });
  const toggle = (slug: string) => {
    const next = saved.includes(slug) ? saved.filter((s) => s !== slug) : [...saved, slug];
    setSaved(next);
    try {
      localStorage.setItem("lt.saved", JSON.stringify(next));
    } catch {
      /* private mode */
    }
  };
  return { saved, toggle };
}

// ---------------------------------------------------------------- the card
export function TripCard({
  o,
  delay = 0,
  saved,
  onSave,
}: {
  o: CatalogOffer;
  delay?: number;
  saved: boolean;
  onSave: () => void;
}) {
  const { lang, t } = useLang();
  const to = `/offer/${o.slug}`;
  return (
    <article className="tx-card tx-up" style={{ ["--d" as string]: `${delay}ms` }}>
      <div className="tx-card-pic">
        <Link to={to}>
          <img src={tripPic(o)} alt="" loading="lazy" />
          <span className="tx-card-shade" aria-hidden="true" />
        </Link>
        <span className="tx-card-badges">
          {o.badge && <span className="tx-badge tx-badge-sun">{o.badge}</span>}
          {o.featured && <span className="tx-badge">{t("مميزة", "Featured")}</span>}
        </span>
        <button
          type="button"
          className={`tx-heart ${saved ? "on" : ""}`}
          aria-pressed={saved}
          aria-label={saved ? t("شيلها من المحفوظة", "Remove from saved") : t("احفظها", "Save")}
          onClick={onSave}
        >
          <Icon n="heart" size={16} />
        </button>
        <span className="tx-card-media">
          {(o.photos ?? 0) > 1 && (
            <Link to={to} className="tx-round" aria-label={`${o.photos} ${t("صور", "photos")}`}>
              <Icon n="camera" size={15} />
            </Link>
          )}
          {o.has_video && (
            <Link to={`${to}#video`} className="tx-round" aria-label={t("فيديو", "Video")}>
              <Icon n="video" size={15} />
            </Link>
          )}
        </span>
      </div>
      <div className="tx-card-body">
        <h3 className="lt-h tx-card-t">
          <Link to={to}>{o.title}</Link>
        </h3>
        {o.description && <p className="tx-card-d">{o.description}</p>}
        <div className="tx-card-box">
          {o.tour_type && (
            <p className="tx-line">
              <Icon n="tag" size={15} />
              {o.tour_type}
            </p>
          )}
          {(o.location || o.destination) && (
            <p className="tx-line">
              <Icon n="pin" size={15} />
              {o.location || o.destination}
            </p>
          )}
          <hr />
          <div className="tx-card-foot">
            <span className="tx-line">
              <Icon n="clock" size={15} />
              {timeSpan(o.start_time, o.end_time) || t("يوم كامل", "Full day")}
            </span>
            {o.min_age ? (
              <span className="tx-line">
                <Icon n="people" size={15} />
                {o.min_age}+
              </span>
            ) : null}
            <strong className="tx-price">
              {o.from_price !== null ? (
                <>
                  <small>{t("من", "from")}</small> {money(o.from_price, o.currency, lang)}
                </>
              ) : (
                <small>{t("عند الطلب", "On request")}</small>
              )}
            </strong>
          </div>
        </div>
      </div>
    </article>
  );
}

// ---------------------------------------------------------------- the list
const PER_PAGE = 9;
type Sort = "featured" | "low" | "high" | "early";

export function TripsPage() {
  const { lang, t } = useLang();
  const { data, error } = useCatalog();
  const { saved, toggle } = useSaved();
  const trips = useMemo(() => (data?.offers ?? []).filter((o) => o.kind === "daytrip"), [data]);
  const places = useMemo(
    () => [...new Set(trips.map((o) => o.destination || o.location).filter(Boolean))] as string[],
    [trips],
  );
  const types = useMemo(
    () =>
      [
        ...new Set(
          trips.flatMap((o) => (o.tour_type ?? "").split(/[،,]/).map((x) => x.trim())).filter(Boolean),
        ),
      ] as string[],
    [trips],
  );
  const [place, setPlace] = useState("");
  const [type, setType] = useState("");
  const [day, setDay] = useState("");
  const [people, setPeople] = useState(2);
  const [q, setQ] = useState("");
  const [more, setMore] = useState(false);
  const [applied, setApplied] = useState({ place: "", type: "", day: "", q: "" });
  const [sort, setSort] = useState<Sort>("featured");
  const [page, setPage] = useState(1);
  const [onlySaved, setOnlySaved] = useState(false);
  const listTop = useRef<HTMLDivElement>(null);

  const list = useMemo(() => {
    const dow = applied.day ? ((new Date(`${applied.day}T12:00:00`).getDay() + 6) % 7) + 1 : 0;
    const r = trips.filter((o) => {
      if (applied.place && (o.destination || o.location) !== applied.place) return false;
      if (applied.type && !(o.tour_type ?? "").includes(applied.type)) return false;
      if (dow && o.weekdays && o.weekdays.length && !o.weekdays.includes(dow)) return false;
      if (onlySaved && !saved.includes(o.slug)) return false;
      if (applied.q.trim()) {
        const hay = fold(`${o.title} ${o.description ?? ""} ${o.destination ?? ""} ${o.location ?? ""}`);
        if (!fold(applied.q).split(/\s+/).every((w) => hay.includes(w))) return false;
      }
      return true;
    });
    const price = (o: CatalogOffer) => o.from_price ?? Number.MAX_SAFE_INTEGER;
    if (sort === "low") r.sort((a, b) => price(a) - price(b));
    if (sort === "high") r.sort((a, b) => (b.from_price ?? -1) - (a.from_price ?? -1));
    if (sort === "early") r.sort((a, b) => (a.start_time ?? "99").localeCompare(b.start_time ?? "99"));
    return r;
  }, [trips, applied, sort, onlySaved, saved]);

  const pages = Math.max(1, Math.ceil(list.length / PER_PAGE));
  const shown = list.slice((page - 1) * PER_PAGE, page * PER_PAGE);
  useUp(`${page}-${list.length}-${sort}`);

  const go = (e?: { preventDefault: () => void }) => {
    e?.preventDefault();
    setApplied({ place, type, day, q });
    setPage(1);
    listTop.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  };
  const toPage = (n: number) => {
    setPage(n);
    listTop.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  };
  const from = list.length ? (page - 1) * PER_PAGE + 1 : 0;
  const to = Math.min(page * PER_PAGE, list.length);

  return (
    <>
      <section className="tx-banner">
        <img src={img("day_yacht.jpg")} alt="" className="tx-banner-bg" />
        <div className="lt-wrap tx-banner-in">
          <h1 className="lt-h tx-banner-t tx-left">{t("رحلات اليوم الواحد", "Day trips")}</h1>
          <div className="tx-crumbs tx-left" style={{ ["--d" as string]: "150ms" }}>
            <Crumbs
              items={[
                [t("الرئيسية", "Home"), "/"],
                [t("رحلات اليوم", "Day trips"), null],
              ]}
            />
          </div>
        </div>
      </section>

      <div className="lt-wrap">
        <form className="tx-search tx-rise" onSubmit={go} role="search" style={{ ["--d" as string]: "300ms" }}>
          <label className="tx-sf">
            <span className="tx-sf-l">{t("المكان", "Location")}</span>
            <select value={place} onChange={(e) => setPlace(e.target.value)}>
              <option value="">{t("رايح فين؟", "Where to next?")}</option>
              {places.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>
            <Icon n="pin" size={22} />
          </label>
          <label className="tx-sf">
            <span className="tx-sf-l">{t("نوع الرحلة", "Type")}</span>
            <select value={type} onChange={(e) => setType(e.target.value)}>
              <option value="">{t("كل الأنواع", "Any type")}</option>
              {types.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>
            <Icon n="tag" size={22} />
          </label>
          <label className="tx-sf tx-sf-date">
            <span className="tx-sf-l">{t("اليوم", "Date")}</span>
            <span className={`tx-sf-v ${day ? "" : "empty"}`}>{day ? shortDate(day, lang) : t("اختار يوم", "Select date")}</span>
            <input type="date" value={day} min={todayCairo()} onChange={(e) => setDay(e.target.value)} aria-label={t("اليوم", "Date")} />
            <Icon n="calendar" size={22} />
          </label>
          <div className="tx-sf tx-sf-people">
            <span className="tx-sf-l">{t("الأفراد", "Guests")}</span>
            <span className="tx-sf-n">{people}</span>
            <span className="tx-pm">
              <button type="button" aria-label={t("فرد أقل", "One fewer")} onClick={() => setPeople(Math.max(1, people - 1))}>
                −
              </button>
              <button type="button" aria-label={t("فرد زيادة", "One more")} onClick={() => setPeople(Math.min(500, people + 1))}>
                +
              </button>
            </span>
          </div>
          <button
            type="button"
            className={`tx-more ${more ? "on" : ""}`}
            aria-expanded={more}
            aria-label={t("فلاتر أكتر", "More filters")}
            onClick={() => setMore(!more)}
          >
            <Icon n="sliders" size={22} />
          </button>
          <button type="submit" className="tx-go" aria-label={t("ابحث", "Search")}>
            <Icon n="search" size={20} />
          </button>
          {more && (
            <div className="tx-search-more">
              <label className="lt-field lt-grow">
                <span>{t("اسم الرحلة أو كلمة فيها", "Trip name or a word in it")}</span>
                <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("يخت، سفاري، غطس…", "Yacht, safari, diving…")} />
              </label>
              <label className="lt-check tx-saved-only">
                <input type="checkbox" checked={onlySaved} onChange={(e) => setOnlySaved(e.target.checked)} />
                <span>
                  {t("المحفوظة بس", "Saved only")} ({saved.length})
                </span>
              </label>
              <button
                type="button"
                className="lt-btn lt-line"
                onClick={() => {
                  setPlace("");
                  setType("");
                  setDay("");
                  setQ("");
                  setOnlySaved(false);
                  setApplied({ place: "", type: "", day: "", q: "" });
                }}
              >
                {t("امسح الفلاتر", "Clear filters")}
              </button>
            </div>
          )}
        </form>

        <div className="tx-results" ref={listTop}>
          <p className="lt-h tx-count">
            {data
              ? list.length
                ? t(`عرض ${from}–${to} من ${list.length} رحلة`, `Showing ${from}–${to} of ${list.length} results`)
                : t("مفيش رحلات بالاختيار ده", "No trips match")
              : ""}
          </p>
          <label className="tx-sort">
            <span className="sr-only">{t("ترتيب", "Sort")}</span>
            <select value={sort} onChange={(e) => (setSort(e.target.value as Sort), setPage(1))}>
              <option value="featured">{t("المميزة الأول", "Featured first")}</option>
              <option value="low">{t("السعر: الأقل الأول", "Price: low to high")}</option>
              <option value="high">{t("السعر: الأعلى الأول", "Price: high to low")}</option>
              <option value="early">{t("ميعاد التحرك: الأبدري", "Earliest departure")}</option>
            </select>
            <Icon n="chev" size={18} />
          </label>
        </div>

        {error && <p className="lt-err">{error}</p>}
        {!data && !error && <Loading />}
        {data && list.length === 0 && (
          <div className="tx-empty">
            <p>
              {t(
                "جرّب يوم تاني أو شيل فلتر. ولو عايز رحلة مش موجودة، فريقنا يجهزهالك.",
                "Try another day or remove a filter. If you need a trip that isn't listed, our team can arrange it.",
              )}
            </p>
            <a className="lt-btn lx-btn-sun" href={`https://wa.me/2${PHONE}`} target="_blank" rel="noreferrer">
              {t("اطلبها على واتساب", "Ask on WhatsApp")}
            </a>
          </div>
        )}
        <div className="tx-grid">
          {shown.map((o, i) => (
            <TripCard
              key={o.slug}
              o={o}
              delay={100 + (i % 3) * 200}
              saved={saved.includes(o.slug)}
              onSave={() => toggle(o.slug)}
            />
          ))}
        </div>
        {pages > 1 && (
          <nav className="tx-pages" aria-label={t("الصفحات", "Pages")}>
            {Array.from({ length: pages }, (_, i) => i + 1).map((n) => (
              <button
                key={n}
                type="button"
                className={n === page ? "on" : ""}
                aria-current={n === page ? "page" : undefined}
                onClick={() => toPage(n)}
              >
                {n}
              </button>
            ))}
          </nav>
        )}
      </div>
    </>
  );
}

// ---------------------------------------------------------------- one trip
function Carousel({ pics, alt }: { pics: string[]; alt: string }) {
  const { t } = useLang();
  const [i, setI] = useState(0);
  const [paused, setPaused] = useState(false);
  const [view, setView] = useState<number | null>(null);
  const per = typeof window !== "undefined" && window.innerWidth < 760 ? 1 : 3;
  const last = Math.max(0, pics.length - per);
  const still =
    typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  useEffect(() => {
    if (paused || still || last === 0) return;
    const id = window.setTimeout(() => setI((n) => (n >= last ? 0 : n + 1)), 4000);
    return () => window.clearTimeout(id);
  }, [i, paused, still, last]);
  useEffect(() => {
    if (view === null) return;
    const on = (e: KeyboardEvent) => e.key === "Escape" && setView(null);
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  }, [view]);
  return (
    <section
      className={`tx-gal ${pics.length < 3 ? "few" : ""}`}
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      aria-roledescription="carousel"
      aria-label={alt}
    >
      <div className="tx-gal-track" style={{ ["--i" as string]: i, ["--per" as string]: per }}>
        {pics.map((p, n) => (
          <button key={`${p}-${n}`} type="button" className="tx-gal-slide" onClick={() => setView(n)} aria-label={`${t("صورة", "Photo")} ${n + 1}`}>
            <img src={p} alt={n === 0 ? alt : ""} loading={n < 4 ? "eager" : "lazy"} />
          </button>
        ))}
      </div>
      {last > 0 && (
        <>
          <button type="button" className="tx-gal-nav prev" aria-label={t("اللي قبلها", "Previous")} onClick={() => setI(i <= 0 ? last : i - 1)}>
            <Icon n="chev" size={22} />
          </button>
          <button type="button" className="tx-gal-nav next" aria-label={t("اللي بعدها", "Next")} onClick={() => setI(i >= last ? 0 : i + 1)}>
            <Icon n="chev" size={22} />
          </button>
        </>
      )}
      {view !== null && (
        <div className="lx-view" role="dialog" aria-modal="true" aria-label={alt}>
          <button type="button" className="lx-view-x" onClick={() => setView(null)} aria-label={t("اقفل", "Close")}>
            ✕
          </button>
          <img src={pics[view]} alt={alt} key={view} />
          {pics.length > 1 && (
            <>
              <button type="button" className="lx-view-nav prev" onClick={() => setView((view - 1 + pics.length) % pics.length)} aria-label={t("اللي قبلها", "Previous")}>
                ‹
              </button>
              <button type="button" className="lx-view-nav next" onClick={() => setView((view + 1) % pics.length)} aria-label={t("اللي بعدها", "Next")}>
                ›
              </button>
              <p className="lx-view-n">
                {view + 1} / {pics.length}
              </p>
            </>
          )}
        </div>
      )}
    </section>
  );
}

/** The days a trip runs, as a month: pick one to book it (weekdays empty = every day). */
function RunCalendar({
  weekdays,
  value,
  onPick,
}: {
  weekdays: number[];
  value: string;
  onPick: (d: string) => void;
}) {
  const { lang, t } = useLang();
  const today = todayCairo();
  const [ym, setYm] = useState(() => (value || today).slice(0, 7));
  const [y, m] = ym.split("-").map(Number) as [number, number];
  const first = new Date(Date.UTC(y, m - 1, 1));
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
  // week starts Saturday (Egypt): Sat=0 … Fri=6
  const lead = (first.getUTCDay() + 1) % 7;
  const head = lang === "ar" ? ["سبت", "حد", "اتنين", "تلات", "أربع", "خميس", "جمعة"] : ["Sa", "Su", "Mo", "Tu", "We", "Th", "Fr"];
  const move = (d: number) => {
    const n = new Date(Date.UTC(y, m - 1 + d, 1));
    setYm(`${n.getUTCFullYear()}-${String(n.getUTCMonth() + 1).padStart(2, "0")}`);
  };
  const title = new Intl.DateTimeFormat(lang === "ar" ? "ar-EG" : "en-GB", { month: "long", year: "numeric", timeZone: "UTC" }).format(first);
  const canBack = ym > today.slice(0, 7);
  return (
    <div className="tx-cal">
      <div className="tx-cal-head">
        <button type="button" onClick={() => move(-1)} disabled={!canBack} aria-label={t("الشهر اللي فات", "Previous month")}>
          ‹
        </button>
        <span>{title}</span>
        <button type="button" onClick={() => move(1)} aria-label={t("الشهر الجاي", "Next month")}>
          ›
        </button>
      </div>
      <div className="tx-cal-grid" role="grid">
        {head.map((h) => (
          <span key={h} className="tx-cal-wd">
            {h}
          </span>
        ))}
        {Array.from({ length: lead }, (_, k) => (
          <span key={`e${k}`} />
        ))}
        {Array.from({ length: days }, (_, k) => {
          const d = `${ym}-${String(k + 1).padStart(2, "0")}`;
          const iso = ((new Date(`${d}T12:00:00Z`).getUTCDay() + 6) % 7) + 1;
          const runs = d >= today && (!weekdays.length || weekdays.includes(iso));
          return (
            <button
              key={d}
              type="button"
              className={`${runs ? "runs" : ""} ${d === value ? "on" : ""}`}
              disabled={!runs}
              onClick={() => onPick(d)}
              aria-pressed={d === value}
            >
              {k + 1}
            </button>
          );
        })}
      </div>
      <p className="tx-cal-note">
        {weekdays.length
          ? `${t("الرحلة بتطلع", "Runs on")}: ${weekdays.map((d) => weekdayName(d, lang)).join("، ")}`
          : t("الرحلة بتطلع كل يوم", "Runs every day")}
      </p>
    </div>
  );
}

function Plan({ steps }: { steps: { day?: number | null; title?: string; text?: string }[] }) {
  const { t } = useLang();
  const [open, setOpen] = useState(0);
  return (
    <div className="tx-plan">
      {steps.map((s, i) => (
        <div key={i} className={`tx-plan-i ${open === i ? "on" : ""}`}>
          <button type="button" aria-expanded={open === i} onClick={() => setOpen(open === i ? -1 : i)}>
            <span>
              <em>
                {s.day ? `${t("اليوم", "Day")} ${s.day}` : `${t("المحطة", "Stop")} ${i + 1}`}
              </em>{" "}
              {s.title}
            </span>
            <Icon n="chev" size={20} />
          </button>
          {open === i && s.text && <p className="lt-pre">{s.text}</p>}
        </div>
      ))}
    </div>
  );
}

function Faq({ items }: { items: { q: string; a: string }[] }) {
  const [open, setOpen] = useState(-1);
  return (
    <div className="tx-plan">
      {items.map((f, i) => (
        <div key={i} className={`tx-plan-i ${open === i ? "on" : ""}`}>
          <button type="button" aria-expanded={open === i} onClick={() => setOpen(open === i ? -1 : i)}>
            <span>{f.q}</span>
            <Icon n="chev" size={20} />
          </button>
          {open === i && f.a && <p className="lt-pre">{f.a}</p>}
        </div>
      ))}
    </div>
  );
}

const youtubeId = (u: string) => u.match(/(?:youtu\.be\/|v=|embed\/|shorts\/)([\w-]{6,})/)?.[1] ?? null;

export function TripPage({ o }: { o: OfferItem }) {
  const { lang, t } = useLang();
  const { data } = useCatalog();
  const { saved, toggle } = useSaved();
  const w = o.web;
  const p = o.program ?? {};
  const weekdays = Array.isArray(p.days) ? p.days : [];
  const [pick, setPick] = useState<OfferPick>(() => ({ ...emptyPick(), adult: 2 }));
  const today = todayCairo();
  const firstRun = useMemo(() => {
    for (let k = 0; k < 60; k++) {
      const d = addDays(today, k);
      const iso = ((new Date(`${d}T12:00:00Z`).getUTCDay() + 6) % 7) + 1;
      if (!weekdays.length || weekdays.includes(iso)) return d;
    }
    return "";
  }, [today, weekdays]);
  const [date, setDate] = useState(firstRun);
  const [copied, setCopied] = useState(false);
  useUp(`${o.slug}-${data ? 1 : 0}`);
  useEffect(() => {
    document.title = `${o.title} — Location Travel B2B`;
  }, [o.title]);

  const pics = (w.photos?.length ? w.photos.map((ph) => photoUrl(SUPABASE_URL, "offer-photos", ph)) : [kindImage(o.kind)]);
  const opts = p.options ?? [];
  const optPrices = o.prices?.options?.[pick.option];
  const total = offerTotal(o.kind, o.pricing, o.prices, pick);
  const people = pickPeople(o.kind, pick);
  const set = (k: keyof OfferPick) => (n: number) => setPick({ ...pick, [k]: n });
  const place = w.location || p.destination || "";
  const inc = [...new Set([...(p.includes ?? []), ...(w.includes ?? [])])];
  const exc = [...new Set([...(p.excludes ?? []), ...(w.excludes ?? [])])];
  const others = (data?.offers ?? []).filter((x) => x.kind === "daytrip" && x.slug !== o.slug);
  const vid = w.video_url ? youtubeId(w.video_url) : null;
  const problem = people < 1 ? t("اختار عدد الأفراد", "Choose how many people") : !date ? t("اختار يوم الرحلة", "Pick a day") : "";
  const dow = date ? ((new Date(`${date}T12:00:00Z`).getUTCDay() + 6) % 7) + 1 : 0;
  const dayOk = !date || !weekdays.length || weekdays.includes(dow);

  const share = async () => {
    const url = window.location.href;
    try {
      if (navigator.share) await navigator.share({ title: o.title, url });
      else {
        await navigator.clipboard.writeText(url);
        setCopied(true);
        window.setTimeout(() => setCopied(false), 2000);
      }
    } catch {
      /* closed */
    }
  };

  const facts: [IconName, string, string][] = [
    ["clock", t("الميعاد", "Time"), timeSpan(p.start_time, p.end_time) || w.duration || t("يوم كامل", "Full day")],
    ...(w.min_age ? [["age", t("أقل سن", "Min age"), `${w.min_age}+`] as [IconName, string, string]] : []),
    ...(w.tour_type ? [["tag", t("نوع الرحلة", "Tour type"), w.tour_type] as [IconName, string, string]] : []),
    ...(place ? [["pin", t("المكان", "Location"), place] as [IconName, string, string]] : []),
  ];

  return (
    <>
      <Carousel pics={pics} alt={o.title} />

      <section className="tx-head">
        <div className="lt-wrap tx-head-in">
          <div className="tx-up">
            <Crumbs
              items={[
                [t("الرئيسية", "Home"), "/"],
                [t("رحلات اليوم", "Day trips"), "/offers/trips"],
                [o.title, null],
              ]}
            />
            <h1 className="lt-h tx-head-t">{o.title}</h1>
            {o.from_price !== null && (
              <p className="tx-head-p">
                <strong>{money(o.from_price, o.currency, lang)}</strong>{" "}
                <span>/ {o.pricing === "booking" ? t("للحجز", "per booking") : t("للفرد", "per person")}</span>
              </p>
            )}
          </div>
          <ul className="tx-facts">
            {facts.map(([n, l, v], k) => (
              <li key={l} className="tx-up" style={{ ["--d" as string]: `${100 + k * 120}ms` }}>
                <Icon n={n} size={30} />
                <span>
                  <small>{l}</small>
                  {v}
                </span>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <div className="tx-meta">
        <div className="lt-wrap tx-meta-in">
          <span className="tx-line">
            <Icon n="calendar" size={18} />
            {weekdays.length
              ? weekdays.map((d) => weekdayName(d, lang)).join("، ")
              : t("كل يوم", "Every day")}
          </span>
          {p.meeting_point && (
            <span className="tx-line">
              <Icon n="pin" size={18} />
              {t("التجمع:", "Meet at:")} {p.meeting_point}
            </span>
          )}
          <span className="tx-meta-end">
            <button type="button" className={`tx-heart-btn ${saved.includes(o.slug) ? "on" : ""}`} onClick={() => toggle(o.slug)} aria-pressed={saved.includes(o.slug)}>
              <Icon n="heart" size={16} /> {saved.includes(o.slug) ? t("محفوظة", "Saved") : t("احفظها", "Save")}
            </button>
            <button type="button" className="tx-share" onClick={share}>
              <Icon n="share" size={16} /> {copied ? t("اتنسخ اللينك", "Link copied") : t("شارك", "Share")}
            </button>
          </span>
        </div>
      </div>

      <div className="lt-wrap tx-body">
        <div className="tx-main">
          {w.description && (
            <section className="tx-sec tx-up">
              <h2 className="lt-h">{t("نظرة عامة", "Overview")}</h2>
              <p className="lt-pre">{w.description}</p>
            </section>
          )}

          {(inc.length > 0 || exc.length > 0) && (
            <section className="tx-sec tx-up">
              <h2 className="lt-h">{t("بيشمل / مش شامل", "Included / Excluded")}</h2>
              <div className="tx-incex">
                <ul>
                  {inc.map((x) => (
                    <li key={x} className="yes">
                      <Icon n="check" size={18} />
                      {x}
                    </li>
                  ))}
                </ul>
                <ul>
                  {exc.map((x) => (
                    <li key={x} className="no">
                      <Icon n="x" size={14} />
                      {x}
                    </li>
                  ))}
                </ul>
              </div>
            </section>
          )}

          {(w.itinerary?.length ?? 0) > 0 && (
            <section className="tx-sec tx-up">
              <h2 className="lt-h">{t("برنامج الرحلة", "Tour plan")}</h2>
              <Plan steps={w.itinerary!} />
            </section>
          )}

          {opts.length > 1 && (
            <section className="tx-sec tx-up">
              <h2 className="lt-h">{t("اختيارات الرحلة", "Trip options")}</h2>
              <div className="tx-opts">
                {opts.map((op, i) => {
                  const pr = o.prices?.options?.[i];
                  const from = pr ? (pr.group ?? pr.adult) : undefined;
                  return (
                    <button
                      key={i}
                      type="button"
                      className={`tx-opt ${pick.option === i ? "on" : ""}`}
                      aria-pressed={pick.option === i}
                      onClick={() => setPick({ ...pick, option: i })}
                    >
                      <span className="lt-h">{op.name}</span>
                      {op.transport && <small>{op.transport}</small>}
                      <strong>
                        {from !== undefined
                          ? `${money(from, o.currency, lang)} ${pr?.group !== undefined ? t("للمجموعة", "per group") : t("للفرد", "per person")}`
                          : t("السعر عند الطلب", "Price on request")}
                      </strong>
                    </button>
                  );
                })}
              </div>
            </section>
          )}

          {(p.pickups?.length ?? 0) > 0 && (
            <section className="tx-sec tx-up">
              <h2 className="lt-h">{t("أماكن الركوب", "Pick-up points")}</h2>
              <ul className="tx-pickups">
                {p.pickups!.map((x, i) => (
                  <li key={i}>
                    <Icon n="bus" size={18} />
                    <span>{x.name}</span>
                    {x.time && <strong dir="ltr">{x.time}</strong>}
                  </li>
                ))}
              </ul>
            </section>
          )}

          {place && (
            <section className="tx-sec tx-up">
              <h2 className="lt-h">{t("المكان", "Location")}</h2>
              <div className="tx-map">
                <iframe
                  title={place}
                  loading="lazy"
                  src={`https://maps.google.com/maps?q=${encodeURIComponent(place)}&output=embed`}
                />
              </div>
              {w.map_url && (
                <a className="lt-btn lt-line tx-map-btn" href={w.map_url} target="_blank" rel="noreferrer">
                  <Icon n="pin" size={16} /> {t("افتح على خرائط جوجل", "Open in Google Maps")}
                </a>
              )}
            </section>
          )}

          <section className="tx-sec tx-up">
            <h2 className="lt-h">{t("أيام الرحلة", "Trip calendar")}</h2>
            <RunCalendar weekdays={weekdays} value={date} onPick={setDate} />
          </section>

          {(w.features?.length ?? 0) > 0 && (
            <section className="tx-sec tx-up">
              <h2 className="lt-h">{t("مميزات الرحلة", "Tour amenities")}</h2>
              <ul className="tx-feats">
                {w.features!.map((x) => (
                  <li key={x}>
                    <Icon n="check" size={18} />
                    {x}
                  </li>
                ))}
              </ul>
            </section>
          )}

          {vid && (
            <section className="tx-sec tx-up" id="video">
              <h2 className="lt-h">{t("فيديو الرحلة", "Trip video")}</h2>
              <div className="tx-video">
                <iframe
                  title={o.title}
                  loading="lazy"
                  src={`https://www.youtube-nocookie.com/embed/${vid}`}
                  allow="accelerometer; encrypted-media; gyroscope; picture-in-picture"
                  allowFullScreen
                />
              </div>
            </section>
          )}

          {w.bring && (
            <section className="tx-sec tx-up">
              <h2 className="lt-h">{t("تاخد معاك إيه", "What to bring")}</h2>
              <p className="lt-pre">{w.bring}</p>
            </section>
          )}

          {(w.faq?.length ?? 0) > 0 && (
            <section className="tx-sec tx-up">
              <h2 className="lt-h">{t("أسئلة متكررة", "FAQ")}</h2>
              <Faq items={w.faq!} />
            </section>
          )}

          {w.cancellation && (
            <section className="tx-sec tx-up">
              <h2 className="lt-h">{t("سياسة الإلغاء", "Cancellation")}</h2>
              <p className="lt-pre">{w.cancellation}</p>
            </section>
          )}

          {others.length > 0 && (
            <section className="tx-sec tx-similar">
              <h2 className="lt-h tx-up">{t("رحلات تانية ممكن تعجبك", "Similar trips")}</h2>
              <div className="tx-grid tx-grid-2">
                {others.slice(0, 2).map((x, i) => (
                  <TripCard key={x.slug} o={x} delay={100 + i * 200} saved={saved.includes(x.slug)} onSave={() => toggle(x.slug)} />
                ))}
              </div>
            </section>
          )}
        </div>

        <aside className="tx-side">
          <div className="tx-book" id="book">
            <RequestForm
              kind="offer"
              slug={o.slug}
              problem={problem || (dayOk ? "" : t("الرحلة مش بتطلع اليوم ده", "The trip doesn't run that day"))}
              details={() => ({ offer: { ...pick, date } })}
              summary={
                <>
                  <p className="lt-h tx-book-t">{t("احجز الرحلة", "Book this tour")}</p>
                  {opts.length > 1 && (
                    <Field label={t("الاختيار", "Option")}>
                      <select value={pick.option} onChange={(e) => setPick({ ...pick, option: Number(e.target.value) })}>
                        {opts.map((op, i) => (
                          <option key={i} value={i}>
                            {op.name}
                          </option>
                        ))}
                      </select>
                    </Field>
                  )}
                  <Field label={t("يوم الرحلة", "Trip day")}>
                    <input type="date" value={date} min={today} onChange={(e) => setDate(e.target.value)} />
                  </Field>
                  {optPrices?.group === undefined ? (
                    (
                      [
                        ["adult", "كبار", "Adults", optPrices?.adult],
                        ["child", "أطفال", "Children", optPrices?.child],
                        ["infant", "رضّع", "Infants", optPrices?.infant],
                      ] as const
                    ).map(([k, ar, en, price]) => (
                      <div key={k} className="lt-row lt-between">
                        <span>
                          {t(ar, en)}
                          {price !== undefined && (
                            <small className="tx-each">
                              {price === 0 ? t("مجانًا", "free") : money(price, o.currency, lang)}
                            </small>
                          )}
                        </span>
                        <Stepper label={t(ar, en)} value={pick[k]} max={200} onChange={set(k)} />
                      </div>
                    ))
                  ) : (
                    <div className="lt-row lt-between">
                      <span>{t("عدد الأفراد", "People")}</span>
                      <Stepper label={t("عدد الأفراد", "People")} value={pick.adult} min={1} max={200} onChange={set("adult")} />
                    </div>
                  )}
                  <p className="lt-row lt-between lt-total">
                    <span>{t("الإجمالي بسعر الشركات", "Total at company rates")}</span>
                    <strong>{total === null ? t("عند الطلب", "On request") : money(total, o.currency, lang)}</strong>
                  </p>
                </>
              }
            />
          </div>

          {others.length > 0 && (
            <div className="tx-widget">
              <h3 className="lt-h">{t("رحلات تانية", "More trips")}</h3>
              <ul>
                {others.slice(0, 3).map((x) => (
                  <li key={x.slug}>
                    <Link to={`/offer/${x.slug}`}>
                      <img src={tripPic(x)} alt="" loading="lazy" />
                      <span>
                        {x.from_price !== null && <em>{money(x.from_price, x.currency, lang)}</em>}
                        <strong>{x.title}</strong>
                        {(x.location || x.destination) && (
                          <small className="tx-line">
                            <Icon n="pin" size={13} />
                            {x.location || x.destination}
                          </small>
                        )}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </aside>
      </div>
    </>
  );
}
