// The supplier's portal (no login, /p/$token; owner 2026-12-08). Content = the statement PDF exactly (the fixed
// snapshot the link keeps: `SupplierView`); look = the owner's references (bright sky, teal, navy, a touch of
// gold), accordions, comments, PDF, Arabic / English, its own phone layout.
import {
  Fragment,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
  type PointerEvent as ReactPointerEvent,
} from "react";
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
import {
  balanceMoney,
  viewForSupplier,
  type ViewPayment,
} from "@/features/statements/supplier-paper";
import { ApogeeHero, type HeroTarget } from "./ApogeeHero";
import { STAGE_CLIPS, STAGE_CSS, STAGE_POSTER } from "./stage-css";
import { logoUrl } from "@/features/company/api";
import {
  portalViewQuery,
  sendPortalComment,
  uploadPortalFile,
  type PortalComment,
  type PortalFile,
} from "./api";
import {
  filterBookings,
  NO_FILTER,
  pageOf,
  readerBalance,
  readerCells,
  readerClosing,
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
  owesUs: ["مستحق عليكم", "Due from you"],
  weOwe: ["مستحق لكم", "Due to you"],
  count: ["عدد الحجوزات", "Bookings"],
  cost: ["إجمالي التكلفة", "Total cost"],
  paidSup: ["المدفوع لكم", "Paid to you"],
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
  charged: ["إجمالي المستحق لكم (التكلفة)", "Total due to you (cost)"],
  openingDue: ["رصيد افتتاحي على الحساب", "Opening balance on account"],
  additions: ["إضافات على الحساب", "Additions"],
  paidAll: ["إجمالي المدفوع لكم", "Total paid to you"],
  discounts: ["إجمالي الخصومات والتسويات", "Discounts & settlements"],
  wht: ["خصم تحت حساب الضريبة", "Tax withheld"],
  netShort: ["الرصيد الصافي", "Net balance"],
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
  noComments: [
    "مفيش تعليقات لسه — اكتب لو عندك أي ملاحظة على الكشف",
    "No comments yet — write if anything needs checking",
  ],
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
/** the customer's words where they differ from the supplier's (owner's answers 2026-12-08) */
const WC = {
  portal: ["بوابة العميل", "Customer Portal"],
  statement: ["كشف حساب عميل", "Customer Account Statement"],
  insurance: ["إجمالي المسدد", "Total paid"],
  owesUs: ["المستحق عليكم", "Due from you"],
  weOwe: ["رصيدكم لدينا", "Your credit with us"],
  cost: ["إجمالي قيمة الحجوزات", "Total bookings"],
  paidSup: ["المدفوع", "Paid"],
  charged: ["إجمالي قيمة الحجوزات", "Total bookings"],
  paidAll: ["إجمالي المسدد", "Total paid"],
  you: ["العميل", "Customer"],
  footer: ["كشف حساب عميل", "Customer statement"],
  confidential: ["سري — للعميل فقط", "Confidential — for the customer only"],
} as const satisfies Partial<Record<keyof typeof W, readonly [string, string]>>;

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

// a minus stays in front of the number inside Arabic text (an LTR mark keeps it from jumping to the end)
const fmt = (n: number) => {
  const v = Math.abs(n) < 0.005 ? 0 : n;
  const s = new Intl.NumberFormat("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Math.abs(v));
  return v < 0 ? `\u200E−${s}` : s;
};
const dayOf = (d: string, lang: Lang) =>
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
  // a customer's link reads with his words (owner 2026-12-08: «المصطلحات … العميل يختلف من المورد»)
  const cust = Boolean(q.data?.ok && q.data.snapshot.side === "customer");
  const t = (k: keyof typeof W) =>
    (cust && k in WC ? WC[k as keyof typeof WC] : W[k])[lang === "ar" ? 0 : 1];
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
      <div className="wrap">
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
  // the supplier reads this page: his balance, his sign (owner 2026-12-08)
  const co = (snap.company.name || snap.company.name_en).trim();
  const bal = readerBalance(snap, co);
  // a supplier's «paid at the supplier» line names the company; a customer's view has none
  const forHim = useMemo(
    () => (snap.side === "customer" ? snap : viewForSupplier(snap, co)),
    [snap, co],
  );
  const msLeft = new Date(expires).getTime() - Date.now();
  const leftText =
    msLeft > 86_400_000
      ? `${t("left")} ${Math.ceil(msLeft / 86_400_000)} ${t("days")}`
      : `${t("left")} ${Math.max(1, Math.ceil(msLeft / 3_600_000))} ${t("hours")}`;
  // after the first screen: one stage, four chapters (owner 2026-12-08, «Stratum»)
  const stageRef = useRef<HTMLElement>(null);
  const [chapter, setChapter] = useState<Chapter>("summary");
  // the chapters follow the page's scroll (owner 2026-12-08: «أنزل بالماوس سكرول داون … لازم أدوس») — choosing one
  // scrolls to its stretch; while that smooth scroll runs the stretches it passes don't take over
  const lockRef = useRef(0);
  const openChapter = (c: Chapter) => {
    setChapter(c);
    const el = stageRef.current;
    if (!el) return;
    lockRef.current = Date.now() + 1200;
    const top = el.getBoundingClientRect().top + window.scrollY;
    const span = el.offsetHeight - window.innerHeight;
    if (span > window.innerHeight * 0.5)
      window.scrollTo({ top: top + chapterOffset(c, span), behavior: "smooth" });
    else el.scrollIntoView({ behavior: "smooth", block: "start" });
  };
  const [scopeFor, setScopeFor] = useState<{ scope: CommentScope; ref: string } | null>(null);
  const askAbout = (scope: CommentScope, ref: string) => {
    setScopeFor({ scope, ref });
    openChapter("comments");
  };
  const [pdf, setPdf] = useState(false);
  const [pdfErr, setPdfErr] = useState("");

  return (
    <>
      <ApogeeHero
        snap={snap}
        expires={expires}
        lang={lang}
        setLang={setLang}
        pdfBusy={pdf}
        onPdf={() => setPdf(true)}
        go={(to) => openChapter(to)}
      />

      <ChaptersStage
        stageRef={stageRef}
        lockRef={lockRef}
        openChapter={openChapter}
        chapter={chapter}
        setChapter={setChapter}
        snap={snap}
        forHim={forHim}
        bal={bal}
        token={token}
        comments={comments}
        lang={lang}
        setLang={setLang}
        t={t}
        money={money}
        expires={expires}
        leftText={leftText}
        pdf={pdf}
        onPdf={() => setPdf(true)}
        askAbout={askAbout}
        scopeFor={scopeFor}
      />

      {pdf && (
        <PdfMaker
          snap={snap}
          onDone={(err) => {
            setPdf(false);
            setPdfErr(
              err
                ? lang === "ar"
                  ? "ماقدرناش نجهز الـ PDF — جرّب تاني"
                  : "Couldn't prepare the PDF — try again"
                : "",
            );
          }}
        />
      )}
      {pdfErr && (
        <div role="alert" className="pdf-err" onClick={() => setPdfErr("")}>
          {pdfErr}
        </div>
      )}
    </>
  );
}

const LATIN = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
const ARABIC = "ابتثجحخدذرزسشصضطظعغفقكلمنهوي";
const REDUCED = () =>
  typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** The prompt's decode: resolves left to right in 400 ms, a band 3.6 letters wide of random letters (Arabic ones for
 *  Arabic) re-rolled every 45 ms ahead of it, nothing past the band; the label's width is pinned first. */
