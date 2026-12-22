// Pieces shared by the site pages and the system's preview: prices grid, amenities, hotel card, rates table.
import { CalendarDays, Check, ChevronLeft, ChevronRight, MapPin } from "lucide-react";
import { Fragment, useEffect, useRef, useState, type ReactNode } from "react";
import { AMENITY_ICON } from "../../src/features/hotels/amenity-icons";
import { AMENITY_LABEL } from "../../src/features/hotels/profile";
import {
  dayLabel,
  dmy,
  money,
  periodState,
  type Occ,
  type SiteHotel,
  type SitePeriod,
} from "../../src/features/corporate/model";
import { getHotel, photoUrl } from "./api";
import { useLang, type Lang } from "./i18n";

const foldAr = (s: string) =>
  s.replace(/[أإآ]/g, "ا").replace(/ة/g, "ه").replace(/ى/g, "ي").toLowerCase();
const DEST_EN: [RegExp, string][] = [
  [/شرم/, "Sharm El Sheikh"],
  [/غردق/, "Hurghada"],
  [/سخن/, "Ain Sokhna"],
  [/مرسي علم/, "Marsa Alam"],
  [/مطروح/, "Marsa Matrouh"],
  [/علمين/, "El Alamein"],
  [/ساحل/, "North Coast"],
  [/دهب/, "Dahab"],
  [/طابا/, "Taba"],
  [/نويبع/, "Nuweiba"],
  [/القاهر/, "Cairo"],
  [/الجيز/, "Giza"],
  [/اسكندري/, "Alexandria"],
  [/الاقصر/, "Luxor"],
  [/اسوان/, "Aswan"],
  [/الجونه/, "El Gouna"],
  [/مكادي/, "Makadi Bay"],
  [/سهل حشيش/, "Sahl Hasheesh"],
  [/القصير/, "El Quseir"],
];
/** the destination in English when the visitor reads English (names in the system are Arabic) */
export const destName = (name: string, lang: Lang) =>
  lang === "en" ? (DEST_EN.find(([re]) => re.test(foldAr(name)))?.[1] ?? name) : name;

export const cur = (c: string, lang: Lang) => (c === "EGP" ? (lang === "ar" ? "ج.م" : "EGP") : c);
/** the reference's order on cards: SGL · TPL · DBL (then QUAD) */
export const CARD_OCC: Occ[] = ["sgl", "tpl", "dbl", "quad"];
/** and in the hotel's rates table: DBL · TPL · SGL (then QUAD) */
export const TABLE_OCC: Occ[] = ["dbl", "tpl", "sgl", "quad"];

export function Stars({ n }: { n: number | null | undefined }) {
  if (!n) return null;
  return (
    <span className="ltc-stars" aria-label={`${n} stars`}>
      {"★".repeat(Math.min(7, n))}
    </span>
  );
}

export function MealChip({ meal }: { meal: string }) {
  if (!meal) return null;
  return <span className={/half|hb|نصف/i.test(meal) ? "ltc-meal hb" : "ltc-meal"}>{meal}</span>;
}

const humanize = (k: string) => k.replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase());
export function Amenity({ k }: { k: string }) {
  const { lang } = useLang();
  const Icon = AMENITY_ICON[k] ?? Check;
  return (
    <span>
      <Icon size={15} aria-hidden />{" "}
      {lang === "ar" ? (AMENITY_LABEL[k] ?? humanize(k)) : humanize(k)}
    </span>
  );
}

export function PriceGrid({ p, order = CARD_OCC }: { p: SitePeriod; order?: Occ[] }) {
  const { lang } = useLang();
  const cols = order.filter((k) => p[k] != null);
  return (
    <div className="ltc-grid">
      {cols.map((k) => (
        <div key={k}>
          <small>{k.toUpperCase()}</small>
          <b className="num">{money(p[k])}</b>
          <em>{cur(p.currency, lang)}</em>
        </div>
      ))}
    </div>
  );
}

export function Span({ p }: { p: Pick<SitePeriod, "from" | "to"> }) {
  return (
    <span className="ltc-span">
      <CalendarDays size={14} aria-hidden />
      <span className="num">
        {dayLabel(p.from)} – {dayLabel(p.to)}
      </span>
    </span>
  );
}

