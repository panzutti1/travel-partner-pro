// The corporate site: sidebar + destination hero + search + hotel results (home), hotel details (/hotel/<slug>),
// and the WhatsApp booking form. Paths live under the build base (/corporate/ by default).
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import {
  BedDouble,
  Building2,
  CalendarDays,
  CalendarPlus,
  Globe,
  Headset,
  Home,
  Hotel,
  Landmark,
  LayoutGrid,
  Mail,
  MapPin,
  Menu,
  Mountain,
  Palmtree,
  Search,
  Sailboat,
  Sun,
  User,
  Waves,
  type LucideIcon,
} from "lucide-react";
import {
  addDays,
  isIso,
  periodsForStay,
  todayCairo,
  type SiteCatalog,
  type SiteHotel,
} from "../../src/features/corporate/model";
import { COMPANY_LOGO, getCatalog, getHotel, photoUrl } from "./api";
import { BookingDialog, type BookingStart } from "./BookingDialog";
import { HotelPage } from "./HotelPage";
import { useLang } from "./i18n";
import { HotelCard, destName } from "./parts";

// ── tiny router under the build base ──────────────────────────────────────────────────────────────────────────
const BASE = import.meta.env.BASE_URL.replace(/\/$/, "");
const here = () => {
  const p = location.pathname.startsWith(BASE)
    ? location.pathname.slice(BASE.length)
    : location.pathname;
  return p.replace(/\/+$/, "") || "/";
};
export function navigate(to: string) {
  history.pushState(null, "", BASE + to);
  window.dispatchEvent(new Event("ltc:nav"));
  window.scrollTo({ top: 0 });
}
function usePath(): [string, URLSearchParams] {
  const [s, setS] = useState(() => [here(), location.search] as const);
  useEffect(() => {
    const on = () => setS([here(), location.search]);
    window.addEventListener("popstate", on);
    window.addEventListener("ltc:nav", on);
    return () => {
      window.removeEventListener("popstate", on);
      window.removeEventListener("ltc:nav", on);
    };
  }, []);
  return [s[0], new URLSearchParams(s[1])];
}
function Link({
  to,
  className,
  children,
}: {
  to: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <a
      href={BASE + to}
      className={className}
      onClick={(e) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey) return;
        e.preventDefault();
        navigate(to);
      }}
    >
      {children}
    </a>
  );
}

// ── destinations: icons + a hero picture when no hotel picture fits ───────────────────────────────────────────
const fold = (s: string) =>
  s.replace(/[أإآ]/g, "ا").replace(/ة/g, "ه").replace(/ى/g, "ي").toLowerCase();
const DEST: [RegExp, LucideIcon, string, string][] = [
  [/شرم|sharm/, Palmtree, "day_beach.jpg", "Sharm El Sheikh"],
  [/غردق|hurghada|الجونه|سهل حشيش|مكادي|سوما/, Sailboat, "hurghada.jpg", "Hurghada"],
  [/سخن|sokhna/, Waves, "day_beach.jpg", "Ain Sokhna"],
  [/مرسي علم|marsa alam/, Sun, "day_beach.jpg", "Marsa Alam"],
  [/مطروح|علمين|ساحل|matrouh|alamein|sahel/, Waves, "sahel.jpg", "North Coast"],
  [/دهب|طابا|نويبع|dahab|taba/, Mountain, "sinai.jpg", "Dahab & Taba"],
  [/قاهر|جيز|cairo|giza/, Landmark, "lobby.jpg", "Cairo"],
];
const destLook = (name: string) => DEST.find(([re]) => re.test(fold(name)));
const img = (f: string) => `${import.meta.env.BASE_URL}img/${f}`;

type Query = { d: string; h: string; in: string; out: string; r: number; g: number };
const readQuery = (p: URLSearchParams): Query => ({
  d: p.get("d") ?? "",
  h: p.get("h") ?? "",
  in: isIso(p.get("in") ?? "") ? p.get("in")! : "",
  out: isIso(p.get("out") ?? "") ? p.get("out")! : "",
  r: Math.max(1, Number(p.get("r")) || 1),
  g: Math.max(1, Number(p.get("g")) || 2),
});
const toSearch = (q: Query) => {
  const s = new URLSearchParams();
  if (q.d) s.set("d", q.d);
  if (q.h) s.set("h", q.h);
  if (q.in) s.set("in", q.in);
  if (q.out) s.set("out", q.out);
  if (q.r !== 1) s.set("r", String(q.r));
  if (q.g !== 2) s.set("g", String(q.g));
  const t = s.toString();
  return t ? `?${t}` : "";
};