function decodeLabel(el: HTMLElement, dur = 400) {
  const text = el.dataset.text ?? "";
  const x = el as HTMLElement & { _raf?: number; _t?: number };
  const settle = () => {
    if (x._raf) cancelAnimationFrame(x._raf);
    if (x._t) clearTimeout(x._t);
    x._raf = 0;
    x._t = 0;
    el.textContent = text;
  };
  settle();
  if (REDUCED() || !text) return;
  el.style.width = "";
  el.style.width = `${Math.ceil(el.getBoundingClientRect().width * 100) / 100}px`;
  const set = /[؀-ۿ]/.test(text) ? ARABIC : LATIN;
  const n = text.length;
  const rand: string[] = [];
  const roll = () => {
    for (let i = 0; i < n; i++) rand[i] = set.charAt((Math.random() * set.length) | 0);
  };
  roll();
  const t0 = performance.now();
  let last = 0;
  const step = (now: number) => {
    const p = Math.min(1, (now - t0) / dur);
    const front = p * n;
    if (now - last > 45) {
      roll();
      last = now;
    }
    let out = "";
    for (let i = 0; i < n; i++) {
      const c = text.charAt(i);
      if (i < front) out += c;
      else if (i < front + 3.6) out += c === " " ? " " : rand[i];
      else break;
    }
    el.textContent = out;
    if (p < 1) x._raf = requestAnimationFrame(step);
    else settle();
  };
  x._raf = requestAnimationFrame(step);
  x._t = window.setTimeout(settle, dur + 500);
}

/** A label whose text the decode may rewrite: React never owns its text node. */
function Dec({ text }: { text: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.dataset.text = text;
    el.style.width = "";
    el.textContent = text;
  }, [text]);
  return <span ref={ref} className="tx" />;
}

type Chapter = HeroTarget;
const CHAPTER_IDS: Chapter[] = ["summary", "bookings", "payments", "comments"];
/** where a chapter's stretch of the pinned stage sits: a little past its start, so it reads as chosen */
function chapterOffset(c: Chapter, span: number) {
  const i = Math.max(0, CHAPTER_IDS.indexOf(c));
  return i === 0 ? 0 : Math.round((span * (i + 0.15)) / CHAPTER_IDS.length);
}
const CHAPTERS: { id: Chapter; ar: string; en: string; clip: keyof typeof STAGE_CLIPS }[] = [
  { id: "summary", ar: "ملخص الحساب", en: "ACCOUNT SUMMARY", clip: "vision" },
  { id: "bookings", ar: "الحجوزات", en: "BOOKINGS", clip: "craftsmanship" },
  { id: "payments", ar: "المدفوعات", en: "PAYMENTS", clip: "origin" },
  { id: "comments", ar: "التعليقات", en: "COMMENTS", clip: "vision" },
];

/**
 * After the first screen (owner 2026-12-08, the «Stratum» prompt): one full-screen stage — hairline frame with
 * chamfered corners, the chapters rail on the left (ملخص الحساب · الحجوزات · المدفوعات · التعليقات), each chapter its
 * own page: a two-line headline rising out of a mask, a line of copy and a dark-glass panel with the data; the
 * chapter's clip fades in behind. Rail, hero links, the dock and «اكتب ملاحظة» all switch chapters here.
 */
