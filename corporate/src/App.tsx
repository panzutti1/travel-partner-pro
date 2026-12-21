// The corporate site: sidebar + destination hero + search + hotel results (home), hotel details (/hotel/<slug>).
// Paths live under the build base (/corporate/ by default).
import { useEffect, useMemo, useState, type ReactNode } from "react";
import {
  Building2,
  ChevronDown,
  FileDown,
  Globe,
  Headset,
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
  livePeriods,
  type SiteCatalog,
  type SiteHotel,
} from "../../src/features/corporate/model";
import { COMPANY_LOGO, getCatalog, getHotel, photoUrl } from "./api";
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

type Query = { d: string; h: string };
const readQuery = (p: URLSearchParams): Query => ({
  d: p.get("d") ?? "",
  h: p.get("h") ?? "",
});
const toSearch = (q: Query) => {
  const s = new URLSearchParams();
  if (q.d) s.set("d", q.d);
  if (q.h) s.set("h", q.h);
  const t = s.toString();
  return t ? `?${t}` : "";
};

export function App() {
  const { t } = useLang();
  const [path, params] = usePath();
  const [cat, setCat] = useState<SiteCatalog | null>(null);
  const [err, setErr] = useState(false);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    getCatalog().then(setCat, () => setErr(true));
  }, []);
  useEffect(() => setOpen(false), [path]);
  const q = readQuery(params);
  let page: ReactNode;
  let m: RegExpMatchArray | null;
  if (err) page = <p className="ltc-empty">{t("error")}</p>;
  else if (!cat) page = <p className="ltc-empty">{t("loading")}</p>;
  else if (path === "/" || path === "/hotels" || path === "/request")
    page = <Results cat={cat} q={q} />;
  else if ((m = path.match(/^\/hotel\/([a-z0-9-]+)$/)))
    page = <HotelRoute slug={m[1]!} cat={cat} q={q} />;
  else page = <p className="ltc-empty">{t("notFound")}</p>;

  return (
    <div className="ltc-layout">
      <Sidebar path={path} cat={cat} open={open} />
      <main className="ltc-main">
        {path.startsWith("/hotel/") ? null : <Hero cat={cat} q={q} onMenu={() => setOpen(true)} />}
        {path.startsWith("/hotel/") && <TopBar onMenu={() => setOpen(true)} />}
        {page}
      </main>
      {open && (
        <div style={{ position: "fixed", inset: 0, zIndex: 40 }} onClick={() => setOpen(false)} />
      )}
    </div>
  );
}

