// The supplier's account statement PDF (owner 2026-12-07, «Premium Supplier Account Statement» reference; second
// pass the same night: «نسخة في الديزاين بس» from his four-page picture): A4 portrait, deep teal / turquoise /
// muted gold on white. Cover · account summary · booking register · payments & reconciliation (the register and
// the payments continue on more pages when they are long). Only the LOOK follows the picture; every figure comes
// from what the system already computes:
//  - the register and the payments = `customerBookings` / `customerMoney` (supplier side: room per row, cost /
//    paid / left — never our customer's name, our selling price or our profit: owner 2026-12-02 / 2026-12-07);
//  - the reconciliation = `paperModel` (same formula as before);
//  - «التأمين / الرصيد الإجمالي / المورد عليه لنا / إحنا علينا للمورد» = the supplier page's own cards
//    (`supplierStanding`), passed in as `standing`; without it those rows fall back to the statement's balance.
// Owner 2026-12-08: bookings not checked in yet are left out of the register and its totals (they count when they
// start, like on the supplier page; money paid on them stays his balance and is netted automatically), no notes are
// written on the paper, and a booking the customer paid AT THE SUPPLIER shows in small text under it what was
// collected there and how much above the cost (`collected`, from the supplier page's `collected_at_supplier` /
// `collected_extra`).
// The customer's paper is unchanged (`StatementPaper`). Scoped CSS `.vxsp`; every page is `[data-pdf-page]`.
// Decorations (palm, starfish, mountains, umbrella, rocks) are cut from the owner's reference picture; the cover is
// his resort photo (`public/brand/supplier-statement/*`).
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
import { countText } from "./customer-sheet";
import {
  buildSupplierView,
  balanceMoney,
  supplierSideBalance,
  viewForSupplier,
  type CollectedAtSupplier,
  type SupplierStanding,
  type SupplierView,
  type ViewPayment,
  type ViewRegRow,
} from "./supplier-paper";
import { fillPages, type StatementTail } from "./StatementPaper";
import { customerSideBalance, isCustomerView, type PartyView } from "./customer-paper";

export const SUP_PAGE_W = 794;
export const SUP_PAGE_H = 1123;
const PAD_X = 34;
const PAD_TOP = 28;
const FOOT = 62;
const ART = "/brand/supplier-statement";
/** room for the rows of a register page (header + table head measured off it) */
const REG_BODY = SUP_PAGE_H - PAD_TOP - FOOT - 40;
/** room for the rows of a payments page (header measured off it) */
const PAY_BODY = SUP_PAGE_H - PAD_TOP - FOOT - 40;
/** the last register page keeps the umbrella only when this much is left under the table */
const REG_TAIL = 240;
/** the payments page's rocks under the signatures */
const ROCKS = 86;

