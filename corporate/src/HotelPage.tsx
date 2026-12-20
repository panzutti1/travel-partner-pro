// Hotel details: gallery, facts, amenities, and tabs — contract rates (live periods only), hotel info, child policy,
// gallery. With travel dates, the periods that cover the stay are marked and listed first.
import { useMemo, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Clock,
  MapPin,
  MessageCircle,
  Printer,
  UtensilsCrossed,
} from "lucide-react";
import {
  dayLabel,
  livePeriods,
  nightsBetween,
  periodsForStay,
  uncoveredNights,
  type SiteHotel,
} from "../../src/features/corporate/model";
import { useLang } from "./i18n";
import { Amenity, MealChip, RatesTable, Stars, destName } from "./parts";

type Tab = "rates" | "info" | "kids" | "photos";

export function HotelPage({
  h,
  today,
  photo,
  arrival,
  departure,
  onBook,
}: {
  h: SiteHotel;
  today: string;
  photo: (p: string) => string;
  arrival?: string;
  departure?: string;
  onBook?: () => void;
}) {
  const { t, lang } = useLang();
  const pics = useMemo(() => {
    const all = [h.hero, ...(h.gallery ?? []), h.beach ?? ""].filter(Boolean);
    return [...new Set(all)];
  }, [h]);
  const [i, setI] = useState(0);
  const [tab, setTab] = useState<Tab>("rates");
  const live = livePeriods(h.periods, today);
  const stay = arrival ? periodsForStay(h.periods, today, arrival, departure) : [];
  const ordered = stay.length ? [...stay, ...live.filter((p) => !stay.includes(p))] : live;
  const miss = arrival && departure ? uncoveredNights(h.periods, today, arrival, departure) : 0;
  const kids = [h.child_policy, ...live.map((p) => p.child_policy)].filter(Boolean);
  const go = (d: number) => setI((x) => (x + d + pics.length) % Math.max(1, pics.length));

  return (
    <div>
      <div className="ltc-hp">
        <div>
          <div className="ltc-gal">
            {pics[i] && <img src={photo(pics[i]!)} alt={h.name} />}
            {pics.length > 1 && (
              <>
                <button
                  type="button"
                  className="nav prev"
                  aria-label="previous"
                  onClick={() => go(-1)}
                >
                  <ChevronRight size={20} className="flip" />
                </button>
                <button type="button" className="nav next" aria-label="next" onClick={() => go(1)}>
                  <ChevronLeft size={20} className="flip" />
                </button>
              </>
            )}
          </div>
          {pics.length > 1 && (
            <div className="ltc-thumbs">
              {pics.map((p, j) => (
                <button
                  key={p}
                  type="button"
                  className={j === i ? "on" : ""}
                  onClick={() => setI(j)}
                  aria-label={`${j + 1}`}
                >
                  <img src={photo(p)} alt="" loading="lazy" />
                </button>
              ))}
            </div>
          )}
        </div>
        <div>
          <h1>{h.name}</h1>
          <div style={{ marginTop: 6 }}>
            <Stars n={h.stars} />
          </div>
          <div style={{ marginTop: 8 }}>
            <MealChip meal={h.meal_plan || live[0]?.meal || ""} />
          </div>
          <div className="ltc-loc">
            <MapPin size={16} /> {destName(h.destination, lang)}
            {h.address ? ` — ${h.address}` : ""}
          </div>
          {!!h.amenities.length && (
            <div className="ltc-chips">
              {h.amenities.slice(0, 8).map((a) => (
                <Amenity key={a} k={a} />
              ))}
            </div>
          )}
          {(h.check_in || h.check_out) && (
            <div className="ltc-loc">
              <Clock size={16} /> {t("checkIn")} {h.check_in || "—"} · {t("checkOut")}{" "}
              {h.check_out || "—"}
            </div>
          )}
          {arrival && departure && (
            <div className="ltc-box">
              <b>{t("stay")}:</b>{" "}
              <span className="num">
                {dayLabel(arrival)} → {dayLabel(departure)}
              </span>{" "}
              ({nightsBetween(arrival, departure)} {t("nights")})
              {miss > 0 && (
                <div style={{ color: "#b45309", marginTop: 4 }}>
                  {miss} {t("uncovered")}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      <div className="ltc-tabs" role="tablist">
        {(
          [
            ["rates", t("contractRates")],
            ["info", t("hotelInfo")],
            ["kids", t("childPolicy")],
            ["photos", t("gallery")],
          ] as [Tab, string][]
        ).map(([k, label]) => (
          <button
            key={k}
            role="tab"
            aria-selected={tab === k}
            className={tab === k ? "on" : ""}
            onClick={() => setTab(k)}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === "rates" &&
        (ordered.length ? (
          <RatesTable periods={ordered} today={today} />
        ) : (
          <p className="ltc-empty">{t("noRates")}</p>
        ))}
      {tab === "info" && (
        <div>
          {h.description && <p className="ltc-prose">{h.description}</p>}
          {h.highlights && <p className="ltc-prose">{h.highlights}</p>}
          {!!h.amenities.length && (
            <div className="ltc-box">
              <h3>{t("amenities")}</h3>
              <div className="ltc-chips">
                {h.amenities.map((a) => (
                  <Amenity key={a} k={a} />
                ))}
              </div>
            </div>
          )}
          {h.extra_charges && (
            <div className="ltc-box">
              <h3>{t("extraCharges")}</h3>
              <p className="ltc-prose">{h.extra_charges}</p>
            </div>
          )}
          {h.notes && (
            <div className="ltc-box">
              <h3>{t("important")}</h3>
              <p className="ltc-prose">{h.notes}</p>
            </div>
          )}
          <div className="ltc-box">
            <h3>
              <UtensilsCrossed size={16} /> {t("meal")}
            </h3>
            <p>
              {[...new Set([h.meal_plan, ...live.map((p) => p.meal)].filter(Boolean))].join(
                " · ",
              ) || "—"}
            </p>
          </div>
        </div>
      )}
      {tab === "kids" && (
        <div className="ltc-box">
          {kids.length
            ? kids.map((k, j) => (
                <p key={j} className="ltc-prose">
                  • {k}
                </p>
              ))
            : "—"}
        </div>
      )}
      {tab === "photos" && (
        <div className="ltc-ph-grid">
          {pics.map((p) => (
            <img key={p} src={photo(p)} alt="" loading="lazy" />
          ))}
        </div>
      )}

      <div className="ltc-foot">
        <button type="button" className="ltc-btn wa" onClick={onBook} disabled={!onBook}>
          <MessageCircle size={18} /> {t("bookWa")}
        </button>
        <button type="button" className="ltc-btn ghost" onClick={() => window.print()}>
          <Printer size={18} /> {t("toPrint")}
        </button>
      </div>
    </div>
  );
}
