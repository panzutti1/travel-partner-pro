// Shell of the B2B site: a tiny path router (the host sends every path to index.html), the
// Arabic / English switch, the header and the footer. Look follows the approved design
// (cream ground, ink, sun-orange, Alexandria + IBM Plex Sans Arabic, arch pictures).
import {
  createContext,
  useContext,
  useEffect,
  useState,
  type MouseEvent,
  type ReactNode,
} from "react";
import { img, type Lang } from "./lib";

/** Preview build: runs on captured data with an in-memory router (no address-bar paths). */
export const MOCK = import.meta.env["VITE_MOCK"] === "1";
let memPath = "/";

// ---------------------------------------------------------------- language
type LangCtx = { lang: Lang; setLang: (l: Lang) => void; t: (ar: string, en: string) => string };
const LangContext = createContext<LangCtx>({ lang: "ar", setLang: () => {}, t: (ar) => ar });
export const useLang = () => useContext(LangContext);

function readLang(): Lang {
  try {
    return localStorage.getItem("lt.lang") === "en" ? "en" : "ar";
  } catch {
    return "ar";
  }
}

export function LangProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>(readLang);
  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === "ar" ? "rtl" : "ltr";
  }, [lang]);
  const setLang = (l: Lang) => {
    setLangState(l);
    try {
      localStorage.setItem("lt.lang", l);
    } catch {
      /* private mode */
    }
  };
  return (
    <LangContext.Provider value={{ lang, setLang, t: (ar, en) => (lang === "ar" ? ar : en) }}>
      {children}
    </LangContext.Provider>
  );
}

// ---------------------------------------------------------------- router
export function usePath(): [string, URLSearchParams] {
  const here = () => (MOCK ? memPath : window.location.pathname + window.location.search);
  const [loc, setLoc] = useState(here);
  useEffect(() => {
    const on = () => setLoc(here());
    window.addEventListener("popstate", on);
    window.addEventListener("lt:navigate", on);
    return () => {
      window.removeEventListener("popstate", on);
      window.removeEventListener("lt:navigate", on);
    };
  }, []);
  const u = new URL(loc, window.location.origin);
  return [u.pathname.replace(/\/+$/, "") || "/", u.searchParams];
}

export function navigate(to: string, replace = false) {
  if (MOCK) memPath = to;
  else if (replace) history.replaceState(null, "", to);
  else history.pushState(null, "", to);
  window.dispatchEvent(new Event("lt:navigate"));
  if (!replace) window.scrollTo({ top: 0 });
}

export function Link({
  to,
  className,
  children,
  ...rest
}: {
  to: string;
  className?: string;
  children: ReactNode;
  "aria-current"?: "page";
}) {
  const go = (e: MouseEvent<HTMLAnchorElement>) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
    e.preventDefault();
    navigate(to);
  };
  return (
    <a href={MOCK ? "#" : to} className={className} onClick={go} {...rest}>
      {children}
    </a>
  );
}

// ---------------------------------------------------------------- layout
export const PHONE = "01157876555";
export const EMAIL = "reservation@alocation.com.eg";

