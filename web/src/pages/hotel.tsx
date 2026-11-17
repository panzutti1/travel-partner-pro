// One hotel: photos, description, amenities, policies, map; pick dates → B2B price per room from
// web_hotel_quote → rooms, adults, children's ages → request.
import { useEffect, useMemo, useState } from "react";
import { AMENITY_LABEL } from "../../../src/features/hotels/profile";
import { SUPABASE_URL, getHotelQuote, getItem, type HotelItem, type Quote } from "../api";
import { Crumbs, Loading, NotFound, Stars, useLang } from "../app";
import { addDays, mealLabel, money, nightsBetween, photoUrl, shortDate, todayCairo } from "../lib";
import { Field, RequestForm, Stepper } from "../request";

export function HotelPage({ slug, params }: { slug: string; params: URLSearchParams }) {
  const { lang, t } = useLang();
  const [h, setH] = useState<HotelItem | null | undefined>(undefined);
  const today = todayCairo();
  const [ci, setCi] = useState(
    params.get("in") && params.get("in")! >= today ? params.get("in")! : addDays(today, 14),
  );
  const [co, setCo] = useState(
    params.get("out") && params.get("out")! > ci ? params.get("out")! : addDays(ci, 3),
  );
  const [quote, setQuote] = useState<Quote | null>(null);
  const [qErr, setQErr] = useState("");
  const [opt, setOpt] = useState(0);
  const [qty, setQty] = useState<Record<string, number>>({});
  const [adults, setAdults] = useState(2);
  const [kids, setKids] = useState<number[]>([]);
  const [photo, setPhoto] = useState(0);

  useEffect(() => {
    getItem<HotelItem>("hotel", slug).then(setH, () => setH(null));
  }, [slug]);
  useEffect(() => {
    document.title = h ? `${h.name} — Location Travel B2B` : "Location Travel B2B";
  }, [h]);
  useEffect(() => {
    if (!h || co <= ci) return;
    setQErr("");
    let live = true;
    getHotelQuote(slug, ci, co).then(
      (q) => live && (setQuote(q), setOpt(0)),
      (e: unknown) => live && (setQuote(null), setQErr(e instanceof Error ? e.message : "")),
    );
    return () => {
      live = false;
    };
  }, [h, slug, ci, co]);

  const option = quote?.options[opt] ?? null;
  const picked = useMemo(
    () => (option?.rooms ?? []).filter((r) => (qty[r.room_type_id] ?? 0) > 0),
    [option, qty],
  );
  const total = picked.reduce((s, r) => s + (r.total ?? 0) * (qty[r.room_type_id] ?? 0), 0);
  const onRequest = picked.some((r) => r.on_request);

  if (h === undefined) return <Loading />;
  if (h === null) return <NotFound />;

  const photos = [h.cover, ...h.photos.map((p) => p.path)].filter(
    (p, i, a): p is string => Boolean(p) && a.indexOf(p) === i,
  );
  const nights = nightsBetween(ci, co);
  const problem = !option
    ? t("اختار تواريخ فيها أسعار", "Pick dates with available rates")
    : picked.length === 0
      ? t("اختار غرفة واحدة على الأقل", "Pick at least one room")
      : kids.some((a) => Number.isNaN(a))
        ? t("اكتب سن كل طفل", "Enter each child's age")
        : "";

  return (
    <div className="lt-wrap lt-sec">
      <Crumbs
        items={[
          [t("الرئيسية", "Home"), "/"],
          [t("الفنادق", "Hotels"), "/hotels"],
          [h.name, null],
        ]}
      />
      <div className="lt-title-row">
        <div>
          <p className="lt-card-meta">
            {h.city} <Stars n={h.stars} />
          </p>
          <h1 className="lt-h lt-page-t">{h.name}</h1>
          {h.highlights && <p className="lt-lead">{h.highlights}</p>}
        </div>
        {h.from && (
          <p className="lt-price lt-price-lg">
            <span className="lt-muted">{t("من", "From")}</span>{" "}
            <strong>{money(h.from.price, h.from.currency, lang)}</strong>
            <span className="lt-muted"> {t("للّيلة", "/ night")}</span>
          </p>
        )}
      </div>

      <div className="lt-gallery">
        <img
          className="lt-gallery-main"
          src={photoUrl(SUPABASE_URL, "hotel-photos", photos[photo])}
          alt={h.name}
        />
        {photos.length > 1 && (
          <div className="lt-thumbs">
            {photos.slice(0, 12).map((p, i) => (
              <button
                key={p}
                type="button"
                onClick={() => setPhoto(i)}
                aria-label={`${t("صورة", "Photo")} ${i + 1}`}
                className={i === photo ? "on" : ""}
              >
                <img src={photoUrl(SUPABASE_URL, "hotel-photos", p)} alt="" loading="lazy" />
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="lt-split">
        <div className="lt-main">
          {h.description && (
            <section>
              <h2 className="lt-h lt-sub">{t("عن الفندق", "About the hotel")}</h2>
              <p className="lt-pre">{h.description}</p>
            </section>
          )}

          <section id="rooms">
            <h2 className="lt-h lt-sub">{t("الغرف والأسعار", "Rooms and rates")}</h2>
            <div className="lt-row lt-wrap-row">
              <Field label={t("الوصول", "Check-in")}>
                <input
                  type="date"
                  value={ci}
                  min={today}
                  onChange={(e) => (
                    setCi(e.target.value),
                    e.target.value >= co && setCo(addDays(e.target.value, 1))
                  )}
                />
              </Field>
              <Field label={t("المغادرة", "Check-out")}>
                <input
                  type="date"
                  value={co}
                  min={addDays(ci, 1)}
                  onChange={(e) => setCo(e.target.value)}
                />
              </Field>
              {quote && quote.options.length > 1 && (
                <Field label={t("نظام الوجبات", "Board")}>
                  <select value={opt} onChange={(e) => setOpt(Number(e.target.value))}>
                    {quote.options.map((o, i) => (
                      <option key={i} value={i}>
                        {mealLabel(o.meal_plan, lang)} · {o.currency}
                      </option>
                    ))}
                  </select>
                </Field>
              )}
            </div>
            <p className="lt-muted lt-small">
              {nights > 0 &&
                `${nights} ${t(nights > 2 && nights < 11 ? "ليالي" : "ليلة", nights === 1 ? "night" : "nights")}`}
              {option && ` · ${t("نظام الوجبات:", "Board:")} ${mealLabel(option.meal_plan, lang)}`}
            </p>
            {qErr && <p className="lt-err">{qErr}</p>}
            {quote && quote.options.length === 0 && (
              <p className="lt-empty">
                {t(
                  "مفيش أسعار للتواريخ دي. ابعت طلب وهنرد عليك بالسعر.",
                  "No rates for these dates. Send a request and we will reply with a price.",
                )}
              </p>
            )}
            {option && (
              <div className="lt-rooms">
                {option.rooms.map((r) => (
                  <div key={r.room_type_id} className="lt-room">
                    <div>
                      <p className="lt-h">{r.name}</p>
                      <p className="lt-muted lt-small">
                        {r.occupancy} {t("كبار", "adults")}
                        {r.max_children
                          ? ` · ${t("لحد", "up to")} ${r.max_children} ${t("أطفال", "children")}`
                          : ""}
                      </p>
                    </div>
                    <div className="lt-room-p">
                      {r.on_request || r.total === null ? (
                        <span className="lt-muted">{t("السعر عند الطلب", "Price on request")}</span>
                      ) : (
                        <>
                          <strong>{money(r.total, option.currency, lang)}</strong>
                          <span className="lt-muted lt-small">
                            {money(r.per_night, option.currency, lang)} {t("للّيلة", "/ night")}
                          </span>
                        </>
                      )}
                    </div>
                    <Stepper
                      label={`${t("غرف", "rooms")} ${r.name}`}
                      value={qty[r.room_type_id] ?? 0}
                      max={20}
                      onChange={(n) => setQty({ ...qty, [r.room_type_id]: n })}
                    />
                  </div>
                ))}
              </div>
            )}
            <p className="lt-muted lt-small">
              {t(
                "الأطفال بيتحسبوا حسب سنّهم وسياسة الفندق — اكتب أعمارهم في الطلب.",
                "Children are priced by age under the hotel's policy — enter their ages.",
              )}
            </p>
          </section>

          {h.amenities.length > 0 && (
            <section>
              <h2 className="lt-h lt-sub">{t("المميزات", "Amenities")}</h2>
              <ul className="lt-amen">
                {h.amenities
                  .filter((a) => AMENITY_LABEL[a])
                  .map((a) => (
                    <li key={a}>{AMENITY_LABEL[a]}</li>
                  ))}
              </ul>
            </section>
          )}

          <section>
            <h2 className="lt-h lt-sub">{t("السياسات", "Policies")}</h2>
            <dl className="lt-dl">
              {h.check_in_time && (
                <>
                  <dt>{t("تسجيل الدخول", "Check-in")}</dt>
                  <dd dir="ltr">{h.check_in_time}</dd>
                </>
              )}
              {h.check_out_time && (
                <>
                  <dt>{t("تسجيل الخروج", "Check-out")}</dt>
                  <dd dir="ltr">{h.check_out_time}</dd>
                </>
              )}
              <dt>{t("الأطفال", "Children")}</dt>
              <dd>{t("حسب السن — سياسة الفندق", "By age — hotel policy")}</dd>
              <dt>{t("الإلغاء", "Cancellation")}</dt>
              <dd>
                {t("حسب شروط الفندق وقت التأكيد", "As per the hotel's terms at confirmation")}
              </dd>
            </dl>
          </section>

          {(h.latitude !== null && h.longitude !== null) || h.map_url ? (
            <section>
              <h2 className="lt-h lt-sub">{t("الموقع", "Location")}</h2>
              {h.address && <p>{h.address}</p>}
              <a
                className="lt-btn lt-line"
                target="_blank"
                rel="noreferrer"
                href={h.map_url || `https://www.google.com/maps?q=${h.latitude},${h.longitude}`}
              >
                {t("افتح على خرائط جوجل", "Open in Google Maps")}
              </a>
            </section>
          ) : null}
        </div>

        <aside className="lt-aside">
          <RequestForm
            kind="hotel"
            slug={h.slug}
            problem={problem}
            details={() =>
              option
                ? {
                    hotel: {
                      check_in: ci,
                      check_out: co,
                      meal_plan: option.meal_plan,
                      currency: option.currency,
                      rooms: picked.map((r) => ({
                        room_type_id: r.room_type_id,
                        qty: qty[r.room_type_id],
                      })),
                      adults,
                      children: kids,
                    },
                  }
                : null
            }
            summary={
              <>
                <p className="lt-h">{h.name}</p>
                <p className="lt-muted lt-small">
                  {shortDate(ci, lang)} ← {shortDate(co, lang)} · {nights} {t("ليلة", "nights")}
                </p>
                <div className="lt-row lt-between">
                  <span>{t("الكبار", "Adults")}</span>
                  <Stepper
                    label={t("الكبار", "Adults")}
                    value={adults}
                    min={1}
                    max={200}
                    onChange={setAdults}
                  />
                </div>
                <div className="lt-row lt-between">
                  <span>{t("الأطفال", "Children")}</span>
                  <Stepper
                    label={t("الأطفال", "Children")}
                    value={kids.length}
                    max={20}
                    onChange={(n) =>
                      setKids(
                        n > kids.length
                          ? [...kids, ...Array<number>(n - kids.length).fill(NaN)]
                          : kids.slice(0, n),
                      )
                    }
                  />
                </div>
                {kids.length > 0 && (
                  <div className="lt-ages">
                    {kids.map((a, i) => (
                      <label key={i}>
                        <span className="lt-small">
                          {t("سن الطفل", "Child age")} {i + 1}
                        </span>
                        <input
                          inputMode="numeric"
                          value={Number.isNaN(a) ? "" : String(a)}
                          onChange={(e) => {
                            const v = e.target.value.replace(/\D/g, "");
                            setKids(
                              kids.map((x, j) =>
                                j === i ? (v === "" ? NaN : Math.min(17, Number(v))) : x,
                              ),
                            );
                          }}
                        />
                      </label>
                    ))}
                  </div>
                )}
                {picked.map((r) => (
                  <p key={r.room_type_id} className="lt-row lt-between lt-small">
                    <span>
                      {qty[r.room_type_id]} × {r.name}
                    </span>
                    <span>
                      {r.on_request
                        ? t("عند الطلب", "On request")
                        : money(
                            (r.total ?? 0) * (qty[r.room_type_id] ?? 0),
                            option?.currency,
                            lang,
                          )}
                    </span>
                  </p>
                ))}
                {picked.length > 0 && (
                  <p className="lt-row lt-between lt-total">
                    <span>{t("الإجمالي التقريبي", "Estimated total")}</span>
                    <strong>
                      {onRequest
                        ? t("عند الطلب", "On request")
                        : money(total, option?.currency, lang)}
                    </strong>
                  </p>
                )}
              </>
            }
          />
        </aside>
      </div>
    </div>
  );
}