function CardGallery({ h, picture }: { h: SiteHotel; picture: string }) {
  const { t, lang } = useLang();
  const node = useRef<HTMLDivElement>(null);
  const [details, setDetails] = useState<SiteHotel | null>(null);
  const [index, setIndex] = useState(0);
  const thumbs = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const strip = thumbs.current;
    const active = strip?.querySelector('[aria-pressed="true"]');
    if (!strip || !active || strip.scrollWidth <= strip.clientWidth) return;
    const bounds = strip.getBoundingClientRect();
    const photo = active.getBoundingClientRect();
    if (photo.left < bounds.left) strip.scrollBy({ left: photo.left - bounds.left });
    if (photo.right > bounds.right) strip.scrollBy({ left: photo.right - bounds.right });
  }, [index]);
  const slug = h.slug;

  useEffect(() => {
    let cancelled = false;
    const load = () => {
      void getHotel(slug).then(
        (data) => { if (!cancelled) setDetails(data); },
        () => {},
      );
    };
    const element = node.current;
    if (!element || typeof IntersectionObserver === "undefined") {
      load();
      return () => { cancelled = true; };
    }
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry?.isIntersecting) return;
      observer.disconnect();
      load();
    }, { rootMargin: "120px" });
    observer.observe(element);
    return () => {
      cancelled = true;
      observer.disconnect();
    };
  }, [slug]);

  const gallery = details?.slug === slug ? details : h;
  const pics = [...new Set([
    picture,
    ...[gallery.hero, ...(gallery.gallery ?? []), gallery.beach].map(photoUrl),
  ].filter(Boolean))];
  const current = Math.min(index, pics.length - 1);
  const move = (distance: number) => setIndex((current + distance + pics.length) % pics.length);
  const start = Math.min(Math.max(0, index - 1), Math.max(0, pics.length - 3));
  const rtl = lang === "ar";
  const previous = rtl ? <ChevronRight size={16} aria-hidden /> : <ChevronLeft size={16} aria-hidden />;
  const next = rtl ? <ChevronLeft size={16} aria-hidden /> : <ChevronRight size={16} aria-hidden />;

  return (
    <div ref={node} className="pic ltc-card-gallery" role="group" aria-label={`${t("gallery")} · ${h.name}`}>
      {pics[current] && <img src={pics[current]} alt={h.name} loading="lazy" />}
      {pics.length > 1 && (
        <>
          <button type="button" className="ltc-pic-arrow prev" aria-label={t("previousPhoto")} onClick={() => move(-1)}>
            {previous}
          </button>
          <button type="button" className="ltc-pic-arrow next" aria-label={t("nextPhoto")} onClick={() => move(1)}>
            {next}
          </button>
          <div ref={thumbs} className="ltc-pic-thumbs">
            {pics.map((src, i) => {
              return (
                <button type="button" key={src} className={i >= start && i < start + 3 ? undefined : "ltc-thumb-extra"} aria-label={`${t("photoNumber")} ${i + 1} / ${pics.length}`}
                  aria-pressed={i === current} onClick={() => setIndex(i)}>
                  <img src={src} alt="" loading="lazy" />
                </button>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}

export function HotelCard({
  h,
  periods,
  picture,
  actions,
}: {
  h: SiteHotel;
  periods: SitePeriod[];
  picture: string;
  actions: ReactNode;
}) {
  const { lang, t } = useLang();
  const cols = (["sgl", "dbl", "tpl", "quad"] as const).filter((k) =>
    periods.some((p) => p[k] != null),
  );
  const currencies = [...new Set(periods.map((p) => p.currency))];
  const currency = currencies.length === 1 ? cur(currencies[0]!, lang) : "";
  const scrollable = periods.length > 4;
  const label = `${t("perNight")} · ${h.name}`;

  return (
    <article className="ltc-card">
      <CardGallery key={h.slug} h={h} picture={picture} />
      <div className="ltc-card-info">
        <div className="ltc-card-identity">
          <h3>
            {h.name} <Stars n={h.stars} />
          </h3>
          <div className="ltc-card-location">
            <MapPin size={15} aria-hidden /> {destName(h.destination, lang)}
          </div>
          <MealChip meal={h.meal_plan || periods[0]?.meal || ""} />
        </div>
        <div className="ltc-actions">{actions}</div>
      </div>
      <div className="ltc-card-rates">
        <div
          className={scrollable ? "ltc-periods ltc-periods-scroll" : "ltc-periods"}
          tabIndex={scrollable ? 0 : undefined}
          role={scrollable ? "region" : undefined}
          aria-label={scrollable ? label : undefined}
        >
          <table aria-label={label}>
            <thead>
              <tr>
                <th scope="col">
                  {t("period")} {currency && <small>({currency})</small>}
                </th>
                {cols.map((k) => (
                  <th key={k} scope="col">
                    <abbr title={t(k)}>{k.toUpperCase()}</abbr>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {periods.map((p, i) => {
                const rateInfo = [
                  p.room,
                  p.meal !== h.meal_plan ? p.meal : "",
                  !currency ? cur(p.currency, lang) : "",
                ].filter(Boolean);
                return (
                  <Fragment key={i}>
                    <tr>
                      <th scope="row">
                        <span className="ltc-period-date num" dir="ltr">
                          <time dateTime={p.from}>{dayLabel(p.from)}</time>
                          {" – "}
                          <time dateTime={p.to}>{dayLabel(p.to)}</time>
                        </span>
                        {rateInfo.length > 0 && <small>{rateInfo.join(" · ")}</small>}
                      </th>
                      {cols.map((k) => (
                        <td key={k} className="num">{money(p[k])}</td>
                      ))}
                    </tr>
                    {p.notes?.trim() && (
                      <tr className="ltc-period-note">
                        <td colSpan={cols.length + 1}>
                          <strong>{t("notes")} </strong><span dir="auto">{p.notes}</span>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
        {scrollable && (
          <p className="ltc-period-hint">
            {periods.length} {t("periodCount")} · {t("scrollPeriods")}
          </p>
        )}
      </div>
    </article>
  );
}

export function RatesTable({
  periods,
  today,
  onPick,
}: {
  periods: SitePeriod[];
  today: string;
  onPick?: (p: SitePeriod) => void;
}) {
  const { t, lang } = useLang();
  const cols = TABLE_OCC.filter((k) => periods.some((p) => p[k] != null));
  const currencies = [...new Set(periods.map((p) => p.currency))];
  return (
    <div style={{ overflowX: "auto" }}>
      <table className="ltc-table">
        <thead>
          <tr>
            <th>{t("period")}</th>
            {cols.map((k) => (
              <th key={k}>
                {k.toUpperCase()}
                <small>{t(k)}</small>
              </th>
            ))}
            <th className="ltc-desktop-notes">{t("notes")}</th>
          </tr>
        </thead>
        <tbody>
          {periods.map((p, i) => {
            const st = periodState(p, today);
            const note = [p.notes, p.child_policy, p.extra_charges].filter(Boolean);
            const hasNotes = note.length > 0 || p.weekend != null || p.holiday != null;
            const notes = hasNotes ? (
              <>
                {note.map((n, j) => <div key={j}>• {n}</div>)}
                <div className="room">
                  {p.weekend != null && `${t("weekend")}: ${money(p.weekend)} `}
                  {p.holiday != null && `${t("holiday")}: ${money(p.holiday)}`}
                </div>
              </>
            ) : "—";
            return (
              <tr
                key={i}
                className={note.length ? "alt" : st === "current" ? "cur" : ""}
                onClick={onPick ? () => onPick(p) : undefined}
              >
                <td>
                  <span className="num">
                    {dmy(p.from)} → {dmy(p.to)}
                  </span>
                  {(p.room || p.meal) && (
                    <span className="room">{[p.room, p.meal].filter(Boolean).join(" · ")}</span>
                  )}
                  {st === "upcoming" && (
                    <span className="room">
                      {t("upcoming")} <span className="num">{dayLabel(p.from)}</span>
                    </span>
                  )}
                  {hasNotes && (
                    <details className="ltc-mobile-notes">
                      <summary>{t("notes")}</summary>
                      {notes}
                    </details>
                  )}
                </td>
                {cols.map((k) => (
                  <td key={k} className="p">
                    <span className="num">{money(p[k])}</span>
                    {currencies.length > 1 || p[k] != null ? (
                      <span className="room">{cur(p.currency, lang)}</span>
                    ) : null}
                  </td>
                ))}
                <td className="ltc-desktop-notes">{notes}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