function Sidebar({
  path,
  cat,
  open,
}: {
  path: string;
  cat: SiteCatalog | null;
  open: boolean;
}) {
  const { t } = useLang();
  const c = cat?.contact;
  const reservations = (cat?.people ?? []).filter((p) => p.kind === "reservation");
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
        <Link to="/hotels" className={path === "/" || path === "/hotels" || path.startsWith("/hotel/") ? "on" : ""}>
          <Building2 size={18} aria-hidden /> {t("rates")}
        </Link>
      </nav>
      {cat && (
        <div className="ltc-side-contacts">
          {reservations.length > 0 && (
            <details className="ltc-help" open>
              <summary>
                <Headset size={16} aria-hidden /> Reservation Team
                <ChevronDown size={15} className="ltc-contact-chevron" aria-hidden />
              </summary>
              <div className="ltc-people">
                {reservations.map((p) => (
                  <a key={p.name + p.phone} href={`tel:${p.phone.replace(/[^+\d]/g, "")}`}>
                    <span dir="auto">{p.name}</span>
                    <span className="num" dir="ltr">{p.phone}</span>
                    {p.note && <span className="ltc-specialty" dir="auto">{p.note}</span>}
                  </a>
                ))}
              </div>
            </details>
          )}
          {((cat.people ?? []).some((p) => p.kind !== "reservation") || c?.email) && (
            <details className="ltc-help" open>
              <summary>
                <Headset size={16} aria-hidden /> {t("support")}
                <ChevronDown size={15} className="ltc-contact-chevron" aria-hidden />
              </summary>
              {(["management", "financial"] as const).map((k) => {
                const list = (cat.people ?? []).filter((p) => p.kind === k);
                if (!list.length) return null;
                return (
                  <div key={k} className="ltc-people">
                    <small>{t(k)}</small>
                    {list.map((p) => (
                      <a key={p.name + p.phone} href={`tel:${p.phone.replace(/[^+\d]/g, "")}`} title={p.note || undefined}>
                        <span dir="auto">{p.name}</span>
                        <span className="num" dir="ltr">{p.phone}</span>
                      </a>
                    ))}
                  </div>
                );
              })}
              {c?.email && (
                <a className="ltc-support-email" href={`mailto:${c.email}`}>
                  <Mail size={14} aria-hidden /> <span dir="ltr">{c.email}</span>
                </a>
              )}
            </details>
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
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState(false);
  const exportRows = cat ? filteredRates(cat, q).filter((row) => row.periods.length > 0) : [];
  const exportPdf = async () => {
    if (!cat) return;
    setExporting(true);
    setExportError(false);
    try {
      const { downloadRatesPdf } = await import("./rates-pdf");
      await downloadRatesPdf(
        exportRows, lang, q.d || t("allDest"), img("rates-cover.jpg"), img("mark.png"),
        cat.people ?? [],
      );
    } catch {
      setExportError(true);
    } finally {
      setExporting(false);
    }
  };
  const dests = useMemo(
    () => [...new Set((cat?.hotels ?? []).map((h) => h.destination).filter(Boolean))],
    [cat],
  );
  const active = q.d && dests.includes(q.d) ? q.d : "";
  const look = active ? destLook(active) : undefined;
  const firstHero = (cat?.hotels ?? []).find((h) => !active || h.destination === active)?.hero;
  const bg = firstHero ? photoUrl(firstHero) : img(look?.[2] ?? "day_beach.jpg");
  const [d, setD] = useState<Query>(q);
  useEffect(() => setD({ d: q.d, h: q.h }), [q.d, q.h]);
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
        <div className="ltc-search-actions">
          <button type="submit" className="ltc-btn primary">
            <Search size={18} /> {t("search")}
          </button>
          <button
            type="button"
            className="ltc-btn ghost"
            disabled={exporting || exportRows.length === 0}
            aria-busy={exporting}
            onClick={() => void exportPdf()}
          >
            <FileDown size={18} aria-hidden /> {exporting ? t("exportingPdf") : "Export PDF"}
          </button>
        </div>
        {exportError && <p className="ltc-export-error" role="alert">{t("exportPdfError")}</p>}
      </form>
    </>
  );
}

type Sort = "pop" | "low" | "high" | "stars";
function filteredRates(cat: SiteCatalog, q: Query) {
  return cat.hotels
    .filter((h) => (!q.d || h.destination === q.d) && (!q.h || h.slug === q.h))
    .map((h) => ({ h, periods: livePeriods(h.periods, cat.today) }));
}

function Results({ cat, q }: { cat: SiteCatalog; q: Query }) {
  const { t, lang } = useLang();
  const [sort, setSort] = useState<Sort>("pop");
  const rows = filteredRates(cat, q);
  const priced = rows.filter((r) => r.periods.length > 0);
  const hidden = rows.length - priced.length;
  const key = (r: (typeof priced)[number]) => {
    const p = r.periods[0];
    return p?.dbl ?? p?.sgl ?? p?.tpl ?? p?.quad ?? 0;
  };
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
      {hidden > 0 && (q.h || q.d) && (
        <p className="ltc-note">
          {hidden} {t("hidden")}
        </p>
      )}
      {!cat.hotels.length && <p className="ltc-empty">{t("noHotels")}</p>}
      {cat.hotels.length > 0 && !priced.length && <p className="ltc-empty">{t("noRates")}</p>}
      {priced.map(({ h, periods }) => (
        <HotelCard
          key={h.slug}
          h={h}
          periods={periods}
          picture={photoUrl(h.card)}
          actions={
            <Link to={`/hotel/${h.slug}${toSearch(q)}`} className="ltc-btn ghost sm">
              {t("details")}
            </Link>
          }
        />
      ))}
    </section>
  );
}

function HotelRoute({ slug, cat, q }: { slug: string; cat: SiteCatalog; q: Query }) {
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
      {h && <HotelPage h={h} today={cat.today} photo={photoUrl} />}
    </section>
  );
}
