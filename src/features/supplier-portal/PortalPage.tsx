// The supplier's portal (no login, /p/$token; owner 2026-12-08). Content = the statement PDF exactly (the fixed
// snapshot the link keeps: `SupplierView`); look = the owner's «trail dashboard hero» prompt (2026-12-08): a one-screen
// hero of cream glass widgets over the picture (`PortalHero`), then the register, payments and comments in the same
// cream cards; PDF, Arabic / English, its own phone layout.
import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  CalendarDays,
  CircleAlert,
  Download,
  Landmark,
  LoaderCircle,
  MessageSquareText,
  Paperclip,
  RotateCcw,
  Search,
  Send,
  User,
  X,
} from "lucide-react";
import { SupplierPaperView } from "@/features/statements/SupplierStatementPaper";
import type { ViewPayment } from "@/features/statements/supplier-paper";
import { ParallaxBackground } from "./ParallaxBackground";
import { PortalHero } from "./PortalHero";
import { portalViewQuery, sendPortalComment, uploadPortalFile, type PortalComment, type PortalFile } from "./api";
import {
  filterBookings,
  NO_FILTER,
  pageOf,
  portalBookings,
  services,
  STATUS_WORD,
  type CommentScope,
  type PortalSnapshot,
  type RegFilter,
} from "./model";

type Lang = "ar" | "en";
const W = {
  portal: ["بوابة المورد", "Supplier Portal"],
  welcome: ["أهلاً بكم في", "Welcome,"],
  statement: ["كشف حساب مورد", "Supplier Account Statement"],
  fixed: ["نسخة ثابتة", "Fixed snapshot"],
  issued: ["صادرة بتاريخ", "Issued on"],
  validTill: ["صالح حتى", "Valid until"],
  left: ["متبقي", "left"],
  days: ["أيام", "days"],
  hours: ["ساعة", "hours"],
  pdf: ["تحميل PDF", "Download PDF"],
  report: ["الإبلاغ عن مشكلة / طلب مراجعة", "Report an issue / request a review"],
  summary: ["ملخص الحساب المالي", "Account Summary"],
  activity: ["ملخص النشاط خلال الفترة", "Activity for the Period"],
  insurance: ["التأمين", "Insurance"],
  net: ["الرصيد الإجمالي (الصافي)", "Net balance"],
  owesUs: ["المورد عليه لنا", "Owed by the supplier"],
  weOwe: ["إحنا علينا للمورد", "Owed to the supplier"],
  count: ["عدد الحجوزات", "Bookings"],
  cost: ["إجمالي التكلفة", "Total cost"],
  paidSup: ["المدفوع للمورد", "Paid to the supplier"],
  remaining: ["المتبقي", "Outstanding"],
  register: ["سجل الحجوزات", "Bookings"],
  payments: ["المدفوعات والتسويات", "Payments & Settlements"],
  comments: ["التعليقات والمراجعات", "Comments & Reviews"],
  search: ["ابحث برقم الحجز أو الاسم…", "Search by reference or name…"],
  from: ["من", "From"],
  to: ["إلى", "To"],
  allStatus: ["كل الحالات", "All statuses"],
  open: ["عليه متبقي", "Outstanding"],
  paid: ["مسدد", "Settled"],
  allServices: ["كل الخدمات", "All services"],
  reset: ["إعادة تعيين", "Reset"],
  ref: ["رقم الحجز", "Reference"],
  guest: ["مستلم الخدمة", "Guest"],
  service: ["الفندق / الخدمة", "Hotel / service"],
  in: ["الدخول", "Check-in"],
  out: ["الخروج", "Check-out"],
  room: ["الغرفة", "Room"],
  rooms: ["الغرف", "Rooms"],
  nights: ["الليالي", "Nights"],
  total: ["الإجمالي", "Total"],
  paidCol: ["المدفوع", "Paid"],
  status: ["الحالة", "Status"],
  totals: ["الإجمالي", "Totals"],
  none: ["مفيش حجوزات بالفلتر ده", "No bookings match"],
  date: ["التاريخ", "Date"],
  type: ["النوع", "Type"],
  desc: ["الوصف", "Description"],
  amount: ["المبلغ", "Amount"],
  noPays: ["مفيش مدفوعات في الفترة", "No payments in this period"],
  recon: ["معادلة الرصيد", "Balance reconciliation"],
  opening: ["رصيد افتتاحي", "Opening balance"],
  charged: ["إجمالي المستحق للمورد (التكلفة)", "Total due to the supplier (cost)"],
  openingDue: ["رصيد افتتاحي على الحساب", "Opening balance on account"],
  additions: ["إضافات على الحساب", "Additions"],
  paidAll: ["إجمالي المدفوعات", "Total payments"],
  discounts: ["إجمالي الخصومات والتسويات", "Discounts & settlements"],
  wht: ["خصم تحت حساب الضريبة", "Tax withheld"],
  closingWe: ["الرصيد المستحق للمورد", "Balance due to the supplier"],
  closingHe: ["الرصيد المستحق على المورد", "Balance due from the supplier"],
  write: ["اكتب تعليق أو استفسار…", "Write a comment or question…"],
  yourName: ["اسمك (اختياري)", "Your name (optional)"],
  about: ["بخصوص", "About"],
  aboutAll: ["الكشف كله", "The whole statement"],
  aboutBooking: ["حجز", "A booking"],
  aboutPayment: ["دفعة", "A payment"],
  attach: ["إرفاق ملف", "Attach file"],
  send: ["إرسال تعليق", "Send"],
  reply: ["رد", "Reply"],
  team: ["فريق الحسابات", "Accounts team"],
  you: ["المورد", "Supplier"],
  noComments: ["مفيش تعليقات لسه — اكتب لو عندك أي ملاحظة على الكشف", "No comments yet — write if anything needs checking"],
  sent: ["اتبعت — فريق الحسابات هيرد عليك هنا", "Sent — our accounts team will reply here"],
  closedLink: ["اللينك ده انتهى أو اتلغى", "This link has expired or was revoked"],
  closedHint: ["اطلب لينك جديد من الشركة", "Please ask the company for a new link"],
  page: ["صفحة", "Page"],
  of: ["من", "of"],
  underway: ["تحت المراجعة", "Under review"],
  collected: ["تم السداد لدى المورد", "Paid at the supplier"],
  footer: ["كشف حساب مورد", "Supplier statement"],
  confidential: ["سري — للمورد فقط", "Confidential — for the supplier only"],
} as const satisfies Record<string, readonly [string, string]>;

