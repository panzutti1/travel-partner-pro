// The supplier's account statement PDF (owner 2026-12-07, «Premium Supplier Account Statement» reference + prompt):
// A4 portrait, deep teal / turquoise / muted gold on white, Arabic first with English under it. Cover · account
// summary · booking register · payments & reconciliation (the register and the payments continue on more pages
// when they are long). Every figure comes from what the system already computes:
//  - the register and the payments = `customerBookings` / `customerMoney` (supplier side: room per row, cost /
//    paid / left — never our customer's name, our selling price or our profit: owner 2026-12-02 / 2026-12-07);
//  - the reconciliation = `paperModel` (same formula as before);
//  - «التأمين / الرصيد الإجمالي / المورد عليه لينا / إحنا علينا للمورد» = the supplier page's own cards
//    (`supplierStanding`), passed in as `standing`; without it those rows fall back to the statement's balance.
// The customer's paper is unchanged (`StatementPaper`). Scoped CSS `.vxsp`; every page is `[data-pdf-page]`.
import "@fontsource/inter/400.css";
import "@fontsource/inter/600.css";
import "@fontsource/inter/700.css";
import "@fontsource/cairo/600.css";
import "@fontsource/cairo/700.css";
import {
  ArrowDown,
  ArrowUp,
  BarChart3,
  Building2,
  Calculator,
  CalendarDays,
  CalendarRange,
  Coins,
  FileText,
  Layers,
  MapPin,
  ReceiptText,
  ShieldCheck,
  Tag,
  Wallet,
} from "lucide-react";
import { useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { OffscreenStage } from "@/components/app/OffscreenStage";
import { logoUrl, type Company } from "@/features/company/api";
import type { StatementRow } from "@/features/finance/api";
import type { StatementDetail } from "./api";
import { countText, customerBookings, customerMoney, period, type CustMoneyRow } from "./customer-sheet";
import { paperModel } from "./paper";
import { fillPages, type StatementTail } from "./StatementPaper";

export const SUP_PAGE_W = 794;
export const SUP_PAGE_H = 1123;
const PAD_X = 34;
const PAD_TOP = 30;
/** the footer line + the coast decoration under the content */
const PAD_BOTTOM = 118;
// a little room above the coast fade
const BODY = SUP_PAGE_H - PAD_TOP - PAD_BOTTOM - 28;

/** The supplier page's four cards (see `supplierStanding`), per currency. */
export type SupplierStanding = {
  insurance: number;
  /** signed: minus = we owe him */
  net: number;
  owesUs: number;
  weOwe: number;
  /** bookings not checked in yet (not counted until check-in) */
  coming: number;
  comingRefs: string[];
};

export const SUP_STATEMENT_CSS = `
.vxsp{--teal:#0a4a4f;--teal2:#06353a;--turq:#1fb3a3;--gold:#c6a15b;--gold2:#e3c88f;--ink:#14313a;--muted:#6f8287;
 --line:#e3e9e8;--soft:#f3f7f6;--paper:#fcfbf8;--good:#1e8a4c;--goodbg:#eaf6ee;--bad:#c4343c;--badbg:#fcecec;
 font-family:"Cairo","Readex Pro","Noto Sans Arabic",Tahoma,Arial,sans-serif;color:var(--ink);font-size:11px;
 line-height:1.45;font-variant-numeric:tabular-nums;direction:ltr}
.vxsp *{box-sizing:border-box}
.vxsp .page{width:${SUP_PAGE_W}px;height:${SUP_PAGE_H}px;position:relative;overflow:hidden;background:var(--paper);
 padding:${PAD_TOP}px ${PAD_X}px 0}
.vxsp .ar{direction:rtl;unicode-bidi:isolate}
.vxsp .ltr{direction:ltr;unicode-bidi:isolate}
.vxsp .en{font-family:"Inter",sans-serif;font-weight:400;color:var(--muted);font-size:10px}
.vxsp .num{font-family:"Inter",sans-serif;font-weight:700;direction:ltr;unicode-bidi:isolate;white-space:nowrap}
.vxsp .brand{display:flex;align-items:center;gap:9px;direction:ltr}
.vxsp .brand img{height:40px;width:auto;max-width:120px;object-fit:contain}
.vxsp .brand .wm{display:flex;flex-direction:column;line-height:1.05}
.vxsp .brand .wm b{font-family:"Inter",sans-serif;font-size:21px;font-weight:700;color:var(--teal2)}
.vxsp .brand .wm small{font-family:"Inter",sans-serif;font-size:8px;color:var(--muted);letter-spacing:.3px}
.vxsp .ico{color:var(--gold);flex:none}
.vxsp .ico.t{color:var(--teal)}
/* cover */
.vxsp .cover{padding:0;background:var(--teal2);color:#fff}
.vxsp .cover .photo{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;object-position:72% 50%}
.vxsp .cover .shade{position:absolute;inset:0;background:linear-gradient(180deg,rgba(4,43,47,.94) 0%,rgba(5,52,56,.86) 30%,rgba(5,52,56,.25) 58%,rgba(4,40,44,.15) 72%,rgba(4,40,44,.7) 100%)}
.vxsp .cover .top{position:absolute;top:34px;left:38px;right:38px;display:flex;justify-content:space-between;align-items:flex-start}
.vxsp .cover .brand .wm b{color:#fff}.vxsp .cover .brand .wm small{color:#cfe3e1}
.vxsp .cover .brand img{background:rgba(255,255,255,.92);border-radius:8px;padding:4px 6px}
.vxsp .cover .kick{font-family:"Inter",sans-serif;font-size:13px;letter-spacing:1.6px;text-align:left;line-height:1.35;padding-bottom:6px;border-bottom:2px solid var(--gold)}
.vxsp .cover .titles{position:absolute;top:150px;left:0;right:0;text-align:center}
.vxsp .cover h1{font-family:"Cairo",sans-serif;font-weight:700;font-size:58px;margin:0;line-height:1.15}
.vxsp .cover .sub{font-family:"Inter",sans-serif;font-size:22px;margin-top:2px;color:#eaf4f3}
.vxsp .cover .bar{width:86px;height:3px;background:var(--gold);margin:22px auto 0;border-radius:2px}
.vxsp .cover .who{margin-top:34px;display:flex;flex-direction:column;align-items:center;gap:6px}
.vxsp .cover .who .nm{display:flex;align-items:center;gap:12px;font-size:32px;font-weight:700}
.vxsp .cover .who .nm svg{color:var(--gold2)}
.vxsp .cover .who .cd{font-family:"Inter",sans-serif;font-size:15px;color:#e3efee}
.vxsp .cover .who .pl{display:flex;align-items:center;gap:6px;font-size:14px;color:#e3efee}
.vxsp .cover .wave{position:absolute;left:0;right:0;bottom:0;height:200px}
.vxsp .cover .strip{position:absolute;left:0;right:0;bottom:0;height:150px;display:grid;grid-template-columns:repeat(3,1fr);
 align-items:center;padding:30px 40px 18px;direction:rtl}
.vxsp .cover .strip>div{display:flex;align-items:center;gap:12px;justify-content:center;padding:0 10px}
.vxsp .cover .strip>div+div{border-right:1px solid rgba(227,200,143,.45)}
.vxsp .cover .strip label{display:block;font-size:13px;font-weight:700;color:#fff}
.vxsp .cover .strip span{display:block;font-size:12.5px;color:#e9f3f2}
.vxsp .cover .strip svg{color:var(--gold2)}
/* page head */
.vxsp .band{position:absolute;left:0;right:0;top:0;height:150px;overflow:hidden}
.vxsp .band img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;object-position:50% 60%}
.vxsp .band:after{content:"";position:absolute;inset:0;background:linear-gradient(90deg,rgba(252,251,248,0) 0%,rgba(252,251,248,.15) 38%,rgba(252,251,248,.93) 58%,var(--paper) 70%)}
.vxsp .band svg.curve{position:absolute;left:0;right:0;bottom:-1px;width:100%;height:58px;z-index:1}
.vxsp .phead{position:relative;z-index:2;display:flex;justify-content:space-between;align-items:flex-start;direction:rtl;min-height:96px}
.vxsp .phead .t{display:flex;align-items:center;gap:12px}
.vxsp .phead h2{margin:0;font-size:30px;font-weight:700;color:var(--teal2);line-height:1.15}
.vxsp .phead .t .en{font-size:15px;color:var(--ink)}
.vxsp .phead .t .rule{width:120px;height:2px;background:var(--gold);margin-top:6px}
.vxsp .phead .brandBox{direction:ltr;padding-top:4px}
.vxsp .infobar{position:relative;z-index:2;display:grid;grid-template-columns:1.25fr 1fr 1.4fr;direction:rtl;border:1px solid var(--line);
 background:#f6f9f9;border-radius:14px;padding:12px 6px;margin-top:6px}
.vxsp .infobar>div{display:flex;align-items:center;gap:10px;padding:0 14px}
.vxsp .infobar>div+div{border-right:1px solid #d4dedd}
.vxsp .infobar label{display:block;font-size:11px;color:var(--ink);font-weight:600}
.vxsp .infobar label .en{display:block;font-size:9px}
.vxsp .infobar b{display:block;font-size:12.5px;color:var(--teal2);white-space:nowrap}
.vxsp .infobar small{display:block;font-size:9.5px;color:var(--muted);font-family:"Inter",sans-serif;direction:ltr;unicode-bidi:isolate;text-align:right}
.vxsp .sec{display:flex;align-items:center;justify-content:flex-start;gap:10px;direction:rtl;margin:22px 0 10px}
.vxsp .sec h3{margin:0;font-size:18px;font-weight:700;color:var(--teal2);line-height:1.2}
.vxsp .sec h3 .en{display:block;font-size:12px;color:var(--ink);font-weight:400}
.vxsp .sec .gl{flex:1;height:1.5px;background:linear-gradient(270deg,var(--gold),rgba(198,161,91,.25));margin-right:14px}
/* summary rows */
.vxsp .rows{display:grid;gap:7px}
.vxsp .srow{display:flex;justify-content:space-between;align-items:center;direction:rtl;border:1px solid var(--line);border-radius:11px;
 padding:10px 16px;background:#f5f8f8;min-height:58px}
.vxsp .srow .l{display:flex;align-items:center;gap:12px}
.vxsp .srow .l b{font-size:15px;color:var(--ink);font-weight:700}
.vxsp .srow .l b small{font-size:11.5px;font-weight:600;color:var(--muted);margin-right:6px}
.vxsp .srow .l .en{display:block;font-size:10px}
.vxsp .srow .v{font-size:21px}
.vxsp .srow .v small{display:block;font-size:9px;font-weight:400;color:var(--muted);text-align:left;margin-top:1px}
.vxsp .srow.hero{background:linear-gradient(90deg,#0d5a5f,#063e43);border-color:#0b4a4f;color:#fff}
.vxsp .srow.hero .l b,.vxsp .srow.hero .v,.vxsp .srow.hero .en{color:#fff}
.vxsp .srow.hero .l b small,.vxsp .srow.hero .v small{color:#cfe5e3}
.vxsp .srow.hero .ico{color:var(--gold2)}
.vxsp .srow.good{background:var(--goodbg);border-color:#cfe8d7}.vxsp .srow.good .v{color:var(--good)}.vxsp .srow.good .ico{color:var(--good)}
.vxsp .srow.bad{background:var(--badbg);border-color:#f3d2d4}.vxsp .srow.bad .v{color:var(--bad)}.vxsp .srow.bad .ico{color:var(--bad)}
.vxsp .note{direction:rtl;font-size:10px;color:var(--muted);margin:6px 0 0}
/* activity grid */
.vxsp .act{border:1px solid var(--line);border-radius:12px;overflow:hidden;direction:rtl;background:#fff}
.vxsp .act .h,.vxsp .act .b{display:grid;grid-template-columns:repeat(4,1fr)}
.vxsp .act .h{background:linear-gradient(90deg,#0d5a5f,#063e43);color:#fff}
.vxsp .act .h>div{display:flex;align-items:center;gap:8px;justify-content:center;padding:10px 8px;font-size:12.5px;font-weight:700}
.vxsp .act .h>div .en{display:block;color:#d8ebe9;font-size:9.5px}
.vxsp .act .h svg{color:var(--gold2)}
.vxsp .act .h>div+div,.vxsp .act .b>div+div{border-right:1px solid rgba(207,222,221,.6)}
.vxsp .act .b>div{text-align:center;padding:16px 8px;font-size:17px}
.vxsp .act .b>div.ok{color:var(--good)}.vxsp .act .b>div.due{color:var(--bad)}
/* tables */
.vxsp table{width:100%;border-collapse:separate;border-spacing:0;direction:rtl;table-layout:fixed}
.vxsp .tw{border:1px solid var(--line);border-radius:12px;overflow:hidden;background:#fff}
.vxsp thead th{background:var(--teal);color:#fff;font-weight:700;font-size:10.5px;padding:8px 5px;text-align:center;line-height:1.2;vertical-align:middle}
.vxsp thead th .en{display:block;color:#cfe5e3;font-size:8.5px;font-weight:400}
.vxsp tbody td{padding:7px 5px;border-bottom:1px solid #edf1f0;text-align:center;vertical-align:middle;font-size:10.5px}
.vxsp tbody tr:nth-child(even) td{background:#f7faf9}
.vxsp tbody td .s{display:block;color:var(--muted);font-size:9px}
.vxsp tbody td.ref{color:var(--teal);font-family:"Inter",sans-serif;font-weight:700;direction:ltr}
.vxsp tbody td.cont{color:var(--muted);font-size:9px}
.vxsp tbody td.n{font-family:"Inter",sans-serif;font-weight:600;direction:ltr}
.vxsp tbody td.n.due{color:var(--bad)}
.vxsp tbody td.n.neg{color:var(--bad)}
.vxsp tfoot td{background:#0b4f54;color:#fff;font-weight:700;padding:10px 3px;text-align:center;font-size:10px}
.vxsp tfoot td.lbl{font-size:13px}
.vxsp tfoot td.lbl .en{color:#d8ebe9;font-size:9px;display:block}
.vxsp .chip{display:inline-block;border-radius:7px;padding:2px 10px;font-size:10px;font-weight:700;line-height:1.3}
.vxsp .chip .en{display:block;font-size:8px;color:inherit;opacity:.8}
.vxsp .chip.pay{background:#e3f4ea;color:#1b7a43}.vxsp .chip.back{background:#fdeaea;color:#b02c34}
.vxsp .chip.disc{background:#fbf1dc;color:#8d6619}.vxsp .chip.set{background:#e1f1f8;color:#1d6c8c}
.vxsp .empty{direction:rtl;text-align:center;color:var(--muted);padding:26px;border:1px dashed var(--line);border-radius:12px;background:#fff}
/* reconciliation */
.vxsp .recon{border:1px solid var(--line);border-radius:12px;overflow:hidden;background:#fff}
.vxsp .recon .r{display:grid;grid-template-columns:1.2fr 1fr .9fr;align-items:center;direction:rtl;padding:5px 16px;border-bottom:1px solid #edf1f0;font-size:12.5px}
.vxsp .recon .r:nth-child(even){background:#f7faf9}
.vxsp .recon .r .en{font-size:10.5px;color:var(--ink)}
.vxsp .recon .r .num{text-align:left;font-size:14px}
.vxsp .recon .r .num.minus{color:var(--good)}
.vxsp .total{display:grid;grid-template-columns:1.2fr 1fr .9fr;align-items:center;direction:rtl;margin-top:8px;border-radius:11px;
 padding:11px 16px;background:linear-gradient(90deg,#0d5a5f,#063e43);color:#fff}
.vxsp .total b{font-size:16px;display:flex;align-items:center;gap:10px}.vxsp .total svg{color:var(--gold2)}
.vxsp .total .en{color:#d8ebe9;font-size:11px}
.vxsp .total .num{text-align:left;font-size:18px}
.vxsp .sign{display:grid;grid-template-columns:1fr 1fr 1fr;align-items:center;direction:rtl;margin-top:12px;padding-top:12px;border-top:1.5px solid rgba(198,161,91,.55)}
.vxsp .sign>div{text-align:center;padding:0 12px}
.vxsp .sign>div+div{border-right:1px solid #d4dedd}
.vxsp .sign .prep{font-size:14px}.vxsp .sign .prep b{display:block;font-size:17px;color:var(--teal2)}
.vxsp .sign .logo img{max-height:70px;max-width:160px;object-fit:contain}
.vxsp .sign .logo .wm{font-family:"Inter",sans-serif;font-size:22px;font-weight:700;color:var(--teal2)}
.vxsp .sign .line{height:36px;border-bottom:1.5px solid #8ea2a5;margin:0 22px 6px}
.vxsp .sign .who b{display:block;font-size:14px}
/* footer + decoration */
.vxsp .coast{position:absolute;left:0;right:0;bottom:0;height:130px;overflow:hidden}
.vxsp .coast img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;object-position:50% 55%;opacity:.9}
.vxsp .coast:before{content:"";position:absolute;inset:0;z-index:1;background:linear-gradient(180deg,var(--paper) 0%,rgba(252,251,248,.55) 40%,rgba(252,251,248,0) 75%)}
.vxsp .coast svg{position:absolute;left:0;right:0;bottom:0;width:100%;height:130px;z-index:2}
.vxsp .foot{position:absolute;left:${PAD_X}px;right:${PAD_X}px;bottom:16px;z-index:3;display:flex;justify-content:space-between;align-items:flex-end;
 direction:rtl;font-size:10.5px;color:var(--ink)}
.vxsp .foot .pg{text-align:left;direction:rtl;background:rgba(252,251,248,.86);border-radius:8px;padding:3px 8px}
.vxsp .foot .pg b{font-family:"Inter",sans-serif}
.vxsp .foot .pg .en{display:block;font-size:9.5px;color:var(--ink)}
.vxsp .foot .doc{background:rgba(252,251,248,.86);border-radius:8px;padding:3px 8px}
.vxsp .foot .doc .en{display:block;font-size:9.5px;color:var(--ink)}
`;

const MONTHS_AR = ["يناير", "فبراير", "مارس", "أبريل", "مايو", "يونيو", "يوليو", "أغسطس", "سبتمبر", "أكتوبر", "نوفمبر", "ديسمبر"];
const MONTHS_EN = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const ymd = (iso: string | null | undefined) => /^(\d{4})-(\d{2})-(\d{2})/.exec(iso ?? "");
/** «07 ديسمبر 2026» */
export function dayAr(iso: string | null | undefined) {
  const m = ymd(iso);
  return m ? `${m[3]} ${MONTHS_AR[Number(m[2]) - 1]} ${m[1]}` : "";
}
/** «07 Dec 2026» */
export function dayEnShort(iso: string | null | undefined) {
  const m = ymd(iso);
  return m ? `${m[3]} ${MONTHS_EN[Number(m[2]) - 1]} ${m[1]}` : "";
}
/** «07/12/2026» */
const dmyS = (iso: string | null | undefined) => {
  const m = ymd(iso);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : "";
};
const fmt = (n: number) =>
  new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n);