function ChaptersStage({
  stageRef,
  lockRef,
  openChapter,
  chapter,
  setChapter,
  snap,
  forHim,
  bal,
  token,
  comments,
  lang,
  setLang,
  t,
  money,
  expires,
  leftText,
  pdf,
  onPdf,
  askAbout,
  scopeFor,
}: {
  stageRef: RefObject<HTMLElement | null>;
  lockRef: RefObject<number>;
  openChapter: (c: Chapter) => void;
  chapter: Chapter;
  setChapter: (c: Chapter) => void;
  snap: PortalSnapshot;
  forHim: PortalSnapshot;
  bal: ReturnType<typeof readerBalance>;
  token: string;
  comments: PortalComment[];
  lang: Lang;
  setLang: (l: Lang) => void;
  t: T;
  money: (n: number) => string;
  expires: string;
  leftText: string;
  pdf: boolean;
  onPdf: () => void;
  askAbout: (scope: CommentScope, ref: string) => void;
  scopeFor: { scope: CommentScope; ref: string } | null;
}) {
  const cur = snap.currency;
  const co = (snap.company.name || snap.company.name_en).trim();
  const logo = logoUrl(snap.company.logo_path);
  // what is drawn lags the chosen chapter by the swap (the copy drops into its mask, is replaced, rises back)
  const [shown, setShown] = useState<Chapter>(chapter);
  const [swapping, setSwapping] = useState(false);
  const [seen, setSeen] = useState(false);
  const [anim, setAnim] = useState(false);
  const videos = useRef<Record<string, HTMLVideoElement | null>>({});
  const reduced =
    typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  // full bleed out of the page column: the real viewport width (100vw counts the scrollbar)
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const fit = () => el.style.setProperty("--vw", `${document.documentElement.clientWidth}px`);
    fit();
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, [stageRef]);

  // the entrance runs once, when the stage first comes into view
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const io = new IntersectionObserver(
      (es) => {
        if (es.some((e) => e.isIntersecting)) {
          setSeen(true);
          if (!reduced) {
            setAnim(true);
            setTimeout(() => setAnim(false), 2200);
          }
          io.disconnect();
        }
      },
      { rootMargin: "0px 0px -35% 0px" },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [stageRef, reduced]);

  // the clips start loading a screen before the stage arrives
  const [near, setNear] = useState(false);
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const io = new IntersectionObserver(
      (es) => {
        if (es.some((e) => e.isIntersecting)) {
          setNear(true);
          io.disconnect();
        }
      },
      { rootMargin: "100% 0px" },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [stageRef]);

  const chapterNow = useRef(chapter);
  chapterNow.current = chapter;

  // scroll: the scene comes up slower than the page and settles from a slight zoom, the frame rises in with it —
  // one continuous move out of the first screen (--sp: 1 = a screen below, 0 = in place)
  useEffect(() => {
    const el = stageRef.current;
    if (!el || reduced) return;
    let raf = 0;
    const put = () => {
      raf = 0;
      const r = el.getBoundingClientRect();
      const vh = window.innerHeight;
      el.style.setProperty("--sp", Math.max(0, Math.min(1, r.top / vh)).toFixed(4));
      // pinned (desktop): the stretch scrolled through picks the chapter, and the scene keeps moving with it
      const span = r.height - vh;
      if (span < vh * 0.5) return;
      const q = Math.max(0, Math.min(1, -r.top / span));
      el.style.setProperty("--q", q.toFixed(4));
      if (Date.now() < (lockRef.current ?? 0)) return;
      const c = CHAPTERS[Math.min(CHAPTERS.length - 1, Math.floor(q * CHAPTERS.length))].id;
      if (c !== chapterNow.current) setChapter(c);
    };
    const ask = () => {
      if (!raf) raf = requestAnimationFrame(put);
    };
    put();
    window.addEventListener("scroll", ask, { passive: true });
    window.addEventListener("resize", ask);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("scroll", ask);
      window.removeEventListener("resize", ask);
    };
  }, [stageRef, reduced, lockRef, setChapter]);

  // mouse: the scene drifts against the pointer on a long ease (the prompt's own numbers), mouse only
  const bgRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = stageRef.current;
    const bg = bgRef.current;
    if (!el || !bg || reduced || !window.matchMedia("(pointer: fine)").matches) return;
    let tx = 0,
      ty = 0,
      cx = 0,
      cy = 0,
      running = false,
      raf = 0;
    const tick = () => {
      cx += (tx - cx) * 0.045;
      cy += (ty - cy) * 0.045;
      const w = window.innerWidth,
        h = window.innerHeight;
      const dx = -cx * w * 0.0156,
        dy = -cy * h * 0.015;
      const sc = 1 + 2 * Math.max(Math.abs(dx) / w, Math.abs(dy) / h) + 0.014 * Math.max(0, cy);
      bg.style.transform = `translate3d(${dx.toFixed(2)}px,${dy.toFixed(2)}px,0) scale(${sc.toFixed(4)})`;
      if (Math.abs(tx - cx) < 0.0004 && Math.abs(ty - cy) < 0.0004) {
        running = false;
        return;
      }
      raf = requestAnimationFrame(tick);
    };
    const wake = () => {
      if (!running) {
        running = true;
        raf = requestAnimationFrame(tick);
      }
    };
    const move = (e: PointerEvent) => {
      if (e.pointerType === "touch") return;
      const r = el.getBoundingClientRect();
      if (r.top > window.innerHeight || r.bottom < 0) return;
      tx = (e.clientX / window.innerWidth) * 2 - 1;
      ty = (e.clientY / window.innerHeight) * 2 - 1;
      wake();
    };
    const leave = () => {
      tx = 0;
      ty = 0;
      wake();
    };
    window.addEventListener("pointermove", move, { passive: true });
    el.addEventListener("pointerleave", leave);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("pointermove", move);
      el.removeEventListener("pointerleave", leave);
    };
  }, [stageRef, reduced]);

  // labels decode as the chrome arrives (the prompt's schedule), again on hover and on the chosen chapter
  useEffect(() => {
    if (!anim) return;
    const el = stageRef.current;
    if (!el) return;
    const at = (sel: string, t0: number, step = 0) =>
      el
        .querySelectorAll<HTMLElement>(sel)
        .forEach((x, i) => setTimeout(() => decodeLabel(x), t0 + i * step));
    at(".st-enter .tx", 330);
    at(".st-menu .tx", 390);
    at(".st-index li.on .tx", 660);
    at(".st-index li:not(.on) .tx", 720, 55);
    at(".st-dock .tx", 1000, 60);
  }, [anim, stageRef]);
  useEffect(() => {
    const t = stageRef.current?.querySelector<HTMLElement>(".st-index li.on .tx");
    if (t && seen) decodeLabel(t);
  }, [chapter]); // eslint-disable-line react-hooks/exhaustive-deps
  const onHover = (e: ReactPointerEvent) => {
    const b = (e.target as HTMLElement).closest("button, a");
    if (!b || !e.currentTarget.contains(b)) return;
    if ((b as HTMLElement).dataset.hov === "1") return;
    (b as HTMLElement).dataset.hov = "1";
    const t = b.querySelector<HTMLElement>(".tx");
    if (t) decodeLabel(t);
  };
  const onOut = (e: ReactPointerEvent) => {
    const b = (e.target as HTMLElement).closest("button, a") as HTMLElement | null;
    if (b && !b.contains(e.relatedTarget as Node)) delete b.dataset.hov;
  };

  // a newer choice always wins over a swap still running
  useEffect(() => {
    if (chapter === shown) return;
    setSwapping(true);
    const id = setTimeout(
      () => {
        setShown(chapter);
        requestAnimationFrame(() => setSwapping(false));
      },
      reduced ? 0 : 500,
    );
    return () => clearTimeout(id);
  }, [chapter]); // eslint-disable-line react-hooks/exhaustive-deps

  // the chapter's clip: loaded on demand once the stage is seen, faded in over the last one
  const clip = CHAPTERS.find((c) => c.id === chapter)!.clip;
  useEffect(() => {
    if (!near || reduced) return;
    const v = videos.current[clip];
    if (!v) return;
    if (!v.getAttribute("src")) {
      v.preload = "auto";
      v.src = STAGE_CLIPS[clip];
      v.load();
    }
    const go = () => {
      try {
        v.currentTime = 0;
      } catch {
        /* not seekable yet */
      }
      void v.play().catch(() => {});
      for (const [k, o] of Object.entries(videos.current)) {
        if (!o) continue;
        if (k === clip) o.classList.add("on");
        else if (o.classList.contains("on")) {
          o.classList.remove("on");
          setTimeout(() => {
            if (!o.classList.contains("on")) o.pause();
          }, 950);
        }
      }
    };
    if (v.readyState >= 3) go();
    else v.addEventListener("canplay", go, { once: true });
    return () => v.removeEventListener("canplay", go);
  }, [clip, near, reduced]);

  const ar = lang === "ar";
  const heads: Record<Chapter, [string, string, string]> = {
    summary: [
      ar ? "ملخص الحساب" : "Account summary",
      bal[lang],
      ar
        ? `${snap.party.name} · ${t("statement")} ${snap.number} · من ${short(snap.period.from)} إلى ${short(snap.period.to)} · صالح حتى ${dayOf(expires, lang)} (${leftText})`
        : `${snap.party.name} · statement ${snap.number} · ${short(snap.period.from)} – ${short(snap.period.to)} · valid until ${dayOf(expires, lang)} (${leftText})`,
    ],
    bookings: [
      ar ? "سجل الحجوزات" : "Bookings",
      ar ? `${snap.bookings} حجز في الفترة` : `${snap.bookings} in the period`,
      ar
        ? "اضغط رقم أي حجز عشان تكتب لنا ملاحظة عليه."
        : "Tap a booking number to write us a note about it.",
    ],
    payments: [
      ar ? "المدفوعات والتسويات" : "Payments & settlements",
      ar ? `${snap.payments.length} حركة` : `${snap.payments.length} entries`,
      ar
        ? snap.side === "customer"
          ? "كل اللي دفعتوه في الفترة، ومعادلة الرصيد في الآخر."
          : "كل اللي اتدفع لكم في الفترة، ومعادلة الرصيد في الآخر."
        : "Everything paid to you in the period, with the balance at the end.",
    ],
    comments: [
      ar ? "التعليقات والمراجعات" : "Comments & reviews",
      ar ? "اكتب لنا أي ملاحظة" : "Write us any note",
      ar
        ? `فريق الحسابات في شركة ${co} هيرد عليكم هنا.`
        : `${co}'s accounts team will answer you here.`,
    ],
  };
  const [h1, h2, blurb] = heads[shown];

  return (
    <section
      ref={stageRef as RefObject<HTMLElement>}
      id="pp-stage"
      className={`vxst${seen ? " seen" : ""}${anim ? " anim" : ""}${swapping ? " swapping" : ""}`}
      aria-label={t("statement")}
      onPointerOver={onHover}
      onPointerOut={onOut}
    >
      <style>{STAGE_CSS}</style>
      <div className="st-pin">
        <div className="st-par">
          <div
            ref={bgRef}
            className="st-bg"
            style={{ backgroundImage: `url(${STAGE_POSTER})` }}
            role="img"
            aria-label=""
          >
            {(["vision", "craftsmanship", "origin"] as const).map((k) => (
              <video
                key={k}
                ref={(el) => {
                  videos.current[k] = el;
                }}
                muted
                loop
                playsInline
                preload="none"
                aria-hidden="true"
              />
            ))}
          </div>
        </div>
        <div className="st-shade" />
        <div className="st-seam" />

        <div className="st-frame">
          <span className="ln ln-t" />
          <span className="ln ln-b" />
          <span className="ln ln-l" />
          <span className="ln ln-r" />
          <span className="cn cn-tl" />
          <span className="cn cn-tr" />
          <span className="cn cn-bl" />
          <span className="cn cn-br" />

          <a
            className="st-logo"
            href="#top"
            aria-label={snap.company.name}
            onClick={(e) => (e.preventDefault(), window.scrollTo({ top: 0, behavior: "smooth" }))}
          >
            {logo && <img src={logo} alt="" />}
            <b>{snap.company.name_en || snap.company.name}</b>
          </a>

          <nav className="st-mast" aria-label="actions">
            <button
              type="button"
              className="st-pill st-enter lbl"
              onClick={() => setLang(ar ? "en" : "ar")}
            >
              <svg viewBox="0 0 7 11" aria-hidden="true">
                <rect x="0" y="0" width="4" height="5" />
                <rect x="3" y="4" width="4" height="4" />
                <rect x="0" y="7" width="4" height="4" />
              </svg>
              <Dec text={ar ? "ENGLISH" : "عربي"} />
            </button>
            <button type="button" className="st-pill st-menu lbl" onClick={onPdf} disabled={pdf}>
              <svg viewBox="0 0 10 10" aria-hidden="true">
                <rect x="0" y="0" width="4" height="4" rx=".8" />
                <rect x="6" y="0" width="4" height="4" rx=".8" />
                <rect x="0" y="6" width="4" height="4" rx=".8" />
                <rect x="6" y="6" width="4" height="4" rx=".8" />
              </svg>
              <Dec text={pdf ? "…" : ar ? "تحميل PDF" : "PDF"} />
            </button>
          </nav>

          <ul className="st-index" aria-label={ar ? "الأقسام" : "Chapters"}>
            {CHAPTERS.map((c) => (
              <li key={c.id} className={c.id === chapter ? "on" : ""}>
                <button
                  type="button"
                  aria-current={c.id === chapter ? "true" : undefined}
                  onClick={() => openChapter(c.id)}
                >
                  <Dec text={ar ? c.ar : c.en} />
                </button>
              </li>
            ))}
          </ul>

          <div className="st-body">
            <h2 className="st-head">
              <span className="hrow">
                <span className="hrise">{h1}</span>
              </span>
              <span className="hrow">
                <span
                  className="hrise"
                  style={{ color: shown === "summary" ? "var(--cream)" : undefined }}
                >
                  {h2}
                </span>
              </span>
            </h2>
            <p className="st-blurb">{blurb}</p>
            <div className="st-panel">
              <span className="st-glass" />
              <svg
                className="st-edge"
                viewBox="0 0 1000 400"
                preserveAspectRatio="none"
                aria-hidden="true"
              >
                <path
                  d="M3.5.5 H985.5 L999.5 14.5 V396.5 L996.5 399.5 H14.5 L.5 385.5 V3.5 Z"
                  vectorEffect="non-scaling-stroke"
                />
              </svg>
              <div className="st-scroll">
                {shown === "summary" ? (
                  <div className="st-sum">
                    <div>
                      <p className="st-cap">{t("summary")}</p>
                      <div className="st-cells">
                        <div
                          className={`st-cell big${bal.due === "supplier" ? " good" : bal.due === "company" ? " owe" : ""}`}
                        >
                          <span className="k">{t("net")}</span>
                          <span className="v" dir="ltr">
                            {balanceMoney(bal.value)}
                            <small>{cur}</small>
                          </span>
                          <span className="c">{bal[lang]}</span>
                        </div>
                        <div className="st-cell good">
                          <span className="k">{t("weOwe")}</span>
                          <span className="v" dir="ltr">
                            {fmt(readerCells(snap).toHim)}
                            <small>{cur}</small>
                          </span>
                        </div>
                        <div className="st-cell bad">
                          <span className="k">
                            {t("owesUs")} {ar ? `لصالح شركة ${co}` : `to ${co}`}
                          </span>
                          <span className="v" dir="ltr">
                            {fmt(readerCells(snap).fromHim)}
                            <small>{cur}</small>
                          </span>
                        </div>
                        <div className="st-cell" style={{ gridColumn: "1 / -1" }}>
                          <span className="k">{t("insurance")}</span>
                          <span className="v" dir="ltr">
                            {fmt(readerCells(snap).fourth)}
                            <small>{cur}</small>
                          </span>
                        </div>
                      </div>
                    </div>
                    <div>
                      <p className="st-cap">{t("activity")}</p>
                      <div className="st-cells">
                        <div className="st-cell">
                          <span className="k">{t("count")}</span>
                          <span className="v">{snap.bookings}</span>
                        </div>
                        <div className="st-cell">
                          <span className="k">{t("cost")}</span>
                          <span className="v" dir="ltr">
                            {fmt(snap.totals.total)}
                            <small>{cur}</small>
                          </span>
                        </div>
                        <div className="st-cell">
                          <span className="k">{t("paidSup")}</span>
                          <span className="v" dir="ltr">
                            {fmt(snap.totals.paid)}
                            <small>{cur}</small>
                          </span>
                        </div>
                        <div className={`st-cell${snap.totals.remaining > 0.005 ? " bad" : ""}`}>
                          <span className="k">{t("remaining")}</span>
                          <span className="v" dir="ltr">
                            {fmt(snap.totals.remaining)}
                            <small>{cur}</small>
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>
                ) : shown === "bookings" ? (
                  <Register
                    snap={forHim}
                    lang={lang}
                    t={t}
                    money={money}
                    onAsk={(ref) => askAbout("booking", ref)}
                  />
                ) : shown === "payments" ? (
                  <Payments
                    snap={snap}
                    lang={lang}
                    t={t}
                    money={money}
                    onAsk={(ref) => askAbout("payment", ref)}
                  />
                ) : (
                  <Comments
                    token={token}
                    snap={snap}
                    comments={comments}
                    lang={lang}
                    t={t}
                    preset={scopeFor}
                  />
                )}
              </div>
            </div>
          </div>

          <div className="st-dock">
            <span className="rule" />
            <span className="div div-l" />
            <span className="div div-r" />
            <button
              type="button"
              className="d-a lbl"
              onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
            >
              <svg
                viewBox="0 0 5 7"
                width="7"
                height="10"
                aria-hidden="true"
                style={{ transform: "rotate(180deg)" }}
              >
                <path d="M0 0 H5 L2.5 3 Z" />
                <path d="M0 4 H5 L2.5 7 Z" />
              </svg>
              <Dec text={ar ? "لأعلى" : "TOP"} />
            </button>
            <button type="button" className="d-b lbl" onClick={() => askAbout("statement", "")}>
              <Dec text={ar ? "اكتب ملاحظة على الكشف" : "WRITE A NOTE"} />
            </button>
            <button type="button" className="d-c lbl" onClick={onPdf} disabled={pdf}>
              <Dec text={ar ? "تحميل PDF" : "DOWNLOAD PDF"} />
              <svg
                viewBox="0 0 16 15"
                width="16"
                height="15"
                aria-hidden="true"
                style={{ fill: "none", stroke: "currentColor", strokeWidth: 1.6 }}
              >
                <path d="M8 1 V10 M4 6.5 L8 10.5 L12 6.5 M2 13.5 H14" />
              </svg>
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}

