// «العروض»: the A4 offer sheets (hotel and Umrah / Hajj program) that sales send to customers.
// Same technique as the documents: a fixed 794 × 1123 px page that renders on screen and is captured
// into a PDF by `nodeToPdf`. Costs never reach this file — only the selling prices typed in the studio.
import { forwardRef, type CSSProperties, type ReactNode } from "react";
import { dateAr, formatMoney } from "@/features/operations/model";
import { logoUrl, type Company } from "@/features/company/api";
import { AMENITY_LABEL } from "@/features/hotels/profile";
import { ROOM_LABEL, ROOM_KINDS, type RoomKind } from "@/features/new-booking/program";

const FONT = "'Readex Pro Variable', 'Noto Sans Arabic', Tahoma, sans-serif";
const DISPLAY = "'Reem Kufi', 'Readex Pro Variable', 'Noto Sans Arabic', Tahoma, sans-serif";
const GOLD = "#C9A24B";

export type OfferOptions = {
  /** show the selling prices (off = «الأسعار عند الطلب») */
  prices: boolean;
  /** show the company logo, name and contacts (off = a neutral sheet to pass on) */
  brand: boolean;
};

export type HotelOffer = {
  name: string;
  stars: number | null;
  place: string;
  highlights: string;
  description: string;
  amenities: string[];
  /** picture urls: first = hero, next three = gallery */
  photos: string[];
  from: string;
  to: string;
  currency: string;
  mealPlan: string;
  rows: { label: string; price: number | null }[];
  notes: string;
};

export type ProgramOffer = {
  title: string;
  route: string;
  airline: string;
  days: number;
  nights: number;
  from: string;
  to: string;
  currency: string;
  includes: string[];
  notes: string;
  options: {
    name: string;
    stays: { city: string; nights: number; hotel: string }[];
    prices: Partial<Record<RoomKind, number>>;
  }[];
  childPrice: number | null;
  photo: string | null;
};

const page: CSSProperties = {
  width: 794,
  height: 1123,
  position: "relative",
  overflow: "hidden",
  background: "#fff",
  color: "#1b2a2e",
  fontFamily: FONT,
  direction: "rtl",
  boxSizing: "border-box",
};

function Img({ src, style }: { src: string | null | undefined; style: CSSProperties }) {
  if (!src)
    return (
      <div
        style={{
          ...style,
          background: "linear-gradient(135deg,#0f3b3f,#1c6b6a 55%,#d8b66a)",
        }}
      />
    );
  return <img src={src} alt="" crossOrigin="anonymous" style={{ ...style, objectFit: "cover" }} />;
}

function Brand({ company, on, light }: { company: Company; on: boolean; light?: boolean }) {
  if (!on) return <span />;
  const logo = logoUrl(company.logo_path);
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
      {logo && (
        <img
          src={logo}
          alt=""
          crossOrigin="anonymous"
          style={{ height: 44, maxWidth: 140, objectFit: "contain" }}
        />
      )}
      <span
        style={{
          fontFamily: DISPLAY,
          fontSize: 20,
          fontWeight: 700,
          color: light ? "#fff" : company.brand_color,
        }}
      >
        {company.name}
      </span>
    </div>
  );
}

function Contact({ company, on }: { company: Company; on: boolean }) {
  if (!on) return null;
  const items = [
    company.phone && `☎ ${company.phone}`,
    company.whatsapp && `واتساب ${company.whatsapp}`,
    company.email,
    company.website,
  ].filter(Boolean) as string[];
  if (items.length === 0 && !company.address) return null;
  return (
    <div
      style={{
        position: "absolute",
        insetInline: 0,
        bottom: 0,
        padding: "14px 36px",
        background: `linear-gradient(90deg, ${company.brand_color}, #0d2c2f)`,
        color: "#fff",
        display: "flex",
        justifyContent: "space-between",
        alignItems: "center",
        gap: 12,
        fontSize: 13,
      }}
    >
      <span style={{ display: "flex", gap: 18, flexWrap: "wrap" }}>
        {items.map((x) => (
          <span key={x} dir="auto">
            {x}
          </span>
        ))}
      </span>
      <span style={{ color: GOLD, fontWeight: 700 }}>احجز دلوقتي</span>
    </div>
  );
}

function SectionTitle({ children }: { children: ReactNode }) {
  return (
    <h3
      style={{
        margin: "0 0 10px",
        fontFamily: DISPLAY,
        fontSize: 18,
        color: "#0f3b3f",
        display: "flex",
        alignItems: "center",
        gap: 8,
      }}
    >
      <span style={{ width: 22, height: 3, background: GOLD, borderRadius: 2 }} />
      {children}
    </h3>
  );
}