export const SUP_STATEMENT_CSS = `
.vxsp{--teal:#0b4b50;--gold:#c9a45e;--gold2:#e7cd94;--ink:#1a2b33;--muted:#6b7c82;
 --good:#16884a;--goodbg:#e4f4ea;--bad:#d1242f;--badbg:#fbe6e7;
 font-family:"Cairo","Readex Pro","Noto Sans Arabic",Tahoma,Arial,sans-serif;color:var(--ink);font-size:11.5px;
 line-height:1.45;font-variant-numeric:tabular-nums;direction:ltr}
.vxsp *{box-sizing:border-box}
.vxsp .page{width:${SUP_PAGE_W}px;height:${SUP_PAGE_H}px;position:relative;overflow:hidden;background:#fdfdfc;
 padding:${PAD_TOP}px ${PAD_X}px 0}
.vxsp .ltr{direction:ltr;unicode-bidi:isolate}
.vxsp .num{font-family:"Inter",sans-serif;font-weight:700;direction:ltr;unicode-bidi:isolate;white-space:nowrap}
.vxsp .gold{color:var(--gold)}
/* brand */
.vxsp .brand{display:flex;align-items:center;gap:10px;direction:ltr}
.vxsp .brand img{height:44px;width:auto;max-width:110px;object-fit:contain}
.vxsp .brand .wm{display:flex;flex-direction:column;line-height:1.05}
.vxsp .brand .wm b{font-family:"Inter",sans-serif;font-size:25px;font-weight:700;color:#123a44;letter-spacing:-.2px}
.vxsp .brand .wm small{font-size:10px;color:#2b4650;margin-top:3px}
/* cover */
.vxsp .cover{padding:0;background:#0b3a45;color:#fff}
.vxsp .cover .sky{position:absolute;inset:0;background:linear-gradient(180deg,#0a4a52 0%,#0c4250 28%,#123f55 46%,#173f58 54%)}
.vxsp .cover .photo{position:absolute;left:0;top:400px;width:100%;height:560px;object-fit:cover;object-position:38% 100%}
.vxsp .cover .fade{position:absolute;left:0;right:0;top:398px;height:170px;background:linear-gradient(180deg,#173f58 0%,rgba(23,63,88,0) 100%)}
.vxsp .cover .top{position:absolute;top:44px;left:44px;right:44px;display:flex;justify-content:space-between;align-items:flex-start}
.vxsp .cover .brand .wm b{color:#fff}.vxsp .cover .brand .wm small{color:#d6e8e6}
.vxsp .cover .brand img{background:rgba(255,255,255,.95);border-radius:9px;padding:4px 6px}
.vxsp .cover .kick{font-family:"Inter",sans-serif;font-size:15px;letter-spacing:.8px;text-align:left;line-height:1.25;padding-bottom:7px;
 border-bottom:2.5px solid var(--gold)}
.vxsp .cover .titles{position:absolute;top:150px;left:0;right:0;text-align:center;direction:rtl}
.vxsp .cover h1{font-family:"Cairo",sans-serif;font-weight:700;font-size:62px;margin:0;line-height:1.15}
.vxsp .cover .sub{font-family:"Inter",sans-serif;font-size:24px;color:#f1f7f6}
.vxsp .cover .bar{width:110px;height:4px;background:var(--gold);margin:24px auto 0;border-radius:2px}
.vxsp .cover .who{margin-top:36px;display:flex;flex-direction:column;align-items:center;gap:6px}
.vxsp .cover .who .nm{display:flex;align-items:center;gap:16px;font-size:36px;font-weight:700}
.vxsp .cover .who .nm svg{color:var(--gold2)}
.vxsp .cover .who .cd{font-size:19px;color:#eef6f5;display:flex;gap:12px;align-items:center}
.vxsp .cover .who .pl{display:flex;align-items:center;gap:8px;font-size:18px;color:#eef6f5}
.vxsp .cover .wave{position:absolute;left:0;right:0;bottom:0;width:100%;height:260px}
.vxsp .cover .strip{position:absolute;left:0;right:0;bottom:0;height:150px;display:grid;grid-template-columns:1.25fr 1fr .9fr;
 align-items:center;padding:28px 46px 16px;direction:rtl}
.vxsp .cover .strip>div{display:flex;align-items:center;gap:14px;justify-content:center;padding:0 12px}
.vxsp .cover .strip>div+div{border-right:1px solid rgba(231,205,148,.45)}
.vxsp .cover .strip label{display:block;font-size:16px;font-weight:700;color:#fff}
.vxsp .cover .strip span{display:block;font-size:15px;color:#eef6f5}
.vxsp .cover .strip svg{color:var(--gold2)}
/* page header */
.vxsp .sky2{position:absolute;left:0;right:0;top:0;height:300px;background:linear-gradient(180deg,#e7f1f5 0%,#f3f7f9 45%,rgba(253,253,252,0) 100%)}
.vxsp .palm{position:absolute;left:0;top:0;width:58px;height:auto;opacity:.9}
.vxsp .phead{position:relative;z-index:2;display:flex;justify-content:space-between;align-items:center;direction:rtl;padding:10px 6px 16px}
.vxsp .phead .t{display:flex;align-items:center;gap:14px}
.vxsp .phead h2{margin:0;font-size:30px;font-weight:700;color:#11262e;line-height:1.15}
.vxsp .phead .t .en{font-family:"Inter",sans-serif;font-size:16px;color:#22343b}
.vxsp .phead .brandBox{direction:ltr;padding-left:26px}
.vxsp .hr{position:relative;z-index:2;height:1px;background:#dde4e5}
.vxsp .hrg{position:relative;z-index:2;height:1.5px;background:linear-gradient(270deg,rgba(201,164,94,.2),var(--gold) 30%,var(--gold) 70%,rgba(201,164,94,.2))}
.vxsp .mount{position:relative;z-index:1;margin:-8px -${PAD_X}px 0;height:92px;overflow:hidden}
.vxsp .mount img{width:100%;height:100%;object-fit:cover;object-position:0 70%;-webkit-mask-image:linear-gradient(90deg,#000 55%,transparent 92%);mask-image:linear-gradient(90deg,#000 55%,transparent 92%)}
/* info bar */
.vxsp .info{position:relative;z-index:2;display:grid;grid-template-columns:1.1fr .9fr 1.2fr;direction:rtl;padding:16px 4px 18px}
.vxsp .info>div{display:flex;align-items:flex-start;gap:12px;padding:0 18px}
.vxsp .info>div+div{border-right:1px solid #d4dcdd}
.vxsp .info svg{color:var(--teal);flex:none;margin-top:3px}
.vxsp .info label{display:block;font-size:12px;color:#263a42}
.vxsp .info b{display:block;font-size:16px;color:#0f2027;line-height:1.35}
/* section title */
.vxsp .sec{display:flex;align-items:center;gap:12px;direction:rtl;margin:18px 2px 12px}
.vxsp .sec h3{margin:0;font-size:21px;font-weight:700;color:#0f2027;line-height:1.2}
.vxsp .sec svg{color:var(--gold)}
/* summary rows */
.vxsp .rows{display:grid;gap:8px}
.vxsp .srow{display:flex;justify-content:space-between;align-items:center;direction:rtl;border-radius:9px;padding:0 18px;
 background:#f1f4f5;min-height:58px}
.vxsp .srow .l{display:flex;align-items:center;gap:14px}
.vxsp .srow .l svg{color:var(--gold);flex:none}
.vxsp .srow .l b{display:block;font-size:16px;font-weight:700;line-height:1.25}
.vxsp .srow .l small{display:block;font-size:13px;color:#33464d;line-height:1.2}
.vxsp .srow .v{font-size:20px;color:#0f2027}
.vxsp .srow.hero{background:linear-gradient(90deg,#0e5a5e,#073f43);color:#fff;box-shadow:0 2px 0 rgba(6,57,61,.15)}
.vxsp .srow.hero .l b,.vxsp .srow.hero .v{color:#fff}
.vxsp .srow.hero .l small{color:#f3e6c4;font-weight:600}
.vxsp .srow.hero.due-supplier .l small{color:#a9f0c6}
.vxsp .srow.hero.due-company .l small{color:#ffd0ae}
.vxsp .srow.hero .l svg{color:var(--gold2)}
.vxsp .srow.good{background:var(--goodbg)}.vxsp .srow.good .v{color:var(--good)}.vxsp .srow.good .l svg{color:var(--good)}
.vxsp .srow.bad{background:var(--badbg)}.vxsp .srow.bad .v{color:var(--bad)}.vxsp .srow.bad .l svg{color:var(--bad)}
.vxsp .note{direction:rtl;font-size:11.5px;color:#455960;margin:8px 4px 0}
/* activity */
.vxsp .act{display:grid;grid-template-columns:repeat(4,1fr);direction:rtl;background:#f1f4f5;border-radius:11px;padding:6px}
.vxsp .act>div{padding:16px 10px 20px;text-align:center}
.vxsp .act>div+div{border-right:1px solid #d6dfe0}
.vxsp .act .k{display:flex;align-items:center;justify-content:center;gap:7px;font-size:13px;font-weight:700;color:#1d3038}
.vxsp .act .k svg{color:var(--teal)}
.vxsp .act .val{display:block;margin-top:10px;font-size:19px;color:#0f2027}
.vxsp .act>div.hl{border:0;border-radius:9px;background:var(--goodbg)}
.vxsp .act>div.hl .val{color:var(--good)}
.vxsp .act>div.hl.due{background:var(--badbg)}.vxsp .act>div.hl.due .val{color:var(--bad)}
/* tables */
.vxsp table{width:100%;border-collapse:separate;border-spacing:0;direction:rtl;table-layout:fixed}
.vxsp .tw{position:relative;z-index:2;border:1px solid #dfe6e6;border-radius:10px;overflow:hidden;background:#fff}
.vxsp thead th{background:#0d4f54;color:#fff;font-weight:700;font-size:11.5px;padding:9px 4px;text-align:center;line-height:1.2;vertical-align:middle}
.vxsp thead th+th{border-right:1px solid rgba(255,255,255,.14)}
.vxsp tbody td{padding:9px 4px;border-bottom:1px solid #e9eeee;text-align:center;vertical-align:middle;font-size:11.5px;font-weight:600}
.vxsp tbody td+td{border-right:1px solid #e4eaea}
.vxsp tbody td .s{display:block;color:var(--muted);font-size:10px;font-weight:400}
.vxsp tbody td.ref{font-family:"Inter",sans-serif;font-weight:700;direction:ltr}
.vxsp tbody td.cont{color:var(--muted);font-size:10px}
.vxsp tbody td.n{font-family:"Inter",sans-serif;font-weight:700;direction:ltr}
.vxsp tbody td.n.due,.vxsp tbody td.n.neg{color:var(--bad)}
.vxsp tbody tr.hasUnder td{border-bottom-color:transparent}
.vxsp tbody tr.under td{text-align:right;padding:0 14px 7px;font-size:10.5px;font-weight:600;color:#0d6b60;border-right:0;background:inherit}
.vxsp tfoot td{background:#0d4f54;color:#fff;font-weight:700;padding:11px 3px;text-align:center;font-size:12px}
.vxsp tfoot td.lbl{text-align:right;padding-right:16px;font-size:16px}
.vxsp tfoot td.lbl span{display:inline-flex;align-items:center;gap:10px}
.vxsp tfoot td.lbl svg{color:var(--gold2)}
.vxsp .empty{direction:rtl;text-align:center;color:var(--muted);padding:24px;border:1px dashed #d4dcdd;border-radius:10px;background:#fff}
/* reconciliation */
.vxsp .recon .r{display:flex;justify-content:space-between;align-items:center;direction:rtl;padding:6px 16px;border-bottom:1px solid #edf1f1;font-size:15px;font-weight:600}
.vxsp .recon .r:nth-child(odd){background:#f3f6f6}
.vxsp .recon .r .num{font-size:15.5px}
.vxsp .recon .r .num.minus{color:var(--good)}
.vxsp .total{display:flex;justify-content:space-between;align-items:center;direction:rtl;margin-top:6px;border-radius:9px;padding:9px 16px;
 background:linear-gradient(90deg,#0e5a5e,#073f43);color:#fff;box-shadow:0 2px 0 rgba(6,57,61,.15)}
.vxsp .total b{font-size:17px;display:flex;align-items:center;gap:12px}.vxsp .total svg{color:var(--gold2)}
.vxsp .total .num{font-size:18px}
.vxsp .sign{display:grid;grid-template-columns:1fr 1fr 1fr;align-items:center;direction:rtl;margin-top:22px;padding-top:20px;border-top:1.5px solid #d9dfe0}
.vxsp .sign>div{text-align:center;padding:0 12px}
.vxsp .sign .prep{font-size:15px;line-height:1.4}.vxsp .sign .prep b{display:block;font-size:17px;color:#0f2027}
.vxsp .sign .prep span{display:block;font-family:"Inter",sans-serif;font-size:13px;color:#22343b}
.vxsp .sign .stamp{width:132px;height:132px;margin:0 auto;border-radius:50%;border:3px solid #1f3f8f;box-shadow:inset 0 0 0 5px #fff,inset 0 0 0 6.5px #1f3f8f;
 display:flex;align-items:center;justify-content:center;background:#fff;overflow:hidden}
.vxsp .sign .stamp img{max-width:92px;max-height:92px;object-fit:contain}
.vxsp .sign .stamp b{font-family:"Inter",sans-serif;font-size:20px;color:#1f3f8f}
.vxsp .sign .line{height:46px;border-bottom:1.5px solid #4a5a60;margin:0 26px 8px}
.vxsp .sign .who b{display:block;font-size:16px}
/* bottom art + footer */
.vxsp .art{position:absolute;left:0;right:0;bottom:${FOOT}px;overflow:hidden;pointer-events:none}
.vxsp .art img{display:block;width:100%;height:100%;object-fit:cover}
.vxsp .art.fadeTop img{-webkit-mask-image:linear-gradient(180deg,transparent 0%,#000 32%);mask-image:linear-gradient(180deg,transparent 0%,#000 32%)}
.vxsp .art.star{left:auto;width:330px}
.vxsp .art.star img{-webkit-mask-image:linear-gradient(90deg,transparent 0%,#000 40%);mask-image:linear-gradient(90deg,transparent 0%,#000 40%)}
.vxsp .foot{position:absolute;left:${PAD_X}px;right:${PAD_X}px;bottom:0;height:${FOOT}px;z-index:3;display:flex;justify-content:space-between;align-items:center;
 direction:rtl;border-top:1.5px solid var(--gold);font-size:14px;font-weight:700;color:#0f2027;background:#fdfdfc}
.vxsp .foot .doc{display:flex;align-items:center;gap:10px}
.vxsp .foot .doc img{height:24px;width:auto;max-width:60px;object-fit:contain}
.vxsp .foot .doc .bn{font-family:"Inter",sans-serif}
`;

