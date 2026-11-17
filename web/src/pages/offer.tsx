// One offer: umrah / hajj programs (hotel options, departures, day by day, flights), day trips
// (options, pickups) and single-price services (transport, flights, visas…). B2B prices only.
import { useEffect, useState } from "react";
import { SUPABASE_URL, getItem, type OfferItem } from "../api";
import { Crumbs, Loading, NotFound, Stars, useLang } from "../app";
import {
  weekdayName,
  emptyPick,
  groupOf,
  kindImage,
  kindLabel,
  money,
  offerTotal,
  photoUrl,
  pickPeople,
  shortDate,
  todayCairo,
  type OfferPick,
} from "../lib";
import { Field, RequestForm, Stepper } from "../request";
import { groupTitle } from "./catalog";

export function OfferPage({ slug }: { slug: string }) {
  const { lang, t } = useLang();
  const [o, setO] = useState<OfferItem | null | undefined>(undefined);
  const [pick, setPick] = useState<OfferPick>(emptyPick);
  const [date, setDate] = useState("");
  const [photo, setPhoto] = useState(0);
  useEffect(() => {
    getItem<OfferItem>("offer", slug).then(setO, () => setO(null));
  }, [slug]);
  useEffect(() => {
    if (!o) return;
    document.title = `${o.title} — Location Travel B2B`;
    const dep = o.web.departures?.find((d) => !d.full && d.date >= todayCairo());
    if (dep) setDate(dep.date);
    if (o.kind === "daytrip") setPick((p) => ({ ...p, adult: 2 }));
    if (o.kind === "umrah" || o.kind === "hajj") setPick((p) => ({ ...p, double: 2 }));
  }, [o]);
  if (o === undefined) return <Loading />;
  if (o === null) return <NotFound />;

  const program = o.kind === "umrah" || o.kind === "hajj";
  const trip = o.kind === "daytrip";
  const w = o.web;
  const p = o.program ?? {};
  const len = typeof p.days === "number" ? p.days : null;
  const weekdays = Array.isArray(p.days) ? p.days : [];
  const photos = w.photos?.length ? w.photos : [];
  const prices = o.prices;
  const total = offerTotal(o.kind, o.pricing, prices, pick);
  const people = pickPeople(o.kind, pick);
  const opts = p.options ?? [];
  const optPrices = prices?.options?.[pick.option];
  const set = (k: keyof OfferPick) => (n: number) => setPick({ ...pick, [k]: n });
  const group = groupOf(o.kind);
  const problem =
    people < 1
      ? t("اختار عدد الأفراد", "Choose how many people")
      : (program || trip) && !date && (w.departures?.length ?? 0) > 0
        ? t("اختار ميعاد السفر", "Pick a date")
        : "";
  const roomWord: Record<string, [string, string]> = {
    double: ["ثنائي", "Double"],
    triple: ["ثلاثي", "Triple"],
    quad: ["رباعي", "Quad"],
  };

  return (
    <div className="lt-wrap lt-sec">
      <Crumbs
        items={[
          [t("الرئيسية", "Home"), "/"],
          [groupTitle(group, t), `/offers/${group}`],
          [o.title, null],
        ]}
      />
      <p className="lt-card-meta">
        {[
          kindLabel(o.kind, lang),
          len ? `${len} ${t("يوم", "days")}` : "",
          p.airline,
          p.destination,
        ]
          .filter(Boolean)
          .join(" · ")}
      </p>
      <h1 className="lt-h lt-page-t">{o.title}</h1>
      {p.route && <p className="lt-lead">{p.route}</p>}

      <div className="lt-gallery">
        <img
          className="lt-gallery-main"
          src={
            photos.length
              ? photoUrl(SUPABASE_URL, "offer-photos", photos[photo])
              : kindImage(o.kind)
          }
          alt={o.title}
        />
        {photos.length > 1 && (
          <div className="lt-thumbs">
            {photos.map((ph, i) => (
              <button
                key={ph}
                type="button"
                onClick={() => setPhoto(i)}
                className={i === photo ? "on" : ""}
                aria-label={`${t("صورة", "Photo")} ${i + 1}`}
              >
                <img src={photoUrl(SUPABASE_URL, "offer-photos", ph)} alt="" loading="lazy" />
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="lt-split">
        <div className="lt-main">
          {w.description && (
            <section>
              <h2 className="lt-h lt-sub">{t("نظرة عامة", "Overview")}</h2>
              <p className="lt-pre">{w.description}</p>
            </section>
          )}
          <dl className="lt-dl">
            {len ? (
              <>
                <dt>{t("المدة", "Duration")}</dt>
                <dd>
                  {len} {t("يوم", "days")}
                  {p.nights ? ` · ${p.nights} ${t("ليلة", "nights")}` : ""}
                </dd>
              </>
            ) : null}
            {w.duration && (
              <>
                <dt>{t("المدة", "Duration")}</dt>
                <dd>{w.duration}</dd>
              </>
            )}
            {p.start_time && (
              <>
                <dt>{t("الميعاد", "Time")}</dt>
                <dd dir="ltr">
                  {p.start_time}
                  {p.end_time ? ` – ${p.end_time}` : ""}
                </dd>
              </>
            )}
            {trip && (
              <>
                <dt>{t("أيام الرحلة", "Runs on")}</dt>
                <dd>
                  {weekdays.length
                    ? weekdays.map((d) => weekdayName(d, lang)).join("، ")
                    : t("كل يوم", "Every day")}
                </dd>
              </>
            )}
            {p.meeting_point && (
              <>
                <dt>{t("نقطة التجمع", "Meeting point")}</dt>
                <dd>{p.meeting_point}</dd>
              </>
            )}
            {p.airline && (
              <>
                <dt>{t("الطيران", "Airline")}</dt>
                <dd>{p.airline}</dd>
              </>
            )}
            {w.visa && (
              <>
                <dt>{t("التأشيرة", "Visa")}</dt>
                <dd>{w.visa}</dd>
              </>
            )}
            {w.supervisor && (
              <>
                <dt>{t("الإشراف", "Supervisor")}</dt>
                <dd>{w.supervisor}</dd>
              </>
            )}
            {w.vehicle && (
              <>
                <dt>{t("العربية", "Vehicle")}</dt>
                <dd>{w.vehicle}</dd>
              </>
            )}
            {w.baggage && (
              <>
                <dt>{t("الشنط", "Baggage")}</dt>
                <dd>{w.baggage}</dd>
              </>
            )}
            {p.child_age && (
              <>
                <dt>{t("الأطفال", "Children")}</dt>
                <dd>
                  {t("لحد سن", "up to age")} {p.child_age}
                </dd>
              </>
            )}
            {w.book_by && (
              <>
                <dt>{t("آخر ميعاد للحجز", "Book by")}</dt>
                <dd>{shortDate(w.book_by, lang)}</dd>
              </>
            )}
          </dl>

          {(w.departures?.length ?? 0) > 0 && (
            <section>
              <h2 className="lt-h lt-sub">{t("مواعيد السفر", "Departures")}</h2>
              <div className="lt-chips">
                {w.departures!.map((d) => (
                  <button
                    type="button"
                    key={d.date}
                    disabled={d.full || d.date < todayCairo()}
                    className={`lt-chip ${date === d.date ? "on" : ""}`}
                    onClick={() => setDate(d.date)}
                  >
                    {shortDate(d.date, lang)}
                    {d.full
                      ? ` · ${t("كامل العدد", "Full")}`
                      : d.seats
                        ? ` · ${d.seats} ${t("مقعد", "seats")}`
                        : ""}
                  </button>
                ))}
              </div>
            </section>
          )}

          {opts.length > 0 && (
            <section>
              <h2 className="lt-h lt-sub">
                {program
                  ? t("الباقات والفنادق", "Packages and hotels")
                  : t("الاختيارات", "Options")}
              </h2>
              <div className="lt-opts">
                {opts.map((op, i) => {
                  const pr = prices?.options?.[i];
                  return (
                    <button
                      type="button"
                      key={i}
                      className={`lt-opt ${pick.option === i ? "on" : ""}`}
                      onClick={() => setPick({ ...pick, option: i })}
                      aria-pressed={pick.option === i}
                    >
                      <span className="lt-h">{op.name}</span>
                      {op.stays?.map((s, j) => (
                        <span key={j} className="lt-small lt-stay">
                          <strong>{s.city}</strong> · {s.nights} {t("ليلة", "nights")} · {s.hotel}{" "}
                          <Stars n={s.stars} />
                          {s.distance ? ` · ${s.distance}` : ""}
                          {s.meals ? ` · ${s.meals}` : ""}
                        </span>
                      ))}
                      {op.transport && <span className="lt-small">{op.transport}</span>}
                      <span className="lt-opt-p">
                        {pr
                          ? Object.entries(pr)
                              .map(
                                ([k, v]) =>
                                  `${(roomWord[k] ?? [{ adult: "الفرد", child: "الطفل", infant: "الرضيع", group: "المجموعة" }[k] ?? k, k])[lang === "ar" ? 0 : 1]} ${money(v, o.currency, lang)}`,
                              )
                              .join(" · ")
                          : t("السعر عند الطلب", "Price on request")}
                      </span>
                    </button>
                  );
                })}
              </div>
              {program && (prices?.child !== undefined || prices?.infant !== undefined) && (
                <p className="lt-muted lt-small">
                  {prices?.child !== undefined &&
                    `${t("الطفل", "Child")}: ${money(prices.child, o.currency, lang)}`}
                  {prices?.infant !== undefined &&
                    ` · ${t("الرضيع", "Infant")}: ${money(prices.infant, o.currency, lang)}`}
                </p>
              )}
            </section>
          )}

          {(w.itinerary?.length ?? 0) > 0 && (
            <section>
              <h2 className="lt-h lt-sub">
                {program ? t("البرنامج يوم بيوم", "Day by day") : t("خط السير", "Itinerary")}
              </h2>
              <ol className="lt-itin">
                {w.itinerary!.map((d, i) => (
                  <li key={i}>
                    <p className="lt-h">
                      {d.day ? `${t("اليوم", "Day")} ${d.day} · ` : ""}
                      {d.title}
                    </p>
                    {d.text && <p className="lt-pre">{d.text}</p>}
                  </li>
                ))}
              </ol>
            </section>
          )}

          {(w.flights?.length ?? 0) > 0 && (
            <section>
              <h2 className="lt-h lt-sub">{t("الطيران", "Flights")}</h2>
              <ul className="lt-list">
                {w.flights!.map((f, i) => (
                  <li key={i}>
                    {f.leg === "back" ? t("العودة", "Return") : t("الذهاب", "Outbound")}: {f.from} ←{" "}
                    {f.to} {f.date ? `· ${shortDate(f.date, lang)}` : ""}{" "}
                    {f.time ? `· ${f.time}` : ""}{" "}
                    {f.flight_no ? <span dir="ltr">· {f.flight_no}</span> : null}
                  </li>
                ))}
              </ul>
            </section>
          )}

          {(p.pickups?.length ?? 0) > 0 && (
            <section>
              <h2 className="lt-h lt-sub">{t("أماكن الركوب", "Pick-up points")}</h2>
              <ul className="lt-list">
                {p.pickups!.map((x, i) => (
                  <li key={i}>
                    {x.name} {x.time ? <span dir="ltr">· {x.time}</span> : null}
                  </li>
                ))}
              </ul>
            </section>
          )}

          <IncEx
            inc={[...(p.includes ?? []), ...(w.includes ?? [])]}
            exc={[...(p.excludes ?? []), ...(w.excludes ?? [])]}
          />
          {w.bring && (
            <section>
              <h2 className="lt-h lt-sub">{t("تاخد معاك إيه", "What to bring")}</h2>
              <p className="lt-pre">{w.bring}</p>
            </section>
          )}
          {(p.papers?.length ?? 0) > 0 && (
            <section>
              <h2 className="lt-h lt-sub">{t("الأوراق المطلوبة", "Required papers")}</h2>
              <ul className="lt-list">
                {p.papers!.map((x) => (
                  <li key={x}>{x}</li>
                ))}
              </ul>
            </section>
          )}
          {w.cancellation && (
            <section>
              <h2 className="lt-h lt-sub">{t("الإلغاء", "Cancellation")}</h2>
              <p className="lt-pre">{w.cancellation}</p>
            </section>
          )}
        </div>

        <aside className="lt-aside">
          <RequestForm
            kind="offer"
            slug={o.slug}
            problem={problem}
            details={() => ({ offer: { ...pick, date } })}
            summary={
              <>
                <p className="lt-h">{o.title}</p>
                {opts[pick.option] && (
                  <p className="lt-muted lt-small">{opts[pick.option]!.name}</p>
                )}
                {!program && !trip && (
                  <Field label={t("التاريخ", "Date")}>
                    <input
                      type="date"
                      value={date}
                      min={todayCairo()}
                      onChange={(e) => setDate(e.target.value)}
                    />
                  </Field>
                )}
                {trip && !w.departures?.length && (
                  <Field label={t("يوم الرحلة", "Trip day")}>
                    <input
                      type="date"
                      value={date}
                      min={todayCairo()}
                      onChange={(e) => setDate(e.target.value)}
                    />
                  </Field>
                )}
                {program &&
                  (["double", "triple", "quad"] as const).map((k) =>
                    optPrices?.[k] !== undefined ? (
                      <div key={k} className="lt-row lt-between">
                        <span>
                          {t("أفراد في غرفة", "People in")} {roomWord[k]![lang === "ar" ? 0 : 1]}
                        </span>
                        <Stepper
                          label={roomWord[k]![0]}
                          value={pick[k]}
                          max={200}
                          onChange={set(k)}
                        />
                      </div>
                    ) : null,
                  )}
                {program && (
                  <>
                    <div className="lt-row lt-between">
                      <span>{t("أطفال", "Children")}</span>
                      <Stepper
                        label={t("أطفال", "Children")}
                        value={pick.child}
                        max={50}
                        onChange={set("child")}
                      />
                    </div>
                    <div className="lt-row lt-between">
                      <span>{t("رضّع", "Infants")}</span>
                      <Stepper
                        label={t("رضّع", "Infants")}
                        value={pick.infant}
                        max={50}
                        onChange={set("infant")}
                      />
                    </div>
                  </>
                )}
                {trip &&
                  optPrices?.group === undefined &&
                  (
                    [
                      ["adult", "كبار", "Adults"],
                      ["child", "أطفال", "Children"],
                      ["infant", "رضّع", "Infants"],
                    ] as const
                  ).map(([k, ar, en]) => (
                    <div key={k} className="lt-row lt-between">
                      <span>{t(ar, en)}</span>
                      <Stepper label={t(ar, en)} value={pick[k]} max={200} onChange={set(k)} />
                    </div>
                  ))}
                {trip && optPrices?.group !== undefined && (
                  <div className="lt-row lt-between">
                    <span>{t("عدد الأفراد", "People")}</span>
                    <Stepper
                      label={t("عدد الأفراد", "People")}
                      value={pick.adult}
                      min={1}
                      max={200}
                      onChange={set("adult")}
                    />
                  </div>
                )}
                {!program && !trip && (
                  <div className="lt-row lt-between">
                    <span>{t("عدد الأفراد", "People")}</span>
                    <Stepper
                      label={t("عدد الأفراد", "People")}
                      value={pick.persons}
                      min={1}
                      max={500}
                      onChange={set("persons")}
                    />
                  </div>
                )}
                <p className="lt-row lt-between lt-total">
                  <span>{t("الإجمالي بسعر الشركات", "Total at company rates")}</span>
                  <strong>
                    {total === null ? t("عند الطلب", "On request") : money(total, o.currency, lang)}
                  </strong>
                </p>
              </>
            }
          />
        </aside>
      </div>
    </div>
  );
}

function IncEx({ inc, exc }: { inc: string[]; exc: string[] }) {
  const { t } = useLang();
  if (!inc.length && !exc.length) return null;
  return (
    <section className="lt-grid2">
      {inc.length > 0 && (
        <div>
          <h2 className="lt-h lt-sub">{t("بيشمل", "Includes")}</h2>
          <ul className="lt-list lt-yes">
            {[...new Set(inc)].map((x) => (
              <li key={x}>{x}</li>
            ))}
          </ul>
        </div>
      )}
      {exc.length > 0 && (
        <div>
          <h2 className="lt-h lt-sub">{t("مش شامل", "Not included")}</h2>
          <ul className="lt-list lt-no">
            {[...new Set(exc)].map((x) => (
              <li key={x}>{x}</li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