export function App() {
  const { t } = useLang();
  const [path, params] = usePath();
  const [cat, setCat] = useState<SiteCatalog | null>(null);
  const [err, setErr] = useState(false);
  const [open, setOpen] = useState(false);
  const [booking, setBooking] = useState<BookingStart | null>(null);
  useEffect(() => {
    getCatalog().then(setCat, () => setErr(true));
  }, []);
  useEffect(() => setOpen(false), [path]);
  const q = readQuery(params);
  const today = cat?.today ?? todayCairo();
  const book = useCallback(
    (h: SiteHotel | null) =>
      setBooking({
        hotel: h,
        hotels: cat?.hotels ?? [],
        arrival: q.in,
        departure: q.out,
        rooms: q.r,
        adults: q.g,
      }),
    [cat, q.in, q.out, q.r, q.g],
  );

  let page: ReactNode;
  let m: RegExpMatchArray | null;
  if (err) page = <p className="ltc-empty">{t("error")}</p>;
  else if (!cat) page = <p className="ltc-empty">{t("loading")}</p>;
  else if (path === "/" || path === "/hotels") page = <Results cat={cat} q={q} onBook={book} />;
  else if (path === "/request") page = <Results cat={cat} q={q} onBook={book} openForm />;
  else if ((m = path.match(/^\/hotel\/([a-z0-9-]+)$/)))
    page = <HotelRoute slug={m[1]!} cat={cat} q={q} onBook={book} />;
  else page = <p className="ltc-empty">{t("notFound")}</p>;

  return (
    <div className="ltc-layout">
      <Sidebar path={path} cat={cat} open={open} onBook={() => book(null)} />
      <main className="ltc-main">
        {path.startsWith("/hotel/") ? null : <Hero cat={cat} q={q} onMenu={() => setOpen(true)} />}
        {path.startsWith("/hotel/") && <TopBar onMenu={() => setOpen(true)} />}
        {page}
      </main>
      {open && (
        <div style={{ position: "fixed", inset: 0, zIndex: 40 }} onClick={() => setOpen(false)} />
      )}
      {booking && cat && (
        <BookingDialog
          start={booking}
          today={today}
          whatsapp={cat.contact.whatsapp}
          phone={cat.contact.phone}
          onClose={() => setBooking(null)}
        />
      )}
    </div>
  );
}

function Sidebar({
  path,
  cat,
  open,
  onBook,
}: {
  path: string;
  cat: SiteCatalog | null;
  open: boolean;
  onBook: () => void;
}) {
  const { t } = useLang();
  const c = cat?.contact;
  return (
    <aside className={`ltc-side${open ? " open" : ""}`}>
      <div className="ltc-brand">
        <img
          src={COMPANY_LOGO || img("mark.png")}
          alt="Location Travel"
          className={COMPANY_LOGO ? "logo" : undefined}
          onError={(e) => {
            const el = e.currentTarget;
            if (!el.src.endsWith("mark.png")) {
              el.src = img("mark.png");
              el.className = "";
            }
          }}
        />
        <div>
          <b>Location</b>
          <span>Travel</span>
          <small>B2B Partner Portal</small>
        </div>
      </div>
      <nav className="ltc-nav">
        <Link to="/" className={path === "/" ? "on" : ""}>
          <Home size={20} /> {t("home")}
        </Link>
        <Link to="/hotels" className={path === "/hotels" || path.startsWith("/hotel/") ? "on" : ""}>
          <Building2 size={20} /> {t("rates")}
        </Link>
        <button type="button" onClick={onBook}>
          <CalendarPlus size={20} /> {t("newRequest")}
        </button>
      </nav>
      {cat && (
        <div className="ltc-help">
          <h4>
            <Headset size={18} /> {t("support")}
          </h4>
          {(["management", "financial"] as const).map((k) => {
            const list = (cat.people ?? []).filter((p) => p.kind === k);
            if (!list.length) return null;
            return (
              <div key={k} className="ltc-people">
                <small>{t(k)}</small>
                {list.map((p) => (
                  <a
                    key={p.name + p.phone}
                    href={`tel:${p.phone.replace(/\s/g, "")}`}
                    title={p.note || undefined}
                  >
                    <span>{p.name}</span>
                    <span className="num">{p.phone}</span>
                  </a>
                ))}
              </div>
            );
          })}
          {c?.email && (
            <a href={`mailto:${c.email}`}>
              <Mail size={18} /> <span className="num">{c.email}</span>
            </a>
          )}
        </div>
      )}
    </aside>
  );
}

function LangButton() {
  const { lang, setLang } = useLang();
  return (
    <button type="button" className="ltc-pill" onClick={() => setLang(lang === "ar" ? "en" : "ar")}>
      <Globe size={16} /> {lang === "ar" ? "English" : "العربية"}
    </button>
  );
}

