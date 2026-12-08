// «كشف حساب موحّد» on the supplier statement's paper (owner 2026-12-08; his answers: «مبيعات / مشتريات», one
// bookings table + one payments table, the supplier paper's look, coming supplier bookings left out). Pages: cover ·
// account summary (each side + the page's net) · consolidated booking register (مدين / دائن) · payments and
// settlements (مدين / دائن) + the reconciliation and signatures. The figures come from `buildConsolidatedView`.
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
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
  ReceiptText,
  Scale,
  ShieldCheck,
} from "lucide-react";
import { OffscreenStage } from "@/components/app/OffscreenStage";
import { logoUrl } from "@/features/company/api";
import { SUP_STATEMENT_CSS, dayAr, type PaperCompany } from "./SupplierStatementPaper";
import { fillPages } from "./StatementPaper";
import { customerSideBalance } from "./customer-paper";
import {
  DEAL_WORD,
  type ConsPayment,
  type ConsRegRow,
  type ConsolidatedView,
} from "./consolidated-paper";

const PAGE_H = 1123;
const BODY = PAGE_H - 28 - 62 - 40;
const ART = "/brand/supplier-statement";

export const CONS_CSS = `
.vxsp .deal{display:inline-block;border-radius:999px;padding:2px 8px;font-size:10.5px;font-weight:700;white-space:nowrap}
.vxsp .deal.sale{background:#fdeee5;color:#b4531a}
.vxsp .deal.purchase{background:#ece9fb;color:#5b46c2}
.vxsp td.dr,.vxsp td.cr{font-weight:700}
.vxsp td.dr{color:#b4531a}
.vxsp td.cr{color:#0d6b60}
.vxsp .cmp{width:100%;border-collapse:separate;border-spacing:0;margin-top:6px;font-size:13px}
.vxsp .cmp th{background:#0d4f54;color:#fff;font-weight:700;padding:9px 10px;text-align:center}
.vxsp .cmp th:first-child{border-radius:0 10px 0 0}
.vxsp .cmp th:last-child{border-radius:10px 0 0 0}
.vxsp .cmp td{padding:9px 10px;border-bottom:1px solid #e3ecea;text-align:center;font-family:Inter,Cairo,sans-serif;font-variant-numeric:tabular-nums}
.vxsp .cmp td:first-child{text-align:right;font-family:Cairo,sans-serif;font-weight:700;color:#0f2027}
.vxsp .cmp tr.tot td{background:#f3f8f7;font-weight:800}
`;

const fmt = (n: number) => {
  const v = Math.abs(n) < 0.005 ? 0 : n;
  const s = new Intl.NumberFormat("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Math.abs(v));
  return v < 0 ? `‎−${s}` : s;
};
const dash = (n: number) => (Math.abs(n) < 0.005 ? "—" : fmt(n));
const dmyS = (iso: string) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : "";
};

const REG_COLS = [24, 72, 56, 82, 130, 70, 74, 74, 72, 72]; // = 726
const PAY_COLS = [28, 76, 86, 104, 252, 90, 90]; // = 726
function Cols({ w }: { w: number[] }) {
  return (
    <colgroup>
      {w.map((x, i) => (
        <col key={i} style={{ width: x }} />
      ))}
    </colgroup>
  );
}

function RegRowView({ r, cont }: { r: ConsRegRow; cont: boolean }) {
  return (
    <tr>
      <td className="n">{r.n}</td>
      {r.start || cont ? <td className="ref">{r.ref}</td> : <td className="cont">تابع للحجز</td>}
      <td>
        <span className={`deal ${r.kind}`}>{DEAL_WORD[r.kind]}</span>
      </td>
      <td>{r.name || "—"}</td>
      <td>
        {r.title}
        {r.service && <span className="s">{r.service}</span>}
      </td>
      <td>
        <span className="ltr">{dmyS(r.checkIn) || "—"}</span>
        {r.checkOut && <span className="s ltr">{dmyS(r.checkOut)}</span>}
      </td>
      <td className="n dr">{dash(r.debit)}</td>
      <td className="n cr">{dash(r.credit)}</td>
      <td className="n">{fmt(r.paid)}</td>
      <td className={`n ${r.remaining > 0.005 ? "due" : ""}`}>{fmt(r.remaining)}</td>
    </tr>
  );
}

