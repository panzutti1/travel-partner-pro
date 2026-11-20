// «كشف حساب» as a document — the owner's redesign 2026-11-20 («Premium Travel Account Statement», reference
// «Rose_Travel_Redesigned_Statement.pdf»): A4 LANDSCAPE (1123×794), navy + gold.
//   1. cover (navy, globe + flight route, client / reference / currency / issued / outstanding)
//   2. «01 / FINANCIAL OVERVIEW» — four figures (the balance on navy) + account details + the file card
//   3. «02 / BOOKING REGISTER» — a compact table, ONE ROW PER ROOM (same rows as the Excel statement), the
//      booking's paid / remaining split over its rows; rows are measured and laid on as many pages as needed
//      (header repeated, nothing cut), totals on the last page — made for hundreds of bookings
//   4. «03 / PAYMENT LEDGER» — every payment that counts (no transfer finance hasn't confirmed), then the
//      reconciliation (opening + bookings − payments − discounts = closing) and the 15-day note.
// The same paper serves suppliers (cost side, payments to him, what we owe). The customer's paper never shows
// a stage, «فندق خارجي / داخلي», suppliers or costs. Scoped CSS `.vxs`; every page is `[data-pdf-page]`.
import { useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { OffscreenStage } from "@/components/app/OffscreenStage";
import { logoUrl, type Company } from "@/features/company/api";
import type { StatementRow } from "@/features/finance/api";
import type { StatementDetail } from "./api";
import { customerBookings, customerMoney, period, type CustMoneyRow } from "./customer-sheet";
import { paperModel } from "./paper";

export const PAGE_W = 1123;
export const PAGE_H = 794;
const PAD_X = 40;
const PAD_TOP = 30;
/** bottom padding + the footer line */
const PAD_BOTTOM = 58;
const BODY = PAGE_H - PAD_TOP - PAD_BOTTOM;

export const STATEMENT_CSS = `
.vxs{--navy:#15233b;--gold:#c4a26b;--gold2:#e2c99a;--cream:#f7f6f1;--card:#ffffff;--beige:#ebe6db;
 --ink:#1d2533;--muted:#8a919e;--line:#e2dfd7;--due:#c06a2b;
 font-family:"Readex Pro Variable","Readex Pro","Noto Sans Arabic",Tahoma,Arial,sans-serif;color:var(--ink);
 font-size:10px;line-height:1.5;font-variant-numeric:tabular-nums;direction:ltr}
.vxs *{box-sizing:border-box}
.vxs .page{width:${PAGE_W}px;height:${PAGE_H}px;position:relative;overflow:hidden;background:var(--cream);
 padding:${PAD_TOP}px ${PAD_X}px 0}
.vxs .ar{direction:rtl;unicode-bidi:isolate}
.vxs .ltr{direction:ltr;unicode-bidi:isolate}
.vxs .caps{text-transform:uppercase;letter-spacing:2.4px;font-size:7.5px}
.vxs .gold{color:var(--gold)}
.vxs .muted{color:var(--muted)}
.vxs .due{color:var(--due)}
.vxs .cover{background:var(--navy);color:#fff;padding:0}
.vxs .cover .bar{position:absolute;top:0;left:0;right:0;height:5px;background:var(--gold)}
.vxs .cover .left{position:absolute;left:72px;top:84px;width:470px}
.vxs .brand{display:flex;align-items:center;gap:12px}
.vxs .brand img{max-height:46px;max-width:150px;object-fit:contain}
.vxs .wordmark{font-size:13px;letter-spacing:3px;font-weight:500}
.vxs .cover .kicker{color:var(--gold);margin-top:60px}
.vxs .cover h1{font-size:34px;line-height:1.08;font-weight:500;margin:16px 0 0;letter-spacing:.5px}
.vxs .cover h1 i{color:var(--gold);font-style:normal}
.vxs .cover .arTitle{font-size:16px;color:var(--gold2);margin-top:12px;font-weight:600}
.vxs .cover .tag{color:#aeb6c4;margin-top:22px;font-size:9.5px}
.vxs .pill{display:inline-block;margin-top:34px;border:1px solid #6b7690;border-radius:20px;padding:4px 14px;
 letter-spacing:2px;font-size:8px}
.vxs .cover .meta{position:absolute;right:56px;top:52px;text-align:right;color:#c8cfdb;font-size:7.5px;
 letter-spacing:1.4px;line-height:2.1;text-transform:uppercase}
.vxs .cover svg.globe{position:absolute;right:30px;top:70px;width:440px;height:440px}
.vxs .cover .strip{position:absolute;left:72px;right:72px;bottom:46px;border-top:1px solid #3b4a65;padding-top:18px;
 display:grid;grid-template-columns:1.4fr 1fr 1fr 1fr 1.3fr;gap:16px}
.vxs .cover .strip label{display:block;color:#8a95a8;font-size:6.8px;letter-spacing:2px;text-transform:uppercase;
 margin-bottom:6px}
.vxs .cover .strip b{font-weight:500;font-size:11px}
.vxs .cover .strip .owe b{color:var(--gold2);font-size:13px}
.vxs .cover .bgimg{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;object-position:center}
.vxs .cover .shade{position:absolute;inset:0;background:linear-gradient(90deg,rgba(21,35,59,.96) 0%,rgba(21,35,59,.82) 34%,rgba(21,35,59,.15) 62%,rgba(21,35,59,0) 100%)}
.vxs .cover .shadeB{position:absolute;left:0;right:0;bottom:0;height:150px;background:linear-gradient(0deg,rgba(14,24,42,.95),rgba(14,24,42,0))}
.vxs .cover .bar2{position:absolute;top:12px;left:0;right:0;height:1px;background:rgba(196,162,107,.45)}
.vxs .cover .meta{border-left:1px solid var(--gold);padding-left:12px;text-align:left;right:auto;left:470px;top:70px}
.vxs .cover .strip{border:0;border-radius:0;background:none;padding:0;gap:0;left:36px;right:36px;bottom:50px;height:92px;align-items:center}
.vxs .cover .strip label{color:#c9b184;font-size:7.6px;margin-bottom:8px}
.vxs .cover .strip b{font-size:13px;font-weight:600}
.vxs .cover .strip .owe b{font-size:15px}
.vxs .cover .strip>div{padding:0 22px;border-left:1px solid rgba(196,162,107,.55)}
.vxs .cover .strip>div:first-child{border-left:0}
.vxs .cover .wordmark{font-size:20px;letter-spacing:5px;font-weight:600}
.vxs .cover .pill{border-color:var(--gold);color:var(--gold2)}
.vxs .head{display:flex;justify-content:space-between;align-items:flex-start;padding-bottom:14px;
 border-bottom:1px solid var(--line);margin-bottom:16px}
.vxs .head .kicker{color:var(--gold)}
.vxs .head h2{margin:8px 0 2px;font-size:19px;font-weight:700;color:var(--navy)}
.vxs .head .sub{color:var(--muted);font-size:8px;letter-spacing:1.2px;text-transform:uppercase}
.vxs .head .rule{width:52px;height:2px;background:var(--gold);margin-top:10px}
.vxs .head .right{text-align:right;padding-top:16px}
.vxs .head .right .wordmark{color:var(--navy);font-size:11px;font-weight:600}
.vxs .head .right .brand{justify-content:flex-end}
.vxs .head .right .brand img{max-height:30px}
.vxs .head .right .acct{color:var(--muted);margin-top:6px}
.vxs .foot{position:absolute;left:${PAD_X}px;right:${PAD_X}px;bottom:20px;border-top:1px solid var(--line);
 padding-top:8px;display:flex;justify-content:space-between;color:var(--muted);font-size:7px;letter-spacing:1.3px;
 text-transform:uppercase}
.vxs .foot b{color:var(--navy);font-weight:600}
.vxs .cards{display:grid;grid-template-columns:repeat(4,1fr);gap:12px}
.vxs .fig{background:var(--card);border:1px solid var(--line);border-radius:4px;padding:16px 14px 12px;min-height:84px}
.vxs .fig label{display:block;text-align:right;color:var(--muted);font-size:8.5px}
.vxs .fig .en{display:block;text-align:right;font-size:6.5px;letter-spacing:1.6px;text-transform:uppercase;
 color:var(--muted);margin-top:2px}
.vxs .fig b{display:block;margin-top:12px;font-size:17px;font-weight:500;color:var(--navy)}
.vxs .fig small{color:var(--muted);font-size:7px;letter-spacing:1px}
.vxs .fig.hero{background:var(--navy);border-color:var(--navy)}
.vxs .fig.hero label,.vxs .fig.hero .en,.vxs .fig.hero small{color:#aab3c4}
.vxs .fig.hero b{color:var(--gold2)}
.vxs .split{display:grid;grid-template-columns:2.05fr 1fr;gap:16px;margin-top:18px}
.vxs .details{background:var(--card);border:1px solid var(--line);border-radius:4px;padding:14px 18px}
.vxs .details h3{margin:0 0 6px;text-align:right;font-size:11px;color:var(--navy)}
.vxs .drow{display:flex;justify-content:space-between;align-items:center;border-bottom:1px solid #efede7;padding:5px 0}
.vxs .drow:last-child{border-bottom:0}
.vxs .drow .k{color:var(--ink);font-size:8.5px}
.vxs .drow .k em{font-style:normal;color:var(--muted);margin-left:6px;font-size:8px}
.vxs .drow .v{font-weight:600;font-size:9.5px}
.vxs .file{background:var(--beige);border-radius:4px;padding:20px 18px;position:relative;overflow:hidden}
.vxs .file .code{font-size:20px;color:var(--navy);margin-top:6px;letter-spacing:1px}
.vxs .file p{text-align:right;color:#5b6170;font-size:8.5px;line-height:1.9;margin:40px 0 0}
.vxs .file .rec{margin-top:26px;color:var(--muted)}
.vxs .file svg{position:absolute;right:16px;bottom:14px;width:46px;height:46px;opacity:.55}
.vxs .metaRow{display:flex;justify-content:space-between;align-items:center;margin-bottom:9px;color:var(--muted);font-size:8px}
.vxs table{width:100%;border-collapse:collapse;table-layout:fixed;direction:rtl;background:var(--card)}
.vxs th{background:var(--navy);color:#fff;font-weight:500;font-size:8px;padding:7px 6px;text-align:right}
.vxs th.num,.vxs td.num{text-align:left;direction:ltr}
.vxs td{padding:3px 6px;border-bottom:1px solid #ecebe5;vertical-align:middle;font-size:8.4px;line-height:1.3;overflow-wrap:anywhere}
.vxs tbody tr:nth-child(even) td{background:#f8f8f5}
.vxs td .s{display:block;color:var(--muted);font-size:6.9px;margin-top:0}
.vxs td.ref{font-weight:600;color:var(--navy);direction:ltr;text-align:right}
.vxs tr.start td:first-child{box-shadow:inset -3px 0 0 var(--gold)}
.vxs td.cont{color:#a7adb8;font-size:7.4px;font-weight:400}
.vxs td.neg{color:var(--due)}
.vxs tfoot td{background:var(--beige)!important;font-weight:700;font-size:9px;border-bottom:0}
.vxs .empty{background:var(--card);border:1px dashed var(--line);padding:30px;text-align:center;color:var(--muted)}
.vxs .recon{margin-top:16px}
.vxs .recon .cards{grid-template-columns:repeat(3,1fr)}
.vxs .formula{display:flex;flex-wrap:wrap;gap:8px;align-items:center;justify-content:flex-start;margin-top:12px;
 color:#5b6170;font-size:8.5px;direction:rtl}
.vxs .formula b{color:var(--navy)}
.vxs .note{margin-top:10px;text-align:right;color:var(--muted);font-size:7.8px;direction:rtl}
`;

const MONTHS = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
/** «17 NOV 2026» */
export function dayEn(iso: string | null | undefined): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso ?? "");
  return m ? `${Number(m[3])} ${MONTHS[Number(m[2]) - 1]} ${m[1]}` : "";
}
/** «15 – 20 NOV 2026» / «28 OCT – 3 NOV 2026» */
export function rangeEn(from: string, to: string): string {
  const a = /^(\d{4})-(\d{2})-(\d{2})/.exec(from);
  const b = /^(\d{4})-(\d{2})-(\d{2})/.exec(to);
  if (!a || !b) return [dayEn(from), dayEn(to)].filter(Boolean).join(" — ");
  if (from === to) return dayEn(to);
  if (a[1] === b[1] && a[2] === b[2]) return `${Number(a[3])} – ${dayEn(to)}`;
  if (a[1] === b[1]) return `${Number(a[3])} ${MONTHS[Number(a[2]) - 1]} – ${dayEn(to)}`;
  return `${dayEn(from)} – ${dayEn(to)}`;
}
const money = (n: number) =>
  new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n);

