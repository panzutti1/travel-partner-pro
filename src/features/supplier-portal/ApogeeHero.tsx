// The portal's first screen (owner 2026-12-08: «… يكون ده الـ hero الأول … فيه لوجو الشركة واسم المورد وتوتال
// الرصيد مكان توتال الريفينيو», the «Apogee» hero prompt): a full-screen dark section with the looping nebula clip,
// the glass nav (company logo + name, section links, PDF + language), the supplier's name as the headline, and the
// glass stat card = «إجمالي الرصيد» (the PDF's net figure, cents dimmed) with its direction badge and a bar chart of
// the period's activity (booking cost + payments per slice of the period — the snapshot's own amounts). Every value
// below is the prompt's (sizes, paddings, radii, colours, delays); entrance = CSS keyframes with `forwards` only.
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { ChevronDown, Menu, X } from "lucide-react";
import { logoUrl } from "@/features/company/api";
import { readerBalance } from "./model";
import { activityBars, axisDays, splitMoney } from "./apogee-model";
import type { PortalSnapshot } from "./model";

type Lang = "ar" | "en";
const VIDEO =
  "https://d8j0ntlcm91z4.cloudfront.net/user_38xzZboKViGWJOttwIXH07lWA1P/hf_20260813_092641_de52eb87-daf2-41db-92cb-7a56eae012a5.mp4";

const A = {
  summary: ["ملخص الحساب", "Summary"],
  bookings: ["الحجوزات", "Bookings"],
  payments: ["المدفوعات", "Payments"],
  comments: ["التعليقات", "Comments"],
  pdf: ["تحميل PDF", "Download PDF"],
  note: ["اكتب ملاحظة", "Write a note"],
  lang: ["English", "عربي"],
  statement: ["كشف حساب مورد", "Supplier account statement"],
  issued: ["صادر", "Issued"],
  validTill: ["صالح حتى", "valid until"],
  total: ["إجمالي الرصيد", "Total balance"],
  cost: ["التكلفة", "Cost"],
  paid: ["المدفوع لكم", "Paid to you"],
} as const satisfies Record<string, readonly [string, string]>;
/** the customer's words where they differ */
const AC = {
  statement: ["كشف حساب عميل", "Customer account statement"],
  cost: ["قيمة الحجوزات", "Bookings"],
  paid: ["المدفوع", "Paid"],
} as const satisfies Partial<Record<keyof typeof A, readonly [string, string]>>;

export type HeroTarget = "summary" | "bookings" | "payments" | "comments";

const day = (d: string, lang: Lang) =>
  d
    ? new Date(d.length > 10 ? d : `${d}T00:00:00`).toLocaleDateString(
        lang === "ar" ? "ar-EG" : "en-GB",
        {
          day: "numeric",
          month: "long",
          year: "numeric",
        },
      )
    : "—";
const fmt0 = (n: number) =>
  new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(
    Math.abs(n),
  );

function Animate({
  children,
  delay = 0,
  className = "",
  direction = "up",
}: {
  children: ReactNode;
  delay?: number;
  className?: string;
  direction?: "up" | "down" | "left" | "right" | "scale";
}) {
  const cls = {
    up: "ap-fade-up",
    down: "ap-fade-down",
    left: "ap-fade-left",
    right: "ap-fade-right",
    scale: "ap-fade-scale",
  }[direction];
  return (
    <div className={`ap-o0 ${cls} ${className}`} style={{ animationDelay: `${delay}ms` }}>
      {children}
    </div>
  );
}

