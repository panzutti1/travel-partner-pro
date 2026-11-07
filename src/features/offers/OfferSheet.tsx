// «العروض»: the A4 offer sheets (hotel in three designs, and the Umrah / Hajj program) that sales send
// to customers. A fixed 794 × 1123 px page that renders on screen and is captured into the PDF.
// Costs never reach this file — only the selling prices typed in the studio.
import { forwardRef, useEffect, useState, type CSSProperties, type ReactNode } from "react";
import { dateAr } from "@/features/operations/model";
import { logoUrl, type Company } from "@/features/company/api";
import { AMENITY_LABEL } from "@/features/hotels/profile";
import { AMENITY_ICON } from "@/features/hotels/amenity-icons";
import { Sparkles } from "lucide-react";
import { ROOM_LABEL, ROOM_KINDS, type RoomKind } from "@/features/new-booking/program";
import { logoWithoutBackground } from "./pdf";

const FONT = "'Readex Pro Variable', 'Noto Sans Arabic', Tahoma, sans-serif";
const DISPLAY = "'Reem Kufi', 'Readex Pro Variable', 'Noto Sans Arabic', Tahoma, sans-serif";
const GOLD = "#C9A24B";
const TEAL = "#0e4a4c";

export type HotelDesign = "luxe" | "calm" | "bold";
export const DESIGNS: { key: HotelDesign; label: string; hint: string }[] = [
  { key: "luxe", label: "مجلة فاخرة", hint: "صورة كبيرة وشارة سعر ذهبية" },
  { key: "calm", label: "هادئ أنيق", hint: "كريمي وأخضر، بطاقات للغرف" },
  { key: "bold", label: "ملصق جريء", hint: "ألوان قوية وأسعار بأرقام كبيرة" },
];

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
  /** picture urls: first = hero, the rest = gallery */
  photos: string[];
  from: string;
  to: string;
  currency: string;
  mealPlan: string;
  rows: { label: string; price: number | null; photo: string | null }[];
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

const money = (n: number, cur: string) =>
  `${Math.round(n).toLocaleString("en-US")} ${cur === "EGP" ? "جنيه" : cur}`;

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
  display: "flex",
  flexDirection: "column",
};

function Img({ src, style }: { src: string | null | undefined; style: CSSProperties }) {
  if (!src)
    return <div style={{ ...style, background: "linear-gradient(135deg,#0f3b3f,#1c6b6a 55%,#d8b66a)" }} />;
  return <img src={src} alt="" crossOrigin="anonymous" style={{ ...style, objectFit: "cover" }} />;
}

/** The company logo with its flat background taken off, so it sits cleanly on any colour. */
function Logo({ company, height }: { company: Company; height: number }) {
  const url = logoUrl(company.logo_path);
  const [clean, setClean] = useState<string | null>(null);
  useEffect(() => {
    let off = false;
    setClean(null);
    if (url) void logoWithoutBackground(url).then((c) => !off && setClean(c));
    return () => {
      off = true;
    };
  }, [url]);
  if (!url) return null;
  return (
    <img
      src={clean ?? url}
      alt=""
      crossOrigin="anonymous"
      style={{ height, maxWidth: height * 3.2, objectFit: "contain" }}
    />
  );
}

/** Bottom bar: logo + name + contacts when branded, nothing identifying otherwise. */
function Footer({
  company,
  on,
  bg,
  tone = "#fff",
}: {
  company: Company;
  on: boolean;
  bg: string;
  tone?: string;
}) {
  if (!on) return <div style={{ height: 18, background: bg, flexShrink: 0 }} />;
  const contacts = [
    company.phone && `☎ ${company.phone}`,
    company.whatsapp && `واتساب ${company.whatsapp}`,
    company.email,
    company.website,
  ].filter(Boolean) as string[];
  return (
    <div
      style={{
        flexShrink: 0,
        background: bg,
        color: tone,
        padding: "16px 34px",
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        gap: 18,
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 12, minWidth: 0 }}>
        <Logo company={company} height={50} />
        <div>
          <div style={{ fontFamily: DISPLAY, fontSize: 20, fontWeight: 700 }}>{company.name}</div>
          {company.tagline && <div style={{ fontSize: 11.5, opacity: 0.85 }}>{company.tagline}</div>}
        </div>
      </div>
      <div style={{ textAlign: "end", fontSize: 14, lineHeight: 1.7, fontWeight: 600 }}>
        {contacts.map((x) => (
          <div key={x} dir="auto">
            {x}
          </div>
        ))}
        {company.address && <div style={{ fontSize: 11.5, opacity: 0.85 }}>{company.address}</div>}
      </div>
    </div>
  );
}

