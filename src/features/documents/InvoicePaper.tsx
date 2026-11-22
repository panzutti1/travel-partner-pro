// The quote / invoice as one A4 sheet (794 × 1123), the owner's design of 2026-11-19 («Financial document»):
// thin brand rule on top, company block + big title and meta on the left, customer / booking cards, a navy-headed
// lines table, amount in words beside the totals card (the balance on the brand colour, «تم السداد» stamp when
// settled), payments, bank cards, notes with a brand rule and a footer pinned to the bottom. Scoped CSS (`.vxi`),
// the brand colour comes from the company profile.
import type { ReactNode } from "react";
import { logoUrl, type BankLine, type Company } from "@/features/company/api";
import { amountWords } from "./model";

export type PaperLine = {
  description: string;
  detail: string;
  qty: number;
  unit: number;
  total: number;
  currency: string;
};
export type PaperTotal = { currency: string; total: number; paid: number; remaining: number };
export type PaperPayment = {
  ref: string;
  date: string;
  method: string;
  amount: number;
  currency: string;
};

const num = (v: number) =>
  v.toLocaleString("en-US", { minimumFractionDigits: 0, maximumFractionDigits: 2 });
const money = (v: number, cur: string) => `${num(v)} ${cur}`;

const CSS = `
.vxi{--navy:#101B32;--ink:#263247;--muted:#778195;--line:#E5E9EF;--danger:#B64A52;--danger-soft:#FBF0F1;
  width:794px;min-height:1123px;padding:38px 42px 28px;background:#fff;color:var(--ink);display:flex;flex-direction:column;
  position:relative;font-family:"Readex Pro Variable","Readex Pro","IBM Plex Sans Arabic","Noto Sans Arabic",Tahoma,sans-serif;
  -webkit-print-color-adjust:exact;print-color-adjust:exact;box-sizing:border-box;line-height:1.5}
.vxi *{box-sizing:border-box}
.vxi .top-rule{height:5px;background:var(--brand);position:absolute;top:0;left:0;right:0}
.vxi .ltr{direction:ltr;unicode-bidi:embed;display:inline-block;font-variant-numeric:tabular-nums}
.vxi .hd{display:flex;justify-content:space-between;gap:24px;padding-bottom:22px;border-bottom:1px solid var(--line)}
.vxi .co{display:flex;gap:13px;min-width:0;flex:1}
.vxi .logo{width:68px;height:68px;flex:0 0 68px;border-radius:13px;display:flex;align-items:center;justify-content:center;
  background:#FAFBFC;border:1px solid var(--line);overflow:hidden;font-size:26px;font-weight:700;color:var(--brand)}
.vxi .logo img{width:100%;height:100%;object-fit:contain;padding:6px}
.vxi .co-name{color:var(--navy);font-size:19px;font-weight:700;line-height:1.5;margin:-3px 0 1px}
.vxi .legal{font-size:10px;color:var(--muted);margin-bottom:7px}
.vxi .co-line{font-size:9.5px;line-height:1.9;color:#596579}
.vxi .meta{width:218px;flex:0 0 218px;padding-top:3px}
.vxi .kicker{font-size:10px;color:var(--brand);font-weight:600;letter-spacing:.4px;margin-bottom:2px;direction:ltr;text-align:left}
.vxi .title{color:var(--navy);font-size:31px;line-height:1.4;font-weight:700;margin-bottom:9px}
.vxi .meta-row{display:flex;justify-content:space-between;gap:12px;font-size:10px;line-height:2.05;border-bottom:1px solid #F0F2F5}
.vxi .meta-row span:first-child{color:var(--muted)}
.vxi .meta-row strong{color:var(--navy);font-weight:600}
.vxi .label{font-size:11px;color:var(--navy);font-weight:700;margin-bottom:10px;display:flex;align-items:center;gap:8px}
.vxi .label:before{content:"";width:3px;height:14px;border-radius:4px;background:var(--brand)}
.vxi .cards{display:grid;grid-template-columns:1fr 1fr;gap:12px;margin:19px 0 20px}
.vxi .card{border:1px solid var(--line);border-radius:10px;padding:12px 14px 11px;min-height:111px}
.vxi .card .label{margin-bottom:7px}
.vxi .row{display:flex;gap:8px;font-size:10px;line-height:2.05}
.vxi .row span:first-child{color:var(--muted);min-width:76px;flex:0 0 auto}
.vxi .row strong{color:var(--ink);font-weight:500}
.vxi table{width:100%;border-collapse:collapse;table-layout:fixed}
.vxi .items thead th{background:var(--navy);color:#fff;font-size:10px;font-weight:500;padding:10px 9px;text-align:right}
.vxi .items thead th:first-child{border-radius:0 7px 0 0}
.vxi .items thead th:last-child{border-radius:7px 0 0 0}
.vxi .items tbody tr:nth-child(even){background:#F7F9FB}
.vxi .items tbody td{padding:9px;border-bottom:1px solid var(--line);font-size:10px;vertical-align:middle;line-height:1.65}
.vxi .c{text-align:center!important}
.vxi .m{text-align:left!important;direction:ltr;font-variant-numeric:tabular-nums}
.vxi .it{display:block;color:var(--navy);font-weight:600;font-size:10.5px}
.vxi .is{display:block;color:var(--muted);font-size:9px;margin-top:2px}
.vxi .disc .it,.vxi .disc .m{color:var(--danger)}
.vxi .disc td:last-child{background:var(--danger-soft);font-weight:700}
.vxi .tot{display:grid;grid-template-columns:1fr 245px;gap:15px;margin:15px 0 18px;align-items:stretch}
.vxi .words{border:1px solid var(--line);border-radius:9px;padding:12px 14px;background:#FCFDFE}
.vxi .small{font-size:9px;color:var(--muted);font-weight:500;margin-bottom:7px}
.vxi .w{color:var(--navy);font-size:11px;font-weight:600;line-height:1.9}
.vxi .tcard{border:1px solid #DCE4E9;border-radius:9px;overflow:hidden;padding:9px 12px 0}
.vxi .trow{display:flex;justify-content:space-between;align-items:center;font-size:10px;line-height:2.2;color:#657084}
.vxi .trow strong{color:var(--navy);font-weight:600;direction:ltr;font-variant-numeric:tabular-nums}
.vxi .bal{margin:5px -12px 0;padding:9px 12px;background:var(--brand);color:var(--on-brand);display:flex;justify-content:space-between;
  align-items:center;font-size:11px;font-weight:600}
.vxi .bal strong{font-size:16px;direction:ltr;font-variant-numeric:tabular-nums}
.vxi .stamp-wrap{display:flex;justify-content:center;padding:10px 0 12px}
.vxi .stamp{display:inline-flex;border:2px solid var(--brand);color:var(--brand);border-radius:6px;padding:5px 14px;font-size:13px;
  font-weight:700;transform:rotate(-4deg)}
.vxi .sec{margin-bottom:17px}
.vxi .compact thead th{background:#E9EEF3;color:var(--navy);padding:7px 9px;font-size:9px;font-weight:600;text-align:right}
.vxi .compact thead th:first-child{border-radius:0 6px 0 0}
.vxi .compact thead th:last-child{border-radius:6px 0 0 0}
.vxi .compact tbody td{padding:7px 9px;font-size:9px;border-bottom:1px solid var(--line)}
.vxi .banks{display:grid;grid-template-columns:repeat(2,1fr);gap:9px}
.vxi .bank{border:1px solid var(--line);border-radius:8px;padding:9px 11px;background:#FBFCFD}
.vxi .bank-top{display:flex;justify-content:space-between;align-items:center;padding-bottom:6px;margin-bottom:5px;border-bottom:1px solid var(--line)}
.vxi .bank-name{color:var(--navy);font-size:10px;font-weight:700}
.vxi .cur{color:var(--brand);background:var(--brand-soft);padding:2px 7px;border-radius:4px;font-size:8px;font-weight:600}
.vxi .bank-row{display:flex;justify-content:space-between;gap:8px;font-size:8.5px;line-height:1.9}
.vxi .bank-row span:first-child{color:var(--muted)}
.vxi .bank-row strong{font-weight:500;text-align:left;direction:ltr;overflow-wrap:anywhere}
.vxi .notes{border-right:2px solid var(--brand);padding:1px 10px 2px 0;margin-bottom:12px}
.vxi .notes .label{margin-bottom:5px}
.vxi .notes p{color:#687387;font-size:8.5px;line-height:1.9;margin:0;white-space:pre-line}
.vxi .warn{margin:14px 0 0;border:1px solid #F2C2BC;background:#FDF1EF;color:#9B2C20;border-radius:8px;padding:7px 12px;font-size:10px;font-weight:600}
.vxi .ft{margin-top:auto;padding-top:11px;border-top:1px solid var(--line);display:flex;justify-content:space-between;align-items:center;
  gap:12px;color:var(--muted);font-size:8.5px}
.vxi .ft strong{color:var(--navy);font-weight:600}
.vxi .ft-page{color:var(--navy);font-weight:600;white-space:nowrap}
`;