const TYPE_EN: Record<string, string> = {
  دفعة: "Payment",
  خصم: "Discount",
  "خصم ضريبة": "Tax withheld",
  تسوية: "Settlement",
  استرداد: "Refund",
};
const TYPE_CLS: Record<string, string> = {
  دفعة: "chip-pay",
  استرداد: "chip-pay",
  خصم: "chip-disc",
  "خصم ضريبة": "chip-disc",
  تسوية: "chip-set",
};

const fmt = (n: number) =>
  new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Math.abs(n) < 0.005 ? 0 : n);
const dayOf = (d: string, lang: Lang) =>
  d
    ? new Date(d.length > 10 ? d : `${d}T00:00:00`).toLocaleDateString(lang === "ar" ? "ar-EG" : "en-GB", {
        day: "numeric",
        month: "long",
        year: "numeric",
      })
    : "—";
const short = (d: string) => (d ? d.split("-").reverse().join("/") : "—");

export function PortalPage({ token }: { token: string }) {
  const q = useQuery(portalViewQuery(token));
  const [lang, setLang] = useState<Lang>(() => {
    try {
      return localStorage.getItem("vx.portal.lang") === "en" ? "en" : "ar";
    } catch {
      return "ar";
    }
  });
  const t = (k: keyof typeof W) => W[k][lang === "ar" ? 0 : 1];
  useEffect(() => {
    try {
      localStorage.setItem("vx.portal.lang", lang);
    } catch {
      /* private mode */
    }
    document.documentElement.lang = lang;
  }, [lang]);

  return (
    <div className="vxpp" dir={lang === "ar" ? "rtl" : "ltr"}>
      <style>{PORTAL_CSS}</style>
      <ParallaxBackground />
      {q.isLoading ? (
        <div className="center">
          <LoaderCircle className="spin" />
        </div>
      ) : q.isError || !q.data || !q.data.ok ? (
        <div className="center">
          <div className="card closed">
            <CircleAlert />
            <h1>{t("closedLink")}</h1>
            <p>{t("closedHint")}</p>
          </div>
        </div>
      ) : (
        <Portal
          token={token}
          snap={q.data.snapshot}
          expires={q.data.expires_at}
          comments={q.data.comments}
          lang={lang}
          setLang={setLang}
          t={t}
        />
      )}
    </div>
  );
}

type T = (k: keyof typeof W) => string;

function Portal({
  token,
  snap,
  expires,
  comments,
  lang,
  setLang,
  t,
}: {
  token: string;
  snap: PortalSnapshot;
  expires: string;
  comments: PortalComment[];
  lang: Lang;
  setLang: (l: Lang) => void;
  t: T;
}) {
  const cur = snap.currency;
  const money = (n: number) => `${cur} ${fmt(n)}`;
  const regRef = useRef<HTMLElement>(null);
  const payRef = useRef<HTMLElement>(null);
  const commentsRef = useRef<HTMLElement>(null);
  const [seed, setSeed] = useState<{ q: string; n: number }>({ q: "", n: 0 });
  const [scopeFor, setScopeFor] = useState<{ scope: CommentScope; ref: string } | null>(null);
  const go = (el: HTMLElement | null) => el?.scrollIntoView({ behavior: "smooth", block: "start" });
  const askAbout = (scope: CommentScope, ref: string) => {
    setScopeFor({ scope, ref });
    go(commentsRef.current);
  };
  const [pdf, setPdf] = useState(false);

  return (
    <>
      <PortalHero
        snap={snap}
        expires={expires}
        lang={lang}
        setLang={setLang}
        pdfBusy={pdf}
        onPdf={() => setPdf(true)}
        onNote={() => askAbout("statement", "")}
        onSearch={(q) => {
          setSeed((s) => ({ q, n: s.n + 1 }));
          go(regRef.current);
        }}
        onDetails={(part) => go(part === "payments" ? payRef.current : regRef.current)}
      />

      <div className="wrap">
        <div className="grid">
          <main className="main">
            <section className="card sec" ref={regRef}>
              <SecHead label={`${t("register")} (${snap.bookings})`} />
              <Register snap={snap} lang={lang} t={t} money={money} onAsk={(ref) => askAbout("booking", ref)} seed={seed} />
            </section>
            <section className="card sec" ref={payRef}>
              <SecHead label={`${t("payments")} (${snap.payments.length})`} />
              <Payments snap={snap} lang={lang} t={t} money={money} onAsk={(ref) => askAbout("payment", ref)} />
            </section>
          </main>
          <aside className="side" ref={commentsRef}>
            <section className="card sec">
              <SecHead label={`${t("comments")} (${comments.length})`} />
              <Comments token={token} snap={snap} comments={comments} lang={lang} t={t} preset={scopeFor} />
            </section>
          </aside>
        </div>

        <footer className="foot">
          <span>
            {snap.company.name_en || snap.company.name} · {t("confidential")}
          </span>
          <span>
            {t("footer")} <span dir="ltr">{snap.number}</span>
          </span>
        </footer>
      </div>

      {/* phones: the PDF always within reach */}
      <button type="button" className="fab" onClick={() => setPdf(true)} disabled={pdf}>
        {pdf ? <LoaderCircle className="spin" /> : <Download />} {t("pdf")}
      </button>

      {pdf && <PdfMaker snap={snap} onDone={() => setPdf(false)} />}
    </>
  );
}