function BrandMark({ company, on }: { company: Company; on: boolean }) {
  if (!on) return null;
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 10, color: "#fff" }}>
      <Logo company={company} height={42} />
      <span style={{ fontFamily: DISPLAY, fontSize: 20, fontWeight: 700 }}>{company.name}</span>
    </div>
  );
}

const validity = (from: string, to: string) =>
  from && to ? `العرض ساري من ${dateAr(from)} إلى ${dateAr(to)}` : from ? `العرض ساري من ${dateAr(from)}` : "";

const priced = (o: HotelOffer) => o.rows.filter((r) => r.price !== null) as { label: string; price: number; photo: string | null }[];
const fromPrice = (o: HotelOffer) => {
  const p = priced(o).map((r) => r.price);
  return p.length ? Math.min(...p) : null;
};
const Stars = ({ n, size = 22 }: { n: number | null; size?: number }) =>
  n ? <div style={{ color: GOLD, fontSize: size, letterSpacing: 3 }}>{"★".repeat(n)}</div> : null;

function AmIcon({ k, size = 16, color }: { k: string; size?: number; color?: string }) {
  const Icon = AMENITY_ICON[k] ?? Sparkles;
  return <Icon width={size} height={size} strokeWidth={2} color={color} style={{ flexShrink: 0 }} />;
}

const Title = ({ children, color = TEAL }: { children: ReactNode; color?: string }) => (
  <h3
    style={{
      margin: "0 0 10px",
      fontFamily: DISPLAY,
      fontSize: 19,
      color,
      display: "flex",
      alignItems: "center",
      gap: 8,
    }}
  >
    <span style={{ width: 24, height: 3, background: GOLD, borderRadius: 2 }} />
    {children}
  </h3>
);

const Ask = ({ bg = "#f5efe0", color = "#7a5d17" }: { bg?: string; color?: string }) => (
  <div style={{ padding: "14px 18px", borderRadius: 12, background: bg, color, fontWeight: 700, textAlign: "center" }}>
    الأسعار عند الطلب
  </div>
);