/** Fill pages greedily: each page takes rows while their heights fit `cap`. */
export function fillPages(heights: number[], cap: number): number[][] {
  const pages: number[][] = [];
  let cur: number[] = [];
  let used = 0;
  heights.forEach((h, i) => {
    if (cur.length && used + h > cap) {
      pages.push(cur);
      cur = [];
      used = 0;
    }
    cur.push(i);
    used += h;
  });
  if (cur.length || !pages.length) pages.push(cur);
  return pages;
}

type RegRow = {
  n: number;
  ref: string;
  start: boolean;
  name: string;
  title: string;
  service: string;
  checkIn: string;
  checkOut: string;
  roomType: string;
  meal: string;
  rooms: number | null;
  nights: number | null;
  total: number;
  paid: number;
  remaining: number;
};

const REG_COLS = [34, 92, 150, 200, 100, 90, 44, 48, 95, 95, 95];
const PAY_COLS = [100, 110, 100, 80, 150, 150, 130, 110, 113];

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
    <tr className={r.start ? "start" : ""}>
      <td>{r.n}</td>
      {r.start || cont ? (
        <td className="ref">{r.ref}</td>
      ) : (
        <td className="cont">تابع للحجز السابق</td>
      )}
      <td>{r.name || "—"}</td>
      <td>
        {r.title}
        {r.service && <span className="s">{r.service}</span>}
      </td>
      <td>
        <span className="ltr">{dayEn(r.checkIn) || "—"}</span>
        {r.checkOut && <span className="s ltr">{dayEn(r.checkOut)}</span>}
      </td>
      <td>
        {r.roomType || "—"}
        {r.meal && <span className="s">{r.meal}</span>}
      </td>
      <td>{r.rooms ?? "—"}</td>
      <td>{r.nights ?? "—"}</td>
      <td className={`num ${r.total < 0 ? "neg" : ""}`}>{money(r.total)}</td>
      <td className="num">{money(r.paid)}</td>
      <td className={`num ${r.remaining > 0.005 ? "due" : ""}`}>{money(r.remaining)}</td>
    </tr>
  );
}