const r2 = (n: number) => Math.round(n * 100) / 100;

/** what kind of supplier it is, in a word (from his types) */
export function supplierKindWord(types: readonly string[] | null | undefined) {
  const t = new Set(types ?? []);
  if (t.has("hotel")) return "فندق";
  if (t.has("agency")) return "وسيط فنادق";
  if (t.has("transport")) return "شركة نقل";
  if (t.has("airline") || t.has("flight")) return "طيران";
  return "مورد";
}

/** a payment line as the payments table shows it: type chip + description */
export function payLine(x: CustMoneyRow): { type: string; en: string; tone: string; desc: string; descEn: string } {
  const tone =
    x.move === "خصم" || x.move === "خصم ضريبة"
      ? "disc"
      : x.move === "مقاصة"
        ? "set"
        : x.refund
          ? "back"
          : "pay";
  const en =
    tone === "disc" ? "Discount" : tone === "set" ? "Settlement" : tone === "back" ? "Refund" : "Payment";
  const type =
    tone === "disc" ? x.move : tone === "set" ? "تسوية" : tone === "back" ? "استرداد" : "دفعة";
  const how = [x.way, x.account].filter(Boolean).join(" — ");
  const desc = [x.ref, how, x.transferRef ? `تحويل رقم ${x.transferRef}` : ""].filter(Boolean).join(" · ");
  return { type, en, tone, desc, descEn: x.notes };
}