/** Text on the brand colour: dark on light brands, white on dark ones. */
function onBrand(hex: string): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  if (!m?.[1]) return "#ffffff";
  const n = parseInt(m[1], 16);
  const l = (0.2126 * ((n >> 16) & 255) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255)) / 255;
  return l > 0.62 ? "#101B32" : "#ffffff";
}

export function InvoicePaper({
  company,
  kind,
  number,
  date,
  refs,
  customer,
  booking,
  bookingTitle,
  lines,
  totals,
  payments,
  banks,
  notes,
  warning,
}: {
  company: Company;
  kind: "quote" | "invoice";
  number: string;
  date: string;
  refs: string;
  customer: [string, ReactNode][];
  booking: [string, ReactNode][];
  bookingTitle: string;
  lines: PaperLine[];
  totals: PaperTotal[];
  payments: PaperPayment[];
  banks: BankLine[];
  notes: string;
  warning: string | null;
}) {
  const brand = /^#[0-9a-f]{6}$/i.test(company.brand_color ?? "") ? company.brand_color : "#147D78";
  const logo = logoUrl(company.logo_path);
  const phones = [company.phone, company.whatsapp].filter(Boolean).join(" · ");
  const legal = [
    company.commercial_registration && ["السجل التجاري", company.commercial_registration],
    company.tax_id && ["البطاقة الضريبية", company.tax_id],
    company.tourism_license && ["ترخيص السياحة", company.tourism_license],
  ].filter(Boolean) as [string, string][];
  const invoice = kind === "invoice";
  const owed = totals.some((t) => t.remaining > 0);
  const title = invoice ? "بيان حساب" : "عرض سعر";
  const kicker = `${(company.name_en || company.name).toUpperCase()} · ${invoice ? "STATEMENT OF ACCOUNT" : "QUOTATION"}`;
  return (
    <article
      dir="rtl"
      lang="ar"
      className="vx-paper vxi"
      style={
        {
          "--brand": brand,
          "--brand-soft": `${brand}1A`,
          "--on-brand": onBrand(brand),
        } as React.CSSProperties
      }
    >
      <style>{CSS}</style>
      <div className="top-rule" />
      <header className="hd">
        <div className="co">
          <div className="logo">
            {logo ? (
              <img src={logo} alt="" crossOrigin="anonymous" />
            ) : (
              company.name.trim().charAt(0)
            )}
          </div>
          <div style={{ minWidth: 0 }}>
            <div className="co-name">{company.name}</div>
            {(company.legal_name || company.tagline) && (
              <div className="legal">{company.legal_name || company.tagline}</div>
            )}
            {company.address && <div className="co-line">العنوان: {company.address}</div>}
            {(phones || company.email) && (
              <div className="co-line">
                {phones && (
                  <>
                    تليفون: <span className="ltr">{phones}</span>
                  </>
                )}
                {phones && company.email && <>&nbsp; | &nbsp;</>}
                {company.email && (
                  <>
                    البريد: <span className="ltr">{company.email}</span>
                  </>
                )}
              </div>
            )}
            {legal.length > 0 && (
              <div className="co-line">
                {legal.map(([k, v], i) => (
                  <span key={k}>
                    {i > 0 && <>&nbsp; · &nbsp;</>}
                    {k}: <span className="ltr">{v}</span>
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>
        <div className="meta">
          <div className="kicker">{kicker}</div>
          <div className="title">{title}</div>
          <div className="meta-row">
            <span>رقم المستند</span>
            <strong className="ltr">{number}</strong>
          </div>
          <div className="meta-row">
            <span>التاريخ</span>
            <strong>{date}</strong>
          </div>
          <div className="meta-row">
            <span>رقم الحجز</span>
            <strong className="ltr">{refs}</strong>
          </div>
        </div>
      </header>

      {warning && <div className="warn">{warning}</div>}

      <section className="cards">
        <div className="card">
          <div className="label">حجز تابع لـ</div>
          {customer.map(([k, v]) => (
            <div key={k} className="row">
              <span>{k}</span>
              <strong>{v}</strong>
            </div>
          ))}
        </div>
        <div className="card">
          <div className="label">{bookingTitle}</div>
          {booking.map(([k, v], i) => (
            <div key={`${k}${i}`} className="row">
              <span>{k}</span>
              <strong>{v}</strong>
            </div>
          ))}
        </div>
      </section>

      <section>
        <div className="label">{invoice ? "تفاصيل بيان الحساب" : "تفاصيل العرض"}</div>
        <table className="items">
          <thead>
            <tr>
              <th style={{ width: "49%" }}>البيان</th>
              <th style={{ width: "10%" }} className="c">
                العدد
              </th>
              <th style={{ width: "19%" }} className="m">
                السعر
              </th>
              <th style={{ width: "22%" }} className="m">
                الإجمالي
              </th>
            </tr>
          </thead>
          <tbody>
            {lines.map((l, i) => (
              <tr key={i} className={l.total < 0 ? "disc" : undefined}>
                <td>
                  <span className="it">{l.description}</span>
                  {l.detail && <span className="is">{l.detail}</span>}
                </td>
                <td className="c">{l.qty}</td>
                <td className="m">{num(l.unit)}</td>
                <td className="m">
                  {totals.length > 1 ? money(l.total, l.currency) : num(l.total)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      {totals.map((t) => {
        const settled = invoice && t.remaining <= 0;
        const big = invoice ? Math.max(t.remaining, 0) : t.total;
        return (
          <section key={t.currency} className="tot">
            <div className="words">
              <div className="small">
                المبلغ بالحروف {invoice && t.paid > 0 && !settled ? "(المتبقي)" : "(الإجمالي)"}
              </div>
              <div className="w">
                {amountWords(invoice && t.paid > 0 && !settled ? t.remaining : t.total, t.currency)}
              </div>
            </div>
            <div className="tcard">
              <div className="trow">
                <span>الإجمالي</span>
                <strong>{money(t.total, t.currency)}</strong>
              </div>
              {invoice && (
                <div className="trow">
                  <span>المدفوع</span>
                  <strong>{money(t.paid, t.currency)}</strong>
                </div>
              )}
              {settled ? (
                <div className="stamp-wrap">
                  <span className="stamp">تم السداد</span>
                </div>
              ) : (
                <div className="bal">
                  <span>{invoice ? "المتبقي" : "المطلوب"}</span>
                  <strong>{money(big, t.currency)}</strong>
                </div>
              )}
            </div>
          </section>
        );
      })}

      {invoice && payments.length > 0 && (
        <section className="sec">
          <div className="label">المدفوعات</div>
          <table className="compact">
            <thead>
              <tr>
                <th style={{ width: "20%" }}>رقم الإيصال</th>
                <th style={{ width: "22%" }}>التاريخ</th>
                <th style={{ width: "34%" }}>طريقة الدفع</th>
                <th style={{ width: "24%" }} className="m">
                  المبلغ
                </th>
              </tr>
            </thead>
            <tbody>
              {payments.map((p, i) => (
                <tr key={`${p.ref}${i}`}>
                  <td>
                    <span className="ltr">{p.ref}</span>
                  </td>
                  <td>{p.date}</td>
                  <td>{p.method}</td>
                  <td className="m">{money(p.amount, p.currency)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      {banks.length > 0 && (!invoice || owed) && (
        <section className="sec">
          <div className="label">للتحويل البنكي</div>
          <div className="banks">
            {banks.map((x, i) => (
              <div key={i} className="bank">
                <div className="bank-top">
                  <span className="bank-name">{x.bank || "حساب بنكي"}</span>
                  {x.currency && <span className="cur">{x.currency}</span>}
                </div>
                {x.holder && (
                  <div className="bank-row">
                    <span>باسم</span>
                    <strong>{x.holder}</strong>
                  </div>
                )}
                {x.number && (
                  <div className="bank-row">
                    <span>رقم الحساب</span>
                    <strong>{x.number}</strong>
                  </div>
                )}
                {x.iban && (
                  <div className="bank-row">
                    <span>IBAN</span>
                    <strong>{x.iban}</strong>
                  </div>
                )}
              </div>
            ))}
          </div>
        </section>
      )}

      {notes && (
        <section className="notes">
          <div className="label">ملاحظات وشروط</div>
          <p>{notes}</p>
        </section>
      )}

      <footer className="ft">
        <div>
          <strong>{company.name}</strong>
          {phones && (
            <>
              &nbsp; · &nbsp;<span className="ltr">{phones}</span>
            </>
          )}
          {company.website && (
            <>
              &nbsp; · &nbsp;<span className="ltr">{company.website}</span>
            </>
          )}
        </div>
        <div className="ft-page">صفحة 1 من 1</div>
      </footer>
    </article>
  );
}
