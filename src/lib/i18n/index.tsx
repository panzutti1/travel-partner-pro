// Interface language (Arabic / English). Arabic is the source text everywhere; English comes from the EN
// dictionary keyed by the Arabic string (`t`) or from an inline pair (`tr(ar, en)`). Switching the language
// flips <html lang/dir> and re-mounts the page so every label re-renders.
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { EN } from "./en";

export type Lang = "ar" | "en";
const KEY = "vx.lang";

let current: Lang = "ar";
/** Language for plain helpers (formatters) outside React. */
export const getLang = (): Lang => current;

function readStored(): Lang {
  try {
    return localStorage.getItem(KEY) === "en" ? "en" : "ar";
  } catch {
    return "ar";
  }
}

type Ctx = {
  lang: Lang;
  dir: "rtl" | "ltr";
  setLang: (l: Lang) => void;
  /** translate an Arabic UI string through the dictionary */
  t: (ar: string) => string;
  /** inline pair */
  tr: (ar: string, en: string) => string;
  /** Intl locale for numbers and dates */
  locale: string;
};

const translate = (lang: Lang) => (ar: string) => (lang === "en" ? (EN[ar] ?? ar) : ar);
const I18nCtx = createContext<Ctx>({
  lang: "ar",
  dir: "rtl",
  setLang: () => undefined,
  t: (s) => s,
  tr: (ar) => ar,
  locale: "ar-EG",
});

export function I18nProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>("ar");
  // read after mount: the server always renders Arabic
  useEffect(() => {
    const stored = readStored();
    if (stored !== "ar") setLangState(stored);
  }, []);
  useEffect(() => {
    current = lang;
    const el = document.documentElement;
    el.lang = lang;
    el.dir = lang === "ar" ? "rtl" : "ltr";
  }, [lang]);
  const setLang = useCallback((l: Lang) => {
    current = l;
    try {
      localStorage.setItem(KEY, l);
    } catch {
      /* private mode: keep it for this visit only */
    }
    setLangState(l);
  }, []);
  const value = useMemo<Ctx>(
    () => ({
      lang,
      dir: lang === "ar" ? "rtl" : "ltr",
      setLang,
      t: translate(lang),
      tr: (ar, en) => (lang === "en" ? en : ar),
      locale: lang === "ar" ? "ar-EG" : "en-GB",
    }),
    [lang, setLang],
  );
  current = lang;
  return (
    <I18nCtx.Provider value={value}>
      <div key={lang} className="contents">
        {children}
      </div>
    </I18nCtx.Provider>
  );
}

export const useI18n = () => useContext(I18nCtx);

/** «ع | EN» switch */
export function LangSwitch({ className }: { className?: string }) {
  const { lang, setLang } = useI18n();
  return (
    <div
      role="group"
      aria-label={lang === "ar" ? "لغة الواجهة" : "Interface language"}
      className={
        "inline-flex items-center rounded-full border bg-card p-0.5 text-xs font-semibold shadow-sm " +
        (className ?? "")
      }
    >
      {(
        [
          ["ar", "ع"],
          ["en", "EN"],
        ] as const
      ).map(([l, label]) => (
        <button
          key={l}
          type="button"
          lang={l}
          aria-pressed={lang === l}
          onClick={() => setLang(l)}
          className={
            "min-w-9 rounded-full px-2.5 py-1.5 transition-colors " +
            (lang === l
              ? "bg-primary-solid text-primary-foreground"
              : "text-muted-foreground hover:text-foreground")
          }
        >
          {label}
        </button>
      ))}
    </div>
  );
}