function TopBar({ onMenu }: { onMenu: () => void }) {
  return (
    <div
      className="ltc-hero"
      style={{
        minHeight: 0,
        padding: "14px 28px",
        backgroundImage: `url(${img("day_beach.jpg")})`,
      }}
    >
      <div className="ltc-top">
        <button type="button" className="ltc-menu" aria-label="menu" onClick={onMenu}>
          <Menu size={20} />
        </button>
        <span className="ltc-hello">Location Travel — B2B</span>
        <LangButton />
      </div>
    </div>
  );
}

function Hero({ cat, q, onMenu }: { cat: SiteCatalog | null; q: Query; onMenu: () => void }) {
  const { t, lang } = useLang();
  const dests = useMemo(
    () => [...new Set((cat?.hotels ?? []).map((h) => h.destination).filter(Boolean))],
    [cat],
  );
  const active = q.d && dests.includes(q.d) ? q.d : "";
  const look = active ? destLook(active) : undefined;
  const firstHero = (cat?.hotels ?? []).find((h) => !active || h.destination === active)?.hero;
  const bg = firstHero ? photoUrl(firstHero) : img(look?.[2] ?? "day_beach.jpg");
  const [d, setD] = useState<Query>(q);
  useEffect(() => setD(q), [q.d, q.h, q.in, q.out, q.r, q.g]); // eslint-disable-line react-hooks/exhaustive-deps
  const hotels = (cat?.hotels ?? []).filter((h) => !d.d || h.destination === d.d);
  const go = (x: Query) => navigate("/hotels" + toSearch(x));
  const pickDest = (name: string) => go({ ...q, d: q.d === name ? "" : name, h: "" });

  return (
    <>
      <header className="ltc-hero" style={{ backgroundImage: `url(${bg})` }}>
        <div className="ltc-top">
          <button type="button" className="ltc-menu" aria-label="menu" onClick={onMenu}>
            <Menu size={20} />
          </button>
          <span className="ltc-hello">
            <User size={18} /> {t("welcome")}
          </span>
          <LangButton />
        </div>
        <h1>{t("heroTitle")}</h1>
        <p className="sub">{t("heroSub")}</p>
        {active && (
          <div className="ltc-place">
            <MapPin size={30} />
            <div>
              <b>{destName(active, lang)}</b>
              {lang === "ar" && (
                <span>{destName(active, "en") !== active ? destName(active, "en") : ""}</span>
              )}
            </div>
          </div>
        )}
        {dests.length > 0 && (
          <div className="ltc-dests" role="list">
            {dests.map((name) => {
              const Icon = destLook(name)?.[1] ?? Hotel;
              return (
                <button
                  key={name}
                  type="button"
                  role="listitem"
                  className={q.d === name ? "on" : ""}
                  onClick={() => pickDest(name)}
                >
                  <Icon size={26} /> {destName(name, lang)}
                </button>
              );
            })}
          </div>
        )}
      </header>
      <form
        className="ltc-search"
        onSubmit={(e) => {
          e.preventDefault();
          go(d);
        }}
      >
        <label className="ltc-field">
          <span className="lbl">
            <MapPin size={14} /> {t("destination")}
          </span>
          <select value={d.d} onChange={(e) => setD({ ...d, d: e.target.value, h: "" })}>
            <option value="">{t("allDest")}</option>
            {dests.map((x) => (
              <option key={x} value={x}>
                {destName(x, lang)}
              </option>
            ))}
          </select>
        </label>
        <label className="ltc-field">
          <span className="lbl">
            <Hotel size={14} /> {t("hotel")}
          </span>
          <select value={d.h} onChange={(e) => setD({ ...d, h: e.target.value })}>
            <option value="">{t("allHotels")}</option>
            {hotels.map((h) => (
              <option key={h.slug} value={h.slug}>
                {h.name}
              </option>
            ))}
          </select>
        </label>
        <label className="ltc-field">
          <span className="lbl">
            <CalendarDays size={14} /> {t("arrival")}
          </span>
          <input
            type="date"
            min={cat?.today}
            value={d.in}
            onChange={(e) =>
              setD({
                ...d,
                in: e.target.value,
                out:
                  d.out && d.out > e.target.value
                    ? d.out
                    : e.target.value
                      ? addDays(e.target.value, 4)
                      : "",
              })
            }
          />
        </label>
        <label className="ltc-field">
          <span className="lbl">
            <CalendarDays size={14} /> {t("departure")}
          </span>
          <input
            type="date"
            min={d.in || cat?.today}
            value={d.out}
            onChange={(e) => setD({ ...d, out: e.target.value })}
          />
        </label>
        <label className="ltc-field">
          <span className="lbl">
            <BedDouble size={14} /> {t("rooms")}
          </span>
          <input
            type="number"
            min={1}
            max={200}
            value={d.r}
            onChange={(e) => setD({ ...d, r: Math.max(1, Number(e.target.value) || 1) })}
          />
        </label>
        <label className="ltc-field">
          <span className="lbl">
            <User size={14} /> {t("guests")}
          </span>
          <input
            type="number"
            min={1}
            max={400}
            value={d.g}
            onChange={(e) => setD({ ...d, g: Math.max(1, Number(e.target.value) || 1) })}
          />
        </label>
        <button type="submit" className="ltc-btn primary">
          <Search size={18} /> {t("search")}
        </button>
      </form>
    </>
  );
}