export function ApogeeHero({
  snap,
  expires,
  lang,
  setLang,
  onPdf,
  pdfBusy,
  go,
}: {
  snap: PortalSnapshot;
  expires: string;
  lang: Lang;
  setLang: (l: Lang) => void;
  onPdf: () => void;
  pdfBusy: boolean;
  go: (to: HeroTarget) => void;
}) {
  // a customer's link reads with his words (owner 2026-12-08)
  const cust = snap.side === "customer";
  const t = (k: keyof typeof A) =>
    (cust && k in AC ? AC[k as keyof typeof AC] : A[k])[lang === "ar" ? 0 : 1];
  // the supplier reads this card: his balance, his sign (owner 2026-12-08) — plus = due to him
  const co = (snap.company.name || snap.company.name_en).trim();
  const bal = readerBalance(snap, co);
  // no sign on his papers: the badge under it says which way (owner 2026-12-08)
  const [whole, cents] = splitMoney(Math.abs(bal.value));
  const badge = bal[lang];
  const bars = useMemo(() => activityBars(snap, 32), [snap]);
  const axis = useMemo(() => axisDays(snap.period.from, snap.period.to, 5), [snap]);
  const links: [HeroTarget, string][] = [
    ["summary", t("summary")],
    ["bookings", t("bookings")],
    ["payments", t("payments")],
    ["comments", t("comments")],
  ];

  return (
    <section className="ap" aria-label={t("statement")}>
      <style>{APOGEE_CSS}</style>
      <video className="ap-video" src={VIDEO} autoPlay loop muted playsInline aria-hidden="true" />
      <div className="ap-content">
        <Nav
          snap={snap}
          links={links}
          go={go}
          onPdf={onPdf}
          pdfBusy={pdfBusy}
          t={t}
          lang={lang}
          setLang={setLang}
        />

        <div className="ap-row">
          <div className="ap-inner">
            <div className="ap-copy">
              <Animate delay={300} direction="up">
                <h1 className="ap-h1">{snap.party.name}</h1>
              </Animate>
              <Animate delay={500} direction="up">
                <p className="ap-sub">
                  {t("statement")} <span dir="ltr">{snap.number}</span> · {t("issued")}{" "}
                  {day(snap.issued, lang)} · {t("validTill")} {day(expires, lang)}
                </p>
              </Animate>
              <Animate delay={700} direction="up">
                <div className="ap-ctas">
                  <button
                    type="button"
                    className="ap-cta ap-cta-light"
                    onClick={onPdf}
                    disabled={pdfBusy}
                  >
                    {pdfBusy ? "…" : t("pdf")}
                  </button>
                  <button
                    type="button"
                    className="ap-cta ap-cta-line"
                    onClick={() => go("comments")}
                  >
                    {t("note")}
                  </button>
                </div>
              </Animate>
            </div>

            <Animate delay={900} direction="scale" className="ap-card-wrap">
              <div className="ap-card">
                <p className="ap-label">{t("total")}</p>
                <p className="ap-amount" dir="ltr">
                  <span className="ap-big">
                    {snap.currency} {whole}
                  </span>
                  <span className="ap-big ap-dim">{cents}</span>
                </p>
                <div className="ap-delta">
                  <span className={`ap-badge ap-due-${bal.due}`}>{badge}</span>
                  <span className="ap-cap">
                    {t("cost")} <span dir="ltr">{fmt0(snap.totals.total)}</span> · {t("paid")}{" "}
                    <span dir="ltr">{fmt0(snap.totals.paid)}</span>
                  </span>
                </div>
                <div className="ap-chart" dir="ltr">
                  <div className="ap-bars">
                    {bars.map((b, i) => (
                      <div
                        key={i}
                        className="ap-bar"
                        title={b.title}
                        style={{
                          height: `${b.pct}%`,
                          backgroundColor: b.empty ? "rgba(255,255,255,0.1)" : "white",
                          animationDelay: `${1100 + i * 30}ms`,
                        }}
                      />
                    ))}
                  </div>
                  <div className="ap-grid">
                    {[0, 1, 2, 3, 4].map((i) => (
                      <div key={i} className="ap-gl" style={{ left: `${((i + 1) / 5) * 100}%` }} />
                    ))}
                  </div>
                  <div className="ap-axis">
                    {axis.map((d, i) => (
                      <span key={i} style={{ opacity: i >= 3 ? 0.4 : 1 }}>
                        {d}
                      </span>
                    ))}
                  </div>
                </div>
              </div>
            </Animate>
          </div>
        </div>
      </div>
    </section>
  );
}