const validity = (from: string, to: string) =>
  from && to ? `العرض من ${dateAr(from)} إلى ${dateAr(to)}` : from ? `من ${dateAr(from)}` : "";

export const HotelOfferSheet = forwardRef<
  HTMLDivElement,
  { offer: HotelOffer; company: Company; opts: OfferOptions }
>(function HotelOfferSheet({ offer, company, opts }, ref) {
  const gallery = offer.photos.slice(1, 4);
  const priced = offer.rows.filter((r) => r.price !== null);
  return (
    <div ref={ref} className="vx-paper" style={page}>
      <div style={{ position: "relative", height: 400 }}>
        <Img src={offer.photos[0]} style={{ position: "absolute", inset: 0, width: "100%", height: "100%" }} />
        <div
          style={{
            position: "absolute",
            inset: 0,
            background: "linear-gradient(180deg, rgba(7,30,33,.55) 0%, rgba(7,30,33,.05) 35%, rgba(7,30,33,.85) 100%)",
          }}
        />
        <div style={{ position: "absolute", insetInline: 36, top: 26 }}>
          <Brand company={company} on={opts.brand} light />
        </div>
        <div style={{ position: "absolute", insetInline: 36, bottom: 28, color: "#fff" }}>
          {offer.stars ? (
            <div style={{ color: GOLD, fontSize: 22, letterSpacing: 3 }}>{"★".repeat(offer.stars)}</div>
          ) : null}
          <h1 style={{ margin: "4px 0 6px", fontFamily: DISPLAY, fontSize: 46, lineHeight: 1.15 }}>
            {offer.name}
          </h1>
          <div style={{ fontSize: 16, opacity: 0.92 }}>
            {offer.place}
            {offer.highlights ? ` · ${offer.highlights}` : ""}
          </div>
        </div>
      </div>

      <div style={{ padding: "22px 36px 0" }}>
        {gallery.length > 0 && (
          <div style={{ display: "grid", gridTemplateColumns: `repeat(${gallery.length}, 1fr)`, gap: 10, marginBottom: 18 }}>
            {gallery.map((g, i) => (
              <Img key={i} src={g} style={{ width: "100%", height: 130, borderRadius: 12 }} />
            ))}
          </div>
        )}
        {offer.description && (
          <p style={{ margin: "0 0 14px", fontSize: 14, lineHeight: 1.75, color: "#3b4b4f" }}>
            {offer.description.length > 380 ? `${offer.description.slice(0, 380)}…` : offer.description}
          </p>
        )}
        {offer.amenities.length > 0 && (
          <div style={{ display: "flex", flexWrap: "wrap", gap: 7, marginBottom: 18 }}>
            {offer.amenities.slice(0, 12).map((k) => (
              <span
                key={k}
                style={{
                  padding: "4px 12px",
                  borderRadius: 999,
                  background: "#e9f3f2",
                  color: "#0f3b3f",
                  fontSize: 12.5,
                  fontWeight: 600,
                }}
              >
                {AMENITY_LABEL[k] ?? k}
              </span>
            ))}
          </div>
        )}
        <SectionTitle>الأسعار{offer.mealPlan ? ` — ${offer.mealPlan}` : ""}</SectionTitle>
        {opts.prices && priced.length > 0 ? (
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 15 }}>
            <tbody>
              {priced.map((r) => (
                <tr key={r.label} style={{ borderBottom: "1px solid #e4ecec" }}>
                  <td style={{ padding: "9px 4px", fontWeight: 600 }}>{r.label}</td>
                  <td
                    style={{
                      padding: "9px 4px",
                      textAlign: "end",
                      fontWeight: 800,
                      color: "#0f3b3f",
                      fontVariantNumeric: "tabular-nums",
                    }}
                  >
                    {formatMoney(r.price ?? 0, offer.currency)}
                    <span style={{ fontSize: 11, color: "#6b7c80", fontWeight: 500 }}> / الليلة</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <div
            style={{
              padding: "14px 18px",
              borderRadius: 12,
              background: "#f5efe0",
              color: "#7a5d17",
              fontWeight: 700,
            }}
          >
            الأسعار عند الطلب
          </div>
        )}
        <div style={{ marginTop: 10, fontSize: 12.5, color: "#5d6e72" }}>
          {validity(offer.from, offer.to)}
          {offer.notes ? ` · ${offer.notes}` : ""}
        </div>
      </div>
      <Contact company={company} on={opts.brand} />
    </div>
  );
});

export const ProgramOfferSheet = forwardRef<
  HTMLDivElement,
  { offer: ProgramOffer; company: Company; opts: OfferOptions }
>(function ProgramOfferSheet({ offer, company, opts }, ref) {
  return (
    <div ref={ref} className="vx-paper" style={page}>
      <div style={{ position: "relative", height: 300 }}>
        <Img src={offer.photo} style={{ position: "absolute", inset: 0, width: "100%", height: "100%" }} />
        <div
          style={{
            position: "absolute",
            inset: 0,
            background: "linear-gradient(180deg, rgba(5,32,22,.6) 0%, rgba(5,32,22,.15) 40%, rgba(5,32,22,.9) 100%)",
          }}
        />
        <div style={{ position: "absolute", insetInline: 36, top: 26 }}>
          <Brand company={company} on={opts.brand} light />
        </div>
        <div style={{ position: "absolute", insetInline: 36, bottom: 24, color: "#fff" }}>
          <h1 style={{ margin: 0, fontFamily: DISPLAY, fontSize: 42, lineHeight: 1.15 }}>{offer.title}</h1>
          <div style={{ marginTop: 6, fontSize: 15, color: GOLD, fontWeight: 700 }}>
            {offer.days ? `${offer.days} يوم` : ""}
            {offer.nights ? ` · ${offer.nights} ليلة` : ""}
            {offer.route ? ` · ${offer.route}` : ""}
            {offer.airline ? ` · ${offer.airline}` : ""}
          </div>
        </div>
      </div>
      <div style={{ padding: "20px 36px 0" }}>
        {validity(offer.from, offer.to) && (
          <div style={{ marginBottom: 14, fontSize: 13, color: "#5d6e72" }}>{validity(offer.from, offer.to)}</div>
        )}
        {offer.options.map((o, i) => (
          <div
            key={i}
            style={{
              border: "1px solid #dfe9e4",
              borderRadius: 14,
              padding: "12px 16px",
              marginBottom: 12,
              background: "#f8fbf9",
            }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
              <b style={{ fontFamily: DISPLAY, fontSize: 17, color: "#0f4a35" }}>{o.name || `الاختيار ${i + 1}`}</b>
              <span style={{ fontSize: 12.5, color: "#5d6e72" }}>
                {o.stays.map((s) => `${s.city}: ${s.hotel} (${s.nights} ليلة)`).join("  ·  ")}
              </span>
            </div>
            {opts.prices ? (
              <div style={{ display: "grid", gridTemplateColumns: "repeat(3,1fr)", gap: 8, marginTop: 10 }}>
                {ROOM_KINDS.map((k) => (
                  <div key={k} style={{ textAlign: "center", padding: "8px 4px", borderRadius: 10, background: "#fff", border: "1px solid #e4ecec" }}>
                    <div style={{ fontSize: 12, color: "#5d6e72" }}>غرفة {ROOM_LABEL[k]}</div>
                    <div style={{ fontWeight: 800, fontSize: 16, color: "#0f4a35" }}>
                      {o.prices[k] ? formatMoney(o.prices[k] ?? 0, offer.currency) : "—"}
                    </div>
                  </div>
                ))}
              </div>
            ) : null}
          </div>
        ))}
        {!opts.prices && (
          <div style={{ padding: "12px 18px", borderRadius: 12, background: "#f5efe0", color: "#7a5d17", fontWeight: 700, marginBottom: 12 }}>
            الأسعار عند الطلب
          </div>
        )}
        {opts.prices && offer.childPrice ? (
          <div style={{ fontSize: 13, color: "#3b4b4f", marginBottom: 10 }}>
            سعر الطفل: <b>{formatMoney(offer.childPrice, offer.currency)}</b>
          </div>
        ) : null}
        {offer.includes.length > 0 && (
          <>
            <SectionTitle>البرنامج يشمل</SectionTitle>
            <ul style={{ margin: 0, padding: 0, listStyle: "none", display: "grid", gridTemplateColumns: "1fr 1fr", gap: "6px 18px", fontSize: 14 }}>
              {offer.includes.slice(0, 12).map((x) => (
                <li key={x} style={{ display: "flex", gap: 8 }}>
                  <span style={{ color: GOLD }}>✔</span>
                  {x}
                </li>
              ))}
            </ul>
          </>
        )}
        {offer.notes && <p style={{ marginTop: 12, fontSize: 12.5, color: "#5d6e72" }}>{offer.notes}</p>}
      </div>
      <Contact company={company} on={opts.brand} />
    </div>
  );
});