const MONTHS_AR = [
  "يناير",
  "فبراير",
  "مارس",
  "أبريل",
  "مايو",
  "يونيو",
  "يوليو",
  "أغسطس",
  "سبتمبر",
  "أكتوبر",
  "نوفمبر",
  "ديسمبر",
];
const ymd = (iso: string | null | undefined) => /^(\d{4})-(\d{2})-(\d{2})/.exec(iso ?? "");
/** «07 ديسمبر 2026» */
export function dayAr(iso: string | null | undefined) {
  const m = ymd(iso);
  return m ? `${m[3]} ${MONTHS_AR[Number(m[2]) - 1]} ${m[1]}` : "";
}
/** «07/12/2026» */
const dmyS = (iso: string | null | undefined) => {
  const m = ymd(iso);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : "";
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

/** what kind of supplier it is, in a word (from his types) */
export function supplierKindWord(types: readonly string[] | null | undefined) {
  const t = new Set(types ?? []);
  if (t.has("hotel")) return "فندق";
  if (t.has("agency")) return "وسيط فنادق";
  if (t.has("transport")) return "شركة نقل";
  if (t.has("airline") || t.has("flight")) return "طيران";
  return "مورد";
}

type RegRow = ViewRegRow;

export {
  buildSupplierView,
  collectedLine,
  payLine,
  registerBookings,
  type CollectedAtSupplier,
  type SupplierStanding,
  type SupplierView,
} from "./supplier-paper";

const REG_COLS = [26, 80, 86, 104, 66, 66, 42, 40, 72, 72, 72]; // = 726
const PAY_COLS = [30, 96, 80, 370, 150]; // = 726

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
    <>
      <tr data-i={r.n} className={r.under ? "hasUnder" : ""}>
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
      {r.under && (
        <tr data-i={r.n} className="under">
          <td colSpan={11}>{r.under}</td>
        </tr>
      )}
    </>
  );
}