function Nav({
  snap,
  links,
  go,
  onPdf,
  pdfBusy,
  t,
  lang,
  setLang,
}: {
  snap: PortalSnapshot;
  links: [HeroTarget, string][];
  go: (to: HeroTarget) => void;
  onPdf: () => void;
  pdfBusy: boolean;
  t: (k: keyof typeof A) => string;
  lang: Lang;
  setLang: (l: Lang) => void;
}) {
  const [isOpen, setIsOpen] = useState(false);
  useEffect(() => {
    document.body.style.overflow = isOpen ? "hidden" : "";
    return () => {
      document.body.style.overflow = "";
    };
  }, [isOpen]);
  const logo = logoUrl(snap.company.logo_path);
  const pick = (to: HeroTarget) => {
    setIsOpen(false);
    go(to);
  };
  const flip = () => setLang(lang === "ar" ? "en" : "ar");

  return (
    <>
      <nav className="ap-nav">
        <Animate delay={0} direction="down">
          <div className="ap-logo">
            {logo ? (
              <img src={logo} alt="" className="ap-logo-img" />
            ) : (
              <svg
                width="28"
                height="28"
                viewBox="0 0 256 256"
                fill="none"
                className="ap-logo-svg"
                aria-hidden="true"
              >
                <path
                  fill="white"
                  d="M 256 256 L 178 256 C 150.386 256 128 233.614 128 206 L 128 256 L 0 256 L 0 192 C 0 156.654 28.654 128 64 128 C 99.346 128 128 156.654 128 192 L 128 128 L 256 128 Z M 78 0 C 105.614 0 128 22.386 128 50 L 128 0 L 256 0 L 256 64 C 256 99.346 227.346 128 192 128 C 156.654 128 128 99.346 128 64 L 128 128 L 0 128 L 0 0 Z"
                />
              </svg>
            )}
            <span className="ap-word">{snap.company.name_en || snap.company.name}</span>
          </div>
        </Animate>

        <Animate delay={100} direction="down" className="ap-lg">
          <div className="ap-pill">
            {links.map(([k, label], i) => (
              <button
                key={k}
                type="button"
                className={`ap-link${i === 0 ? " ap-link-first" : ""}`}
                onClick={() => go(k)}
              >
                {label}
                {i === 0 && <ChevronDown className="ap-chev" />}
              </button>
            ))}
          </div>
        </Animate>

        <Animate delay={200} direction="down" className="ap-lg">
          <div className="ap-auth">
            <button type="button" className="ap-login" onClick={flip}>
              {t("lang")}
            </button>
            <button type="button" className="ap-demo" onClick={onPdf} disabled={pdfBusy}>
              {t("pdf")}
            </button>
          </div>
        </Animate>

        <Animate delay={100} direction="down" className="ap-sm">
          <button
            type="button"
            className="ap-burger"
            onClick={() => setIsOpen(!isOpen)}
            aria-label="Toggle menu"
          >
            <div className="ap-burger-in">
              <Menu className={`ap-ico ${isOpen ? "ap-ico-off" : ""}`} />
              <X className={`ap-ico ${isOpen ? "" : "ap-ico-off ap-ico-x"}`} />
            </div>
          </button>
        </Animate>
      </nav>

      <div className={`ap-menu ap-sm-only ${isOpen ? "ap-open" : ""}`}>
        <div className="ap-backdrop" onClick={() => setIsOpen(false)} />
        <div className="ap-panel">
          <div className="ap-panel-links">
            {links.map(([k, label], i) => (
              <a
                key={k}
                href={`#${k}`}
                className="ap-panel-link"
                style={{ transitionDelay: isOpen ? `${100 + i * 50}ms` : "0ms" }}
                onClick={(e) => {
                  e.preventDefault();
                  pick(k);
                }}
              >
                {label}
                {i === 0 && <ChevronDown className="ap-chev16" />}
              </a>
            ))}
          </div>
          <div className="ap-divider" />
          <div className="ap-panel-ctas" style={{ transitionDelay: isOpen ? "350ms" : "0ms" }}>
            <button
              type="button"
              className="ap-panel-demo"
              onClick={() => {
                setIsOpen(false);
                onPdf();
              }}
              disabled={pdfBusy}
            >
              {t("pdf")}
            </button>
            <button type="button" className="ap-panel-login" onClick={flip}>
              {t("lang")}
            </button>
          </div>
        </div>
      </div>
    </>
  );
}