function SecHead({ label }: { label: string }) {
  return <div className="sec-head">::{label}</div>;
}

function Register({
  snap,
  lang,
  t,
  money,
  onAsk,
  seed,
}: {
  snap: PortalSnapshot;
  lang: Lang;
  t: T;
  money: (n: number) => string;
  onAsk: (ref: string) => void;
  seed?: { q: string; n: number };
}) {
  const all = useMemo(() => portalBookings(snap.register), [snap]);
  const kinds = useMemo(() => services(snap.register), [snap]);
  const [f, setF] = useState<RegFilter>(NO_FILTER);
  const [page, setPage] = useState(1);
  const list = useMemo(() => filterBookings(all, f), [all, f]);
  const pg = pageOf(list, page, 10);
  const set = (p: Partial<RegFilter>) => {
    setF((x) => ({ ...x, ...p }));
    setPage(1);
  };
  const sum = (k: "total" | "paid" | "remaining") => list.reduce((s, b) => s + b[k], 0);
  // the hero's search box fills this one
  useEffect(() => {
    if (seed && seed.n > 0) set({ q: seed.q });
  }, [seed?.n]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div>
      <div className="filters">
        <label className="search">
          <Search />
          <input value={f.q} placeholder={t("search")} onChange={(e) => set({ q: e.target.value })} />
        </label>
        <label className="dt">
          <span>{t("from")}</span>
          <input type="date" value={f.from} onChange={(e) => set({ from: e.target.value })} />
        </label>
        <label className="dt">
          <span>{t("to")}</span>
          <input type="date" value={f.to} onChange={(e) => set({ to: e.target.value })} />
        </label>
        <select value={f.status} onChange={(e) => set({ status: e.target.value as RegFilter["status"] })}>
          <option value="">{t("allStatus")}</option>
          <option value="open">{t("open")}</option>
          <option value="paid">{t("paid")}</option>
        </select>
        {kinds.length > 1 && (
          <select value={f.service} onChange={(e) => set({ service: e.target.value })}>
            <option value="">{t("allServices")}</option>
            {kinds.map((k) => (
              <option key={k} value={k}>
                {k}
              </option>
            ))}
          </select>
        )}
        <button type="button" className="btn tiny" onClick={() => set(NO_FILTER)}>
          <RotateCcw /> {t("reset")}
        </button>
      </div>

      {list.length === 0 ? (
        <p className="empty">{t("none")}</p>
      ) : (
        <>
          {/* desktop / tablet: the PDF's register */}
          <div className="tbl-wrap only-wide">
            <table className="tbl">
              <thead>
                <tr>
                  <th>#</th>
                  <th>{t("ref")}</th>
                  <th>{t("guest")}</th>
                  <th>{t("service")}</th>
                  <th>{t("in")}</th>
                  <th>{t("out")}</th>
                  <th>{t("room")}</th>
                  <th>{t("rooms")}</th>
                  <th>{t("nights")}</th>
                  <th>{t("total")}</th>
                  <th>{t("paidCol")}</th>
                  <th>{t("remaining")}</th>
                  <th>{t("status")}</th>
                </tr>
              </thead>
              <tbody>
                {pg.rows.map((b) =>
                  b.rows.map((r, i) => (
                    <Fragment key={`${b.ref}-${i}`}>
                      <tr className={i === 0 ? "first" : "cont"}>
                        <td className="num">{r.n}</td>
                        <td>
                          {i === 0 ? (
                            <button type="button" className="refbtn" dir="ltr" onClick={() => onAsk(b.ref)} title={t("report")}>
                              {b.ref}
                            </button>
                          ) : null}
                        </td>
                        <td>{r.name || "—"}</td>
                        <td>{r.title}</td>
                        <td className="num">{short(r.checkIn)}</td>
                        <td className="num">{short(r.checkOut)}</td>
                        <td>
                          {r.roomType || "—"}
                          {r.meal && <small className="muted"> · {r.meal}</small>}
                        </td>
                        <td className="num">{r.rooms ?? "—"}</td>
                        <td className="num">{r.nights ?? "—"}</td>
                        <td className="num">{fmt(r.total)}</td>
                        <td className="num">{fmt(r.paid)}</td>
                        <td className={`num${r.remaining > 0.005 ? " amber" : ""}`}>{fmt(r.remaining)}</td>
                        <td>
                          {i === 0 && (
                            <span className={`badge ${b.remaining > 0.005 ? "b-open" : "b-paid"}`}>
                              {b.remaining > 0.005 ? t("open") : `✓ ${t("paid")}`}
                            </span>
                          )}
                        </td>
                      </tr>
                      {r.under && (
                        <tr className="under">
                          <td />
                          <td colSpan={12} dir="auto">{r.under}</td>
                        </tr>
                      )}
                    </Fragment>
                  )),
                )}
              </tbody>
              <tfoot>
                <tr>
                  <td colSpan={9}>
                    {t("totals")} ({list.length})
                  </td>
                  <td className="num">{fmt(sum("total"))}</td>
                  <td className="num">{fmt(sum("paid"))}</td>
                  <td className="num">{fmt(sum("remaining"))}</td>
                  <td />
                </tr>
              </tfoot>
            </table>
          </div>

          {/* phones: one card per booking */}
          <div className="cards only-narrow">
            {pg.rows.map((b) => {
              const r = b.rows[0]!;
              return (
                <div key={b.ref} className="bcard">
                  <div className="bc-top">
                    <button type="button" className="refbtn" dir="ltr" onClick={() => onAsk(b.ref)}>
                      {b.ref}
                    </button>
                    <span className={`badge ${b.remaining > 0.005 ? "b-open" : "b-paid"}`}>
                      {b.remaining > 0.005 ? t("open") : `✓ ${t("paid")}`}
                    </span>
                  </div>
                  <div className="bc-line">
                    {r.title}
                    {r.service && <span className="muted"> · {r.service}</span>}
                  </div>
                  {r.name && (
                    <div className="bc-line muted">
                      <User className="mini" /> {r.name}
                    </div>
                  )}
                  <div className="bc-line muted">
                    <CalendarDays className="mini" /> {short(r.checkIn)} → {short(r.checkOut)}
                    {r.nights != null && ` · ${r.nights} ${t("nights")}`}
                  </div>
                  {b.rows.length > 1 && (
                    <div className="bc-line muted">
                      {b.rows.map((x) => x.roomType).filter(Boolean).join(" · ")}
                    </div>
                  )}
                  {b.rows.some((x) => x.under) && <div className="bc-under">{b.rows.find((x) => x.under)?.under}</div>}
                  <div className="bc-money">
                    <div>
                      <small>{t("total")}</small>
                      <b dir="ltr">{money(b.total)}</b>
                    </div>
                    <div>
                      <small>{t("paidCol")}</small>
                      <b dir="ltr">{money(b.paid)}</b>
                    </div>
                    <div>
                      <small>{t("remaining")}</small>
                      <b dir="ltr" className={b.remaining > 0.005 ? "amber" : ""}>
                        {money(b.remaining)}
                      </b>
                    </div>
                  </div>
                </div>
              );
            })}
            <div className="bcard tot">
              <span>{t("totals")}</span>
              <b dir="ltr">{money(sum("remaining"))}</b>
            </div>
          </div>

          {pg.pages > 1 && (
            <div className="pager">
              <button type="button" className="btn tiny" disabled={pg.page <= 1} onClick={() => setPage(pg.page - 1)}>
                ‹
              </button>
              <span>
                {t("page")} {pg.page} {t("of")} {pg.pages}
              </span>
              <button type="button" className="btn tiny" disabled={pg.page >= pg.pages} onClick={() => setPage(pg.page + 1)}>
                ›
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}


function typeWord(x: ViewPayment, lang: Lang) {
  return lang === "en" ? (TYPE_EN[x.type] ?? x.type) : x.type;
}

function Payments({
  snap,
  lang,
  t,
  money,
  onAsk,
}: {
  snap: PortalSnapshot;
  lang: Lang;
  t: T;
  money: (n: number) => string;
  onAsk: (ref: string) => void;
}) {
  const m = snap.recon;
  const owe = m.closing >= -0.005;
  const lines: [string, number, boolean][] = [
    [t("opening"), m.opening, false],
    [t("charged"), m.charged, false],
    ...(m.openingDue > 0.005 ? ([[t("openingDue"), m.openingDue, false]] as [string, number, boolean][]) : []),
    ...(m.additions > 0.005 ? ([[t("additions"), m.additions, false]] as [string, number, boolean][]) : []),
    [t("paidAll"), m.paid, true],
    [t("discounts"), m.discounts, true],
    ...(m.wht > 0.005 ? ([[t("wht"), m.wht, true]] as [string, number, boolean][]) : []),
  ];
  return (
    <div>
      {snap.payments.length === 0 ? (
        <p className="empty">{t("noPays")}</p>
      ) : (
        <>
          <div className="tbl-wrap only-wide">
            <table className="tbl">
              <thead>
                <tr>
                  <th>#</th>
                  <th>{t("date")}</th>
                  <th>{t("type")}</th>
                  <th>{t("desc")}</th>
                  <th>
                    {t("amount")} ({snap.currency})
                  </th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {snap.payments.map((x, i) => (
                  <tr key={i}>
                    <td className="num">{i + 1}</td>
                    <td className="num">{short(x.date)}</td>
                    <td>
                      <span className={`chip ${TYPE_CLS[x.type] ?? "chip-set"}`}>{typeWord(x, lang)}</span>
                    </td>
                    <td>{x.desc || "—"}</td>
                    <td className={`num${x.refund ? " red" : ""}`}>{fmt(x.refund ? -x.amount : x.amount)}</td>
                    <td>
                      <button type="button" className="ask" onClick={() => onAsk(x.ref || short(x.date))} title={t("report")}>
                        <MessageSquareText />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="cards only-narrow">
            {snap.payments.map((x, i) => (
              <div key={i} className="pcard">
                <span className={`chip ${TYPE_CLS[x.type] ?? "chip-set"}`}>{typeWord(x, lang)}</span>
                <div className="pc-mid">
                  <b dir="ltr" className={x.refund ? "red" : ""}>
                    {money(x.refund ? -x.amount : x.amount)}
                  </b>
                  <small>
                    {short(x.date)} · {x.desc}
                  </small>
                </div>
                <button type="button" className="ask" onClick={() => onAsk(x.ref || short(x.date))}>
                  <MessageSquareText />
                </button>
              </div>
            ))}
          </div>
        </>
      )}
      <div className="recon">
        <h4>{t("recon")}</h4>
        {lines.map(([l, v, minus]) => (
          <div key={l} className="rl">
            <span>{l}</span>
            <b dir="ltr">{`${minus && v > 0.005 ? "− " : ""}${money(v)}`}</b>
          </div>
        ))}
        <div className={`rl close ${owe ? "we" : "he"}`}>
          <span>{owe ? t("closingWe") : t("closingHe")}</span>
          <b dir="ltr">{money(Math.abs(m.closing))}</b>
        </div>
      </div>
    </div>
  );
}

function Comments({
  token,
  snap,
  comments,
  lang,
  t,
  preset,
}: {
  token: string;
  snap: PortalSnapshot;
  comments: PortalComment[];
  lang: Lang;
  t: T;
  preset: { scope: CommentScope; ref: string } | null;
}) {
  const qc = useQueryClient();
  const [scope, setScope] = useState<CommentScope>("statement");
  const [ref, setRef] = useState("");
  const [body, setBody] = useState("");
  const [name, setName] = useState(() => {
    try {
      return localStorage.getItem("vx.portal.name") ?? "";
    } catch {
      return "";
    }
  });
  const [files, setFiles] = useState<File[]>([]);
  const [replyTo, setReplyTo] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (!preset) return;
    setScope(preset.scope);
    setRef(preset.ref);
    setReplyTo(null);
    setTimeout(() => box.current?.focus(), 350);
  }, [preset]);
  const refs = useMemo(() => Array.from(new Set(snap.register.map((r) => r.ref))), [snap]);

  const send = useMutation({
    mutationFn: async () => {
      const up: PortalFile[] = [];
      for (const f of files) up.push(await uploadPortalFile(token, f));
      await sendPortalComment({ token, scope, ref: scope === "statement" ? "" : ref, body, name, parent: replyTo, files: up });
    },
    onSuccess: () => {
      try {
        localStorage.setItem("vx.portal.name", name);
      } catch {
        /* private mode */
      }
      setBody("");
      setFiles([]);
      setReplyTo(null);
      setMsg({ ok: true, text: t("sent") });
      void qc.invalidateQueries({ queryKey: ["supplier-portal", "view", token] });
    },
    onError: (e) => setMsg({ ok: false, text: e instanceof Error ? e.message : "—" }),
  });
  const when = (s: string) =>
    new Date(s).toLocaleString(lang === "ar" ? "ar-EG" : "en-GB", {
      day: "numeric",
      month: "short",
      hour: "numeric",
      minute: "2-digit",
    });
  const scopeWord = (c: { scope: CommentScope; ref: string }) =>
    c.scope === "statement" ? t("aboutAll") : `${c.scope === "booking" ? t("aboutBooking") : t("aboutPayment")} ${c.ref}`;

  return (
    <div className="cmts">
      {comments.length === 0 ? (
        <p className="empty">{t("noComments")}</p>
      ) : (
        <div className="list">
          {comments.map((c) => (
            <div key={c.id} className="cm">
              <div className="cm-head">
                <span className="av">
                  <User />
                </span>
                <div>
                  <b>{c.author_name || t("you")}</b>
                  <small>{when(c.created_at)}</small>
                </div>
                <span className={`st st-${c.status}`}>{STATUS_WORD[c.status][lang]}</span>
              </div>
              <div className="cm-about">{scopeWord(c)}</div>
              <p dir="auto">{c.body}</p>
              {c.files.length > 0 && (
                <div className="cm-files">
                  {c.files.map((f, i) => (
                    <span key={i}>
                      <Paperclip /> {f.name}
                    </span>
                  ))}
                </div>
              )}
              {c.replies.map((r) => (
                <div key={r.id} className={`rp ${r.author}`}>
                  <div className="cm-head">
                    <span className="av">{r.author === "staff" ? <Landmark /> : <User />}</span>
                    <div>
                      <b>{r.author === "staff" ? `${snap.company.name_en || snap.company.name} — ${t("team")}` : r.author_name || t("you")}</b>
                      <small>{when(r.created_at)}</small>
                    </div>
                  </div>
                  <p dir="auto">{r.body}</p>
                </div>
              ))}
              <button
                type="button"
                className="link"
                onClick={() => {
                  setReplyTo(c.id);
                  box.current?.focus();
                }}
              >
                {t("reply")}
              </button>
            </div>
          ))}
        </div>
      )}

      <form
        className="compose"
        onSubmit={(e) => {
          e.preventDefault();
          if (body.trim()) send.mutate();
        }}
      >
        {replyTo ? (
          <div className="replying">
            {t("reply")}: {scopeWord(comments.find((c) => c.id === replyTo) ?? { scope: "statement", ref: "" })}
            <button type="button" onClick={() => setReplyTo(null)} aria-label="x">
              <X />
            </button>
          </div>
        ) : (
          <div className="about">
            <span>{t("about")}</span>
            <select value={scope} onChange={(e) => setScope(e.target.value as CommentScope)}>
              <option value="statement">{t("aboutAll")}</option>
              <option value="booking">{t("aboutBooking")}</option>
              <option value="payment">{t("aboutPayment")}</option>
            </select>
            {scope === "booking" ? (
              <select value={ref} onChange={(e) => setRef(e.target.value)}>
                <option value="">—</option>
                {refs.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
            ) : scope === "payment" ? (
              <input value={ref} maxLength={60} onChange={(e) => setRef(e.target.value)} placeholder="#" />
            ) : null}
          </div>
        )}
        <textarea ref={box} rows={3} maxLength={2000} value={body} placeholder={t("write")} onChange={(e) => setBody(e.target.value)} />
        <input className="name" value={name} maxLength={80} placeholder={t("yourName")} onChange={(e) => setName(e.target.value)} />
        {files.length > 0 && (
          <div className="cm-files">
            {files.map((f, i) => (
              <span key={i}>
                <Paperclip /> {f.name}
                <button type="button" onClick={() => setFiles((x) => x.filter((_, j) => j !== i))} aria-label="x">
                  <X />
                </button>
              </span>
            ))}
          </div>
        )}
        {msg && <div className={`msg ${msg.ok ? "ok" : "bad"}`}>{msg.text}</div>}
        <div className="row-btns">
          <label className="btn ghost">
            <Paperclip /> {t("attach")}
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp,application/pdf"
              hidden
              multiple
              onChange={(e) => {
                const picked = Array.from(e.target.files ?? []);
                setFiles((x) => [...x, ...picked].slice(0, 5));
                e.target.value = "";
              }}
            />
          </label>
          <button type="submit" className="btn primary" disabled={!body.trim() || send.isPending}>
            {send.isPending ? <LoaderCircle className="spin" /> : <Send />} {t("send")}
          </button>
        </div>
      </form>
    </div>
  );
}

/** The same paper as the staff PDF, from the snapshot: drawn off screen, captured page by page, then removed. */
function PdfMaker({ snap, onDone }: { snap: PortalSnapshot; onDone: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let stop = false;
    const go = async () => {
      try {
        await (document.fonts?.ready ?? Promise.resolve());
        // wait until the pages stop changing (the paper lays itself out after measuring)
        let last = -1;
        for (let i = 0; i < 40 && !stop; i++) {
          await new Promise((r) => setTimeout(r, 150));
          const n = box.current?.querySelectorAll("[data-pdf-page]").length ?? 0;
          if (n > 0 && n === last) break;
          last = n;
        }
        if (stop || !box.current) return;
        const pages = Array.from(box.current.querySelectorAll<HTMLElement>(".vxsp > div > [data-pdf-page]"));
        const { pagesToPdf } = await import("@/features/vouchers/pdf");
        const { downloadBlob } = await import("@/features/documents/pdf");
        const blob = await pagesToPdf(pages, { landscape: false });
        downloadBlob(blob, `${snap.party.name} - كشف حساب مورد ${snap.number}.pdf`);
      } catch {
        /* the button comes back; nothing else to do */
      } finally {
        if (!stop) onDone();
      }
    };
    void go();
    return () => {
      stop = true;
    };
  }, [snap, onDone]);
  return (
    <div ref={box} aria-hidden="true" style={{ position: "fixed", left: -20000, top: 0, width: 794 }} dir="ltr">
      <SupplierPaperView view={snap} company={snap.company} />
    </div>
  );
}

const PORTAL_CSS = `
.vxpp{--cream:rgba(244,240,233,.94);--panel:#EAE6DE;--ink:#2E2D2A;--mute:#6f6b63;--line:#dcd7cc;--amber:#F6B733;--amber2:#FBD06A;
  --orange:#F59E0B;--violet:#7C6CF2;--green:#2f7d4f;--red:#b8432f;
  --sans:"Inter Tight","IBM Plex Sans Arabic","Cairo",system-ui,sans-serif;--mono:"JetBrains Mono","IBM Plex Sans Arabic","Cairo",ui-monospace,monospace;
  min-height:100vh;color:var(--ink);font-family:var(--sans);position:relative}
.vxpp>*:not(.vxpx){position:relative;z-index:1}
.vxpp .wrap svg,.vxpp .center svg,.vxpp .fab svg{width:17px;height:17px;flex:none}
.vxpp .mini{width:13px;height:13px;vertical-align:-2px}
.vxpp .spin{animation:vxpp-spin 1s linear infinite}@keyframes vxpp-spin{to{transform:rotate(360deg)}}
.vxpp .wrap{max-width:1410px;margin:0 auto;padding:14px 15px 110px}
.vxpp .center{min-height:100vh;display:grid;place-items:center}
.vxpp .card{background:var(--cream);backdrop-filter:blur(14px);-webkit-backdrop-filter:blur(14px);border-radius:18px}
.vxpp .closed{padding:36px 30px;text-align:center;max-width:420px}
.vxpp .closed svg{width:42px;height:42px;color:var(--orange);margin:0 auto 10px}
.vxpp .closed h1{font-size:22px;font-weight:300;letter-spacing:-.02em}.vxpp .closed p{color:var(--mute);margin-top:6px}
.vxpp .grid{display:grid;grid-template-columns:minmax(0,1fr) 303px;gap:11px;align-items:start}
.vxpp .main{display:flex;flex-direction:column;gap:11px;min-width:0}
.vxpp .side{position:sticky;top:12px}
.vxpp .sec{padding:16px}
.vxpp .sec-head{font-family:var(--mono);font-weight:500;text-transform:uppercase;letter-spacing:.06em;font-size:12.5px;margin-bottom:12px}
[dir=rtl] .vxpp .sec-head,.vxpp[dir=rtl] .sec-head{letter-spacing:0}
.vxpp .btn{display:inline-flex;align-items:center;gap:7px;border-radius:10px;padding:8px 14px;font-size:13px;cursor:pointer}
.vxpp .btn:disabled{opacity:.55;cursor:default}
.vxpp .btn.primary{background:var(--ink);color:#fff}
.vxpp .btn.ghost{background:var(--panel)}
.vxpp .btn.tiny{padding:6px 11px;font-family:var(--mono);font-weight:500;font-size:11px;text-transform:uppercase;letter-spacing:.06em;background:var(--panel)}
.vxpp .btn.tiny svg{width:13px;height:13px}
.vxpp .amber{color:#a86a12!important}.vxpp .red{color:var(--red)!important}.vxpp .muted{color:var(--mute)}
.vxpp .filters{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-bottom:10px}
.vxpp .filters input,.vxpp .filters select,.vxpp .about select,.vxpp .about input{border:0;border-radius:10px;background:var(--panel);
  padding:8px 12px;font-family:var(--mono);font-weight:500;font-size:11.5px;color:var(--ink);outline:none}
.vxpp .search{display:flex;align-items:center;gap:6px;flex:1 1 240px;border-radius:10px;background:var(--panel);padding:0 12px}
.vxpp .search input{flex:1;padding:8px 0!important;text-transform:uppercase;letter-spacing:.04em}
.vxpp[dir=rtl] .search input{letter-spacing:0}
.vxpp .search svg{width:15px;height:15px}
.vxpp .dt{display:flex;align-items:center;gap:5px;font-family:var(--mono);font-size:11px;color:var(--mute)}
.vxpp .tbl-wrap{overflow-x:auto;border-radius:12px;background:#fff7}
.vxpp .tbl{width:100%;border-collapse:collapse;font-size:12.5px}
.vxpp .tbl th{background:var(--panel);font-family:var(--mono);font-weight:500;font-size:10.5px;text-transform:uppercase;letter-spacing:.06em;
  padding:10px 7px;text-align:start;white-space:nowrap}
.vxpp[dir=rtl] .tbl th{letter-spacing:0}
.vxpp .tbl td{padding:9px 7px;border-top:1px solid var(--line);vertical-align:top}
.vxpp .tbl tr.cont td{border-top-style:dashed}
.vxpp .tbl tbody tr:hover td{background:rgba(251,208,106,.12)}
.vxpp .tbl .num{font-family:var(--mono);font-weight:500;white-space:nowrap;font-variant-numeric:tabular-nums;font-size:12px}
.vxpp .tbl tr.under td{border-top:0;padding-top:0;font-size:11.5px;color:#8a5a0e}
.vxpp .tbl tfoot td{background:var(--amber2);font-family:var(--mono);font-weight:500;padding:10px 7px}
.vxpp .refbtn{white-space:nowrap;font-family:var(--mono);font-weight:500;color:var(--ink);text-decoration:underline dotted;text-underline-offset:3px}
.vxpp .badge{display:inline-block;border-radius:7px;font-family:var(--mono);font-weight:500;font-size:10.5px;text-transform:uppercase;padding:3px 8px;white-space:nowrap}
.vxpp .b-paid{background:#e3ecd9;color:var(--green)}.vxpp .b-open{background:var(--amber2);color:var(--ink)}
.vxpp .chip{display:inline-block;border-radius:7px;font-family:var(--mono);font-weight:500;font-size:10.5px;padding:3px 9px;text-transform:uppercase}
.vxpp .chip-pay{background:rgba(248,232,205,.95)}.vxpp .chip-disc{background:var(--amber2)}.vxpp .chip-set{background:#e4e0fb;color:#4c3fb0}
.vxpp .ask{color:var(--mute)}.vxpp .ask:hover{color:var(--ink)}.vxpp .ask svg{width:15px;height:15px}
.vxpp .empty{color:var(--mute);font-size:13px;padding:14px;text-align:center}
.vxpp .pager{display:flex;justify-content:center;align-items:center;gap:10px;margin-top:10px;font-family:var(--mono);font-size:11px;color:var(--mute)}
.vxpp .recon{margin-top:14px;background:var(--panel);border-radius:14px;padding:14px}
.vxpp .recon h4{font-family:var(--mono);font-weight:500;text-transform:uppercase;letter-spacing:.06em;font-size:11.5px;margin-bottom:8px}
.vxpp .rl{display:flex;justify-content:space-between;font-size:13px;padding:5px 0;border-bottom:1px dashed var(--line)}
.vxpp .rl b{font-family:var(--mono);font-weight:500}
.vxpp .rl.close{border:0;margin-top:8px;padding:10px 12px;border-radius:10px;background:var(--amber2)}
.vxpp .rl.close.he{background:#e3ecd9}
.vxpp .cmts .list{display:flex;flex-direction:column;gap:8px;max-height:56vh;overflow:auto}
.vxpp .cm{background:var(--panel);border-radius:14px;padding:11px 12px}
.vxpp .cm-head{display:flex;align-items:center;gap:8px}
.vxpp .cm-head>div{display:flex;flex-direction:column;line-height:1.25}
.vxpp .cm-head b{font-size:13px;font-weight:400}.vxpp .cm-head small{font-family:var(--mono);font-size:10px;color:var(--mute)}
.vxpp .av{width:28px;height:28px;border-radius:9px;background:rgba(246,183,51,.25);display:grid;place-items:center}
.vxpp .av svg{width:15px;height:15px}
.vxpp .st{margin-inline-start:auto;font-family:var(--mono);font-weight:500;font-size:9.5px;text-transform:uppercase;border-radius:6px;padding:3px 7px}
.vxpp .st-new{background:var(--amber2)}.vxpp .st-review{background:#e4e0fb;color:#4c3fb0}
.vxpp .st-replied{background:rgba(248,232,205,.95)}.vxpp .st-resolved{background:#e3ecd9;color:var(--green)}.vxpp .st-closed{background:#ddd8cd;color:var(--mute)}
.vxpp .cm-about{font-family:var(--mono);font-weight:500;font-size:10.5px;color:#a86a12;margin-top:6px;text-transform:uppercase}
.vxpp .cm p{font-size:13px;margin-top:4px;white-space:pre-wrap}
.vxpp .cm-files{display:flex;flex-wrap:wrap;gap:6px;margin-top:6px}
.vxpp .cm-files span{display:inline-flex;align-items:center;gap:4px;font-size:11px;background:var(--cream);border-radius:7px;padding:2px 8px}
.vxpp .cm-files svg{width:12px;height:12px}
.vxpp .rp{margin-top:8px;border-inline-start:2px solid var(--amber);padding-inline-start:10px}
.vxpp .rp.staff .av{background:var(--ink);color:#fff}
.vxpp .link{font-family:var(--mono);font-weight:500;font-size:11px;text-transform:uppercase;margin-top:6px}
.vxpp .compose{margin-top:12px;display:flex;flex-direction:column;gap:8px}
.vxpp .compose textarea,.vxpp .compose .name{width:100%;border:0;border-radius:12px;padding:10px 12px;font-size:13px;background:var(--panel);outline:none;font-family:var(--sans)}
.vxpp .about,.vxpp .replying{display:flex;flex-wrap:wrap;align-items:center;gap:6px;font-family:var(--mono);font-size:11px;color:var(--mute)}
.vxpp .replying button svg{width:14px;height:14px}
.vxpp .row-btns{display:flex;justify-content:space-between;gap:8px}
.vxpp .msg{font-size:12px;border-radius:10px;padding:6px 10px}.vxpp .msg.ok{background:#e3ecd9;color:var(--green)}.vxpp .msg.bad{background:#f3dcd5;color:var(--red)}
.vxpp .foot{margin-top:12px;display:flex;justify-content:space-between;flex-wrap:wrap;gap:8px;font-family:var(--mono);font-size:11px;color:#fff;
  text-shadow:0 1px 6px rgba(0,0,0,.3);padding:6px 4px}
.vxpp .fab{display:none}
.vxpp .only-narrow{display:none}
@media (max-width:1100px){.vxpp .grid{grid-template-columns:1fr}.vxpp .side{position:static}}
@media (max-width:820px){
  .vxpp{background:#E9E4DA}
  .vxpp .card{background:#FBF9F5}
  .vxpp .vxpx{position:absolute;bottom:auto;height:62vh}
  .vxpp .wrap{padding:12px 14px 96px}
  .vxpp .only-wide{display:none}.vxpp .only-narrow{display:flex;flex-direction:column;gap:8px}
  .vxpp .bcard{background:var(--panel);border-radius:14px;padding:12px}
  .vxpp .bc-top{display:flex;justify-content:space-between;align-items:center}
  .vxpp .bc-line{font-size:13px;margin-top:4px}
  .vxpp .bc-under{font-size:11.5px;color:#8a5a0e;margin-top:4px}
  .vxpp .bc-money{display:grid;grid-template-columns:repeat(3,1fr);gap:6px;margin-top:8px;border-top:1px dashed var(--line);padding-top:8px}
  .vxpp .bc-money small{display:block;font-family:var(--mono);font-size:9.5px;text-transform:uppercase;color:var(--mute)}
  .vxpp .bc-money b{font-family:var(--mono);font-weight:500;font-size:11.5px}
  .vxpp .bcard.tot{display:flex;justify-content:space-between;background:var(--amber2);font-family:var(--mono)}
  .vxpp .pcard{display:flex;align-items:center;gap:10px;background:var(--panel);border-radius:14px;padding:10px 12px}
  .vxpp .pc-mid{flex:1;display:flex;flex-direction:column}.vxpp .pc-mid b{font-family:var(--mono);font-weight:500}.vxpp .pc-mid small{font-size:11px;color:var(--mute)}
  .vxpp .filters .dt{flex:1 1 45%}.vxpp .filters .dt input{flex:1;min-width:0}
  .vxpp .filters select{flex:1 1 45%}
  .vxpp .foot{color:var(--mute);text-shadow:none}
  .vxpp .fab{display:flex;position:fixed;bottom:14px;inset-inline:14px;z-index:5;justify-content:center;align-items:center;gap:8px;
    background:var(--ink);color:#fff;border-radius:14px;padding:13px;font-family:var(--mono);font-weight:500;text-transform:uppercase;font-size:13px}
  .vxpp .cmts .list{max-height:none}
}`;
