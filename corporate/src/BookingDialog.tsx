// «طلب حجز»: the form of the prompt → a WhatsApp click-to-chat link with every detail written in. We never send
// anything: WhatsApp opens and the visitor presses Send himself (owner: WhatsApp only, nothing stored).
import { useEffect, useMemo, useState } from "react";
import { MessageCircle, X } from "lucide-react";
import {
  OCC,
  bookingMessage,
  bookingProblem,
  money,
  periodsForStay,
  whatsappUrl,
  type BookingForm,
  type Occ,
  type SiteHotel,
} from "../../src/features/corporate/model";
import { useLang } from "./i18n";
import { cur } from "./parts";

export type BookingStart = {
  hotel: SiteHotel | null;
  hotels: SiteHotel[];
  arrival: string;
  departure: string;
  rooms: number;
  adults: number;
};

export function BookingDialog({
  start,
  today,
  whatsapp,
  phone,
  onClose,
}: {
  start: BookingStart;
  today: string;
  whatsapp: string;
  phone: string;
  onClose: () => void;
}) {
  const { t, lang } = useLang();
  const [hotelSlug, setHotelSlug] = useState(start.hotel?.slug ?? "");
  const hotel = start.hotels.find((h) => h.slug === hotelSlug) ?? start.hotel;
  const [occ, setOcc] = useState<Occ>(
    start.adults >= 3 ? "tpl" : start.adults === 1 ? "sgl" : "dbl",
  );
  const [f, setF] = useState<BookingForm>({
    agency: "",
    contact: "",
    mobile: "",
    hotel: start.hotel?.name ?? "",
    destination: start.hotel?.destination ?? "",
    arrival: start.arrival,
    departure: start.departure,
    rooms: start.rooms || 1,
    adults: start.adults || 2,
    children: 0,
    roomType: "",
    meal: "",
    price: "",
    notes: "",
  });
  const [err, setErr] = useState("");
  const [url, setUrl] = useState("");

  // the price shown = the period covering the arrival for the chosen occupancy (as on the hotel page)
  const period = useMemo(
    () =>
      hotel
        ? periodsForStay(hotel.periods, today, f.arrival || undefined, f.departure || undefined)[0]
        : undefined,
    [hotel, today, f.arrival, f.departure],
  );
  const occs = OCC.filter((k) => period?.[k] != null);
  useEffect(() => {
    if (!hotel) return;
    const k = period && period[occ] == null ? occs[0] : occ;
    setF((x) => ({
      ...x,
      hotel: hotel.name,
      destination: hotel.destination,
      meal: period?.meal || hotel.meal_plan || x.meal,
      roomType: k ? `${k.toUpperCase()}${period?.room ? ` — ${period.room}` : ""}` : x.roomType,
      price:
        period && k && period[k] != null ? `${money(period[k])} ${cur(period.currency, lang)}` : "",
    }));
  }, [hotel, period, occ]); // eslint-disable-line react-hooks/exhaustive-deps

  const set = <K extends keyof BookingForm>(k: K, v: BookingForm[K]) =>
    setF((x) => ({ ...x, [k]: v }));
  const submit = () => {
    const p = bookingProblem(f);
    if (p) {
      setErr(lang === "ar" ? p : "Please complete the required fields.");
      return;
    }
    setErr("");
    // the request goes to the reservation person of this hotel / its area, else the general number
    const to = hotel?.booking?.whatsapp || whatsapp;
    if (!to) {
      setErr(`${t("noWa")} ${hotel?.booking?.phone || phone}`);
      return;
    }
    const u = whatsappUrl(to, bookingMessage(f, lang === "en"));
    setUrl(u);
    window.open(u, "_blank", "noopener");
  };

  return (
    <div
      className="ltc-modal"
      role="dialog"
      aria-modal="true"
      aria-label={t("formTitle")}
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <div className="ltc-dialog">
        <h2>
          {t("formTitle")}
          <button type="button" className="ltc-x" aria-label={t("close")} onClick={onClose}>
            <X size={18} />
          </button>
        </h2>
        {url ? (
          <div style={{ display: "grid", gap: 12 }}>
            <p className="ltc-ok">{t("opened")}</p>
            <a className="ltc-btn wa" href={url} target="_blank" rel="noreferrer">
              <MessageCircle size={18} /> {t("openAgain")}
            </a>
            <button type="button" className="ltc-btn ghost" onClick={onClose}>
              {t("close")}
            </button>
          </div>
        ) : (
          <form
            className="ltc-form"
            onSubmit={(e) => {
              e.preventDefault();
              submit();
            }}
          >
            <F label={t("agency")} req className="full">
              <input
                value={f.agency}
                onChange={(e) => set("agency", e.target.value)}
                autoComplete="organization"
              />
            </F>
            <F label={t("contact")} req>
              <input
                value={f.contact}
                onChange={(e) => set("contact", e.target.value)}
                autoComplete="name"
              />
            </F>
            <F label={t("mobile")} req>
              <input
                dir="ltr"
                inputMode="tel"
                value={f.mobile}
                onChange={(e) => set("mobile", e.target.value)}
                autoComplete="tel"
              />
            </F>
            <F label={t("hotel")} className="full">
              <select value={hotelSlug} onChange={(e) => setHotelSlug(e.target.value)}>
                {!start.hotel && <option value="">—</option>}
                {start.hotels.map((h) => (
                  <option key={h.slug} value={h.slug}>
                    {h.name} — {h.destination}
                  </option>
                ))}
              </select>
            </F>
            <F label={t("arrival")} req>
              <input
                type="date"
                min={today}
                value={f.arrival}
                onChange={(e) => set("arrival", e.target.value)}
              />
            </F>
            <F label={t("departure")} req>
              <input
                type="date"
                min={f.arrival || today}
                value={f.departure}
                onChange={(e) => set("departure", e.target.value)}
              />
            </F>
            <F label={t("rooms")}>
              <input
                type="number"
                min={1}
                max={200}
                value={f.rooms}
                onChange={(e) => set("rooms", Number(e.target.value))}
              />
            </F>
            <F label={t("adults")}>
              <input
                type="number"
                min={1}
                max={400}
                value={f.adults}
                onChange={(e) => set("adults", Number(e.target.value))}
              />
            </F>
            <F label={t("children")}>
              <input
                type="number"
                min={0}
                max={200}
                value={f.children}
                onChange={(e) => set("children", Number(e.target.value))}
              />
            </F>
            <F label={t("roomType")}>
              {occs.length ? (
                <select
                  value={occs.includes(occ) ? occ : occs[0]}
                  onChange={(e) => setOcc(e.target.value as Occ)}
                >
                  {occs.map((k) => (
                    <option key={k} value={k}>
                      {k.toUpperCase()} — {t(k)}
                    </option>
                  ))}
                </select>
              ) : (
                <input value={f.roomType} onChange={(e) => set("roomType", e.target.value)} />
              )}
            </F>
            <F label={t("meal")}>
              <input value={f.meal} onChange={(e) => set("meal", e.target.value)} />
            </F>
            <F label={t("price")}>
              <input value={f.price || "—"} readOnly />
            </F>
            <F label={`${t("notes")} ${t("optional")}`} className="full">
              <textarea value={f.notes} onChange={(e) => set("notes", e.target.value)} />
            </F>
            {hotel?.booking?.name && (
              <p className="ltc-note full" style={{ margin: 0 }}>
                {t("sendTo")} <b>{hotel.booking.name}</b>
              </p>
            )}
            {err && <p className="ltc-err">{err}</p>}
            <button type="submit" className="ltc-btn wa full">
              <MessageCircle size={18} /> {t("send")}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}

function F({
  label,
  req,
  className,
  children,
}: {
  label: string;
  req?: boolean;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <label className={`ltc-field ${className ?? ""}`}>
      <span className="lbl">
        {label} {req && <span className="req">*</span>}
      </span>
      {children}
    </label>
  );
}