function PayRowView({ x, n }: { x: ConsPayment; n: number }) {
  return (
    <tr>
      <td className="n">{n}</td>
      <td className="n">{dmyS(x.date)}</td>
      <td className="n">{x.ref}</td>
      <td style={{ fontWeight: 700 }}>{x.word}</td>
      <td style={{ textAlign: "right", paddingRight: 10 }}>{x.desc || "—"}</td>
      <td className="n dr">{dash(x.debit)}</td>
      <td className="n cr">{dash(x.credit)}</td>
    </tr>
  );
}

export function ConsolidatedPaper({
  view,
  company,
}: {
  view: ConsolidatedView;
  company: PaperCompany;
}) {
  const cur = view.currency;
  const per = view.period;
  const reg = view.register;
  const pays = view.payments;
  const logo = logoUrl(company.logo_path);
  const nameEn = (company.name_en || company.name).trim();
  const coName = (company.name || nameEn).trim();
  const money = (v: number) => `${cur} ${fmt(v)}`;
  const plain = (v: number) => `${cur} ${fmt(Math.abs(v))}`;
  const bal = customerSideBalance(view.standing.net, coName);
  const close = customerSideBalance(view.closing, coName);
  const endsBefore = Boolean(per.to && per.to < view.issued);

  const brand = (
    <span className="brand">
      {logo && <img src={logo} alt="" crossOrigin="anonymous" />}
      <span className="wm">
        <b>{nameEn}</b>
        {company.name && company.name !== nameEn && <small>{company.name}</small>}
      </span>
    </span>
  );

  const regRef = useRef<HTMLTableSectionElement>(null);
  const payRef = useRef<HTMLTableSectionElement>(null);
  const regHeadRef = useRef<HTMLDivElement>(null);
  const payHeadRef = useRef<HTMLDivElement>(null);
  const reconRef = useRef<HTMLDivElement>(null);
  const [layout, setLayout] = useState(() => ({
    reg: [reg.map((_, i) => i)],
    pay: [pays.map((_, i) => i)],
    reconAlone: false,
  }));
  useLayoutEffect(() => {
    const run = () => {
      const regCap = BODY - (regHeadRef.current?.offsetHeight ?? 200);
      const payCap = BODY - (payHeadRef.current?.offsetHeight ?? 160);
      const rh = Array.from(regRef.current?.children ?? []).map(
        (c) => (c as HTMLElement).offsetHeight,
      );
      const ph = Array.from(payRef.current?.children ?? []).map(
        (c) => (c as HTMLElement).offsetHeight,
      );
      // the last measured row of each table is its totals row: it rides on the last page
      const regPages = fillPages(rh, regCap).map((p) => p.filter((i) => i < reg.length));
      if (regPages.length > 1 && !regPages[regPages.length - 1]!.length)
        regPages[regPages.length - 1]!.push(regPages[regPages.length - 2]!.pop()!);
      const payPages = fillPages(ph, payCap).map((p) => p.filter((i) => i < pays.length));
      if (payPages.length > 1 && !payPages[payPages.length - 1]!.length)
        payPages[payPages.length - 1]!.push(payPages[payPages.length - 2]!.pop()!);
      const lastUsed =
        (payPages[payPages.length - 1] ?? []).reduce((s, i) => s + (ph[i] ?? 0), 0) +
        (ph[ph.length - 1] ?? 0);
      setLayout({
        reg: regPages,
        pay: payPages,
        reconAlone: lastUsed + (reconRef.current?.offsetHeight ?? 460) > payCap,
      });
    };
    run();
    void document.fonts?.ready.then(run);
    const t = setTimeout(run, 400);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view.key]);

  const regPages = layout.reg.length ? layout.reg : [[]];
  const payPages = layout.pay.length ? layout.pay : [[]];
  const total = 2 + regPages.length + payPages.length + (layout.reconAlone ? 1 : 0);
  let pageNo = 1;
  const foot = () => {
    pageNo += 1;
    return (
      <div className="foot">
        <div className="doc">
          {logo && <img src={logo} alt="" crossOrigin="anonymous" />}
          <span>
            كشف حساب موحّد | <span className="bn">{nameEn}</span>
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

  // ---- tables
  const regTableHead = (
    <thead>
      <tr>
        <th>#</th>
        <th>رقم الحجز</th>
        <th>طبيعة التعامل</th>
        <th>مستلم الخدمة</th>
        <th>الفندق / الخدمة</th>
        <th>الدخول / الخروج</th>
        <th>
          مدين (عليكم)
          <br />({cur})
        </th>
        <th>
          دائن (لكم)
          <br />({cur})
        </th>
        <th>
          المسدد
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
      <td colSpan={6} className="lbl">
        <span>
          <Layers size={22} strokeWidth={1.6} />
          الإجماليات
        </span>
      </td>
      <td className="num">{fmt(view.regTotals.debit)}</td>
      <td className="num">{fmt(view.regTotals.credit)}</td>
      <td className="num">{fmt(view.regTotals.paid)}</td>
      <td className="num">{fmt(view.regTotals.remaining)}</td>
    </tr>
  );
  const regHead = (
    <>
      {phead(
        "سجل الحجوزات الموحّد",
        "Consolidated Booking Register",
        <CalendarDays className="gold" size={44} strokeWidth={1.5} />,
      )}
      <div className="mount" aria-hidden="true">
        <img src={`${ART}/mountains.jpg`} alt="" />
      </div>
      <div className="note" style={{ fontSize: 11.5, marginTop: 4 }}>
        «مبيعات» = خدمات قدّمناها لكم (مدين عليكم) · «مشتريات» = خدمات قدّمتموها لنا (دائن لكم)
      </div>
      <div style={{ height: 6 }} />
    </>
  );
  const payTableHead = (
    <thead>
      <tr>
        <th>#</th>
        <th>التاريخ</th>
        <th>المرجع</th>
        <th>البيان</th>
        <th>التفاصيل</th>
        <th>مدين ({cur})</th>
        <th>دائن ({cur})</th>
      </tr>
    </thead>
  );
  const payFoot = (
    <tr>
      <td colSpan={5} className="lbl">
        <span>
          <Layers size={22} strokeWidth={1.6} />
          الإجماليات
        </span>
      </td>
      <td className="num">{fmt(view.payTotals.debit)}</td>
      <td className="num">{fmt(view.payTotals.credit)}</td>
    </tr>
  );
  const payHead = (
    <>
      {phead(
        "المدفوعات والتسويات",
        "Payments & Settlements",
        <Coins className="gold" size={44} strokeWidth={1.5} />,
      )}
      <div className="hr" />
      {sec("سجل المدفوعات والتسويات من الجانبين", <ReceiptText size={30} strokeWidth={1.5} />)}
    </>
  );

  const c = view.sides.customer;
  const s = view.sides.supplier;
  const recon = (
    <div>
      <div className="hrg" style={{ marginTop: 18 }} />
      {sec("معادلة الرصيد", <Calculator size={30} strokeWidth={1.5} />)}
      <div className="recon">
        <div className="r">
          <span>صافي حسابكم كعميل — {c.closing >= 0 ? "مستحق عليكم" : "رصيد دائن لكم"}</span>
          <span className="num">{plain(c.closing)}</span>
        </div>
        <div className="r">
          <span>
            صافي حسابكم كمورد — {s.closing >= 0 ? "مستحق لكم" : "مدفوع لكم مقدمًا (مستحق عليكم)"}
          </span>
          <span className="num">{plain(s.closing)}</span>
        </div>
      </div>
      <div className="total">
        <b>
          <Layers size={24} strokeWidth={1.6} />
          {endsBefore ? "الرصيد في نهاية الفترة" : "الرصيد الصافي"} — {close.ar}
        </b>
        <span className="num">{plain(close.value)}</span>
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

  const pages: ReactNode[] = [];
  // 1. cover
  pages.push(
    <section key="cover" className="page cover" data-pdf-page>
      <div className="sky" />
      <img className="photo" src={`${ART}/cover.jpg`} alt="" />
      <div className="fade" />
      <div className="top">
        {brand}
        <div className="kick">
          CONSOLIDATED ACCOUNT
          <br />
          STATEMENT
        </div>
      </div>
      <div className="titles">
        <h1>كشف حساب موحّد</h1>
        <div className="sub">Consolidated Account Statement · عميل ومورد</div>
        <div className="bar" />
        <div className="who">
          <div className="nm">
            <Building2 size={44} strokeWidth={1.4} />
            {view.party.name}
          </div>
          <div className="cd">
            <span>عميل ومورد</span>
            <span>•</span>
            <span className="ltr">{view.party.code}</span>
          </div>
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
          <linearGradient id="vxcnSea" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#0b4a50" />
            <stop offset="1" stopColor="#06353a" />
          </linearGradient>
        </defs>
        <path d="M0 260 L0 120 C200 60 470 150 794 70 L794 260 Z" fill="url(#vxcnSea)" />
        <path d="M0 120 C200 60 470 150 794 70" stroke="#d8b46a" strokeWidth="4" />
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

  // 2. summary
  pages.push(
    <section key="summary" className="page" data-pdf-page>
      <div className="sky2" />
      <img className="palm" src={`${ART}/palm.jpg`} alt="" />
      {phead(
        "ملخص الحساب الموحّد",
        "Consolidated Account Summary",
        <BarChart3 className="gold" size={44} strokeWidth={1.5} />,
      )}
      <div className="hr" />
      {sec("الحساب من الجانبين", <Scale size={30} strokeWidth={1.5} />)}
      <table className="cmp">
        <thead>
          <tr>
            <th style={{ width: "34%" }}>البند</th>
            <th>حسابكم كعميل (مبيعات)</th>
            <th>حسابكم كمورد (مشتريات)</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>عدد الحجوزات</td>
            <td>{c.bookings}</td>
            <td>{s.bookings}</td>
          </tr>
          <tr>
            <td>قيمة الخدمات</td>
            <td>{money(c.total)}</td>
            <td>{money(s.total)}</td>
          </tr>
          <tr>
            <td>المسدد</td>
            <td>{money(c.paid)}</td>
            <td>{money(s.paid)}</td>
          </tr>
          <tr className="tot">
            <td>المتبقي</td>
            <td>{money(c.remaining)}</td>
            <td>{money(s.remaining)}</td>
          </tr>
        </tbody>
      </table>
      <div className="hrg" style={{ marginTop: 18 }} />
      {sec("الرصيد", <Layers size={30} strokeWidth={1.5} />)}
      <div className="rows">
        <div className={`srow hero due-${bal.due}`}>
          <span className="l">
            <Layers size={28} strokeWidth={1.5} />
            <span>
              <b>{endsBefore ? "الرصيد الحالي (حتى تاريخ الإصدار)" : "الرصيد الصافي"}</b>
              <small>{bal.ar}</small>
            </span>
          </span>
          <span className="v num">{plain(bal.value)}</span>
        </div>
        <div className="srow bad">
          <span className="l">
            <ArrowDown size={28} strokeWidth={1.8} />
            <span>
              <b>إجمالي المستحق عليكم</b>
              <small>(مستحقاتنا عليكم كعميل + ما سددناه لكم مقدمًا كمورد)</small>
            </span>
          </span>
          <span className="v num">{money(view.standing.ours)}</span>
        </div>
        <div className="srow good">
          <span className="l">
            <ArrowUp size={28} strokeWidth={1.8} />
            <span>
              <b>إجمالي المستحق لكم</b>
              <small>(مستحقاتكم كمورد + رصيدكم الدائن لدينا كعميل)</small>
            </span>
          </span>
          <span className="v num">{money(view.standing.theirs)}</span>
        </div>
        {view.standing.insurance > 0.005 && (
          <div className="srow">
            <span className="l">
              <ShieldCheck size={28} strokeWidth={1.5} />
              <span>
                <b>التأمين لديكم</b>
                <small>(لا يدخل في الرصيد)</small>
              </span>
            </span>
            <span className="v num">{money(view.standing.insurance)}</span>
          </div>
        )}
      </div>
      <div className="art star" style={{ height: 112 }} aria-hidden="true">
        <img src={`${ART}/starfish.jpg`} alt="" />
      </div>
      {foot()}
    </section>,
  );

  // 3. register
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
              {last && <tfoot>{payFoot}</tfoot>}
            </table>
          </div>
        )}
        {last && !layout.reconAlone && recon}
        {foot()}
      </section>,
    );
  });
  if (layout.reconAlone)
    pages.push(
      <section key="recon" className="page" data-pdf-page>
        {phead(
          "معادلة الرصيد",
          "Balance Reconciliation",
          <Calculator className="gold" size={44} strokeWidth={1.5} />,
        )}
        <div className="hr" />
        {recon}
        {foot()}
      </section>,
    );

  return (
    <div className="vxsp">
      <style>{SUP_STATEMENT_CSS + CONS_CSS}</style>
      <OffscreenStage width={794}>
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
                {payFoot}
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