function Register({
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

  return (
    <div>
      <div className="filters">
        <label className="search">
          <Search />
          <input
            value={f.q}
            placeholder={t("search")}
            onChange={(e) => set({ q: e.target.value })}
          />
        </label>
        <label className="dt">
          <span>{t("from")}</span>
          <input type="date" value={f.from} onChange={(e) => set({ from: e.target.value })} />
        </label>
        <label className="dt">
          <span>{t("to")}</span>
          <input type="date" value={f.to} onChange={(e) => set({ to: e.target.value })} />
        </label>
        <select
          value={f.status}
          onChange={(e) => set({ status: e.target.value as RegFilter["status"] })}
        >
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
                            <button
                              type="button"
                              className="refbtn"
                              dir="ltr"
                              onClick={() => onAsk(b.ref)}
                              title={t("report")}
                            >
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
                        <td className={`num${r.remaining > 0.005 ? " amber" : ""}`}>
                          {fmt(r.remaining)}
                        </td>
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
                          <td colSpan={12} dir="auto">
                            {r.under}
                          </td>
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
                      {b.rows
                        .map((x) => x.roomType)
                        .filter(Boolean)
                        .join(" · ")}
                    </div>
                  )}
                  {b.rows.some((x) => x.under) && (
                    <div className="bc-under">{b.rows.find((x) => x.under)?.under}</div>
                  )}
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
              <button
                type="button"
                className="btn tiny"
                disabled={pg.page <= 1}
                onClick={() => setPage(pg.page - 1)}
              >
                ‹
              </button>
              <span>
                {t("page")} {pg.page} {t("of")} {pg.pages}
              </span>
              <button
                type="button"
                className="btn tiny"
                disabled={pg.page >= pg.pages}
                onClick={() => setPage(pg.page + 1)}
              >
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
  const co = (snap.company.name || snap.company.name_en).trim();
  // the closing as the supplier reads it: plus = due to him (m.closing ≥ 0 = we owe him)
  const close = readerClosing(snap, co);
  const lines: [string, number, boolean][] = [
    [t("opening"), m.opening, false],
    [t("charged"), m.charged, false],
    ...(m.openingDue > 0.005
      ? ([[t("openingDue"), m.openingDue, false]] as [string, number, boolean][])
      : []),
    ...(m.additions > 0.005
      ? ([[t("additions"), m.additions, false]] as [string, number, boolean][])
      : []),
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
                      <span className={`chip ${TYPE_CLS[x.type] ?? "chip-set"}`}>
                        {typeWord(x, lang)}
                      </span>
                    </td>
                    <td>{x.desc || "—"}</td>
                    <td className={`num${x.refund ? " red" : ""}`}>
                      {fmt(x.refund ? -x.amount : x.amount)}
                    </td>
                    <td>
                      <button
                        type="button"
                        className="ask"
                        onClick={() => onAsk(x.ref || short(x.date))}
                        title={t("report")}
                      >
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
                <span className={`chip ${TYPE_CLS[x.type] ?? "chip-set"}`}>
                  {typeWord(x, lang)}
                </span>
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
        <div className={`rl close ${close.due === "company" ? "we" : "he"}`}>
          <span>
            {t("netShort")} — {close[lang]}
          </span>
          <b dir="ltr">{`${snap.currency} ${balanceMoney(close.value)}`}</b>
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
      await sendPortalComment({
        token,
        scope,
        ref: scope === "statement" ? "" : ref,
        body,
        name,
        parent: replyTo,
        files: up,
      });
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
    c.scope === "statement"
      ? t("aboutAll")
      : `${c.scope === "booking" ? t("aboutBooking") : t("aboutPayment")} ${c.ref}`;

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
                      <b>
                        {r.author === "staff"
                          ? `${snap.company.name_en || snap.company.name} — ${t("team")}`
                          : r.author_name || t("you")}
                      </b>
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
            {t("reply")}:{" "}
            {scopeWord(comments.find((c) => c.id === replyTo) ?? { scope: "statement", ref: "" })}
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
              <input
                value={ref}
                maxLength={60}
                onChange={(e) => setRef(e.target.value)}
                placeholder="#"
              />
            ) : null}
          </div>
        )}
        <textarea
          ref={box}
          rows={3}
          maxLength={2000}
          value={body}
          placeholder={t("write")}
          onChange={(e) => setBody(e.target.value)}
        />
        <input
          className="name"
          value={name}
          maxLength={80}
          placeholder={t("yourName")}
          onChange={(e) => setName(e.target.value)}
        />
        {files.length > 0 && (
          <div className="cm-files">
            {files.map((f, i) => (
              <span key={i}>
                <Paperclip /> {f.name}
                <button
                  type="button"
                  onClick={() => setFiles((x) => x.filter((_, j) => j !== i))}
                  aria-label="x"
                >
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
function PdfMaker({ snap, onDone }: { snap: PortalSnapshot; onDone: (error?: string) => void }) {
  const box = useRef<HTMLDivElement>(null);
  // the parent passes a new callback on every render: keep the latest without restarting the PDF
  const done = useRef(onDone);
  done.current = onDone;
  useEffect(() => {
    let stop = false;
    const go = async () => {
      try {
        const { pagesToPdf, fontsReady } = await import("@/features/vouchers/pdf");
        await fontsReady();
        // wait until the pages stop changing (the paper lays itself out after measuring)
        let last = -1;
        for (let i = 0; i < 40 && !stop; i++) {
          await new Promise((r) => setTimeout(r, 150));
          const n = box.current?.querySelectorAll("[data-pdf-page]").length ?? 0;
          if (n > 0 && n === last) break;
          last = n;
        }
        if (stop) return;
        if (!box.current) throw new Error("PDF");
        const pages = Array.from(
          box.current.querySelectorAll<HTMLElement>(".vxsp > div > [data-pdf-page]"),
        );
        const { downloadBlob } = await import("@/features/documents/pdf");
        const blob = await pagesToPdf(pages, { landscape: false });
        downloadBlob(
          blob,
          `${snap.party.name} - ${snap.side === "customer" ? "كشف حساب" : "كشف حساب مورد"} ${snap.number}.pdf`,
        );
        if (!stop) done.current();
      } catch (e) {
        console.error("portal pdf", e);
        if (!stop) done.current(e instanceof Error && e.message ? e.message : "PDF");
      }
    };
    void go();
    return () => {
      stop = true;
    };
  }, [snap]);
  return (
    <div
      ref={box}
      aria-hidden="true"
      style={{ position: "fixed", left: -20000, top: 0, width: 794 }}
      dir="ltr"
    >
      <SupplierPaperView view={snap} company={snap.company} />
    </div>
  );
}

const PORTAL_CSS = `
.vxpp .pdf-err{position:fixed;left:50%;bottom:24px;transform:translateX(-50%);z-index:50;background:#3b1414;color:#ffd9d2;
  border:1px solid rgba(255,255,255,.15);padding:12px 18px;font-size:14px;font-weight:600;cursor:pointer;max-width:90vw}
.vxpp{--navy:#0f2a3d;--teal:#0f7d75;--teal2:#00b3a5;--ink:#163247;--mute:#5b7385;--line:#d8e7f0;--gold:#c9a24b;
  --green:#14915a;--red:#d23b3b;--amber:#b7791f;min-height:100vh;color:var(--ink);
  font-family:"Cairo","Tajawal","Inter",system-ui,sans-serif;position:relative}
.vxpp[dir=ltr]{font-family:"Inter","Cairo",system-ui,sans-serif}
.vxpp svg{width:18px;height:18px;flex:none}
.vxpp .mini{width:13px;height:13px;vertical-align:-2px}
.vxpp .spin{animation:vxpp-spin 1s linear infinite}@keyframes vxpp-spin{to{transform:rotate(360deg)}}
.vxpp .wrap{position:relative;z-index:1;max-width:1240px;margin:0 auto;padding:18px 18px 120px}
/* the old sky picture behind the page is gone (owner 2026-12-08: «اللي ورا ده المفروض مش موجود»): the hero and the
   stage cover the page; anything else sits on their night */
.vxpp{background:#04070d}
.vxpp .wrap:has(> .vxst){padding:0 !important}
.vxpp .wrap:has(> .vxst) > .ap{margin-top:0 !important;margin-bottom:0 !important}
.vxpp .center{min-height:70vh;display:grid;place-items:center}
.vxpp .card{background:rgba(255,255,255,.86);backdrop-filter:blur(10px);-webkit-backdrop-filter:blur(10px);
  border:1px solid rgba(255,255,255,.9);border-radius:18px;box-shadow:0 10px 30px -12px rgba(15,42,61,.25)}
.vxpp .closed{padding:36px 30px;text-align:center;max-width:420px}
.vxpp .closed svg{width:42px;height:42px;color:var(--amber);margin:0 auto 10px}
.vxpp .closed h1{font-size:20px;font-weight:800;color:var(--navy)}.vxpp .closed p{color:var(--mute);margin-top:6px}
.vxpp .top{display:flex;justify-content:space-between;align-items:center;gap:12px}
.vxpp .brand{display:flex;align-items:center;gap:12px}
.vxpp .brand img{height:42px;width:auto;object-fit:contain}
.vxpp .brand>div{display:flex;flex-direction:column;line-height:1.15}
.vxpp .brand b{font-size:20px;font-weight:800;color:var(--navy);font-family:Inter,sans-serif}
.vxpp .brand span{font-size:11px;color:var(--mute)}
.vxpp .pill{display:inline-flex!important;align-items:center;gap:6px;background:var(--teal);color:#fff!important;font-size:12px!important;
  padding:6px 12px;border-radius:999px;font-weight:600;box-shadow:0 4px 12px -4px rgba(15,125,117,.6)}
.vxpp .pill svg{width:14px;height:14px}
.vxpp .lang{display:flex;background:rgba(255,255,255,.85);border-radius:999px;padding:3px;border:1px solid var(--line)}
.vxpp .lang button{display:flex;align-items:center;gap:4px;border-radius:999px;padding:5px 12px;font-size:12px;font-weight:600;color:var(--mute)}
.vxpp .lang button.on{background:var(--teal2);color:#fff}
.vxpp .lang svg{width:14px;height:14px}
.vxpp .hero{text-align:center;margin:18px 0 16px}
.vxpp .hero h1{font-size:clamp(22px,3vw,32px);font-weight:800;color:var(--navy);text-shadow:0 1px 0 rgba(255,255,255,.7)}
.vxpp .hero p{margin-top:4px;color:var(--ink);font-size:14px;display:inline-block;padding-bottom:6px;border-bottom:2px solid var(--gold)}
.vxpp .strip{display:grid;grid-template-columns:repeat(4,1fr);padding:14px 6px}
.vxpp .cell{display:flex;gap:10px;align-items:flex-start;padding:4px 14px}
.vxpp .cell+.cell{border-inline-start:1px solid var(--line)}
.vxpp .cell .ic{color:var(--gold);margin-top:2px}.vxpp .cell .ic svg{width:24px;height:24px}
.vxpp .cell b{display:block;font-size:15px;color:var(--navy)}
.vxpp .cell small{display:block;font-size:12px;color:var(--mute);margin-top:2px}
.vxpp .left{display:inline-block;margin-top:6px;background:var(--green);color:#fff;border-radius:999px;font-size:11px;padding:2px 10px;font-weight:700}
.vxpp .actions{display:flex;gap:10px;margin:14px 0;flex-wrap:wrap}
.vxpp .btn{display:inline-flex;align-items:center;gap:7px;border-radius:999px;padding:9px 18px;font-size:13px;font-weight:700;cursor:pointer;
  transition:transform .15s,box-shadow .15s}
.vxpp .btn:disabled{opacity:.6;cursor:default}
.vxpp .btn.primary{background:linear-gradient(180deg,#139a8f,var(--teal));color:#fff;box-shadow:0 8px 18px -8px rgba(15,125,117,.8)}
.vxpp .btn.primary:not(:disabled):hover{transform:translateY(-1px)}
.vxpp .btn.ghost{background:#fff;color:var(--navy);border:1px solid var(--line)}
.vxpp .btn.tiny{padding:6px 12px;font-size:12px;background:#eef6fa;color:var(--teal);border:1px solid var(--line)}
.vxpp .btn.tiny svg{width:14px;height:14px}
.vxpp .grid{display:grid;grid-template-columns:minmax(0,1fr) 320px;gap:16px;align-items:start}
.vxpp .main{display:flex;flex-direction:column;gap:14px;min-width:0}
.vxpp .pair{display:grid;grid-template-columns:1.15fr 1fr;gap:14px}
.vxpp .side{position:sticky;top:14px}
.vxpp .acc-head{display:flex;align-items:center;gap:10px;width:100%;padding:14px 16px;text-align:start}
.vxpp .acc-head .ic{color:var(--gold)}.vxpp .acc-head .ic svg{width:22px;height:22px}
.vxpp .acc-head .tt{display:flex;flex-direction:column;line-height:1.2}
.vxpp .acc-head b{font-size:16px;color:var(--navy);font-weight:800}
.vxpp .acc-head small{font-size:11px;color:var(--mute);font-family:Inter,sans-serif}
.vxpp .chev{margin-inline-start:auto;color:var(--mute);transition:transform .2s}.vxpp .chev.up{transform:rotate(180deg)}
.vxpp .acc-body{padding:0 16px 16px}
.vxpp .acc.dark .acc-head{background:linear-gradient(180deg,#139a8f,var(--teal));border-radius:18px 18px 0 0}
.vxpp .acc.dark .acc-head b,.vxpp .acc.dark .acc-head .ic,.vxpp .acc.dark .chev{color:#fff}
.vxpp .acc.dark .acc-body{padding-top:14px}
.vxpp .sum{display:flex;flex-direction:column;gap:6px}
.vxpp .sum .row{display:flex;justify-content:space-between;align-items:center;padding:8px 12px;border-radius:10px;font-size:14px}
.vxpp .sum .row b{font-family:Inter,sans-serif;font-weight:800;font-size:15px;color:var(--navy)}
.vxpp .sum .cap{display:block;font-size:11.5px;font-weight:600;opacity:.85;margin-top:2px}
.vxpp .sum .netrow{background:linear-gradient(90deg,#0f7d75,#139a8f);color:#fff}.vxpp .sum .netrow b{color:#fff}
.vxpp .sum .green{background:#e8f7ef;color:var(--green)}.vxpp .sum .green b{color:var(--green)}
.vxpp .sum .red{background:#fdecec;color:var(--red)}.vxpp .sum .red b{color:var(--red)}
.vxpp .act{display:grid;grid-template-columns:1fr 1fr;gap:8px}
.vxpp .act>div{background:#f3f9fc;border:1px solid var(--line);border-radius:12px;padding:10px 12px}
.vxpp .act small{display:block;font-size:12px;color:var(--mute)}
.vxpp .act b{display:block;margin-top:4px;font-family:Inter,sans-serif;font-weight:800;color:var(--navy);font-size:15px}
.vxpp .act b.big{font-size:26px}
.vxpp .amber{color:var(--amber)!important}.vxpp .red{color:var(--red)!important}.vxpp .muted{color:var(--mute)}
.vxpp .filters{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-bottom:10px}
.vxpp .filters input,.vxpp .filters select,.vxpp .about select,.vxpp .about input{border:1px solid var(--line);border-radius:999px;background:#fff;
  padding:6px 12px;font-size:12px;color:var(--ink);outline:none}
.vxpp .filters input:focus,.vxpp .filters select:focus{border-color:var(--teal2)}
.vxpp .search{display:flex;align-items:center;gap:6px;flex:1 1 220px;border:1px solid var(--line);border-radius:999px;background:#fff;padding:0 10px}
.vxpp .search input{border:0!important;flex:1;padding:6px 0!important}.vxpp .search svg{width:15px;height:15px;color:var(--mute)}
.vxpp .dt{display:flex;align-items:center;gap:4px;font-size:12px;color:var(--mute)}
.vxpp .tbl-wrap{overflow-x:auto;border-radius:12px;border:1px solid var(--line)}
.vxpp .tbl{width:100%;border-collapse:collapse;font-size:12px;background:#fff}
.vxpp .tbl th{background:var(--teal);color:#fff;font-weight:700;padding:9px 6px;text-align:start;white-space:nowrap}
.vxpp .tbl td{padding:8px 6px;border-top:1px solid #edf3f7;vertical-align:top}
.vxpp .tbl tr.cont td{border-top-style:dashed}
.vxpp .tbl tbody tr:hover td{background:#f5fbfd}
.vxpp .tbl .num{font-family:Inter,sans-serif;white-space:nowrap;font-variant-numeric:tabular-nums}
.vxpp .tbl tr.under td{border-top:0;padding-top:0;font-size:11.5px;color:var(--teal)}
.vxpp .tbl tfoot td{background:var(--teal);color:#fff;font-weight:800;padding:10px 8px}
.vxpp .refbtn{white-space:nowrap;font-family:Inter,sans-serif;font-weight:800;color:var(--navy);text-decoration:underline dotted;text-underline-offset:3px}
.vxpp .badge{display:inline-block;border-radius:999px;font-size:11px;font-weight:700;padding:2px 10px;white-space:nowrap}
.vxpp .b-paid{background:#dff5ea;color:var(--green)}.vxpp .b-open{background:#fff3dc;color:var(--amber)}
.vxpp .chip{display:inline-block;border-radius:999px;font-size:11.5px;font-weight:700;padding:3px 12px}
.vxpp .chip-pay{background:#d9f5ea;color:#0d7a4c}.vxpp .chip-disc{background:#fff0c9;color:#9a6a00}.vxpp .chip-set{background:#ece6ff;color:#5b3fb5}
.vxpp .ask{color:var(--mute)}.vxpp .ask:hover{color:var(--teal)}.vxpp .ask svg{width:16px;height:16px}
.vxpp .empty{color:var(--mute);font-size:13px;padding:14px;text-align:center}
.vxpp .pager{display:flex;justify-content:center;align-items:center;gap:10px;margin-top:10px;font-size:12px;color:var(--mute)}
.vxpp .recon{margin-top:14px;background:#f3f9fc;border:1px solid var(--line);border-radius:12px;padding:12px 14px}
.vxpp .recon h4{font-weight:800;color:var(--navy);margin-bottom:6px;font-size:14px}
.vxpp .rl{display:flex;justify-content:space-between;font-size:13px;padding:4px 0;border-bottom:1px dashed var(--line)}
.vxpp .rl b{font-family:Inter,sans-serif}
.vxpp .rl.close{border:0;margin-top:6px;padding:8px 10px;border-radius:10px;font-weight:800}
.vxpp .rl.close.we{background:#fdecec;color:var(--red)}.vxpp .rl.close.he{background:#e8f7ef;color:var(--green)}
.vxpp .cmts .list{display:flex;flex-direction:column;gap:10px;max-height:52vh;overflow:auto;padding-inline-end:2px}
.vxpp .cm{background:#fff;border:1px solid var(--line);border-radius:14px;padding:10px 12px}
.vxpp .cm-head{display:flex;align-items:center;gap:8px}
.vxpp .cm-head>div{display:flex;flex-direction:column;line-height:1.2}
.vxpp .cm-head b{font-size:13px;color:var(--navy)}.vxpp .cm-head small{font-size:11px;color:var(--mute)}
.vxpp .av{width:28px;height:28px;border-radius:999px;background:#eaf5f8;display:grid;place-items:center;color:var(--teal)}
.vxpp .av svg{width:15px;height:15px}
.vxpp .st{margin-inline-start:auto;font-size:10.5px;border-radius:999px;padding:2px 8px;font-weight:700}
.vxpp .st-new{background:#fff3dc;color:var(--amber)}.vxpp .st-review{background:#e3f1fd;color:#1d6fb8}
.vxpp .st-replied{background:#dcf4f1;color:var(--teal)}.vxpp .st-resolved{background:#dff5ea;color:var(--green)}
.vxpp .st-closed{background:#eef1f4;color:var(--mute)}
.vxpp .cm-about{font-size:11px;color:var(--gold);margin-top:6px;font-weight:700}
.vxpp .cm p{font-size:13px;margin-top:4px;white-space:pre-wrap}
.vxpp .cm-files{display:flex;flex-wrap:wrap;gap:6px;margin-top:6px}
.vxpp .cm-files span{display:inline-flex;align-items:center;gap:4px;font-size:11px;background:#f1f6f9;border-radius:999px;padding:2px 8px}
.vxpp .cm-files svg{width:12px;height:12px}
.vxpp .rp{margin-top:8px;border-inline-start:3px solid var(--teal2);padding-inline-start:10px}
.vxpp .rp.staff .av{background:var(--teal);color:#fff}
.vxpp .link{font-size:12px;color:var(--teal);font-weight:700;margin-top:6px}
.vxpp .compose{margin-top:12px;display:flex;flex-direction:column;gap:8px}
.vxpp .compose textarea,.vxpp .compose .name{width:100%;border:1px solid var(--line);border-radius:12px;padding:10px 12px;font-size:13px;background:#fff;outline:none}
.vxpp .compose textarea:focus,.vxpp .compose .name:focus{border-color:var(--teal2)}
.vxpp .about,.vxpp .replying{display:flex;flex-wrap:wrap;align-items:center;gap:6px;font-size:12px;color:var(--mute)}
.vxpp .replying button svg{width:14px;height:14px}
.vxpp .row-btns{display:flex;justify-content:space-between;gap:8px}
.vxpp .row-btns .btn{padding:8px 14px}
.vxpp .msg{font-size:12px;border-radius:10px;padding:6px 10px}.vxpp .msg.ok{background:#dff5ea;color:var(--green)}.vxpp .msg.bad{background:#fdecec;color:var(--red)}
.vxpp .foot{margin-top:22px;display:flex;justify-content:space-between;flex-wrap:wrap;gap:8px;font-size:12px;color:#fff;
  background:rgba(15,42,61,.55);backdrop-filter:blur(6px);border-radius:14px;padding:10px 16px}
.vxpp .fab{display:none}
.vxpp .only-narrow{display:none}
@media (max-width:1100px){.vxpp .grid{grid-template-columns:1fr}.vxpp .side{position:static}}
@media (max-width:860px){.vxpp .pair{grid-template-columns:1fr}.vxpp .strip{grid-template-columns:1fr 1fr;row-gap:12px}
  .vxpp .cell:nth-child(3){border-inline-start:0}}
@media (max-width:767px){
  .vxpp .wrap{padding:12px 12px 96px}
  .vxpp .brand b{font-size:17px}.vxpp .brand img{height:34px}.vxpp .pill{display:none!important}
  .vxpp .hero{margin:12px 0}
  .vxpp .strip{grid-template-columns:1fr;padding:6px}.vxpp .cell{padding:10px}.vxpp .cell+.cell{border-inline-start:0;border-top:1px solid var(--line)}
  .vxpp .actions .primary{display:none}
  .vxpp .actions .ghost{width:100%;justify-content:center}
  .vxpp .only-wide{display:none}.vxpp .only-narrow{display:flex;flex-direction:column;gap:8px}
  .vxpp .bcard{background:#fff;border:1px solid var(--line);border-radius:14px;padding:12px}
  .vxpp .bc-top{display:flex;justify-content:space-between;align-items:center}
  .vxpp .bc-line{font-size:13px;margin-top:4px}
  .vxpp .bc-under{font-size:11.5px;color:var(--teal);margin-top:4px}
  .vxpp .bc-money{display:grid;grid-template-columns:repeat(3,1fr);gap:6px;margin-top:8px;border-top:1px dashed var(--line);padding-top:8px}
  .vxpp .bc-money small{display:block;font-size:10.5px;color:var(--mute)}.vxpp .bc-money b{font-size:12px;font-family:Inter,sans-serif}
  .vxpp .bcard.tot{display:flex;justify-content:space-between;background:var(--teal);color:#fff;font-weight:800}
  .vxpp .pcard{display:flex;align-items:center;gap:10px;background:#fff;border:1px solid var(--line);border-radius:14px;padding:10px 12px}
  .vxpp .pc-mid{flex:1;display:flex;flex-direction:column}.vxpp .pc-mid b{font-family:Inter,sans-serif}.vxpp .pc-mid small{font-size:11px;color:var(--mute)}
  .vxpp .filters .dt{flex:1 1 45%}.vxpp .filters .dt input{flex:1;min-width:0}
  .vxpp .filters select{flex:1 1 45%}
  .vxpp .fab{display:flex;position:fixed;bottom:14px;inset-inline:14px;z-index:5;justify-content:center;align-items:center;gap:8px;
    background:linear-gradient(180deg,#139a8f,var(--teal));color:#fff;border-radius:999px;padding:13px;font-weight:800;font-size:15px;
    box-shadow:0 12px 28px -10px rgba(15,42,61,.6)}
  .vxpp .cmts .list{max-height:none}
}`;