// ------------------------------------------------------------------ design 1: luxe magazine
function Luxe({ offer, company, opts }: { offer: HotelOffer; company: Company; opts: OfferOptions }) {
  const gallery = offer.photos.slice(1, 5);
  const rows = priced(offer);
  const low = fromPrice(offer);
  return (
    <>
      <div style={{ position: "relative", height: 430, flexShrink: 0 }}>
        <Img src={offer.photos[0]} style={{ position: "absolute", inset: 0, width: "100%", height: "100%" }} />
        <div style={{ position: "absolute", inset: 0, background: "linear-gradient(180deg, rgba(5,28,30,.6) 0%, rgba(5,28,30,0) 35%, rgba(5,28,30,.88) 100%)" }} />
        <div style={{ position: "absolute", insetInline: 34, top: 24, display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <BrandMark company={company} on={opts.brand} />
          <span style={{ background: "rgba(255,255,255,.16)", color: "#fff", border: `1px solid ${GOLD}`, padding: "5px 16px", borderRadius: 999, fontWeight: 700, fontSize: 13 }}>
            عرض حصري
          </span>
        </div>
        <div style={{ position: "absolute", insetInline: 34, bottom: 30, color: "#fff", maxWidth: 520 }}>
          <Stars n={offer.stars} />
          <h1 style={{ margin: "4px 0 6px", fontFamily: DISPLAY, fontSize: 44, lineHeight: 1.15 }}>{offer.name}</h1>
          <div style={{ fontSize: 16, opacity: 0.95 }}>📍 {offer.place}</div>
        </div>
        {opts.prices && low !== null && (
          <div
            style={{
              position: "absolute",
              insetInlineEnd: 30,
              bottom: -54,
              width: 168,
              height: 168,
              borderRadius: "50%",
              background: `radial-gradient(circle at 30% 25%, #f1d78a, ${GOLD} 70%)`,
              border: "5px solid #fff",
              boxShadow: "0 8px 24px rgba(0,0,0,.28)",
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              justifyContent: "center",
              color: "#3a2a05",
              textAlign: "center",
              zIndex: 2,
            }}
          >
            <span style={{ fontSize: 13, fontWeight: 700 }}>ابتداءً من</span>
            <span style={{ fontSize: 32, fontWeight: 900, lineHeight: 1.1 }}>{Math.round(low).toLocaleString("en-US")}</span>
            <span style={{ fontSize: 13, fontWeight: 700 }}>جنيه / الليلة</span>
          </div>
        )}
      </div>

      <div style={{ flex: 1, padding: "24px 34px 14px", display: "flex", flexDirection: "column", gap: 14, minHeight: 0, overflow: "hidden" }}>
        {offer.highlights && (
          <div style={{ paddingInlineEnd: opts.prices && low !== null ? 190 : 0, fontSize: 15, fontWeight: 700, color: TEAL, minHeight: 36 }}>{offer.highlights}</div>
        )}
        {gallery.length > 0 && (
          <div style={{ display: "grid", gridTemplateColumns: `repeat(${gallery.length}, 1fr)`, gap: 10 }}>
            {gallery.map((g, i) => (
              <Img key={i} src={g} style={{ width: "100%", height: gallery.length > 2 ? 108 : 150, borderRadius: 12 }} />
            ))}
          </div>
        )}
        {offer.description && (
          <p style={{ margin: 0, fontSize: 13.5, lineHeight: 1.75, color: "#3b4b4f" }}>
            {offer.description.length > 300 ? `${offer.description.slice(0, 300)}…` : offer.description}
          </p>
        )}
        {offer.amenities.length > 0 && (
          <div>
            <Title>المميزات</Title>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "6px 20px" }}>
              {offer.amenities.slice(0, 10).map((k) => (
                <div key={k} style={{ display: "flex", gap: 9, alignItems: "center", fontSize: 13.5, background: "#f3f7f6", borderRadius: 8, padding: "4px 8px" }}>
                  <span style={{ width: 26, height: 26, borderRadius: "50%", background: TEAL, color: "#f1d78a", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                    <AmIcon k={k} size={15} />
                  </span>
                  {AMENITY_LABEL[k] ?? k}
                </div>
              ))}
            </div>
          </div>
        )}
        <div>
          <Title>أسعار الغرف{offer.mealPlan ? ` — ${offer.mealPlan}` : ""}</Title>
          {opts.prices && rows.length > 0 ? (
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 14 }}>
              <thead>
                <tr style={{ background: TEAL, color: "#fff" }}>
                  <th style={{ padding: "7px 12px", textAlign: "start" }}>نوع الغرفة</th>
                  <th style={{ padding: "7px 12px", textAlign: "end" }}>السعر / الليلة</th>
                </tr>
              </thead>
              <tbody>
                {rows.slice(0, 6).map((r, i) => (
                  <tr key={r.label} style={{ background: i % 2 ? "#fff" : "#f3f7f6" }}>
                    <td style={{ padding: "7px 12px", fontWeight: 600 }}>{r.label}</td>
                    <td style={{ padding: "7px 12px", textAlign: "end", fontWeight: 800, color: TEAL }}>{money(r.price, offer.currency)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <Ask />
          )}
        </div>
      </div>

      {validity(offer.from, offer.to) && (
        <div style={{ flexShrink: 0, margin: "0 18px 12px", padding: "10px 22px", background: `linear-gradient(90deg, ${GOLD}, #e7cd86, ${GOLD})`, color: "#3a2a05", fontWeight: 800, fontSize: 16, textAlign: "center", borderRadius: 8 }}>
          {validity(offer.from, offer.to)}
          {offer.notes ? ` · ${offer.notes}` : ""}
        </div>
      )}
      <Footer company={company} on={opts.brand} bg={`linear-gradient(90deg, ${TEAL}, #0a3335)`} />
    </>
  );
}

// ------------------------------------------------------------------ design 2: calm & elegant
function Calm({ offer, company, opts }: { offer: HotelOffer; company: Company; opts: OfferOptions }) {
  const rows = priced(offer);
  const cards = (rows.length ? rows : offer.rows).slice(0, 2);
  const spare = offer.photos.slice(1);
  return (
    <>
      <div style={{ position: "relative", height: 390, flexShrink: 0 }}>
        <Img src={offer.photos[0]} style={{ position: "absolute", inset: 0, width: "100%", height: "100%" }} />
        <div style={{ position: "absolute", inset: 0, background: "linear-gradient(180deg, rgba(0,0,0,.35), rgba(0,0,0,0) 40%)" }} />
        <div style={{ position: "absolute", insetInline: 34, top: 24 }}>
          <BrandMark company={company} on={opts.brand} />
        </div>
      </div>
      <div style={{ flex: 1, background: "#f7f1e3", padding: "22px 40px 12px", display: "flex", flexDirection: "column", gap: 14, minHeight: 0, overflow: "hidden", textAlign: "center" }}>
        <div>
          <Stars n={offer.stars} size={20} />
          <h1 style={{ margin: "2px 0 4px", fontFamily: DISPLAY, fontSize: 40, color: "#17432f" }}>{offer.name}</h1>
          <div style={{ display: "flex", alignItems: "center", gap: 12, justifyContent: "center", color: "#7a6a3a", fontSize: 14 }}>
            <span style={{ flex: 1, height: 1, background: GOLD }} />
            {offer.place}
            <span style={{ flex: 1, height: 1, background: GOLD }} />
          </div>
          {offer.highlights && <div style={{ marginTop: 6, fontSize: 14, color: "#4b5b4f" }}>{offer.highlights}</div>}
        </div>
        {offer.amenities.length > 0 && (
          <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "center", gap: 7 }}>
            {offer.amenities.slice(0, 10).map((k) => (
              <span key={k} style={{ display: "inline-flex", alignItems: "center", gap: 6, padding: "5px 14px", borderRadius: 999, background: "#e8efe6", color: "#17432f", fontSize: 12.5, fontWeight: 600 }}>
                <AmIcon k={k} size={15} color={GOLD} />
                {AMENITY_LABEL[k] ?? k}
              </span>
            ))}
          </div>
        )}
        {cards.length > 0 && (
          <div style={{ display: "grid", gridTemplateColumns: `repeat(${cards.length}, 1fr)`, gap: 14 }}>
            {cards.map((r, i) => (
              <div key={r.label} style={{ background: "#fff", borderRadius: 14, overflow: "hidden", boxShadow: "0 2px 10px rgba(0,0,0,.08)", textAlign: "start" }}>
                <Img src={r.photo ?? spare[i] ?? offer.photos[0]} style={{ width: "100%", height: 150 }} />
                <div style={{ padding: "10px 14px", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <b style={{ fontSize: 15 }}>{r.label}</b>
                  {opts.prices && r.price !== null ? (
                    <span style={{ color: "#17432f", fontWeight: 900, fontSize: 16 }}>
                      {money(r.price, offer.currency)}
                      <span style={{ fontSize: 10.5, color: "#7a8a80", fontWeight: 500 }}> / الليلة</span>
                    </span>
                  ) : null}
                </div>
              </div>
            ))}
          </div>
        )}
        {opts.prices && rows.length > 2 && (
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8, justifyContent: "center" }}>
            {rows.slice(2, 6).map((r) => (
              <span key={r.label} style={{ background: "#fff", border: `1px solid ${GOLD}`, borderRadius: 10, padding: "6px 14px", fontSize: 13.5 }}>
                {r.label}: <b>{money(r.price, offer.currency)}</b>
              </span>
            ))}
          </div>
        )}
        {!opts.prices && <Ask bg="#efe6cc" />}
        {offer.description && (
          <p style={{ margin: 0, fontSize: 13, lineHeight: 1.75, color: "#4b5b4f" }}>
            {offer.description.length > 260 ? `${offer.description.slice(0, 260)}…` : offer.description}
          </p>
        )}
        <div style={{ marginTop: "auto", fontSize: 14.5, color: "#17432f", fontWeight: 700 }}>
          {offer.mealPlan ? `${offer.mealPlan} · ` : ""}
          {validity(offer.from, offer.to)}
          {offer.notes ? ` · ${offer.notes}` : ""}
        </div>
      </div>
      <Footer company={company} on={opts.brand} bg="#17432f" />
    </>
  );
}

// ------------------------------------------------------------------ design 3: bold poster
function Bold({ offer, company, opts }: { offer: HotelOffer; company: Company; opts: OfferOptions }) {
  const rows = priced(offer);
  const thumbs = offer.photos.slice(1, 4);
  const low = fromPrice(offer);
  return (
    <>
      <div style={{ position: "relative", height: 440, flexShrink: 0 }}>
        <Img src={offer.photos[0]} style={{ position: "absolute", inset: 0, width: "100%", height: "100%" }} />
        <div style={{ position: "absolute", inset: 0, background: "linear-gradient(180deg, rgba(0,60,90,.55) 0%, rgba(0,60,90,0) 45%, rgba(0,40,60,.55) 100%)" }} />
        <div style={{ position: "absolute", top: 20, insetInlineStart: 24, transform: "rotate(-6deg)", background: "#c62828", color: "#fff", padding: "8px 26px", fontFamily: DISPLAY, fontSize: 26, fontWeight: 900, border: "3px solid #ffd54f", borderRadius: 6 }}>
          عرض خاص
        </div>
        <div style={{ position: "absolute", top: 22, insetInlineEnd: 26 }}>
          <BrandMark company={company} on={opts.brand} />
        </div>
        <div style={{ position: "absolute", insetInline: 30, bottom: 26, color: "#fff", textShadow: "0 3px 14px rgba(0,0,0,.55)" }}>
          <Stars n={offer.stars} size={20} />
          <h1 style={{ margin: "2px 0 6px", fontFamily: DISPLAY, fontSize: 46, lineHeight: 1.1, maxWidth: 480 }}>{offer.name}</h1>
          <span style={{ background: "rgba(255,255,255,.92)", color: "#0b4f6c", padding: "5px 16px", borderRadius: 999, fontWeight: 800, fontSize: 15, textShadow: "none" }}>
            📍 {offer.place}
          </span>
        </div>
        {opts.prices && low !== null && (
          <div style={{ position: "absolute", insetInlineEnd: 26, bottom: 24, width: 150, height: 150, borderRadius: "50%", background: "radial-gradient(circle at 30% 25%, #ef5350, #b71c1c)", border: "5px solid #ffd54f", color: "#fff", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", textAlign: "center", boxShadow: "0 8px 22px rgba(0,0,0,.35)", transform: "rotate(4deg)" }}>
            <span style={{ fontSize: 12.5, fontWeight: 700 }}>ابتداءً من</span>
            <span style={{ fontSize: 31, fontWeight: 900, lineHeight: 1.05 }}>{Math.round(low).toLocaleString("en-US")}</span>
            <span style={{ fontSize: 12.5, fontWeight: 700 }}>جنيه / الليلة</span>
          </div>
        )}
      </div>
      <div style={{ flex: 1, background: "linear-gradient(180deg,#fdf3dc,#f6e3b8)", padding: "18px 28px 10px", display: "flex", flexDirection: "column", gap: 14, minHeight: 0, overflow: "hidden" }}>
        {thumbs.length > 0 && (
          <div style={{ display: "grid", gridTemplateColumns: `repeat(${thumbs.length}, 1fr)`, gap: 10 }}>
            {thumbs.map((g, i) => (
              <Img key={i} src={g} style={{ width: "100%", height: 110, borderRadius: 16, border: "3px solid #fff" }} />
            ))}
          </div>
        )}
        <div>
          <div style={{ display: "inline-block", background: "#0b4f6c", color: "#fff", fontFamily: DISPLAY, fontSize: 20, padding: "4px 28px", borderRadius: 999, border: `2px solid ${GOLD}`, marginBottom: 10 }}>
            الأسعار{offer.mealPlan ? ` — ${offer.mealPlan}` : ""}
          </div>
          {opts.prices && rows.length > 0 ? (
            <div style={{ display: "grid", gridTemplateColumns: `repeat(${Math.min(rows.length, 4)}, 1fr)`, gap: 10 }}>
              {rows.slice(0, 4).map((r) => (
                <div key={r.label} style={{ background: "#fff", borderRadius: 14, overflow: "hidden", border: `2px solid ${GOLD}`, textAlign: "center" }}>
                  <div style={{ background: "#0b4f6c", color: "#fff", padding: "6px 4px", fontSize: 13.5, fontWeight: 700 }}>{r.label}</div>
                  <div style={{ padding: "10px 4px 8px", color: "#b71c1c", fontWeight: 900, fontSize: 25, lineHeight: 1 }}>
                    {Math.round(r.price).toLocaleString("en-US")}
                    <div style={{ fontSize: 11.5, color: "#555", fontWeight: 600, marginTop: 3 }}>جنيه / الليلة</div>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <Ask bg="#fff" />
          )}
        </div>
        {offer.amenities.length > 0 && (
          <div style={{ display: "grid", gridTemplateColumns: "repeat(4,1fr)", gap: 8 }}>
            {offer.amenities.slice(0, 8).map((k) => (
              <div key={k} style={{ background: "#fff", borderRadius: 10, padding: "8px 6px", textAlign: "center", fontSize: 12, fontWeight: 700, color: "#0b4f6c", display: "flex", flexDirection: "column", alignItems: "center", gap: 4 }}>
                <AmIcon k={k} size={22} color="#c62828" />
                {AMENITY_LABEL[k] ?? k}
              </div>
            ))}
          </div>
        )}
        <div style={{ marginTop: "auto", textAlign: "center", fontWeight: 800, color: "#7a1313", fontSize: 15 }}>
          {validity(offer.from, offer.to)}
          {offer.notes ? ` · ${offer.notes}` : ""}
        </div>
      </div>
      <Footer company={company} on={opts.brand} bg="linear-gradient(90deg,#0b4f6c,#0d6b7a)" />
    </>
  );
}

export const HotelOfferSheet = forwardRef<
  HTMLDivElement,
  { offer: HotelOffer; company: Company; opts: OfferOptions; design: HotelDesign }
>(function HotelOfferSheet({ offer, company, opts, design }, ref) {
  return (
    <div ref={ref} className="vx-paper" style={page}>
      {design === "calm" ? (
        <Calm offer={offer} company={company} opts={opts} />
      ) : design === "bold" ? (
        <Bold offer={offer} company={company} opts={opts} />
      ) : (
        <Luxe offer={offer} company={company} opts={opts} />
      )}
    </div>
  );
});

// ------------------------------------------------------------------ Umrah / Hajj program
export const ProgramOfferSheet = forwardRef<
  HTMLDivElement,
  { offer: ProgramOffer; company: Company; opts: OfferOptions }
>(function ProgramOfferSheet({ offer, company, opts }, ref) {
  return (
    <div ref={ref} className="vx-paper" style={page}>
      <div style={{ position: "relative", height: 300, flexShrink: 0 }}>
        <Img src={offer.photo} style={{ position: "absolute", inset: 0, width: "100%", height: "100%" }} />
        <div style={{ position: "absolute", inset: 0, background: "linear-gradient(180deg, rgba(5,32,22,.6) 0%, rgba(5,32,22,.15) 40%, rgba(5,32,22,.9) 100%)" }} />
        <div style={{ position: "absolute", insetInline: 34, top: 24 }}>
          <BrandMark company={company} on={opts.brand} />
        </div>
        <div style={{ position: "absolute", insetInline: 34, bottom: 24, color: "#fff" }}>
          <h1 style={{ margin: 0, fontFamily: DISPLAY, fontSize: 42, lineHeight: 1.15 }}>{offer.title}</h1>
          <div style={{ marginTop: 6, fontSize: 15, color: GOLD, fontWeight: 700 }}>
            {offer.days ? `${offer.days} يوم` : ""}
            {offer.nights ? ` · ${offer.nights} ليلة` : ""}
            {offer.route ? ` · ${offer.route}` : ""}
            {offer.airline ? ` · ${offer.airline}` : ""}
          </div>
        </div>
      </div>
      <div style={{ flex: 1, padding: "20px 34px 10px", minHeight: 0, overflow: "hidden" }}>
        {validity(offer.from, offer.to) && (
          <div style={{ marginBottom: 14, fontSize: 13.5, color: "#5d6e72", fontWeight: 600 }}>{validity(offer.from, offer.to)}</div>
        )}
        {offer.options.map((o, i) => (
          <div key={i} style={{ border: "1px solid #dfe9e4", borderRadius: 14, padding: "12px 16px", marginBottom: 12, background: "#f8fbf9" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 8 }}>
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
                    <div style={{ fontWeight: 800, fontSize: 16, color: "#0f4a35" }}>{o.prices[k] ? money(o.prices[k] ?? 0, offer.currency) : "—"}</div>
                  </div>
                ))}
              </div>
            ) : null}
          </div>
        ))}
        {!opts.prices && <Ask />}
        {opts.prices && offer.childPrice ? (
          <div style={{ fontSize: 13, color: "#3b4b4f", marginBottom: 10 }}>
            سعر الطفل: <b>{money(offer.childPrice, offer.currency)}</b>
          </div>
        ) : null}
        {offer.includes.length > 0 && (
          <>
            <Title color="#0f4a35">البرنامج يشمل</Title>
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
      <Footer company={company} on={opts.brand} bg="linear-gradient(90deg,#0f4a35,#0a3324)" />
    </div>
  );
});