function PayRowView({ x, n }: { x: ViewPayment; n: number }) {
  const l = x;
  return (
    <tr>
      <td className="n">{n}</td>
      <td className="n">{dmyS(x.date)}</td>
      <td style={{ fontWeight: 700 }}>{l.type}</td>
      <td style={{ textAlign: "right", paddingRight: 10 }}>{l.desc || "—"}</td>
      <td className={`n ${x.refund ? "neg" : ""}`} style={{ fontSize: 13 }}>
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
  collected,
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
  /** what customers paid at the supplier, by booking ref (the supplier page's figures) */
  collected?: CollectedAtSupplier;
}) {
  const view = useMemo(
    () =>
      buildSupplierView(d, rows, today, {
        ...(standing ? { standing } : {}),
        ...(collected ? { collected } : {}),
        ...(kind ? { kind } : {}),
        ...(place ? { place } : {}),
      }),
    [d, rows, today, standing, collected, kind, place],
  );
  return <SupplierPaperView view={view} company={company} {...(tail ? { tail } : {})} />;
}

/** The company as the paper needs it (the portal snapshot keeps exactly this). */
export type PaperCompany = Pick<Company, "name" | "name_en" | "logo_path">;

/** The supplier statement drawn from its plain view (also the supplier portal's PDF, from its snapshot) — and the
 *  customer's, in the same design with his words and figures (owner 2026-12-08: `side: "customer"`). */