function PayRowView({ x }: { x: CustMoneyRow }) {
  return (
    <tr>
      <td>
        <span className="ltr">{dayEn(x.date)}</span>
      </td>
      <td className="ref">{x.ref}</td>
      <td>{x.doc}</td>
      <td>{x.move}</td>
      <td>{x.way || "—"}</td>
      <td>{x.account || "—"}</td>
      <td>
        <span className="ltr">{x.transferRef || "—"}</span>
      </td>
      <td className={`num ${x.refund ? "neg" : ""}`}>
        {x.refund ? "-" : ""}
        {money(x.amount)}
      </td>
      <td>{x.notes || "—"}</td>
    </tr>
  );
}

export function StatementPaper({
  d,
  rows,
  company,
  today,
}: {
  d: StatementDetail;
  rows: readonly StatementRow[];
  company: Company;
  today: string;
}) {
  const cust = d.side === "customer";
  const m = paperModel(d, rows, today);
  const per = period(d, today);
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
  const rooms = books.reduce(
    (x, b) =>
      x + b.rows.reduce((y, r) => y + (r.rooms && !r.service.includes("ملغي") ? r.rooms : 0), 0),
    0,
  );
  const body = m.ledger.filter((l) => !l.opening);
  const debit = body.reduce((s, l) => s + l.debit, 0);
  const credit = body.reduce((s, l) => s + l.credit, 0);
  const refunds = pays.filter((x) => x.refund).reduce((s, x) => s + x.amount, 0);
  const sum = (k: "total" | "paid" | "remaining") => reg.reduce((s, r) => s + r[k], 0);
  const owe = m.closing >= -0.005;
  const cur = d.currency;
  const year = per.to.slice(0, 4);
  const logo = logoUrl(company.logo_path);
  const nameEn = (company.name_en || company.name).trim();
  const [w1, ...wr] = nameEn.split(/\s+/);
  const brand = (
    <span className="brand">
      {logo && <img src={logo} alt="" crossOrigin="anonymous" />}
      <span className="wordmark">
        {w1?.toUpperCase()}{" "}
        {wr.length > 0 && <span className="gold">{wr.join(" ").toUpperCase()}</span>}
      </span>
    </span>
  );
  const W = {
    who: cust ? "Client" : "Supplier",
    title: cust ? "كشف حساب العميل" : "كشف حساب المورد",
    charged: cust ? "إجمالي قيمة الحجوزات" : "إجمالي المستحق للمورد",
    chargedEn: cust ? "Total bookings" : "Total payable",
    paid: cust ? "المبالغ المسددة" : "المبالغ المدفوعة للمورد",
    paidEn: cust ? "Payments received" : "Payments made",
    disc: cust ? "خصومات الحساب" : "خصومات من المورد",
    balance: owe
      ? cust
        ? "الرصيد المستحق على العميل"
        : "الرصيد المستحق للمورد"
      : cust
        ? "رصيد العميل لدينا"
        : "رصيدنا لدى المورد",
    balanceEn: owe ? "Outstanding balance" : "Credit balance",
  };

  // ---- measure the tables offscreen, then lay the rows on pages
  const regRef = useRef<HTMLTableSectionElement>(null);
  const payRef = useRef<HTMLTableSectionElement>(null);
  const regHeadRef = useRef<HTMLDivElement>(null);
  const payHeadRef = useRef<HTMLDivElement>(null);
  const reconRef = useRef<HTMLDivElement>(null);
  const [layout, setLayout] = useState<{ reg: number[][]; pay: number[][]; reconAlone: boolean }>(
    () => ({ reg: [reg.map((_, i) => i)], pay: [pays.map((_, i) => i)], reconAlone: false }),
  );
  const sig = `${d.generated_at}|${d.party.id}|${d.side}|${cur}|${d.from}|${d.to}|${reg.length}|${pays.length}`;
  useLayoutEffect(() => {
    const run = () => {
      const regCap = BODY - (regHeadRef.current?.offsetHeight ?? 150);
      const payCap = BODY - (payHeadRef.current?.offsetHeight ?? 110);
      const rh = Array.from(regRef.current?.children ?? []).map(
        (c) => (c as HTMLElement).offsetHeight,
      );
      const ph = Array.from(payRef.current?.children ?? []).map(
        (c) => (c as HTMLElement).offsetHeight,
      );
      // the last measured register row is the totals row: it must fit on the last page too
      const regPages = fillPages(rh, regCap).map((p) => p.filter((i) => i < reg.length));
      if (regPages.length > 1 && !regPages[regPages.length - 1]!.length) {
        // only the totals spilled over: move the last row with them
        const prev = regPages[regPages.length - 2]!;
        regPages[regPages.length - 1]!.push(prev.pop()!);
      }
      const payPages = fillPages(ph, payCap);
      const recon = reconRef.current?.offsetHeight ?? 220;
      const lastUsed = (payPages[payPages.length - 1] ?? []).reduce((s, i) => s + (ph[i] ?? 0), 0);
      setLayout({
        reg: regPages,
        pay: payPages,
        reconAlone: ph.length > 0 && lastUsed + recon > payCap,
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
  const total = 2 + regPages.length + payPages.length + (layout.reconAlone ? 1 : 0);
  let pageNo = 0;
  const foot = (section: string) => {
    pageNo += 1;
    return (
      <div className="foot">
        <span>
          {nameEn} · Confidential {W.who.toLowerCase()} statement
        </span>
        <span>
          {section} &nbsp;|&nbsp; <b>{String(pageNo).padStart(2, "0")}</b> /{" "}
          {String(total).padStart(2, "0")}
        </span>
      </div>
    );
  };
  const head = (kicker: string, title: string, sub: ReactNode) => (
    <div className="head">
      <div>
        <div className="caps kicker">{kicker}</div>
        <h2 className="ar">{title}</h2>
        <div className="sub">{sub}</div>
        <div className="rule" />
      </div>
      <div className="right">
        {brand}
        <div className="caps acct">
          {W.who} account / {d.party.code}
        </div>
      </div>
    </div>
  );
  const regHead = (from: number, to: number) => (
    <>
      {head(
        "02 / Booking register",
        "سجل الحجوزات",
        <>
          Items {String(from).padStart(2, "0")}–{String(to).padStart(2, "0")} ·{" "}
          <bdi>{d.party.name}</bdi>
        </>,
      )}
      <div className="metaRow">
        <span className="caps">
          {reg.length} service line items · {books.length} bookings
        </span>
        <span className="ar">
          {cust
            ? "تفاصيل الحجوزات والبنود التابعة لها — كل غرفة في سطر، والمدفوع موزع على بنود الحجز."
            : "الحجوزات المسجلة على حساب المورد — كل غرفة في سطر، بالتكلفة."}
        </span>
      </div>
    </>
  );
  const regTableHead = (
    <thead>
      <tr>
        <th>#</th>
        <th>رقم الحجز</th>
        <th>مستلم الخدمة</th>
        <th>الفندق / الخدمة</th>
        <th>الدخول / الخروج</th>
        <th>الغرفة</th>
        <th>الغرف</th>
        <th>الليالي</th>
        <th className="num">{cust ? "الإجمالي" : "التكلفة"}</th>
        <th className="num">المدفوع</th>
        <th className="num">المتبقي</th>
      </tr>
    </thead>
  );
  const regFoot = (
    <tr>
      <td colSpan={6}>الإجمالي</td>
      <td>{rooms}</td>
      <td />
      <td className="num">{money(sum("total"))}</td>
      <td className="num">{money(sum("paid"))}</td>
      <td className="num">{money(sum("remaining"))}</td>
    </tr>
  );
  const payTableHead = (
    <thead>
      <tr>
        <th>التاريخ</th>
        <th>المرجع</th>
        <th>النوع</th>
        <th>الحركة</th>
        <th>طريقة الدفع</th>
        <th>الحساب</th>
        <th>رقم التحويل</th>
        <th className="num">المبلغ ({cur})</th>
        <th>ملاحظات</th>
      </tr>
    </thead>
  );
  const payHead = head(
    "03 / Payment ledger",
    "سجل المدفوعات والتسوية",
    "Payments, adjustments & balance",
  );
  const fig = (label: string, en: string, v: number, hero = false) => (
    <div className={`fig ${hero ? "hero" : ""}`}>
      <label className="ar">{label}</label>
      <span className="en">{en}</span>
      <b>{money(v)}</b>
      <small>{cur}</small>
    </div>
  );
  const recon = (
    <div className="recon">
      <div className="cards">
        {fig(W.paid, W.paidEn, m.paid)}
        {fig(W.disc, "Adjustments & discounts", m.discounts)}
        {fig(W.balance, W.balanceEn, Math.abs(m.closing), true)}
      </div>
      <div className="formula">
        <span>
          الرصيد الافتتاحي <b className="ltr">{money(m.opening)}</b>
        </span>
        <span>+</span>
        <span>
          {cust ? "قيمة الحجوزات" : "المستحق للمورد"} <b className="ltr">{money(m.charged)}</b>
        </span>
        <span>−</span>
        <span>
          {cust ? "المسدد" : "المدفوع"} <b className="ltr">{money(m.paid)}</b>
        </span>
        <span>−</span>
        <span>
          الخصومات <b className="ltr">{money(m.discounts)}</b>
        </span>
        <span>=</span>
        <span>
          الرصيد الختامي{" "}
          <b className="ltr">
            {money(m.closing)} {cur}
          </b>
        </span>
      </div>
      <p className="note">
        يرجى مراجعة الكشف وإبلاغنا بأي ملاحظات خلال 15 يومًا من تاريخه، وإلا يعتبر الكشف صحيحًا.
      </p>
    </div>
  );

  const pages: ReactNode[] = [];
  // 1. cover
  pageNo += 1;
  pages.push(
    <section key="cover" className="page cover" data-pdf-page>
      <CoverBg />
      <div className="bar" />
      <div className="bar2" />
      <div className="meta">
        {W.who} file / {d.party.code}
        <br />
        Egypt · {year}
        <br />
        Financial record
      </div>
      <div className="left">
        {brand}
        <div className="caps kicker">Exclusive {W.who.toLowerCase()} document</div>
        <h1>
          ACCOUNT
          <br />
          STATEMENT<i>.</i>
        </h1>
        <div className="arTitle ar" style={{ textAlign: "left" }}>
          {W.title}
        </div>
        <div className="tag">
          Official summary of {W.who.toLowerCase()} transactions, balances and financial activity
          for the selected reporting period.
        </div>
        <div className="pill">REPORT PERIOD &nbsp;|&nbsp; {rangeEn(per.from, per.to)}</div>
      </div>
      <div className="strip">
        <div>
          <label>Prepared for</label>
          <b className="ar">{d.party.name}</b>
        </div>
        <div>
          <label>{W.who} reference</label>
          <b>{d.party.code}</b>
        </div>
        <div>
          <label>Currency</label>
          <b>{cur}</b>
        </div>
        <div>
          <label>Issued</label>
          <b>{dayEn(today)}</b>
        </div>
        <div className="owe">
          <label>{W.balanceEn}</label>
          <b>
            {money(Math.abs(m.closing))} {cur}
          </b>
        </div>
      </div>
    </section>,
  );
  // 2. overview
  pages.push(
    <section key="overview" className="page" data-pdf-page>
      {head(
        "01 / Financial overview",
        "ملخص الحساب",
        <>
          <bdi>{d.party.name}</bdi> · {rangeEn(per.from, per.to)}
        </>,
      )}
      <div className="cards">
        {fig(W.charged, W.chargedEn, m.charged)}
        {fig(W.paid, W.paidEn, m.paid)}
        {fig(W.disc, "Adjustments", m.discounts)}
        {fig(W.balance, W.balanceEn, Math.abs(m.closing), true)}
      </div>
      <div className="split">
        <div className="details">
          <h3 className="ar">تفاصيل الحساب</h3>
          {(
            [
              [`${W.who} name`, cust ? "العميل" : "المورد", d.party.name],
              ["Account code", "الكود", d.party.code],
              ["Bookings", "عدد الحجوزات", String(books.length)],
              ["Rooms", "عدد الغرف", String(rooms)],
              ["Transactions", "عدد الحركات المالية", String(pays.length)],
              ["Opening balance", "الرصيد الافتتاحي", `${money(m.opening)} ${cur}`],
              ["Total debit", "إجمالي المدين", `${money(debit)} ${cur}`],
              ["Total credit", "إجمالي الدائن", `${money(credit)} ${cur}`],
              ["Refunds", "المبالغ المستردة", `${money(refunds)} ${cur}`],
              ["Period", "الفترة", rangeEn(per.from, per.to)],
            ] as const
          ).map(([en, ar, v]) => (
            <div key={en} className="drow">
              <span className="k">
                {en}
                <em className="ar">{ar}</em>
              </span>
              <span className={`v ${/[\u0600-\u06FF]/.test(v) ? "ar" : "ltr"}`}>{v}</span>
            </div>
          ))}
        </div>
        <div className="file">
          <div className="caps muted">Financial travel file</div>
          <div className="code">{d.party.code.replace("-", "—")}</div>
          <p>
            {cust
              ? "ملخص الحساب يشمل الحجوزات والمدفوعات والخصومات المسجلة على حسابكم خلال الفترة المحددة."
              : "ملخص الحساب يشمل الحجوزات المسجلة على حساب المورد والمدفوعات والخصومات خلال الفترة المحددة."}
          </p>
          <div className="caps rec">
            Record · {year} / {cur}
          </div>
          <Plane />
        </div>
      </div>
      {foot("Overview")}
    </section>,
  );
  // 3. booking register
  regPages.forEach((idx, pi) => {
    const first = reg[idx[0] ?? -1];
    const last = reg[idx[idx.length - 1] ?? -1];
    pages.push(
      <section key={`reg-${pi}`} className="page" data-pdf-page>
        {regHead(first?.n ?? 0, last?.n ?? 0)}
        {reg.length === 0 ? (
          <div className="empty ar">لا توجد حجوزات في هذه الفترة.</div>
        ) : (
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
        )}
        {foot("Bookings")}
      </section>,
    );
  });
  // 4. payments + reconciliation
  payPages.forEach((idx, pi) => {
    pages.push(
      <section key={`pay-${pi}`} className="page" data-pdf-page>
        {payHead}
        {pays.length === 0 ? (
          <div className="empty ar">لا توجد مدفوعات مسجلة في هذه الفترة.</div>
        ) : (
          <table>
            <Cols w={PAY_COLS} />
            {payTableHead}
            <tbody>
              {idx.map((i) => (
                <PayRowView key={i} x={pays[i]!} />
              ))}
            </tbody>
          </table>
        )}
        {pi === payPages.length - 1 && !layout.reconAlone && recon}
        {foot("Payments")}
      </section>,
    );
  });
  if (layout.reconAlone)
    pages.push(
      <section key="recon" className="page" data-pdf-page>
        {head("03 / Reconciliation", "التسوية والرصيد الختامي", "Payments, adjustments & balance")}
        {recon}
        {foot("Payments")}
      </section>,
    );

  return (
    <div className="vxs">
      <style>{STATEMENT_CSS}</style>
      <OffscreenStage width={PAGE_W}>
        <div className="vxs">
          <div className="page" style={{ height: "auto" }}>
            <div ref={regHeadRef}>
              {regHead(1, 1)}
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
                  <PayRowView key={i} x={x} />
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

const PLANE =
  "M0 -26 C3 -26 4 -22 4 -18 L4 -6 L26 6 L26 11 L4 5 L4 16 L10 21 L10 25 L0 22 L-10 25 L-10 21 L-4 16 L-4 5 L-26 11 L-26 6 L-4 -6 L-4 -18 C-4 -22 -3 -26 0 -26 Z";

/** the cover's line globe with a dotted flight route */
/** the cover picture (public/customer-profile/statement-cover-bg.webp); the line-drawn globe stays if it is missing */
function CoverBg() {
  const [ok, setOk] = useState(true);
  return ok ? (
    <img
      className="bgimg"
      src="/customer-profile/statement-cover-bg.webp"
      alt=""
      onError={() => setOk(false)}
    />
  ) : (
    <Globe />
  );
}

function Globe() {
  return (
    <svg className="globe" viewBox="0 0 440 440" fill="none" aria-hidden>
      <g stroke="#4c5a75" strokeWidth="1">
        <circle cx="220" cy="220" r="175" />
        <circle cx="220" cy="220" r="160" />
        <ellipse cx="220" cy="220" rx="70" ry="175" />
        <ellipse cx="220" cy="220" rx="130" ry="175" />
        <line x1="45" y1="220" x2="395" y2="220" />
        <line x1="70" y1="135" x2="370" y2="135" />
        <line x1="70" y1="305" x2="370" y2="305" />
        <path d="M30 330 L110 300 L160 320 L230 285 L280 312 L350 278 L420 300" />
      </g>
      <path
        d="M58 282 C120 220 160 190 205 150 C250 105 280 60 330 70 C370 78 395 110 425 140"
        stroke="#c4a26b"
        strokeWidth="2"
        strokeDasharray="5 6"
      />
      <circle cx="58" cy="282" r="6" fill="#c4a26b" />
      <circle cx="425" cy="140" r="7" stroke="#c4a26b" strokeWidth="2" />
      <g transform="translate(212 140) rotate(40)" fill="#c4a26b">
        <path d={PLANE} />
      </g>
    </svg>
  );
}

function Plane() {
  return (
    <svg viewBox="-28 -28 56 56" fill="#b49b72" aria-hidden>
      <g transform="rotate(55)">
        <path d={PLANE} />
      </g>
    </svg>
  );
}