export function Layout({ children, path }: { children: ReactNode; path: string }) {
  const { lang, setLang, t } = useLang();
  const home = path === "/";
  const [solid, setSolid] = useState(!home);
  const [open, setOpen] = useState(false);
  useEffect(() => setOpen(false), [path]);
  useEffect(() => {
    if (!home) {
      setSolid(true);
      return;
    }
    const on = () => setSolid(window.scrollY > 40);
    on();
    window.addEventListener("scroll", on, { passive: true });
    return () => window.removeEventListener("scroll", on);
  }, [home]);
  const nav: [string, string, string][] = [
    ["/", "الرئيسية", "Home"],
    ["/hotels", "الفنادق", "Hotels"],
    ["/offers/trips", "رحلات اليوم", "Day trips"],
    ["/offers/pilgrimage", "حج وعمرة", "Hajj & Umrah"],
    ["/offers/transport", "نقل وخدمات", "Transport & more"],
  ];
  const on = (to: string) =>
    to === "/"
      ? path === "/"
      : path.startsWith(to) || (to === "/hotels" && path.startsWith("/hotel"));
  return (
    <div className={`lt-page ${home ? "lx-home" : "lx-inner"}`}>
      <a className="lt-skip" href="#main">
        {t("انتقل للمحتوى", "Skip to content")}
      </a>
      <header className={`lx-head ${solid ? "is-solid" : ""} ${open ? "is-open" : ""}`}>
        <div className="lt-wrap lx-head-in">
          <Link to="/" className="lx-brand">
            <img src={img("logo.png")} alt="" width={46} height={46} />
            <span className="lx-brand-t">
              <span className="lt-h lx-brand-name">{t("لوكيشن ترافيل", "Location Travel")}</span>
              <span className="lx-brand-sub">{t("بوابة الشركات · B2B", "Corporate portal · B2B")}</span>
            </span>
          </Link>
          <nav className="lx-nav" aria-label={t("أقسام الموقع", "Site sections")}>
            {nav.map(([to, ar, en]) => (
              <Link
                key={to}
                to={to}
                className={on(to) ? "on" : ""}
                {...(on(to) ? { "aria-current": "page" as const } : {})}
              >
                {t(ar, en)}
              </Link>
            ))}
          </nav>
          <div className="lx-head-end">
            <button
              type="button"
              className="lx-lang"
              onClick={() => setLang(lang === "ar" ? "en" : "ar")}
            >
              {lang === "ar" ? "EN" : "ع"}
            </button>
            <a
              className="lt-btn lx-btn-sun lx-hide-sm"
              href={`https://wa.me/2${PHONE}`}
              target="_blank"
              rel="noreferrer"
            >
              {t("كلّم فريق الشركات", "Talk to our B2B team")}
            </a>
            <button
              type="button"
              className="lx-burger"
              aria-expanded={open}
              aria-label={t("القايمة", "Menu")}
              onClick={() => setOpen(!open)}
            >
              <span />
              <span />
            </button>
          </div>
        </div>
      </header>
      <main id="main">{children}</main>
      <footer className="lx-foot">
        <div className="lt-wrap">
          <div className="lx-foot-top">
            <p className="lt-h lx-foot-big">
              {t("سفر شركتك", "Your company's travel,")}
              <br />
              <em>{t("علينا.", "handled.")}</em>
            </p>
            <a className="lt-btn lx-btn-sun" href={`https://wa.me/2${PHONE}`} target="_blank" rel="noreferrer">
              {t("ابدأ على واتساب", "Start on WhatsApp")}
            </a>
          </div>
          <div className="lx-foot-grid">
            <div className="lx-foot-brand">
              <img src={img("logo.png")} alt="" width={56} height={56} />
              <p className="lt-h">{t("لوكيشن ترافيل", "Location Travel")}</p>
              <p className="lx-dim">corporate.alocation.com.eg</p>
            </div>
            <div>
              <p className="lx-foot-h">{t("الخدمات", "Services")}</p>
              {nav.slice(1).map(([to, ar, en]) => (
                <Link key={to} to={to}>
                  {t(ar, en)}
                </Link>
              ))}
            </div>
            <div>
              <p className="lx-foot-h">{t("فريق الحجوزات", "Reservations team")}</p>
              <a href={`tel:${PHONE}`} dir="ltr">
                {PHONE}
              </a>
              <a href={`mailto:${EMAIL}`} dir="ltr">
                {EMAIL}
              </a>
              <a href={`https://wa.me/2${PHONE}`} target="_blank" rel="noreferrer">
                WhatsApp
              </a>
            </div>
          </div>
          <div className="lx-foot-note">
            © {new Date().getFullYear()}{" "}
            {t(
              "لوكيشن ترافيل. الطلب مش تأكيد حجز — التأكيد بيوصلك من فريق الحجوزات.",
              "Location Travel. A request is not a confirmed booking — our reservations team confirms it.",
            )}
          </div>
        </div>
      </footer>
    </div>
  );
}

export function Crumbs({ items }: { items: [string, string | null][] }) {
  const { t } = useLang();
  return (
    <nav className="lt-crumbs" aria-label={t("أنت فين", "Breadcrumb")}>
      {items.map(([label, to], i) => (
        <span key={i}>
          {i > 0 && <span aria-hidden="true"> / </span>}
          {to ? <Link to={to}>{label}</Link> : <span aria-current="page">{label}</span>}
        </span>
      ))}
    </nav>
  );
}

export function Stars({ n }: { n: number | null | undefined }) {
  if (!n) return null;
  return (
    <span className="lt-stars" aria-label={`${n} ★`}>
      {"★".repeat(n)}
    </span>
  );
}

export function Loading() {
  const { t } = useLang();
  return <p className="lt-wrap lt-loading">{t("جارٍ التحميل…", "Loading…")}</p>;
}

export function NotFound() {
  const { t } = useLang();
  return (
    <div className="lt-wrap lt-empty">
      <h1 className="lt-h">{t("الصفحة دي مش موجودة", "Page not found")}</h1>
      <p>
        {t(
          "ممكن تكون اتشالت من الموقع أو اللينك غلط.",
          "It may have been removed or the link is wrong.",
        )}
      </p>
      <Link to="/" className="lt-btn lt-sun">
        {t("ارجع للرئيسية", "Back to home")}
      </Link>
    </div>
  );
}
