// The portal's one-screen hero (owner 2026-12-08: «design dah mash 3agbni … 3amlo zay el prompt bazabt», the
// «trail dashboard hero» prompt): ONE 1440×900 frame that covers the viewport (`--u = max(100vw/1440, 100vh/900)`),
// cream glass widgets at fixed frame coordinates over the picture, Inter Tight + JetBrains Mono, «::» labels, amber
// accents, no shadows. The widgets carry the statement's own figures (the PDF's): standing, activity, the
// reconciliation steps, the bookings, the payments — nothing is computed anew. Phones (≤ 820 px): the picture on
// the top 62 %, then the same widgets stacked.
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  Asterisk,
  CalendarDays,
  ChevronUp,
  Download,
  FileText,
  Globe,
  Hash,
  Mountain,
  Search,
  ShieldCheck,
  Star,
  Wallet,
} from "lucide-react";
import { logoUrl } from "@/features/company/api";
import { portalBookings, type PortalSnapshot } from "./model";
import { chartSteps, dotsAlong, fitPx, gaugeShare } from "./hero-model";

type Lang = "ar" | "en";
const H = {
  portal: ["بوابة المورد", "Supplier portal"],
  back: ["رجوع", "Back"],
  statement: ["كشف حساب مورد", "Supplier statement"],
  hey: ["أهلاً", "Hey"],
  search: ["ابحث برقم الحجز أو الاسم", "Search by anything"],
  validTill: ["صالح حتى", "Valid until"],
  left: ["متبقي", "left"],
  days: ["أيام", "days"],
  hours: ["ساعة", "hours"],
  bookings: ["الحجوزات", "Bookings"],
  booking: ["حجز", "bookings"],
  from: ["من", "From"],
  to: ["إلى", "To"],
  pdf: ["تحميل PDF", "Download PDF"],
  pages: ["كشف الحساب كامل", "Full statement"],
  movement: ["حركة الحساب", "Account movement"],
  closing: ["الرصيد الختامي", "Closing balance"],
  charges: ["مستحق", "Due"],
  paid: ["مدفوع", "Paid"],
  tabBookings: ["الحجوزات", "Bookings"],
  tabBalance: ["الرصيد", "Balance"],
  tabPayments: ["المدفوعات", "Payments"],
  tabAll: ["التفاصيل", "Details"],
  balance: ["الرصيد", "Balance"],
  issued: ["حتى", "As of"],
  net: ["الصافي", "Net"],
  owesUs: ["عليه لنا", "Owed by you"],
  weOwe: ["علينا له", "Owed to you"],
  insurance: ["التأمين", "Insurance"],
  paidSup: ["المدفوع للمورد", "Paid to supplier"],
  activity: ["النشاط", "Activity"],
  count: ["عدد الحجوزات", "Bookings"],
  cost: ["إجمالي التكلفة", "Total cost"],
  remaining: ["المتبقي", "Outstanding"],
  note: ["اكتب ملاحظة", "Write a note"],
} as const satisfies Record<string, readonly [string, string]>;

const fmt = (n: number) =>
  new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(
    Math.abs(n) < 0.005 ? 0 : n,
  );
const day = (d: string, lang: Lang) =>
  d
    ? new Date(d.length > 10 ? d : `${d}T00:00:00`).toLocaleDateString(
        lang === "ar" ? "ar-EG" : "en-GB",
        {
          day: "numeric",
          month: "short",
          year: "numeric",
        },
      )
    : "—";
const short = (d: string) => (d ? d.split("-").reverse().join("/") : "—");
const reduced = () =>
  typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