export function SupplierPaperView({
  view,
  company,
  tail,
}: {
  view: PartyView;
  company: PaperCompany;
  tail?: StatementTail;
}) {
  const m = view.recon;
  const per = view.period;
  const cur = view.currency;
  const reg = useMemo(
    () =>
      isCustomerView(view)
        ? view.register
        : viewForSupplier(view, (company.name || company.name_en || "").trim()).register,
    [view, company],
  );
  const pays = view.payments;
  const cust = isCustomerView(view);
  const sum = (k: "total" | "paid" | "remaining") => view.totals[k];
  const logo = logoUrl(company.logo_path);
  const nameEn = (company.name_en || company.name).trim();
  const money = (v: number) => `${cur} ${fmt(v)}`;
  // the supplier reads these papers: his balance, his sign (owner 2026-12-08)
  const coName = (company.name || nameEn).trim();
  const bal = isCustomerView(view)
    ? customerSideBalance(view.standing.net, coName)
    : supplierSideBalance(view.standing.net, coName);
  const who = cust ? "عميل" : "مورد";
  // a period that ends before the issue day: the summary's balance is today's (the page's), the reconciliation's
  // is the period's end — say which is which (owner's test 2026-12-08)
  const endsBefore = Boolean(per.to && per.to < view.issued);
  const sMoney = (v: number) => `${cur} ${balanceMoney(v)}`;

  const brand = (
    <span className="brand">
      {logo && <img src={logo} alt="" crossOrigin="anonymous" />}
      <span className="wm">
        <b>{nameEn}</b>
        {company.name && company.name !== nameEn && <small>{company.name}</small>}
      </span>
    </span>
  );

  // ---- measure offscreen, then lay the rows on pages
  const regRef = useRef<HTMLTableSectionElement>(null);
  const payRef = useRef<HTMLTableSectionElement>(null);
  const regHeadRef = useRef<HTMLDivElement>(null);
  const payHeadRef = useRef<HTMLDivElement>(null);
  const reconRef = useRef<HTMLDivElement>(null);
  const [layout, setLayout] = useState<{
    reg: number[][];
    pay: number[][];
    reconAlone: boolean;
    regTail: boolean;
  }>(() => ({
    reg: [reg.map((_, i) => i)],
    pay: [pays.map((_, i) => i)],
    reconAlone: false,
    regTail: true,
  }));
  const sig = view.key;
  useLayoutEffect(() => {
    const run = () => {
      const regCap = REG_BODY - (regHeadRef.current?.offsetHeight ?? 200);
      const payCap = PAY_BODY - (payHeadRef.current?.offsetHeight ?? 160);
      // a register row and its small line under it are measured (and kept) together
      const rh: number[] = [];
      let lastKey = "";
      for (const c of Array.from(regRef.current?.children ?? [])) {
        const el = c as HTMLElement;
        const key = el.dataset["i"] ?? `x${rh.length}`;
        if (key === lastKey) rh[rh.length - 1] = (rh[rh.length - 1] ?? 0) + el.offsetHeight;
        else rh.push(el.offsetHeight);
        lastKey = key;
      }
      const ph = Array.from(payRef.current?.children ?? []).map(
        (c) => (c as HTMLElement).offsetHeight,
      );
      // the last measured register row is the totals row: it must fit on the last page too
      const regPages = fillPages(rh, regCap).map((p) => p.filter((i) => i < reg.length));
      if (regPages.length > 1 && !regPages[regPages.length - 1]!.length) {
        const prev = regPages[regPages.length - 2]!;
        regPages[regPages.length - 1]!.push(prev.pop()!);
      }
      const lastReg = regPages[regPages.length - 1] ?? [];
      const regUsed = lastReg.reduce((s, i) => s + (rh[i] ?? 0), 0) + (rh[rh.length - 1] ?? 0);
      const payPages = fillPages(ph, payCap);
      // the rocks fade in under the signatures: only their lower part needs its own room
      const recon = (reconRef.current?.offsetHeight ?? 470) + ROCKS - 60;
      const lastUsed = (payPages[payPages.length - 1] ?? []).reduce((s, i) => s + (ph[i] ?? 0), 0);
      setLayout({
        reg: regPages,
        pay: payPages,
        reconAlone: ph.length > 0 && lastUsed + recon > payCap,
        regTail: regUsed + REG_TAIL <= regCap,
      });
    };
    run();
    void document.fonts?.ready.then(run);
    const t = setTimeout(run, 400);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sig]);

  const regPages = layout.reg.length ? layout.reg : [[]];
  const payPages = layout.pay.length ? layout.pay : [[]];
  const total =
    2 + regPages.length + payPages.length + (layout.reconAlone ? 1 : 0) + (tail ? 1 : 0);
  let pageNo = 0;
  const foot = () => {
    pageNo += 1;
    return (
      <div className="foot">
        <div className="doc">
          {logo && <img src={logo} alt="" crossOrigin="anonymous" />}
          <span>
            كشف حساب {who} | <span className="bn">{nameEn}</span>
          </span>
        </div>
        <div>
          صفحة {pageNo} من {total}
        </div>
      </div>
    );
  };
  const phead = (ar: string, en: string, icon: ReactNode) => (
    <div className="phead">
      <div className="t">
        {icon}
        <div>
          <h2>{ar}</h2>
          <div className="en">{en}</div>
        </div>
      </div>
      <div className="brandBox">{brand}</div>
    </div>
  );
  const sec = (ar: string, icon: ReactNode) => (
    <div className="sec">
      {icon}
      <h3>{ar}</h3>
    </div>
  );

  const regTableHead = (
    <thead>
      <tr>
        <th>#</th>
        <th>رقم الحجز</th>
        <th>مستلم الخدمة</th>
        <th>الفندق / الخدمة</th>
        <th>الدخول / الخروج</th>
        <th>الغرفة / النوع</th>
        <th>العدد</th>
        <th>الليالي</th>
        <th>
          {cust ? "الإجمالي" : "التكلفة"}
          <br />({cur})
        </th>
        <th>
          المدفوع
          <br />({cur})
        </th>
        <th>
          المتبقي
          <br />({cur})
        </th>
      </tr>
    </thead>
  );
  const regFoot = (
    <tr>
      <td colSpan={8} className="lbl">
        <span>
          <Layers size={22} strokeWidth={1.6} />
          الإجماليات
        </span>
      </td>
      <td className="num">{fmt(sum("total"))}</td>
      <td className="num">{fmt(sum("paid"))}</td>
      <td className="num">{fmt(sum("remaining"))}</td>
    </tr>
  );
  const regHead = (
    <>
      {phead(
        "سجل الحجوزات",
        "Booking Register",
        <CalendarDays className="gold" size={44} strokeWidth={1.5} />,
      )}
      <div className="mount" aria-hidden="true">
        <img src={`${ART}/mountains.jpg`} alt="" />
      </div>
      <div style={{ height: 6 }} />
    </>
  );
  const payTableHead = (
    <thead>
      <tr>
        <th>#</th>
        <th>التاريخ</th>
        <th>النوع</th>
        <th>الوصف</th>
        <th>المبلغ ({cur})</th>
      </tr>
    </thead>
  );
  const payHead = (
    <>
      {phead(
        "المدفوعات والتسويات",
        "Payments & Reconciliation",
        <Coins className="gold" size={44} strokeWidth={1.5} />,
      )}
      <div className="hr" />
      {sec("سجل المدفوعات والتسويات", <ReceiptText size={30} strokeWidth={1.5} />)}
    </>
  );
  // the closing as the reader reads it: a supplier's m.closing ≥ 0 = we owe him, a customer's = he owes us
  const close = cust
    ? customerSideBalance(m.closing, coName)
    : supplierSideBalance(-m.closing, coName);
  const reconRows: [string, number, boolean][] = [
    ["رصيد افتتاحي", m.opening, false],
    [cust ? "إجمالي قيمة الحجوزات" : "إجمالي المستحق لكم (التكلفة)", m.charged, false],
    ...(m.openingDue > 0.005
      ? ([["رصيد افتتاحي على الحساب", m.openingDue, false]] as [string, number, boolean][])
      : []),
    ...(m.additions > 0.005
      ? ([["إضافات على الحساب", m.additions, false]] as [string, number, boolean][])
      : []),
    [cust ? "إجمالي المسدد" : "إجمالي المدفوع لكم", m.paid, true],
    ["إجمالي الخصومات والتسويات", m.discounts, true],
    ...(m.wht > 0.005
      ? ([["خصم تحت حساب الضريبة", m.wht, true]] as [string, number, boolean][])
      : []),
  ];
  const recon = (
    <div>
      <div className="hrg" style={{ marginTop: 18 }} />
      {sec("معادلة الرصيد", <Calculator size={30} strokeWidth={1.5} />)}
      <div className="recon">
        {reconRows.map(([ar, v, minus]) => (
          <div key={ar} className="r">
            <span>{ar}</span>
            <span className={`num ${minus && v > 0.005 ? "minus" : ""}`}>
              {minus && v > 0.005 ? `(${money(v)})` : money(v)}
            </span>
          </div>
        ))}
      </div>
      <div className="total">
        <b>
          <Layers size={24} strokeWidth={1.6} />
          {endsBefore ? "الرصيد في نهاية الفترة" : "الرصيد الصافي"} — {close.ar}
        </b>
        <span className="num">{sMoney(close.value)}</span>
      </div>
      <div className="sign">
        <div className="prep">
          إعداد
          <b>فريق الحسابات</b>
          <span>{nameEn}</span>
        </div>
        <div>
          <div className="stamp">
            {logo ? <img src={logo} alt="" crossOrigin="anonymous" /> : <b>{nameEn}</b>}
          </div>
        </div>
        <div className="who">
          <div className="line" />
          <b>مدير الحسابات</b>
        </div>
      </div>
    </div>
  );
  const rocks = (
    <div className="art fadeTop" style={{ height: ROCKS }} aria-hidden="true">
      <img src={`${ART}/rocks.jpg`} alt="" />
    </div>
  );

  const pages: ReactNode[] = [];
  // 1. cover
  pageNo += 1;
  pages.push(
    <section key="cover" className="page cover" data-pdf-page>
      <div className="sky" />
      <img className="photo" src={`${ART}/cover.jpg`} alt="" />
      <div className="fade" />
      <div className="top">
        {brand}
        <div className="kick">
          {cust ? "CUSTOMER ACCOUNT" : "SUPPLIER ACCOUNT"}
          <br />
          STATEMENT
        </div>
      </div>
      <div className="titles">
        <h1>كشف حساب {who}</h1>
        <div className="sub">
          {cust ? "Customer Account Statement" : "Supplier Account Statement"}
        </div>
        <div className="bar" />
        <div className="who">
          <div className="nm">
            <Building2 size={44} strokeWidth={1.4} />
            {view.party.name}
          </div>
          <div className="cd">
            {!isCustomerView(view) && view.kind && <span>{view.kind}</span>}
            {!isCustomerView(view) && view.kind && <span>•</span>}
            <span className="ltr">{view.party.code}</span>
          </div>
          {!isCustomerView(view) && view.place && (
            <div className="pl">
              <MapPin size={19} strokeWidth={1.6} />
              {view.place}
            </div>
          )}
        </div>
      </div>
      <svg
        className="wave"
        viewBox="0 0 794 260"
        preserveAspectRatio="none"
        fill="none"
        aria-hidden="true"
      >
        <defs>
          <linearGradient id="vxspSea" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#0b4a50" />
            <stop offset="1" stopColor="#06353a" />
          </linearGradient>
        </defs>
        <path d="M0 260 L0 120 C200 60 470 150 794 70 L794 260 Z" fill="url(#vxspSea)" />
        <path d="M0 120 C200 60 470 150 794 70" stroke="#d8b46a" strokeWidth="4" />
        <path
          d="M0 136 C200 80 470 166 794 88"
          stroke="#d8b46a"
          strokeOpacity=".35"
          strokeWidth="1.5"
        />
      </svg>
      <div className="strip">
        <div>
          <CalendarRange size={34} strokeWidth={1.4} />
          <span>
            <label>فترة التقرير</label>
            <span>من {dayAr(per.from)}</span>
            <span>إلى {dayAr(per.to)}</span>
          </span>
        </div>
        <div>
          <FileText size={34} strokeWidth={1.4} />
          <span>
            <label>تاريخ الإصدار</label>
            <span>{dayAr(view.issued)}</span>
          </span>
        </div>
        <div>
          <Layers size={34} strokeWidth={1.4} />
          <span>
            <label>العملة</label>
            <span className="ltr">{cur}</span>
          </span>
        </div>
      </div>
    </section>,
  );

  // 2. account summary — the supplier page's figures (as of today) + the period's activity
  const left = sum("remaining");
  pages.push(
    <section key="summary" className="page" data-pdf-page>
      <div className="sky2" />
      <img className="palm" src={`${ART}/palm.jpg`} alt="" />
      {phead(
        "ملخص الحساب",
        "Account Summary",
        <BarChart3 className="gold" size={44} strokeWidth={1.5} />,
      )}
      <div className="hr" />
      <div className="info">
        <div>
          <Building2 size={28} strokeWidth={1.5} />
          <span>
            <label>{cust ? "العميل" : "المورد"}</label>
            <b>{view.party.name}</b>
          </span>
        </div>
        <div>
          <Tag size={26} strokeWidth={1.5} />
          <span>
            <label>كود {cust ? "العميل" : "المورد"}</label>
            <b className="ltr">{view.party.code}</b>
          </span>
        </div>
        <div>
          <CalendarRange size={26} strokeWidth={1.5} />
          <span>
            <label>فترة التقرير</label>
            <b>من {dayAr(per.from)}</b>
            <b>إلى {dayAr(per.to)}</b>
          </span>
        </div>
      </div>
      <div className="hrg" />
      {sec("الملخص المالي", <Layers size={30} strokeWidth={1.5} />)}
      <div className="rows">
        {isCustomerView(view) ? (
          <div className="srow">
            <span className="l">
              <Wallet size={28} strokeWidth={1.5} />
              <b>إجمالي المسدد</b>
            </span>
            <span className="v num">{money(view.standing.paid)}</span>
          </div>
        ) : (
          <div className="srow">
            <span className="l">
              <ShieldCheck size={28} strokeWidth={1.5} />
              <b>التأمين</b>
            </span>
            <span className="v num">{money(view.standing.insurance)}</span>
          </div>
        )}
        <div className={`srow hero due-${bal.due}`}>
          <span className="l">
            <Layers size={28} strokeWidth={1.5} />
            <span>
              <b>{endsBefore ? "الرصيد الحالي (حتى تاريخ الإصدار)" : "الرصيد الإجمالي (الصافي)"}</b>
              <small>{bal.ar}</small>
            </span>
          </span>
          <span className="v num">{sMoney(bal.value)}</span>
        </div>
        {isCustomerView(view) ? (
          <>
            <div className="srow bad">
              <span className="l">
                <ArrowDown size={28} strokeWidth={1.8} />
                <span>
                  <b>المستحق عليكم</b>
                  <small>(مبالغ مستحقة لصالح شركة {coName})</small>
                </span>
              </span>
              <span className="v num">{money(view.standing.owes)}</span>
            </div>
            <div className="srow good">
              <span className="l">
                <ArrowUp size={28} strokeWidth={1.8} />
                <span>
                  <b>رصيدكم لدينا</b>
                  <small>(رصيد دائن لكم لدى شركة {coName})</small>
                </span>
              </span>
              <span className="v num">{money(view.standing.credit)}</span>
            </div>
          </>
        ) : (
          <>
            <div className="srow good">
              <span className="l">
                <ArrowUp size={28} strokeWidth={1.8} />
                <span>
                  <b>مستحق لكم</b>
                  <small>(مبالغ مستحقة لكم على شركة {coName})</small>
                </span>
              </span>
              <span className="v num">{money(view.standing.weOwe)}</span>
            </div>
            <div className="srow bad">
              <span className="l">
                <ArrowDown size={28} strokeWidth={1.8} />
                <span>
                  <b>مستحق عليكم</b>
                  <small>(مبالغ مستحقة لصالح شركة {coName})</small>
                </span>
              </span>
              <span className="v num">{money(view.standing.owesUs)}</span>
            </div>
          </>
        )}
      </div>
      <div className="hrg" style={{ marginTop: 18 }} />
      {sec("ملخص النشاط خلال الفترة", <BarChart3 size={30} strokeWidth={1.5} />)}
      <div className="act">
        <div>
          <span className="k">
            <CalendarDays size={20} strokeWidth={1.6} /> عدد الحجوزات
          </span>
          <span className="val num">{view.bookings}</span>
        </div>
        <div>
          <span className="k">
            <Layers size={20} strokeWidth={1.6} />{" "}
            {cust ? "إجمالي قيمة الحجوزات" : "إجمالي التكلفة"}
          </span>
          <span className="val num">{money(sum("total"))}</span>
        </div>
        <div>
          <span className="k">
            <Wallet size={20} strokeWidth={1.6} /> {cust ? "المدفوع" : "المدفوع لكم"}
          </span>
          <span className="val num">{money(sum("paid"))}</span>
        </div>
        <div className={`hl ${left > 0.005 ? "due" : ""}`}>
          <span className="k">
            <Coins size={20} strokeWidth={1.6} /> المتبقي
          </span>
          <span className="val num">{money(left)}</span>
        </div>
      </div>
      <div className="art star" style={{ height: 112 }} aria-hidden="true">
        <img src={`${ART}/starfish.jpg`} alt="" />
      </div>
      {foot()}
    </section>,
  );

  // 3. booking register
  regPages.forEach((idx, pi) => {
    const last = pi === regPages.length - 1;
    pages.push(
      <section key={`reg-${pi}`} className="page" data-pdf-page>
        <div className="sky2" style={{ height: 200 }} />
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
              {last && <tfoot>{regFoot}</tfoot>}
            </table>
          </div>
        )}
        {last && layout.regTail && (
          <div className="art fadeTop" style={{ height: 230 }} aria-hidden="true">
            <img src={`${ART}/umbrella.jpg`} alt="" />
          </div>
        )}
        {foot()}
      </section>,
    );
  });

  // 4. payments + reconciliation
  payPages.forEach((idx, pi) => {
    const last = pi === payPages.length - 1;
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
        {last && !layout.reconAlone && recon}
        {last && !layout.reconAlone && rocks}
        {foot()}
      </section>,
    );
  });
  if (layout.reconAlone)
    pages.push(
      <section key="recon" className="page" data-pdf-page>
        {phead(
          "المدفوعات والتسويات",
          "Payments & Reconciliation",
          <Coins className="gold" size={44} strokeWidth={1.5} />,
        )}
        <div className="hr" />
        {recon}
        {rocks}
        {foot()}
      </section>,
    );

  if (tail)
    pages.push(
      <section key="tail" className="page" data-pdf-page>
        {phead(
          tail.title,
          tail.kicker,
          <ReceiptText className="gold" size={44} strokeWidth={1.5} />,
        )}
        <div className="hr" />
        <div className="note" style={{ fontSize: 12 }}>
          {tail.sub}
        </div>
        <div className="rows" style={{ marginTop: 12 }}>
          {tail.body({
            fig: (label, en, v, hero) => (
              <div className={`srow ${hero ? "hero" : ""}`}>
                <span className="l">
                  <span>
                    <b>{label}</b>
                    <small>{en}</small>
                  </span>
                </span>
                <span className="v num">{money(v)}</span>
              </div>
            ),
          })}
        </div>
        {foot()}
      </section>,
    );

  return (
    <div className="vxsp">
      <style>{SUP_STATEMENT_CSS}</style>
      <OffscreenStage width={SUP_PAGE_W}>
        <div className="vxsp">
          <div className="page" style={{ height: "auto" }}>
            <div ref={regHeadRef}>
              {regHead}
              <table>
                <Cols w={REG_COLS} />
                {regTableHead}
              </table>
            </div>
            <table>
              <Cols w={REG_COLS} />
              <tbody ref={regRef}>
                {reg.map((r, i) => (
                  <RegRowView key={i} r={r} cont={false} />
                ))}
                {regFoot}
              </tbody>
            </table>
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
      <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 24 }}>
        {pages}
      </div>
    </div>
  );
}