type RegRow = ReturnType<typeof customerBookings>[number]["rows"][number] & {
  n: number;
  ref: string;
  start: boolean;
};

const REG_COLS = [26, 80, 86, 104, 66, 66, 42, 40, 72, 72, 72]; // = 726
const PAY_COLS = [28, 88, 92, 368, 150]; // = 726

function Cols({ w }: { w: number[] }) {
  return (
    <colgroup>
      {w.map((x, i) => (
        <col key={i} style={{ width: x }} />
      ))}
    </colgroup>
  );
}

function RegRowView({ r, cont }: { r: RegRow; cont: boolean }) {
  return (
    <tr>
      <td className="n">{r.n}</td>
      {r.start || cont ? <td className="ref">{r.ref}</td> : <td className="cont">تابع للحجز</td>}
      <td>{r.name || "—"}</td>
      <td>
        {r.title}
        {r.service && <span className="s">{r.service}</span>}
      </td>
      <td>
        <span className="ltr">{dmyS(r.checkIn) || "—"}</span>
        {r.checkOut && <span className="s ltr">{dmyS(r.checkOut)}</span>}
      </td>
      <td>
        {r.roomType || "—"}
        {r.meal && <span className="s">{r.meal}</span>}
      </td>
      <td>{countText(r.rooms, r.countWord) || "—"}</td>
      <td className="n">{r.nights ?? "—"}</td>
      <td className={`n ${r.total < 0 ? "neg" : ""}`}>{fmt(r.total)}</td>
      <td className="n">{fmt(r.paid)}</td>
      <td className={`n ${r.remaining > 0.005 ? "due" : ""}`}>{fmt(r.remaining)}</td>
    </tr>
  );
}