export function PortalHero({
  snap,
  expires,
  lang,
  setLang,
  onSearch,
  onPdf,
  pdfBusy,
  onDetails,
  onNote,
}: {
  snap: PortalSnapshot;
  expires: string;
  lang: Lang;
  setLang: (l: Lang) => void;
  onSearch: (q: string) => void;
  onPdf: () => void;
  pdfBusy: boolean;
  onDetails: (part: "bookings" | "payments" | "all") => void;
  onNote: () => void;
}) {
  const t = (k: keyof typeof H) => H[k][lang === "ar" ? 0 : 1];
  const cur = snap.currency;
  const root = useRef<HTMLElement>(null);
  const logo = logoUrl(snap.company.logo_path);
  const msLeft = new Date(expires).getTime() - Date.now();
  const leftText =
    msLeft > 86_400_000
      ? `${t("left")} ${Math.ceil(msLeft / 86_400_000)} ${t("days")}`
      : `${t("left")} ${Math.max(1, Math.ceil(msLeft / 3_600_000))} ${t("hours")}`;
  const firstName = snap.party.name.split(/\s+/)[0] ?? snap.party.name;
  const titleSize = Math.min(
    96,
    Math.round(96 * Math.min(1, 20 / Math.max(1, snap.party.name.length))),
  );
  const [q, setQ] = useState("");
  const [tab, setTab] = useState<"bookings" | "balance" | "payments">("balance");
  const bookings = useMemo(() => portalBookings(snap.register), [snap]);
  const share = gaugeShare(snap.totals.paid, snap.totals.total);
  const netAbs = fmt(Math.abs(snap.standing.net));
  const [shown, setShown] = useState(() => (reduced() ? Math.abs(snap.standing.net) : 0));

  // entrance: one Web Animations timeline (~2.8 s); the gauge number counts up
  useEffect(() => {
    const el = root.current;
    if (!el || reduced() || typeof el.animate !== "function") {
      setShown(Math.abs(snap.standing.net));
      return;
    }
    const q = <T extends Element>(s: string) => Array.from(el.querySelectorAll<T>(s));
    const ease = "cubic-bezier(.2,.7,.2,1)";
    const run = (s: string, kf: Keyframe[], delay: number, dur = 700, step = 0) =>
      q<HTMLElement>(s).forEach((n, i) =>
        n.animate(kf, { duration: dur, delay: delay + i * step, easing: ease, fill: "backwards" }),
      );
    run(
      ".hx-top",
      [
        { opacity: 0, transform: "translateY(-18px)" },
        { opacity: 1, transform: "none" },
      ],
      0,
      600,
      90,
    );
    run(".hx-crumb", [{ opacity: 0 }, { opacity: 1 }], 250, 600);
    run(
      ".hx-title",
      [
        { opacity: 0, transform: "translateY(26px)", filter: "blur(10px)" },
        { opacity: 1, transform: "none", filter: "blur(0)" },
      ],
      350,
      1000,
    );
    run(
      ".hx-chip",
      [
        { opacity: 0, transform: "translateY(10px)" },
        { opacity: 1, transform: "none" },
      ],
      800,
      500,
      90,
    );
    run(
      ".hx-side",
      [
        { opacity: 0, transform: "translateX(var(--hx-in))" },
        { opacity: 1, transform: "none" },
      ],
      500,
      900,
      180,
    );
    run(
      ".hx-bottom",
      [
        { opacity: 0, transform: "translateY(40px)" },
        { opacity: 1, transform: "none" },
      ],
      900,
      800,
      140,
    );
    q<SVGPathElement>(".hx-draw").forEach((p, i) => {
      const len = p.getTotalLength();
      p.style.strokeDasharray = `${len}`;
      p.animate([{ strokeDashoffset: len }, { strokeDashoffset: 0 }], {
        duration: 1300,
        delay: 1500 + i * 150,
        easing: ease,
        fill: "backwards",
      }).onfinish = () => {
        p.style.strokeDasharray = "";
      };
    });
    const target = Math.abs(snap.standing.net);
    const t0 = performance.now() + 1100;
    let raf = 0;
    const tick = (now: number) => {
      const k = Math.min(1, Math.max(0, (now - t0) / 1400));
      setShown(target * (1 - Math.pow(1 - k, 3)));
      if (k < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [snap]);

  const shownText = fmt(shown);
  return (
    <section ref={root} className="hx" aria-label={t("statement")}>
      <style>{HERO_CSS}</style>
      <div className="hx-frame">
        {/* header */}
        <div className="hx-head">
          <div className="hx-top hx-logo" title={snap.company.name}>
            {logo ? <img src={logo} alt="" /> : <Asterisk />}
          </div>
          <div className="hx-top hx-user">
            <span className="hx-dots">::</span>
            <span className="hx-name">{snap.party.name}</span>
            <span className="hx-ring" aria-hidden="true" />
            <button
              type="button"
              className="hx-lang"
              onClick={() => setLang(lang === "ar" ? "en" : "ar")}
              aria-label="language"
            >
              <Globe /> {lang === "ar" ? "EN" : "ع"}
            </button>
          </div>
        </div>
        <div className="hx-crumb">
          <span className="hx-back">‹ {snap.company.name_en || snap.company.name}</span>
          <span>
            {t("portal")} / {t("statement")} / <span dir="ltr">{snap.number}</span> /
          </span>
        </div>
        <h1 className="hx-title" style={{ ["--hx-ts" as string]: titleSize }}>
          {snap.party.name}
        </h1>
        <div className="hx-chips">
          <span className="hx-chip">
            <i className="disc">
              <Star />
            </i>
            <span dir="ltr">{snap.party.code}</span>
            {snap.kind && <> · {snap.kind}</>}
          </span>
          {snap.place && (
            <span className="hx-chip">
              <Mountain className="glyph" />
              {snap.place}
            </span>
          )}
          <span className="hx-chip">
            <CalendarDays className="glyph" />
            {t("validTill")} {day(expires, lang)} · {leftText}
          </span>
          <button type="button" className="hx-chip hx-chip-btn" onClick={onNote}>
            {t("note")}
          </button>
        </div>

        {/* search */}
        <div className="hx-card hx-bottom hx-search">
          <div className="hx-hey">
            {t("hey")}
            {lang === "ar" ? "، " : ", "}
            {firstName}!
          </div>
          <div className="hx-where">
            {t("statement")} · <span dir="ltr">{cur}</span> <ChevronUp className="up" />
          </div>
          <form
            className="hx-field"
            onSubmit={(e) => {
              e.preventDefault();
              onSearch(q);
            }}
          >
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder={t("search")}
              aria-label={t("search")}
            />
            <button type="submit" aria-label={t("search")}>
              <Search />
            </button>
          </form>
        </div>

        {/* bookings map */}
        <div className="hx-card hx-bottom hx-poi">
          <div className="hx-label">::{t("bookings")}</div>
          <BookingsMap count={bookings.length} refs={bookings.map((b) => b.ref)} />
          <div className="hx-poi-foot">
            <span>
              <b>{bookings.length}</b> {t("booking")}
            </span>
            <span dir="ltr">
              {short(snap.period.from)} → {short(snap.period.to)}
            </span>
          </div>
        </div>

        {/* PDF (the photo card) */}
        <div className="hx-card hx-bottom hx-photo">
          <div className="hx-photo-img" />
          <div className="hx-photo-foot">
            <button
              type="button"
              className="hx-play"
              onClick={onPdf}
              disabled={pdfBusy}
              aria-label={t("pdf")}
            >
              <Download />
            </button>
            <button type="button" className="hx-amber-chip" onClick={onPdf} disabled={pdfBusy}>
              <FileText /> {pdfBusy ? "…" : t("pdf")}
            </button>
          </div>
          <span className="hx-photo-tag">{t("pages")}</span>
        </div>

        {/* account movement (the altitude card) */}
        <div className="hx-card hx-bottom hx-alt">
          <div className="hx-alt-head">
            <div className="hx-label">::{t("movement")}</div>
            <div className="hx-legend">
              <span>{t("closing")}</span>
              <i className="lg amber" /> {t("charges")}
              <i className="lg grey" /> {t("paid")}
            </div>
          </div>
          <div className="hx-chart">
            {tab === "balance" ? (
              <BalanceChart snap={snap} lang={lang} />
            ) : tab === "bookings" ? (
              <Bars
                values={bookings.map((b) => ({ v: b.total, k: b.ref, rest: b.remaining }))}
                cur={cur}
              />
            ) : (
              <Bars
                values={snap.payments.map((p, i) => ({
                  v: p.refund ? -p.amount : p.amount,
                  k: `${i + 1}`,
                  rest: 0,
                }))}
                cur={cur}
                grey
              />
            )}
          </div>
          <div className="hx-tabs" role="tablist">
            {(
              [
                ["bookings", t("tabBookings"), null],
                ["balance", t("tabBalance"), <Mountain key="m" />],
                ["payments", t("tabPayments"), <Wallet key="w" />],
              ] as const
            ).map(([k, label, icon]) => (
              <button
                key={k}
                type="button"
                role="tab"
                aria-selected={tab === k}
                className={tab === k ? "on" : ""}
                onClick={() => setTab(k)}
              >
                {tab === k && icon}
                {label}
              </button>
            ))}
            <button type="button" role="tab" aria-selected={false} onClick={() => onDetails("all")}>
              {t("tabAll")}
            </button>
          </div>
        </div>

        {/* balance gauge (the weather card) */}
        <div className="hx-card hx-side hx-weather">
          <div className="hx-label">::{t("balance")}</div>
          <div className="hx-gauge">
            <span className="hx-pill">
              {t("issued")} {day(snap.issued, lang)}
            </span>
            <Gauge share={share} />
            <div
              className="hx-temp"
              style={{ ["--hx-fs" as string]: fitPx(`-${netAbs}`, 74, 140, 0.62) }}
              dir="ltr"
            >
              {snap.standing.net < -0.005 ? "−" : ""}
              {shownText}
              <small>{cur}</small>
            </div>
            <div className="hx-gauge-row">
              <span title={t("owesUs")}>
                <small>{t("owesUs")}</small>
                <b dir="ltr">{fmt(snap.standing.owesUs)}</b>
              </span>
              <span className="mid">{t("net")}</span>
              <span title={t("weOwe")}>
                <small>{t("weOwe")}</small>
                <b dir="ltr">{fmt(snap.standing.weOwe)}</b>
              </span>
            </div>
          </div>
          <div className="hx-tiles">
            <Tile
              icon={<ShieldCheck />}
              tone="orange"
              label={t("insurance")}
              value={fmt(snap.standing.insurance)}
            />
            <Tile
              icon={<Wallet />}
              tone="amber"
              label={t("paidSup")}
              value={fmt(snap.totals.paid)}
            />
          </div>
        </div>

        {/* activity (the trail info card) */}
        <div className="hx-card hx-side hx-info">
          <div className="hx-label">::{t("activity")}</div>
          <Info icon={<Hash />} value={String(snap.bookings)} label={t("count")} />
          <Info icon={<FileText />} value={fmt(snap.totals.total)} unit={cur} label={t("cost")} />
          <Info
            icon={<Wallet />}
            value={fmt(snap.totals.remaining)}
            unit={cur}
            label={t("remaining")}
            amber={snap.totals.remaining > 0.005}
          />
        </div>
      </div>
    </section>
  );
}

function Tile({
  icon,
  tone,
  label,
  value,
}: {
  icon: ReactNode;
  tone: "orange" | "amber";
  label: string;
  value: string;
}) {
  return (
    <div className="hx-tile">
      <i className={`disc ${tone}`}>{icon}</i>
      <small>{label}</small>
      <b dir="ltr" style={{ ["--hx-fs" as string]: fitPx(value, 18.5, 118, 0.62) }}>
        {value}
      </b>
    </div>
  );
}

function Info({
  icon,
  value,
  unit,
  label,
  amber,
}: {
  icon: ReactNode;
  value: string;
  unit?: string;
  label: string;
  amber?: boolean;
}) {
  return (
    <div className="hx-panel">
      <i className="sq">{icon}</i>
      <div>
        <b
          dir="ltr"
          className={amber ? "amber" : ""}
          style={{ ["--hx-fs" as string]: fitPx(value, 38, 200, 0.58) }}
        >
          {value}
          {unit && <small>{unit}</small>}
        </b>
        <span>{label}</span>
      </div>
    </div>
  );
}

function Gauge({ share }: { share: number }) {
  // a 180° arc (r = 86) with a thin white progress arc inside it
  const r = 86;
  const arc = `M ${110 - r} 110 A ${r} ${r} 0 0 1 ${110 + r} 110`;
  const ri = 70;
  const a = Math.PI * (1 - share);
  const ex = 110 + ri * Math.cos(a);
  const ey = 110 - ri * Math.sin(a);
  const prog =
    share > 0.001 ? `M ${110 - ri} 110 A ${ri} ${ri} 0 0 1 ${ex.toFixed(2)} ${ey.toFixed(2)}` : "";
  return (
    <svg className="hx-arc" viewBox="0 0 220 124" aria-hidden="true">
      <defs>
        <linearGradient id="hx-g" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#E7E1D3" />
          <stop offset=".55" stopColor="#F8C44C" />
          <stop offset="1" stopColor="#F6B12A" />
        </linearGradient>
      </defs>
      <path d={arc} fill="none" stroke="url(#hx-g)" strokeWidth="22" strokeLinecap="round" />
      {prog && (
        <path
          className="hx-draw"
          d={prog}
          fill="none"
          stroke="#fff"
          strokeWidth="3"
          strokeLinecap="round"
        />
      )}
      <circle cx={110 - r} cy="110" r="7" fill="#fff" />
      <circle cx={110 + r} cy="110" r="7" fill="#fff" />
    </svg>
  );
}

/** a topographic map: 16 wavy contours and a winding route to a peak; one dot per booking along it */
function BookingsMap({ count, refs }: { count: number; refs: string[] }) {
  const contours = useMemo(
    () =>
      Array.from({ length: 16 }, (_, i) => {
        const y0 = 8 + i * 10.5;
        let d = `M -10 ${y0}`;
        for (let x = 0; x <= 380; x += 20) {
          const y =
            y0 +
            Math.sin((x + i * 37) / 46) * (5 + (i % 4)) +
            Math.cos((x * 0.7 + i * 53) / 71) * 4;
          d += ` L ${x} ${y.toFixed(1)}`;
        }
        return d;
      }),
    [],
  );
  const route: [number, number][] = [
    [28, 150],
    [62, 138],
    [88, 150],
    [120, 128],
    [150, 136],
    [178, 108],
    [206, 116],
    [232, 86],
    [258, 92],
    [284, 52],
    [300, 40],
  ];
  const d = route.map(([x, y], i) => `${i ? "L" : "M"} ${x} ${y}`).join(" ");
  const dots = dotsAlong(route, Math.min(count, 24));
  return (
    <svg
      className="hx-map"
      viewBox="0 0 358 175"
      preserveAspectRatio="xMidYMid slice"
      aria-hidden="true"
    >
      {contours.map((c, i) => (
        <path key={i} d={c} fill="none" stroke="#c9c5bc" strokeWidth=".8" />
      ))}
      <path
        className="hx-draw"
        d={d}
        fill="none"
        stroke="#2E2D2A"
        strokeWidth="2.6"
        strokeLinejoin="round"
        strokeLinecap="round"
      />
      {dots.map(([x, y], i) => (
        <circle key={i} cx={x} cy={y} r="3.2" fill="#FBD06A" stroke="#2E2D2A" strokeWidth="1.2">
          <title>{refs[i]}</title>
        </circle>
      ))}
      <g transform="translate(28 150)">
        <circle r="11" fill="#7C6CF2" />
        <path d="M -5.5 3.5 L -1.5 -3.5 L 1 0.5 L 2.5 -1.5 L 5.5 3.5 Z" fill="#fff" />
      </g>
      <g transform="translate(300 40)">
        <path d="M 0 0 C -9 -9 -9 -22 0 -22 C 9 -22 9 -9 0 0 Z" fill="#F59E0B" />
        <circle cy="-14" r="3.5" fill="#fff" />
      </g>
    </svg>
  );
}

/** the PDF's reconciliation as a line: up with what became due, down with what was paid */
function BalanceChart({ snap, lang }: { snap: PortalSnapshot; lang: Lang }) {
  const steps = chartSteps(snap.recon);
  const W = 350;
  const Ht = 104;
  const vals = steps.map((s) => s.v);
  const lo = Math.min(0, ...vals);
  const hi = Math.max(...vals, lo + 1);
  const x = (i: number) => 14 + (i * (W - 28)) / Math.max(1, steps.length - 1);
  const y = (v: number) => 8 + (1 - (v - lo) / (hi - lo)) * (Ht - 20);
  const peak = steps.reduce((m, s, i) => (s.v > steps[m]!.v ? i : m), 0);
  const up = steps
    .slice(0, peak + 1)
    .map((s, i) => `${i ? "L" : "M"} ${x(i)} ${y(s.v)}`)
    .join(" ");
  const down = steps
    .slice(peak)
    .map((s, i) => `${i ? "L" : "M"} ${x(peak + i)} ${y(s.v)}`)
    .join(" ");
  return (
    <svg viewBox={`0 0 ${W} ${Ht + 14}`} className="hx-svg" aria-hidden="true">
      <line x1="10" x2={W - 6} y1={y(0)} y2={y(0)} stroke="#c9c5bc" strokeWidth="1" />
      <path
        className="hx-draw"
        d={up}
        fill="none"
        stroke="#2E2D2A"
        strokeWidth="3.2"
        strokeLinejoin="round"
        strokeLinecap="round"
      />
      {steps.length > peak + 1 && (
        <path
          d={down}
          fill="none"
          stroke="#a9a49a"
          strokeWidth="2"
          strokeDasharray="2 5"
          strokeLinecap="round"
        />
      )}
      {steps.map((s, i) =>
        i > peak || i === 0 ? (
          <circle key={i} cx={x(i)} cy={y(s.v)} r="3.6" fill="#F6B733">
            <title>{s.label[lang === "ar" ? 0 : 1]}</title>
          </circle>
        ) : null,
      )}
      <text x="12" y={Ht + 12} className="ax">
        0
      </text>
      <text
        x={Math.min(W - 40, x(peak) + 6)}
        y={Math.max(9, y(steps[peak]!.v) - 9)}
        className="ax"
        textAnchor="start"
      >
        {fmt(steps[peak]!.v)}
      </text>
      <text x={W - 8} y={Ht + 12} className="ax" textAnchor="end">
        {fmt(steps[steps.length - 1]!.v)}
      </text>
    </svg>
  );
}

function Bars({
  values,
  cur,
  grey,
}: {
  values: { v: number; k: string; rest: number }[];
  cur: string;
  grey?: boolean;
}) {
  const list = values.slice(0, 18);
  const W = 350;
  const Ht = 104;
  const hi = Math.max(1, ...list.map((b) => Math.abs(b.v)));
  const bw = Math.min(26, (W - 20) / Math.max(1, list.length) - 6);
  return (
    <svg viewBox={`0 0 ${W} ${Ht + 14}`} className="hx-svg" aria-hidden="true">
      <line x1="10" x2={W - 6} y1={Ht} y2={Ht} stroke="#c9c5bc" />
      {list.map((b, i) => {
        const h = (Math.abs(b.v) / hi) * (Ht - 14);
        const x = 14 + i * (bw + 6);
        const hr = b.rest > 0 ? (b.rest / hi) * (Ht - 14) : 0;
        return (
          <g key={b.k}>
            <rect x={x} y={Ht - h} width={bw} height={h} rx="4" fill={grey ? "#bdb7ab" : "#FBD06A"}>
              <title>{`${b.k} · ${cur} ${fmt(b.v)}`}</title>
            </rect>
            {hr > 0 && (
              <rect x={x} y={Ht - hr} width={bw} height={hr} rx="4" fill="#2E2D2A" opacity=".85" />
            )}
          </g>
        );
      })}
      <text x="12" y={Ht + 12} className="ax">
        0
      </text>
      <text x={W - 8} y="10" className="ax" textAnchor="end">
        {fmt(hi)}
      </text>
    </svg>
  );
}

export const HERO_CSS = `
.hx{--u:max(calc(100vw / 1440), calc(100vh / 900));position:relative;height:100vh;overflow:hidden;color:#2E2D2A;
  --cream:rgba(244,240,233,.94);--panel:#EAE6DE;--ink:#2E2D2A;--amber:#F6B733;--amber2:#FBD06A;--orange:#F59E0B;--violet:#7C6CF2;
  --sans:"Inter Tight","IBM Plex Sans Arabic","Cairo",system-ui,sans-serif;--mono:"JetBrains Mono","IBM Plex Sans Arabic","Cairo",ui-monospace,monospace;
  font-family:var(--sans);--hx-in:calc(60 * var(--u))}
.hx[dir=rtl],[dir=rtl] .hx{--hx-in:calc(-60 * var(--u))}
.hx-frame{position:absolute;left:50%;top:50%;width:calc(1440 * var(--u));height:calc(900 * var(--u));transform:translate(-50%,-50%)}
.hx svg{flex:none}
.hx-frame>*,.hx-head>*{position:absolute}
.hx-head{display:contents}
.hx-card{background:var(--cream);backdrop-filter:blur(14px);-webkit-backdrop-filter:blur(14px);border-radius:calc(18 * var(--u));
  padding:calc(14 * var(--u)) calc(16 * var(--u));box-sizing:border-box}
.hx-label{font-family:var(--mono);font-weight:500;text-transform:uppercase;letter-spacing:.06em;font-size:calc(12.5 * var(--u));color:var(--ink)}
/* header */
.hx-logo{inset-inline-start:calc(15 * var(--u));top:calc(14 * var(--u));width:calc(41 * var(--u));height:calc(38 * var(--u));border-radius:calc(12 * var(--u));
  background:var(--cream);display:grid;place-items:center;overflow:hidden}
.hx-logo img{width:78%;height:78%;object-fit:contain}.hx-logo svg{width:calc(20 * var(--u));height:calc(20 * var(--u))}
.hx-user{inset-inline-start:calc(62 * var(--u));top:calc(14 * var(--u));height:calc(38 * var(--u));border-radius:calc(12 * var(--u));background:var(--cream);
  display:flex;align-items:center;gap:calc(8 * var(--u));padding-inline:calc(12 * var(--u)) calc(6 * var(--u))}
.hx-dots{font-family:var(--mono);font-size:calc(14 * var(--u));letter-spacing:-.1em;opacity:.7}
.hx-name{font-size:calc(18 * var(--u));white-space:nowrap;max-width:calc(420 * var(--u));overflow:hidden;text-overflow:ellipsis}
.hx-ring{width:calc(10 * var(--u));height:calc(10 * var(--u));border-radius:50%;border:calc(2.4 * var(--u)) solid var(--orange);box-sizing:border-box}
.hx-lang{display:flex;align-items:center;gap:calc(4 * var(--u));height:calc(28 * var(--u));padding:0 calc(9 * var(--u));border-radius:calc(9 * var(--u));
  background:var(--panel);font-family:var(--mono);font-weight:500;font-size:calc(12 * var(--u))}
.hx-lang svg{width:calc(13 * var(--u));height:calc(13 * var(--u))}
.hx-crumb{inset-inline-start:calc(15 * var(--u));top:calc(73 * var(--u));color:#fff;font-family:var(--mono);font-size:calc(12.6 * var(--u));
  text-shadow:0 1px 6px rgba(0,0,0,.25);display:flex;gap:calc(14 * var(--u));white-space:nowrap}
.hx-back{opacity:.9}
.hx-title{inset-inline-start:calc(20 * var(--u));top:calc(86 * var(--u));margin:0;color:#fff;font-weight:300;letter-spacing:-.045em;line-height:1.05;
  font-size:calc(var(--hx-ts) * var(--u));white-space:nowrap;max-width:calc(1090 * var(--u));overflow:hidden;text-overflow:ellipsis;
  text-shadow:0 2px 18px rgba(0,0,0,.18)}
[dir=rtl] .hx-title{letter-spacing:0}
.hx-chips{inset-inline-start:calc(15 * var(--u));top:calc(198 * var(--u));display:flex;gap:calc(8 * var(--u));flex-wrap:wrap;max-width:calc(1090 * var(--u))}
.hx-chip{display:inline-flex;align-items:center;gap:calc(8 * var(--u));height:calc(32 * var(--u));padding:0 calc(11 * var(--u));border-radius:calc(9 * var(--u));
  background:rgba(248,232,205,.92);font-family:var(--mono);font-weight:500;text-transform:uppercase;letter-spacing:.06em;font-size:calc(14 * var(--u));white-space:nowrap}
[dir=rtl] .hx-chip{letter-spacing:0}
.hx-chip-btn{cursor:pointer;background:rgba(244,240,233,.94)}
.hx .disc{display:grid;place-items:center;width:calc(20 * var(--u));height:calc(20 * var(--u));border-radius:50%;background:var(--orange);color:#fff;font-style:normal}
.hx .disc svg{width:calc(11 * var(--u));height:calc(11 * var(--u));fill:currentColor}
.hx .glyph{width:calc(17 * var(--u));height:calc(17 * var(--u));color:var(--orange)}
/* search */
.hx-search{inset-inline-start:calc(15 * var(--u));top:calc(462 * var(--u));width:calc(359 * var(--u));height:calc(137 * var(--u))}
.hx-hey{font-size:calc(25 * var(--u));font-weight:400;letter-spacing:-.02em}
.hx-where{font-size:calc(14.5 * var(--u));margin-top:calc(4 * var(--u));display:flex;align-items:center;gap:calc(4 * var(--u));opacity:.85}
.hx-where .up{width:calc(14 * var(--u));height:calc(14 * var(--u))}
.hx-field{position:absolute;inset-inline:calc(16 * var(--u));bottom:calc(14 * var(--u));height:calc(37 * var(--u));background:var(--panel);border-radius:calc(10 * var(--u));
  display:flex;align-items:center;padding-inline:calc(12 * var(--u)) calc(6 * var(--u))}
.hx-field input{flex:1;min-width:0;background:none;border:0;outline:0;font-family:var(--mono);font-weight:500;text-transform:uppercase;letter-spacing:.06em;
  font-size:calc(12 * var(--u));color:var(--ink)}
[dir=rtl] .hx-field input{letter-spacing:0}
.hx-field button svg{width:calc(17 * var(--u));height:calc(17 * var(--u))}
/* bookings map */
.hx-poi{inset-inline-start:calc(15 * var(--u));top:calc(612 * var(--u));width:calc(358 * var(--u));height:calc(215 * var(--u));padding:0;overflow:hidden}
.hx-poi .hx-label{position:absolute;top:calc(14 * var(--u));inset-inline-start:calc(16 * var(--u));z-index:1}
.hx-map{position:absolute;inset:calc(28 * var(--u)) 0 calc(26 * var(--u)) 0;width:100%;height:calc(161 * var(--u))}
.hx-poi-foot{position:absolute;bottom:calc(9 * var(--u));inset-inline:calc(16 * var(--u));display:flex;justify-content:space-between;
  font-family:var(--mono);font-weight:500;font-size:calc(11.5 * var(--u));letter-spacing:.04em}
.hx-poi-foot b{font-size:calc(14 * var(--u))}
/* PDF photo card */
.hx-photo{inset-inline-start:calc(383 * var(--u));top:calc(612 * var(--u));width:calc(336 * var(--u));height:calc(215 * var(--u));padding:0;
  border-radius:calc(16 * var(--u));overflow:hidden;background:none;backdrop-filter:none;-webkit-backdrop-filter:none}
.hx-photo-img{position:absolute;inset:0;background:url(/brand/supplier-statement/cover.jpg) 72% 50%/cover no-repeat}
.hx-photo-foot{position:absolute;bottom:calc(14 * var(--u));inset-inline-start:calc(14 * var(--u));display:flex;gap:calc(8 * var(--u));align-items:center}
.hx-play{width:calc(38 * var(--u));height:calc(38 * var(--u));border-radius:50%;background:#fff;display:grid;place-items:center;transition:transform .25s;cursor:pointer}
.hx-play:hover{transform:scale(1.08)}.hx-play svg{width:calc(17 * var(--u));height:calc(17 * var(--u))}
.hx-amber-chip{display:inline-flex;align-items:center;gap:calc(6 * var(--u));height:calc(30 * var(--u));padding:0 calc(11 * var(--u));border-radius:calc(9 * var(--u));
  background:var(--amber2);font-size:calc(14 * var(--u));cursor:pointer}
.hx-amber-chip svg{width:calc(15 * var(--u));height:calc(15 * var(--u))}
.hx-photo-tag{position:absolute;top:calc(12 * var(--u));inset-inline-end:calc(12 * var(--u));background:rgba(244,240,233,.9);border-radius:calc(8 * var(--u));
  padding:calc(4 * var(--u)) calc(9 * var(--u));font-family:var(--mono);font-weight:500;font-size:calc(11 * var(--u));text-transform:uppercase;letter-spacing:.06em}
/* account movement */
.hx-alt{inset-inline-start:calc(728 * var(--u));top:calc(612 * var(--u));width:calc(387 * var(--u));height:calc(215 * var(--u));display:flex;flex-direction:column}
.hx-alt-head{display:flex;justify-content:space-between;align-items:center}
.hx-legend{font-family:var(--mono);font-weight:500;font-size:calc(10.5 * var(--u));text-transform:uppercase;letter-spacing:.06em;display:flex;align-items:center;gap:calc(5 * var(--u))}
.hx-legend span{margin-inline-end:calc(6 * var(--u))}
.hx-legend .lg{width:calc(7 * var(--u));height:calc(7 * var(--u));border-radius:50%;display:inline-block}
.hx-legend .amber{background:var(--amber)}.hx-legend .grey{background:#bdb7ab}
.hx-chart{flex:1;min-height:0;display:flex;align-items:center}
.hx-svg{width:100%;height:100%}
.hx-svg .ax{font-family:var(--mono);font-size:8.5px;fill:#6f6b63;direction:ltr}
.hx-tabs{display:flex;gap:calc(4 * var(--u));background:var(--panel);border-radius:calc(10 * var(--u));padding:calc(4 * var(--u))}
.hx-tabs button{flex:1;display:flex;align-items:center;justify-content:center;gap:calc(4 * var(--u));height:calc(28 * var(--u));border-radius:calc(7 * var(--u));
  font-family:var(--mono);font-weight:500;font-size:calc(11 * var(--u));text-transform:uppercase;letter-spacing:.06em;color:var(--ink);cursor:pointer}
[dir=rtl] .hx-tabs button{letter-spacing:0}
.hx-tabs button.on{background:var(--amber2)}
.hx-tabs svg{width:calc(13 * var(--u));height:calc(13 * var(--u))}
/* balance gauge */
.hx-weather{inset-inline-start:calc(1126 * var(--u));top:calc(12 * var(--u));width:calc(303 * var(--u));height:calc(380 * var(--u))}
.hx-gauge{margin-top:calc(10 * var(--u));height:calc(242 * var(--u));background:var(--panel);border-radius:calc(14 * var(--u));position:relative;
  display:flex;flex-direction:column;align-items:center;padding-top:calc(12 * var(--u));box-sizing:border-box}
.hx-pill{font-family:var(--mono);font-weight:500;font-size:calc(11 * var(--u));text-transform:uppercase;letter-spacing:.06em;background:var(--cream);
  border-radius:999px;padding:calc(4 * var(--u)) calc(12 * var(--u))}
.hx-arc{width:calc(240 * var(--u));height:auto;margin-top:calc(8 * var(--u))}
.hx-temp{position:absolute;top:calc(118 * var(--u));left:0;right:0;text-align:center;font-weight:300;letter-spacing:-.04em;
  font-size:calc(var(--hx-fs) * var(--u));line-height:1;font-variant-numeric:tabular-nums}
.hx-temp small{font-family:var(--mono);font-size:calc(12 * var(--u));letter-spacing:.06em;margin-inline-start:calc(4 * var(--u))}
.hx-gauge-row{position:absolute;bottom:calc(12 * var(--u));inset-inline:calc(12 * var(--u));display:flex;justify-content:space-between;align-items:flex-end;
  font-size:calc(12.5 * var(--u))}
.hx-gauge-row>span{display:flex;flex-direction:column;align-items:center;gap:calc(1 * var(--u))}
.hx-gauge-row small{font-size:calc(10.5 * var(--u));opacity:.7}
.hx-gauge-row b{font-family:var(--mono);font-weight:500;font-size:calc(12 * var(--u))}
.hx-gauge-row .mid{font-size:calc(14 * var(--u))}
.hx-tiles{display:grid;grid-template-columns:1fr 1fr;gap:calc(8 * var(--u));margin-top:calc(8 * var(--u))}
.hx-tile{background:var(--panel);border-radius:calc(12 * var(--u));padding:calc(9 * var(--u)) calc(10 * var(--u));display:flex;flex-direction:column;gap:calc(3 * var(--u))}
.hx-tile small{font-family:var(--mono);font-weight:500;font-size:calc(10 * var(--u));text-transform:uppercase;letter-spacing:.06em}
.hx-tile b{font-family:var(--mono);font-weight:500;font-size:calc(var(--hx-fs) * var(--u));white-space:nowrap}
.hx .disc.orange{background:var(--orange)}.hx .disc.amber{background:var(--amber2);color:var(--ink)}
.hx .disc.orange svg,.hx .disc.amber svg{fill:none}
/* activity */
.hx-info{inset-inline-start:calc(1126 * var(--u));top:calc(402 * var(--u));width:calc(303 * var(--u));height:calc(425 * var(--u));display:flex;flex-direction:column;gap:calc(8 * var(--u))}
.hx-info .hx-label{margin-bottom:calc(2 * var(--u))}
.hx-panel{height:calc(118 * var(--u));background:var(--panel);border-radius:calc(14 * var(--u));display:flex;align-items:center;gap:calc(14 * var(--u));
  padding:0 calc(14 * var(--u));box-sizing:border-box}
.hx-panel .sq{width:calc(46 * var(--u));height:calc(46 * var(--u));border-radius:calc(12 * var(--u));background:rgba(246,183,51,.22);display:grid;place-items:center;font-style:normal;flex:none}
.hx-panel .sq svg{width:calc(22 * var(--u));height:calc(22 * var(--u))}
.hx-panel>div{display:flex;flex-direction:column;min-width:0}
.hx-panel b{font-weight:300;letter-spacing:-.03em;font-size:calc(var(--hx-fs) * var(--u));line-height:1.1;white-space:nowrap;font-variant-numeric:tabular-nums}
.hx-panel b small{font-family:var(--mono);font-weight:500;font-size:calc(11 * var(--u));letter-spacing:.06em;margin-inline-start:calc(5 * var(--u))}
.hx-panel b.amber{color:#b7791f}
.hx-panel span{font-family:var(--mono);font-weight:500;font-size:calc(11 * var(--u));text-transform:uppercase;letter-spacing:.06em;margin-top:calc(4 * var(--u))}
[dir=rtl] .hx-label,[dir=rtl] .hx-panel span,[dir=rtl] .hx-tile small,[dir=rtl] .hx-legend,[dir=rtl] .hx-pill,[dir=rtl] .hx-photo-tag{letter-spacing:0}
/* phones: the picture on the top 62 %, then the widgets stacked */
@media (max-width:820px){
  .hx{--u:1px;height:auto;overflow:visible}
  .hx-frame{position:relative;left:auto;top:auto;transform:none;width:auto;height:auto;display:flex;flex-direction:column;gap:12px;padding:14px 14px 0}
  .hx-frame>*{position:relative;inset:auto!important;width:auto!important;height:auto!important}
  .hx-head{display:flex;gap:8px;align-items:center}
  .hx-head>*{position:relative;inset:auto!important}
  .hx-logo{width:44px!important;height:42px!important;flex:none}
  .hx-user{height:42px!important;min-width:0}
  .hx-crumb span:last-child{display:none}
  .hx-crumb{white-space:normal;flex-direction:column;gap:2px;line-height:1.5}
  .hx-card{background:#FBF9F5}
  .hx-title{--hx-ts:52!important;font-size:clamp(46px,13vw,64px);white-space:normal;max-width:none}
  .hx-chips{max-width:none;margin-bottom:calc(62vh - 330px)}
  .hx-search{min-height:137px}.hx-field{position:relative;inset:auto;margin-top:14px}
  .hx-poi{height:215px!important}.hx-photo{height:215px!important}
  .hx-alt{height:230px!important}.hx-weather .hx-gauge{height:242px}
  .hx-info .hx-panel{height:96px}
}
`;