type Sort = "pop" | "low" | "high" | "stars";
function Results({
  cat,
  q,
  onBook,
  openForm,
}: {
  cat: SiteCatalog;
  q: Query;
  onBook: (h: SiteHotel | null) => void;
  openForm?: boolean;
}) {
  const { t, lang } = useLang();
  const [sort, setSort] = useState<Sort>("pop");
  useEffect(() => {
    if (openForm) onBook(null);
  }, [openForm]); // eslint-disable-line react-hooks/exhaustive-deps
  const rows = cat.hotels
    .filter((h) => (!q.d || h.destination === q.d) && (!q.h || h.slug === q.h))
    .map((h) => ({
      h,
      shown: periodsForStay(h.periods, cat.today, q.in || undefined, q.out || undefined)[0],
    }));
  const priced = rows.filter((r) => r.shown);
  const hidden = rows.length - priced.length;
  const key = (r: (typeof priced)[number]) =>
    r.shown?.dbl ?? r.shown?.sgl ?? r.shown?.tpl ?? r.shown?.quad ?? 0;
  if (sort === "low") priced.sort((a, b) => key(a) - key(b));
  if (sort === "high") priced.sort((a, b) => key(b) - key(a));
  if (sort === "stars") priced.sort((a, b) => (b.h.stars ?? 0) - (a.h.stars ?? 0));
  const place = q.d ? destName(q.d, lang) : lang === "ar" ? "كل الوجهات" : "all destinations";

  return (
    <section className="ltc-body">
      <div className="ltc-bar">
        <h2>
          {t("found")} <span className="num">{priced.length}</span>{" "}
          {lang === "ar" ? `فنادق في ${place}` : `hotels in ${place}`}
        </h2>
        <div className="tools">
          <LayoutGrid size={18} color="#0d6d60" aria-hidden />
          <label>
            <span style={{ fontSize: 13, color: "#62777f", marginInlineEnd: 6 }}>{t("sort")}</span>
            <select value={sort} onChange={(e) => setSort(e.target.value as Sort)}>
              <option value="pop">{t("sortPop")}</option>
              <option value="low">{t("sortLow")}</option>
              <option value="high">{t("sortHigh")}</option>
              <option value="stars">{t("sortStars")}</option>
            </select>
          </label>
        </div>
      </div>
      {hidden > 0 && (q.in || q.h || q.d) && (
        <p className="ltc-note">
          {hidden} {t("hidden")}
        </p>
      )}
      {!cat.hotels.length && <p className="ltc-empty">{t("noHotels")}</p>}
      {cat.hotels.length > 0 && !priced.length && <p className="ltc-empty">{t("noRates")}</p>}
      {priced.map(({ h, shown }) => (
        <HotelCard
          key={h.slug}
          h={h}
          shown={shown}
          picture={photoUrl(h.card)}
          actions={
            <>
              <button type="button" className="ltc-btn primary sm" onClick={() => onBook(h)}>
                <CalendarPlus size={16} /> {t("book")}
              </button>
              <Link to={`/hotel/${h.slug}${toSearch(q)}`} className="ltc-btn ghost sm">
                {t("details")}
              </Link>
            </>
          }
        />
      ))}
    </section>
  );
}

function HotelRoute({
  slug,
  cat,
  q,
  onBook,
}: {
  slug: string;
  cat: SiteCatalog;
  q: Query;
  onBook: (h: SiteHotel) => void;
}) {
  const { t, lang } = useLang();
  const [h, setH] = useState<SiteHotel | null | undefined>(undefined);
  useEffect(() => {
    setH(undefined);
    getHotel(slug).then(setH, () => setH(null));
  }, [slug]);
  useEffect(() => {
    if (h) document.title = `${h.name} — Location Travel B2B`;
  }, [h]);
  return (
    <section className="ltc-body">
      <Link to={"/hotels" + toSearch(q)} className="ltc-back">
        {lang === "ar" ? "→" : "←"} {t("back")}
      </Link>
      {h === undefined && <p className="ltc-empty">{t("loading")}</p>}
      {h === null && <p className="ltc-empty">{t("notFound")}</p>}
      {h && (
        <HotelPage
          h={h}
          today={cat.today}
          photo={photoUrl}
          arrival={q.in || undefined}
          departure={q.out || undefined}
          onBook={() => onBook(h)}
        />
      )}
    </section>
  );
}