function PayRowView({ x, n }: { x: CustMoneyRow; n: number }) {
  const l = payLine(x);
  return (
    <tr>
      <td className="n">{n}</td>
      <td className="n">{dmyS(x.date)}</td>
      <td>
        <span className={`chip ${l.tone}`}>
          {l.type}
          <span className="en">{l.en}</span>
        </span>
      </td>
      <td style={{ textAlign: "right", paddingRight: 10 }}>
        {l.desc || "—"}
        {l.descEn && <span className="s">{l.descEn}</span>}
      </td>
      <td className={`n ${x.refund ? "neg" : ""}`} style={{ fontSize: 12 }}>
        {x.refund ? `(${fmt(x.amount)})` : fmt(x.amount)}
      </td>
    </tr>
  );
}

export function SupplierStatementPaper({
  d,
  rows,
  company,
  today,
  standing,
  kind,
  place,
  tail,
}: {
  d: StatementDetail;
  rows: readonly StatementRow[];
  company: Company;
  today: string;
  standing?: SupplierStanding | null;
  /** «فندق» / «وسيط فنادق» … */
  kind?: string;
  /** city / address, when the system has it */
  place?: string;
  /** one more page after the payments (the supplier's cheques) */
  tail?: StatementTail;
}) {
  const m = paperModel(d, rows, today);
  const per = period(d, today);
  const cur = d.currency;
  const books = useMemo(() => customerBookings(d), [d]);
  const pays = useMemo(() => customerMoney(d), [d]);
  const reg: RegRow[] = useMemo(() => {
    const out: RegRow[] = [];
    let n = 0;
    for (const b of books)
      b.rows.forEach((r, i) => {
        n += 1;
        out.push({ ...r, n, ref: b.ref, start: i === 0 });
      });
    return out;
  }, [books]);
  const sum = (k: "total" | "paid" | "remaining") => r2(reg.reduce((s, r) => s + r[k], 0));
  const logo = logoUrl(company.logo_path);
  const nameEn = (company.name_en || company.name).trim();
  const money = (v: number) => `${cur} ${fmt(v)}`;

  // where we stand: the supplier page's cards; else the statement's own closing balance
  const st: SupplierStanding = standing ?? {
    insurance: m.insurance,
    net: -m.closing,
    owesUs: m.closing < 0 ? -m.closing : 0,
    weOwe: m.closing > 0 ? m.closing : 0,
    coming: m.coming,
    comingRefs: m.comingRefs,
  };

  const brand = (
    <span className="brand">
      {logo && <img src={logo} alt="" crossOrigin="anonymous" />}
      <span className="wm">
        <b>{nameEn}</b>
        {company.name && company.name !== nameEn && <small className="ar">{company.name}</small>}
      </span>
    </span>
  );

  // ---- measure offscreen, then lay the rows on pages
  const regRef = useRef<HTMLTableSectionElement>(null);
  const payRef = useRef<HTMLTableSectionElement>(null);
  const regHeadRef = useRef<HTMLDivElement>(null);
  const payHeadRef = useRef<HTMLDivElement>(null);
  const reconRef = useRef<HTMLDivElement>(null);
  const [layout, setLayout] = useState<{ reg: number[][]; pay: number[][]; reconAlone: boolean }>(
    () => ({ reg: [reg.map((_, i) => i)], pay: [pays.map((_, i) => i)], reconAlone: false }),
  );
  const sig = `${d.generated_at}|${d.party.id}|${cur}|${d.from}|${d.to}|${reg.length}|${pays.length}`;
  useLayoutEffect(() => {
    const run = () => {
      const regCap = BODY - (regHeadRef.current?.offsetHeight ?? 260);
      const payCap = BODY - (payHeadRef.current?.offsetHeight ?? 200);
      const rh = Array.from(regRef.current?.children ?? []).map((c) => (c as HTMLElement).offsetHeight);
      const ph = Array.from(payRef.current?.children ?? []).map((c) => (c as HTMLElement).offsetHeight);
      // the last measured register row is the totals row: it must fit on the last page too
      const regPages = fillPages(rh, regCap).map((p) => p.filter((i) => i < reg.length));
      if (regPages.length > 1 && !regPages[regPages.length - 1]!.length) {
        const prev = regPages[regPages.length - 2]!;
        regPages[regPages.length - 1]!.push(prev.pop()!);
      }
      const payPages = fillPages(ph, payCap);
      const recon = reconRef.current?.offsetHeight ?? 460;
      const lastUsed = (payPages[payPages.length - 1] ?? []).reduce((s, i) => s + (ph[i] ?? 0), 0);
      setLayout({ reg: regPages, pay: payPages, reconAlone: ph.length > 0 && lastUsed + recon > payCap });
    };
    run();
    void document.fonts?.ready.then(run);
    const t = setTimeout(run, 400);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sig]);

  const regPages = layout.reg.length ? layout.reg : [[]];
  const payPages = layout.pay.length ? layout.pay : [[]];
  const total = 2 + regPages.length + payPages.length + (layout.reconAlone ? 1 : 0) + (tail ? 1 : 0);
  let pageNo = 0;
  const foot = () => {
    pageNo += 1;
    return (
      <div className="foot">
        <div className="doc">
          كشف حساب مورد · {nameEn}
          <span className="en">Supplier Account Statement</span>
        </div>
        <div className="pg">
          صفحة <b>{pageNo}</b> من <b>{total}</b>
          <span className="en">
            Page {pageNo} of {total}
          </span>
        </div>
      </div>
    );
  };
  const coast = (
    <div className="coast" aria-hidden="true">
      <img src="/brand/supplier-statement/coast.jpg" alt="" />
      <svg viewBox="0 0 794 150" preserveAspectRatio="none" fill="none">
        <path d="M0 150 L0 118 C210 150 430 70 794 58 L794 150 Z" fill="rgba(6,53,58,.0)" />
        <path d="M0 122 C220 150 440 72 794 60" stroke="#c6a15b" strokeWidth="2" />
        <path d="M470 150 C600 118 700 100 794 96 L794 150 Z" fill="#0a4a4f" opacity=".92" />
      </svg>
    </div>
  );
  const band = (
    <div className="band" aria-hidden="true">
      <img src="/brand/supplier-statement/band.jpg" alt="" />
      <svg className="curve" viewBox="0 0 794 58" preserveAspectRatio="none" fill="none">
        <path d="M0 58 L0 34 C180 6 330 52 794 26 L794 58 Z" fill="#fcfbf8" />
        <path d="M0 34 C180 6 330 52 794 26" stroke="#c6a15b" strokeWidth="2" />
      </svg>
    </div>
  );
  const phead = (ar: string, en: string, icon: ReactNode, withBand = true) => (
    <>
      {withBand && band}
      <div className="phead">
        <div className="t">
          {icon}
          <div>
            <h2>{ar}</h2>
            <div className="en">{en}</div>
            <div className="rule" />
          </div>
        </div>
        <div className="brandBox">{brand}</div>
      </div>
    </>
  );
  const infobar = (
    <div className="infobar">
      <div>
        <Building2 className="ico t" size={26} strokeWidth={1.5} />
        <span>
          <label>
            المورد<span className="en">Supplier</span>
          </label>
          <b>{d.party.name}</b>
        </span>
      </div>
      <div>
        <Tag className="ico t" size={24} strokeWidth={1.5} />
        <span>
          <label>
            كود المورد<span className="en">Supplier Code</span>
          </label>
          <b className="ltr">{d.party.code}</b>
        </span>
      </div>
      <div>
        <CalendarRange className="ico t" size={24} strokeWidth={1.5} />
        <span>
          <label>
            فترة التقرير<span className="en">Reporting Period</span>
          </label>
          <b>
            من {dayAr(per.from)} إلى {dayAr(per.to)}
          </b>
          <small>
            {dayEnShort(per.from)} – {dayEnShort(per.to)}
          </small>
        </span>
      </div>
    </div>
  );
  const sec = (ar: string, en: string, icon: ReactNode) => (
    <div className="sec">
      {icon}
      <h3>
        {ar}
        <span className="en">{en}</span>
      </h3>
      <span className="gl" />
    </div>
  );

  const regTableHead = (
    <thead>
      <tr>
        <th>#</th>
        <th>
          رقم الحجز<span className="en">Booking Ref.</span>
        </th>
        <th>
          مستلم الخدمة<span className="en">Guest</span>
        </th>
        <th>
          الفندق / الخدمة<span className="en">Service</span>
        </th>
        <th>
          الدخول / الخروج<span className="en">In / Out</span>
        </th>
        <th>
          الغرفة / النوع<span className="en">Room / Type</span>
        </th>
        <th>
          العدد<span className="en">Qty</span>
        </th>
        <th>
          الليالي<span className="en">Nights</span>
        </th>
        <th>
          التكلفة<span className="en">Cost ({cur})</span>
        </th>
        <th>
          المدفوع<span className="en">Paid ({cur})</span>
        </th>
        <th>
          المتبقي<span className="en">Due ({cur})</span>
        </th>
      </tr>
    </thead>
  );
  const regFoot = (
    <tr>
      <td colSpan={8} className="lbl">
        الإجماليات<span className="en">Totals</span>
      </td>
      <td className="num">{fmt(sum("total"))}</td>
      <td className="num">{fmt(sum("paid"))}</td>
      <td className="num">{fmt(sum("remaining"))}</td>
    </tr>
  );
  const regHead = (
    <>
      {phead("سجل الحجوزات", "Booking Register", <CalendarDays className="ico" size={40} strokeWidth={1.4} />)}
      {infobar}
      <div style={{ height: 14 }} />
    </>
  );
  const payTableHead = (
    <thead>
      <tr>
        <th>#</th>
        <th>
          التاريخ<span className="en">Date</span>
        </th>
        <th>
          النوع<span className="en">Type</span>
        </th>
        <th>
          الوصف<span className="en">Description</span>
        </th>
        <th>
          المبلغ ({cur})<span className="en">Amount ({cur})</span>
        </th>
      </tr>
    </thead>
  );
  const payHead = (
    <>
      {phead("المدفوعات والتسويات", "Payments & Reconciliation", <Coins className="ico" size={40} strokeWidth={1.4} />)}
      {sec("سجل المدفوعات والتحصيلات", "Payments & Collection Register", <ReceiptText className="ico t" size={30} strokeWidth={1.4} />)}
    </>
  );
  const owe = m.closing >= -0.005;
  const reconRows: [string, string, number, boolean][] = [
    ["رصيد افتتاحي", "Opening Balance", m.opening, false],
    ["إجمالي المستحق للمورد (التكلفة)", "Total Supplier Cost (Bookings)", m.charged, false],
    ...(m.openingDue > 0.005 ? ([["رصيد افتتاحي على الحساب", "Opening Dues", m.openingDue, false]] as [string, string, number, boolean][]) : []),
    ...(m.additions > 0.005 ? ([["إضافات على الحساب", "Additions", m.additions, false]] as [string, string, number, boolean][]) : []),
    ["إجمالي المدفوعات", "Total Payments", m.paid, true],
    ["إجمالي الخصومات", "Total Discounts", m.discounts, true],
    ...(m.wht > 0.005 ? ([["خصم تحت حساب الضريبة", "Withholding Tax", m.wht, true]] as [string, string, number, boolean][]) : []),
  ];
  const recon = (
    <div>
      {sec("معادلة الرصيد", "Balance Reconciliation", <Calculator className="ico" size={30} strokeWidth={1.4} />)}
      <div className="recon">
        {reconRows.map(([ar, en, v, minus]) => (
          <div key={en} className="r">
            <span>{ar}</span>
            <span className="en ltr">{en}</span>
            <span className={`num ${minus && v > 0.005 ? "minus" : ""}`}>
              {minus && v > 0.005 ? `(${money(v)})` : money(v)}
            </span>
          </div>
        ))}
      </div>
      <div className="total">
        <b>
          <Layers size={22} strokeWidth={1.5} />
          {owe ? "الرصيد المستحق للمورد (الصافي)" : "رصيدنا لدى المورد (الصافي)"}
        </b>
        <span className="en ltr">{owe ? "Net Balance Payable" : "Net Credit Balance"}</span>
        <span className="num">{money(Math.abs(m.closing))}</span>
      </div>
      {(m.coming > 0.005 || m.insurance > 0.005) && (
        <p className="note">
          {m.coming > 0.005 &&
            `حجوزات قادمة لم يتم التسكين بها بعد (${m.comingRefs.join("، ")}) بقيمة ${money(m.coming)} — لا تدخل في الرصيد حتى التسكين. `}
          {m.insurance > 0.005 && `التأمين (${money(m.insurance)}) ضمان لدى المورد ولا يُحتسب كسداد على الحجوزات.`}
        </p>
      )}
      <p className="note">يرجى مراجعة الكشف وإبلاغنا بأي ملاحظات خلال 15 يومًا من تاريخه، وإلا يعتبر الكشف صحيحًا.</p>
      <div className="sign">
        <div className="prep">
          إعداد
          <b>فريق الحسابات</b>
          <span className="en">Accounts Team · {nameEn}</span>
        </div>
        <div className="logo">
          {logo ? <img src={logo} alt="" crossOrigin="anonymous" /> : <span className="wm">{nameEn}</span>}
        </div>
        <div className="who">
          <div className="line" />
          <b>مدير الحسابات</b>
          <span className="en">Accounts Manager</span>
        </div>
      </div>
    </div>
  );

  const pages: ReactNode[] = [];
  // 1. cover
  pageNo += 1;
  pages.push(
    <section key="cover" className="page cover" data-pdf-page>
      <img className="photo" src="/brand/supplier-statement/cover.jpg" alt="" />
      <div className="shade" />
      <div className="top">
        {brand}
        <div className="kick">
          SUPPLIER ACCOUNT
          <br />
          STATEMENT
        </div>
      </div>
      <div className="titles ar">
        <h1>كشف حساب مورد</h1>
        <div className="sub">Supplier Account Statement</div>
        <div className="bar" />
        <div className="who">
          <div className="nm">
            <Building2 size={40} strokeWidth={1.4} />
            {d.party.name}
          </div>
          <div className="cd">
            <span className="ltr">{d.party.code}</span>
            {kind ? ` • ${kind}` : ""}
          </div>
          {place && (
            <div className="pl">
              <MapPin size={16} strokeWidth={1.6} />
              {place}
            </div>
          )}
        </div>
      </div>
      <svg className="wave" viewBox="0 0 794 200" preserveAspectRatio="none" fill="none" aria-hidden="true">
        <path d="M0 200 L0 70 C230 20 480 118 794 46 L794 200 Z" fill="#06353a" />
        <path d="M0 70 C230 20 480 118 794 46" stroke="#c6a15b" strokeWidth="3" />
      </svg>
      <div className="strip">
        <div>
          <CalendarRange size={30} strokeWidth={1.4} />
          <span>
            <label>فترة التقرير</label>
            <span>من {dayAr(per.from)}</span>
            <span>إلى {dayAr(per.to)}</span>
          </span>
        </div>
        <div>
          <FileText size={30} strokeWidth={1.4} />
          <span>
            <label>تاريخ الإصدار</label>
            <span>{dayAr(today)}</span>
          </span>
        </div>
        <div>
          <Layers size={30} strokeWidth={1.4} />
          <span>
            <label>العملة</label>
            <span className="ltr">{cur}</span>
          </span>
        </div>
      </div>
    </section>,
  );

  // 2. account summary — the supplier page's figures (as of today) + the period's activity
  pages.push(
    <section key="summary" className="page" data-pdf-page>
      {phead("ملخص الحساب", "Account Summary", <BarChart3 className="ico" size={40} strokeWidth={1.4} />)}
      {infobar}
      {sec("الملخص المالي", `Financial Summary · as of ${dayEnShort(today)}`, <Layers className="ico" size={30} strokeWidth={1.4} />)}
      <div className="rows">
        <div className="srow">
          <span className="l">
            <ShieldCheck className="ico" size={26} strokeWidth={1.5} />
            <span>
              <b>التأمين</b>
              <span className="en">Insurance</span>
            </span>
          </span>
          <span className="v num">{money(st.insurance)}</span>
        </div>
        <div className="srow hero">
          <span className="l">
            <Layers className="ico" size={26} strokeWidth={1.5} />
            <span>
              <b>
                الرصيد الإجمالي (الصافي)
                <small>{st.net < -0.005 ? "مستحق للمورد" : st.net > 0.005 ? "لصالحنا لدى المورد" : ""}</small>
              </b>
              <span className="en">Net Total Balance</span>
            </span>
          </span>
          <span className="v num">{money(Math.abs(st.net))}</span>
        </div>
        <div className="srow good">
          <span className="l">
            <ArrowUp className="ico" size={26} strokeWidth={1.8} />
            <span>
              <b>
                المورد عليه لنا<small>(مبالغ مستحقة من المورد)</small>
              </b>
              <span className="en">Amount Owed to Us (Receivable from Supplier)</span>
            </span>
          </span>
          <span className="v num">{money(st.owesUs)}</span>
        </div>
        <div className="srow bad">
          <span className="l">
            <ArrowDown className="ico" size={26} strokeWidth={1.8} />
            <span>
              <b>
                إحنا علينا للمورد<small>(مبالغ مستحقة للمورد)</small>
              </b>
              <span className="en">Amount Owed to Supplier (Payable to Supplier)</span>
            </span>
          </span>
          <span className="v num">{money(st.weOwe)}</span>
        </div>
      </div>
      {st.coming > 0.005 && (
        <p className="note">
          حجوزات قادمة لم يتم التسكين بها بعد ({st.comingRefs.join("، ")}) بقيمة {money(st.coming)} — تدخل في الرصيد عند
          بدء التنفيذ.
        </p>
      )}
      {sec("ملخص النشاط خلال الفترة", "Activity Summary for the Period", <BarChart3 className="ico" size={30} strokeWidth={1.4} />)}
      <div className="act">
        <div className="h">
          <div>
            <CalendarDays size={20} strokeWidth={1.5} />
            <span>
              عدد الحجوزات<span className="en">No. of Bookings</span>
            </span>
          </div>
          <div>
            <Layers size={20} strokeWidth={1.5} />
            <span>
              إجمالي التكلفة<span className="en">Total Cost</span>
            </span>
          </div>
          <div>
            <Wallet size={20} strokeWidth={1.5} />
            <span>
              المدفوع للمورد<span className="en">Paid to Supplier</span>
            </span>
          </div>
          <div>
            <Coins size={20} strokeWidth={1.5} />
            <span>
              المتبقي<span className="en">Outstanding</span>
            </span>
          </div>
        </div>
        <div className="b">
          <div className="num">{books.length}</div>
          <div className="num">{money(sum("total"))}</div>
          <div className="num ok">{money(sum("paid"))}</div>
          <div className={`num ${sum("remaining") > 0.005 ? "due" : ""}`}>{money(sum("remaining"))}</div>
        </div>
      </div>
      {coast}
      {foot()}
    </section>,
  );

  // 3. booking register
  regPages.forEach((idx, pi) => {
    pages.push(
      <section key={`reg-${pi}`} className="page" data-pdf-page>
        {regHead}
        {reg.length === 0 ? (
          <div className="empty">لا توجد حجوزات في هذه الفترة.</div>
        ) : (
          <div className="tw">
            <table>
              <Cols w={REG_COLS} />
              {regTableHead}
              <tbody>
                {idx.map((i, k) => (
                  <RegRowView key={i} r={reg[i]!} cont={k === 0} />
                ))}
              </tbody>
              {pi === regPages.length - 1 && <tfoot>{regFoot}</tfoot>}
            </table>
          </div>
        )}
        {coast}
        {foot()}
      </section>,
    );
  });

  // 4. payments + reconciliation
  payPages.forEach((idx, pi) => {
    pages.push(
      <section key={`pay-${pi}`} className="page" data-pdf-page>
        {payHead}
        {pays.length === 0 ? (
          <div className="empty">لا توجد مدفوعات مسجلة في هذه الفترة.</div>
        ) : (
          <div className="tw">
            <table>
              <Cols w={PAY_COLS} />
              {payTableHead}
              <tbody>
                {idx.map((i) => (
                  <PayRowView key={i} x={pays[i]!} n={i + 1} />
                ))}
              </tbody>
            </table>
          </div>
        )}
        {pi === payPages.length - 1 && !layout.reconAlone && recon}
        {coast}
        {foot()}
      </section>,
    );
  });
  if (layout.reconAlone)
    pages.push(
      <section key="recon" className="page" data-pdf-page>
        {phead("المدفوعات والتسويات", "Payments & Reconciliation", <Coins className="ico" size={40} strokeWidth={1.4} />)}
        {recon}
        {coast}
        {foot()}
      </section>,
    );

  if (tail)
    pages.push(
      <section key="tail" className="page" data-pdf-page>
        {phead(tail.title, tail.kicker, <ReceiptText className="ico" size={40} strokeWidth={1.4} />)}
        <div className="note" style={{ fontSize: 11 }}>
          {tail.sub}
        </div>
        <div style={{ marginTop: 12 }}>
          {tail.body({
            fig: (label, en, v, hero) => (
              <div className={`srow ${hero ? "hero" : ""}`} style={{ marginBottom: 7 }}>
                <span className="l">
                  <span>
                    <b>{label}</b>
                    <span className="en">{en}</span>
                  </span>
                </span>
                <span className="v num">{money(v)}</span>
              </div>
            ),
          })}
        </div>
        {coast}
        {foot()}
      </section>,
    );

  return (
    <div className="vxsp">
      <style>{SUP_STATEMENT_CSS}</style>
      <OffscreenStage width={SUP_PAGE_W}>
        <div className="vxsp">
          <div className="page" style={{ height: "auto" }}>
            <div ref={regHeadRef}>{regHead}</div>
            <div className="tw">
              <table>
                <Cols w={REG_COLS} />
                {regTableHead}
                <tbody ref={regRef}>
                  {reg.map((r, i) => (
                    <RegRowView key={i} r={r} cont={false} />
                  ))}
                  {regFoot}
                </tbody>
              </table>
            </div>
            <div ref={payHeadRef}>
              {payHead}
              <table>
                <Cols w={PAY_COLS} />
                {payTableHead}
              </table>
            </div>
            <table>
              <Cols w={PAY_COLS} />
              <tbody ref={payRef}>
                {pays.map((x, i) => (
                  <PayRowView key={i} x={x} n={i + 1} />
                ))}
              </tbody>
            </table>
            <div ref={reconRef}>{recon}</div>
          </div>
        </div>
      </OffscreenStage>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 24 }}>{pages}</div>
    </div>
  );
}