const EASE = "cubic-bezier(0.16, 1, 0.3, 1)";
const SNAP = "cubic-bezier(0.32,0.72,0,1)";
export const APOGEE_CSS = `
.ap{position:relative;width:100vw;height:100vh;height:100svh;overflow:hidden;background:#080A19;
  margin-inline:calc(50% - 50vw);margin-top:-18px;margin-bottom:18px;color:#fff;
  font-family:'Suisse Intl',"IBM Plex Sans Arabic","Cairo",-apple-system,BlinkMacSystemFont,sans-serif;
  -webkit-font-smoothing:antialiased;-moz-osx-font-smoothing:grayscale}
.ap *{box-sizing:border-box}
:where(.ap button){font:inherit;cursor:pointer;background:none;border:0;color:inherit}
.ap-video{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}
.ap-content{position:relative;z-index:10;height:100%;display:flex;flex-direction:column}
@keyframes ap-fade-up{from{opacity:0;transform:translateY(24px)}to{opacity:1;transform:translateY(0)}}
@keyframes ap-fade-down{from{opacity:0;transform:translateY(-16px)}to{opacity:1;transform:translateY(0)}}
@keyframes ap-fade-left{from{opacity:0;transform:translateX(-20px)}to{opacity:1;transform:translateX(0)}}
@keyframes ap-fade-right{from{opacity:0;transform:translateX(20px)}to{opacity:1;transform:translateX(0)}}
@keyframes ap-fade-scale{from{opacity:0;transform:scale(0.92)}to{opacity:1;transform:scale(1)}}
@keyframes ap-bar-grow{from{transform:scaleY(0);opacity:0}to{transform:scaleY(1);opacity:1}}
.ap-o0{opacity:0}
.ap-fade-up{animation:ap-fade-up .8s ${EASE} forwards}
.ap-fade-down{animation:ap-fade-down .7s ${EASE} forwards}
.ap-fade-left{animation:ap-fade-left .8s ${EASE} forwards}
.ap-fade-right{animation:ap-fade-right .8s ${EASE} forwards}
.ap-fade-scale{animation:ap-fade-scale .9s ${EASE} forwards}
/* nav */
.ap-nav{width:100%;max-width:1800px;margin:0 auto;padding:20px 20px 0;display:flex;align-items:center;justify-content:space-between;position:relative;z-index:50}
.ap-logo{display:flex;align-items:center;gap:10px}
.ap-logo-svg{width:28px;height:28px}
.ap-logo-img{height:28px;width:auto;max-width:120px;object-fit:contain}
.ap-word{font-size:22px;font-weight:450;line-height:1;letter-spacing:-0.02em}
.ap-lg{display:none}
.ap-pill{height:52px;padding:0 24px;display:flex;align-items:center;gap:30px;background:rgba(10,7,7,0.35);border-radius:11px;
  backdrop-filter:blur(17px);-webkit-backdrop-filter:blur(17px)}
.ap-link{color:rgba(255,255,255,.8)!important;font-size:14px;font-weight:450;line-height:14px;transition:color .15s;white-space:nowrap}
.ap-link:hover{color:#fff!important}
.ap-link-first{display:flex;align-items:center;gap:5px}
.ap-chev{width:10px;height:10px;opacity:.8}
.ap-auth{height:52px;padding:3px;background:rgba(0,0,0,0.35);border-radius:13px;backdrop-filter:blur(17px);-webkit-backdrop-filter:blur(17px);
  display:flex;align-items:center;gap:5px}
.ap-login{height:46px;padding:0 24px;border-radius:11px;font-size:14px;font-weight:450;line-height:14px;transition:background-color .15s}
.ap-login:hover{background:rgba(255,255,255,.05)!important}
.ap-demo{height:46px;padding:0 24px;background:#E9E9E9!important;border-radius:11px;color:#0A0707!important;font-size:14px;font-weight:450;line-height:14px;transition:background-color .15s}
.ap-demo:hover{background:#fff!important}
.ap-burger{width:44px;height:44px;display:flex;align-items:center;justify-content:center;border-radius:11px;background:rgba(10,7,7,0.35)!important;
  backdrop-filter:blur(17px);-webkit-backdrop-filter:blur(17px);transition:background-color .15s}
.ap-burger:hover{background:rgba(255,255,255,.1)!important}
.ap-burger-in{position:relative;width:20px;height:20px}
.ap-ico{position:absolute;inset:0;width:20px;height:20px;color:#fff;transition:all .3s ease-out;opacity:1;transform:rotate(0) scale(1)}
.ap-ico-off{opacity:0;transform:rotate(90deg) scale(.75)}
.ap-ico-off.ap-ico-x{transform:rotate(-90deg) scale(.75)}
/* mobile menu */
.ap-menu{position:fixed;inset:0;z-index:40;transition:all .5s ${SNAP};visibility:hidden}
.ap-menu.ap-open{visibility:visible}
.ap-backdrop{position:absolute;inset:0;background:rgba(8,10,25,.9);backdrop-filter:blur(24px);-webkit-backdrop-filter:blur(24px);transition:opacity .5s;opacity:0}
.ap-open .ap-backdrop{opacity:1}
.ap-panel{position:absolute;top:76px;left:16px;right:16px;background:rgba(17,16,15,0.6);backdrop-filter:blur(30px);-webkit-backdrop-filter:blur(30px);
  border-radius:20px;border:1px solid rgba(255,255,255,.06);padding:24px;transition:all .5s ${SNAP};transform-origin:top;
  opacity:0;transform:translateY(-16px) scale(.97);color:#fff;font-family:'Suisse Intl',"IBM Plex Sans Arabic","Cairo",sans-serif}
.ap-open .ap-panel{opacity:1;transform:translateY(0) scale(1)}
.ap-panel-links{display:flex;flex-direction:column;gap:4px}
.ap-panel-link{display:flex;align-items:center;justify-content:space-between;padding:16px;border-radius:12px;color:rgba(255,255,255,.9);
  font-size:18px;font-weight:450;text-decoration:none;transition:all .3s;opacity:0;transform:translateX(-12px)}
.ap-panel-link:hover{background:rgba(255,255,255,.06)}
.ap-open .ap-panel-link{opacity:1;transform:translateX(0)}
.ap-chev16{width:16px;height:16px;opacity:.5}
.ap-divider{height:1px;background:rgba(255,255,255,.1);margin:20px 0}
.ap-panel-ctas{display:flex;flex-direction:column;gap:12px;transition:all .3s;opacity:0;transform:translateY(8px)}
.ap-open .ap-panel-ctas{opacity:1;transform:translateY(0)}
.ap-panel-demo,.ap-panel-login{width:100%;height:50px;border-radius:12px;font-size:15px;font-weight:450;font-family:inherit;cursor:pointer;transition:background-color .15s}
.ap-panel-demo{background:#E9E9E9;color:#0A0707;border:0}.ap-panel-demo:hover{background:#fff}
.ap-panel-login{background:none;border:1px solid rgba(255,255,255,.3);color:#fff}.ap-panel-login:hover{background:rgba(255,255,255,.05)}
/* hero body */
.ap-row{flex:1;display:flex;align-items:center;padding:32px 0}
.ap-inner{width:100%;max-width:1800px;margin:0 auto;padding:0 20px;display:flex;flex-direction:column;gap:40px}
.ap-copy{max-width:593px}
.ap-h1{color:#fff;font-size:36px;font-weight:400;line-height:0.95;margin:0 0 20px}
[dir=rtl] .ap-h1{line-height:1.2}
.ap-sub{color:rgba(255,255,255,.8);font-size:16px;font-weight:450;line-height:1.3;max-width:370px;margin:0 0 28px}
.ap-ctas{display:flex;flex-wrap:wrap;gap:12px}
.ap-cta{height:46px;padding:0 20px;border-radius:12px;font-size:14px;font-weight:450;line-height:15.5px;transition:opacity .15s;white-space:nowrap}
.ap-cta-light{background:#E9E9E9!important;color:#0A0707!important}.ap-cta-light:hover{opacity:.9}
.ap-cta-line{border:1px solid #fff!important;color:#fff}.ap-cta-line:hover{opacity:.8}
.ap-card-wrap{width:100%;max-width:405px;margin:0 auto}
.ap-card{width:100%;border-radius:24px;background:rgba(17,16,15,0.35);backdrop-filter:blur(20px);-webkit-backdrop-filter:blur(20px);padding:20px 20px 20px}
.ap-label{color:#fff;font-size:16px;font-weight:450;line-height:20px;margin:0 0 12px}
.ap-amount{margin:0 0 8px;text-align:start}
[dir=rtl] .ap-amount{text-align:end}
.ap-big{color:#fff;font-size:28px;font-weight:450;line-height:1;font-variant-numeric:tabular-nums}
.ap-dim{color:rgba(255,255,255,.2)}
.ap-delta{display:flex;align-items:center;gap:10px;margin-bottom:24px;flex-wrap:wrap}
.ap-badge{padding:7px 6px;background:rgba(255,255,255,.2);border-radius:6px;color:#fff;font-size:12px;font-weight:450;line-height:14px}
.ap-badge.ap-due-supplier{background:rgba(120,220,160,.22);color:#b8f0cc}
.ap-badge.ap-due-company{background:rgba(255,170,120,.22);color:#ffd2b3}
.ap-cap{color:rgba(255,255,255,.8);font-size:12px;font-weight:450;line-height:14px;opacity:.7}
.ap-chart{position:relative}
.ap-bars{display:flex;align-items:flex-end;gap:1.5px;height:80px}
.ap-bar{flex:1;border-radius:.5px;transform-origin:bottom;animation:ap-bar-grow .6s ${EASE} forwards;opacity:0}
.ap-grid{position:absolute;inset:0;pointer-events:none}
.ap-gl{position:absolute;top:0;bottom:0;width:1px;background:rgba(255,255,255,.1)}
.ap-axis{display:flex;justify-content:space-between;margin-top:12px}
.ap-axis span{font-size:9px;font-weight:450;line-height:10px;color:rgba(255,255,255,.8)}
.ap-sm-only{}
@media (min-width:640px){
  .ap-nav{padding:30px 32px 0}
  .ap-logo-svg{width:32px;height:32px}.ap-logo-img{height:32px}
  .ap-word{font-size:26px}
  .ap-inner{padding:0 32px}
  .ap-h1{font-size:52px;margin-bottom:32px}
  .ap-sub{font-size:18px;margin-bottom:40px}
  .ap-ctas{gap:16px}
  .ap-cta{height:51px;padding:0 27px;font-size:15.5px}
  .ap-card{border-radius:33px;padding:32px 32px 24px}
  .ap-label{font-size:20px;margin-bottom:16px}
  .ap-amount{margin-bottom:12px}
  .ap-big{font-size:46px}
  .ap-delta{margin-bottom:32px}
  .ap-badge,.ap-cap{font-size:14px}
  .ap-bars{height:100px}
  .ap-axis span{font-size:10px}
  .ap-panel{top:86px;left:24px;right:24px;padding:32px}
}
@media (min-width:768px){
  .ap-nav{padding-left:82px;padding-right:82px}
  .ap-inner{padding:0 82px}
  .ap-h1{font-size:64px}
  .ap-sub{font-size:20px}
}
@media (min-width:1024px){
  .ap-lg{display:block}
  .ap-sm,.ap-sm-only{display:none}
  .ap-inner{flex-direction:row;align-items:center;justify-content:space-between;gap:48px}
  .ap-card-wrap{margin:0}
  .ap-h1{font-size:72px}
}
@media (prefers-reduced-motion:reduce){
  .ap-o0{opacity:1}.ap-fade-up,.ap-fade-down,.ap-fade-left,.ap-fade-right,.ap-fade-scale,.ap-bar{animation:none!important;opacity:1}
  .ap-video{display:none}
}
`;
