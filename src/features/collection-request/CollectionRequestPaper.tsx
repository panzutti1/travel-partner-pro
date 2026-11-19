// «مطالبة تحصيل» on A4 (794 × 1123), the owner's design of 2026-11-19: navy / brand rule, company block, kicker
// «PAYMENT REQUEST», the «إلى السادة» band, a polite letter with the pay-by date, the amount due on the brand colour
// (one panel per currency, after the customer's balance), the bookings table (late due dates in red) with a total row,
// balance / pending notes, bank cards, the closing line with «إدارة الحسابات» and a footer pinned to the bottom.
// With 10+ lines the page compacts itself (CSS :has, no script).
import { logoUrl, type Company } from "@/features/company/api";
import { amountWords } from "@/features/documents/model";
import { groupDue, payBy, requestNumber, type CollectionRequest } from "./model";

const num = (v: number) => v.toLocaleString("en-US", { maximumFractionDigits: 2 });
const short = (v: string | null) => {
  if (!v) return "";
  const [y, m, d] = v.slice(0, 10).split("-");
  return `${d}/${m}/${(y ?? "").slice(2)}`;
};
const day = (v: string | null) => {
  if (!v) return "—";
  return new Date(`${v.slice(0, 10)}T00:00:00`).toLocaleDateString("ar-EG", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
};
const longDay = (v: string) =>
  new Date(`${v}T00:00:00`).toLocaleDateString("ar-EG", {
    day: "numeric",
    month: "long",
    year: "numeric",
  });

const CSS = `
.vxc{--navy:#101B32;--ink:#23314A;--muted:#657286;--line:#E1E6EE;--soft:#F4F6F9;--danger:#B34D4D;--danger-soft:#FCEDEE;
  width:794px;min-height:1123px;position:relative;background:#fff;display:flex;flex-direction:column;padding:30px 39px 0;box-sizing:border-box;
  color:var(--navy);font-family:"Readex Pro Variable","Readex Pro","IBM Plex Sans Arabic","Noto Sans Arabic",Tahoma,sans-serif;
  font-size:10.5px;line-height:1.6;-webkit-print-color-adjust:exact;print-color-adjust:exact}
.vxc *{box-sizing:border-box}
.vxc p,.vxc h1,.vxc h2{margin:0}
.vxc .ltr,.vxc .money{direction:ltr;unicode-bidi:isolate;display:inline-block}
.vxc .money{white-space:nowrap;font-variant-numeric:tabular-nums;font-weight:650}
.vxc .top-rule{height:5px;background:linear-gradient(to left,var(--brand) 0 26%,var(--navy) 26% 100%);position:absolute;top:0;left:0;right:0}
.vxc .header{display:grid;grid-template-columns:1.08fr 1fr;gap:30px;align-items:start}
.vxc .identity{display:flex;gap:11px;align-items:flex-start}
.vxc .logo{width:60px;height:60px;border-radius:11px;border:1px solid var(--line);background:var(--soft);flex:0 0 auto;display:flex;
  justify-content:center;align-items:center;color:var(--brand);font-size:22px;font-weight:800;overflow:hidden}
.vxc .logo img{width:100%;height:100%;object-fit:contain;padding:5px}
.vxc .company-name{font-size:19px;line-height:1.35;font-weight:800;color:var(--navy);margin:0 0 2px}
.vxc .legal{font-size:9px;font-weight:650;color:var(--ink)}
.vxc .contact{font-size:9px;color:var(--muted);line-height:1.8;margin-top:4px}
.vxc .heading{text-align:left}
.vxc .eyebrow{color:var(--brand);font-size:9px;font-weight:750;letter-spacing:2px;direction:ltr}
.vxc h1{margin:2px 0 9px;font-size:29px;line-height:1.4;letter-spacing:-.5px;font-weight:800}
.vxc .header-meta{display:flex;justify-content:flex-end;gap:15px;flex-wrap:wrap;font-size:9.5px}
.vxc .meta-label{color:var(--muted);margin-left:5px}
.vxc .meta-value{color:var(--navy);font-weight:700}
.vxc .divider{height:1px;background:var(--line);margin:14px 0 13px}
.vxc .client-box{display:flex;justify-content:space-between;align-items:center;gap:18px;background:var(--soft);border-radius:11px;padding:10px 14px;border-right:3px solid var(--brand)}
.vxc .section-kicker{color:var(--brand);font-size:9px;font-weight:750;margin:0 0 3px}
.vxc .client-name{font-size:14px;font-weight:800}
.vxc .client-meta{display:flex;gap:20px;color:var(--muted);font-size:9.5px}
.vxc .client-meta strong{color:var(--ink);font-weight:700}
.vxc .letter{margin:11px 1px 12px;color:var(--ink);font-size:10.5px;line-height:1.85}
.vxc .letter strong{font-weight:800;color:var(--navy)}
.vxc .amounts{display:grid;gap:10px}
.vxc .amount-panel{background:var(--brand);color:var(--on-brand);border-radius:14px;padding:14px 20px 13px;position:relative;overflow:hidden}
.vxc .amount-panel:after{content:"";position:absolute;width:205px;height:205px;border:32px solid rgba(255,255,255,.06);border-radius:50%;left:-80px;top:-120px}
.vxc .amount-label{font-size:12px;font-weight:650;opacity:.91}
.vxc .amount-value{display:flex;gap:9px;align-items:baseline;direction:ltr;justify-content:flex-end;line-height:1.3;margin:2px 0}
.vxc .amount-value .digits{font-size:38px;font-weight:800;letter-spacing:-1.1px;font-variant-numeric:tabular-nums}
.vxc .amount-value .currency{font-size:15px;font-weight:750;opacity:.9}
.vxc .amount-words{border-top:1px solid rgba(255,255,255,.26);padding-top:7px;margin-top:8px;font-size:10px;opacity:.94}
.vxc .section-heading{display:flex;align-items:baseline;justify-content:space-between;margin:14px 0 7px}
.vxc h2{font-size:12px;line-height:1.4;font-weight:800}
.vxc .section-hint{color:var(--muted);font-size:8.5px}
.vxc .table-wrap{border:1px solid var(--line);border-radius:9px;overflow:hidden}
.vxc table{width:100%;border-collapse:collapse;table-layout:fixed}
.vxc th{background:var(--navy);color:#fff;text-align:right;padding:9px 7px;font-size:8.6px;font-weight:700;white-space:nowrap}
.vxc th small{display:block;color:#CED7E1;font-size:7.5px;font-weight:500}
.vxc td{padding:10px 7px;vertical-align:middle;line-height:1.65;color:var(--ink);font-size:8.9px;border-bottom:1px solid #E9EDF2}
.vxc tbody tr:nth-child(even){background:#F6F8FA}
.vxc tbody tr:last-child td{border-bottom:0}
.vxc td small{display:block;font-size:8px;color:var(--muted);line-height:1.5}
.vxc td .hotel{font-weight:750;color:var(--navy)}
.vxc .overdue{background:var(--danger-soft);color:var(--danger);border-radius:5px;display:inline-block;padding:2px 4px;font-weight:750}
.vxc .overdue small{display:inline;color:var(--danger);font-weight:700;font-size:7.6px}
.vxc .total-row{background:#EAF0F3!important}
.vxc .total-row td{color:var(--navy);font-weight:800;border-top:1px solid #CBD5E0;padding-block:8px}
.vxc .adjustments{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:8px}
.vxc .note{padding:7px 10px;border:1px solid var(--line);border-radius:7px;background:#FAFBFC;font-size:8.8px;color:var(--muted)}
.vxc .note strong{color:var(--ink)}
.vxc .note.credit strong{color:var(--brand)}
.vxc .bank-heading{margin-top:12px}
.vxc .banks{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-top:7px}
.vxc .bank-card{border:1px solid var(--line);border-radius:9px;padding:9px 12px;background:linear-gradient(180deg,#FFF,#FAFBFC);min-width:0}
.vxc .bank-top{display:flex;justify-content:space-between;align-items:center;gap:10px;padding-bottom:5px;margin-bottom:5px;border-bottom:1px solid var(--line)}
.vxc .bank-name{font-size:10px;font-weight:800}
.vxc .currency-pill{background:var(--brand-soft);color:var(--brand);border-radius:50px;padding:1px 8px;font-size:8px;font-weight:800}
.vxc .bank-fields{display:grid;grid-template-columns:69px minmax(0,1fr);gap:2px 6px;font-size:8.4px;line-height:1.7}
.vxc .bank-fields .key{color:var(--muted)}
.vxc .bank-fields .value{color:var(--ink);font-weight:700;min-width:0;overflow-wrap:anywhere}
.vxc .closing{display:flex;justify-content:space-between;align-items:end;gap:26px;margin-top:12px}
.vxc .closing-text{color:var(--ink);font-size:9.5px;line-height:1.8;max-width:73%}
.vxc .signature{min-width:138px;text-align:center;font-size:9px;color:var(--muted);font-weight:700}
.vxc .signature .line{height:23px;border-bottom:1px solid #AAB4C3;margin-bottom:4px}
.vxc .footer{height:47px;flex:none;border-top:1px solid var(--line);display:flex;justify-content:space-between;align-items:center;gap:10px;
  color:var(--muted);font-size:8.6px;margin-bottom:11px}
.vxc .spacer{flex:1;min-height:16px}
.vxc .footer strong{color:var(--navy)}
.vxc:has(tbody tr:nth-child(10)){padding-top:20px}
.vxc:has(tbody tr:nth-child(10)) .logo{width:49px;height:49px}
.vxc:has(tbody tr:nth-child(10)) .company-name{font-size:16px}
.vxc:has(tbody tr:nth-child(10)) h1{font-size:24px;margin-bottom:4px}
.vxc:has(tbody tr:nth-child(10)) .contact{line-height:1.55}
.vxc:has(tbody tr:nth-child(10)) .divider{margin:7px 0}
.vxc:has(tbody tr:nth-child(10)) .client-box{padding:6px 10px}
.vxc:has(tbody tr:nth-child(10)) .letter{margin:5px 0 6px;line-height:1.55;font-size:9px}
.vxc:has(tbody tr:nth-child(10)) .amount-panel{padding:7px 15px}
.vxc:has(tbody tr:nth-child(10)) .amount-value .digits{font-size:28px}
.vxc:has(tbody tr:nth-child(10)) .amount-words{padding-top:3px;margin-top:4px}
.vxc:has(tbody tr:nth-child(10)) .section-heading{margin:7px 0 4px}
.vxc:has(tbody tr:nth-child(10)) th{padding:5px}
.vxc:has(tbody tr:nth-child(10)) td{padding:4px 5px;font-size:7.7px;line-height:1.4}
.vxc:has(tbody tr:nth-child(10)) td small{font-size:7px;line-height:1.25}
.vxc:has(tbody tr:nth-child(10)) .note{padding:4px 8px}
.vxc:has(tbody tr:nth-child(10)) .bank-card{padding:6px 9px}
.vxc:has(tbody tr:nth-child(10)) .closing{margin-top:6px}
`;

function onBrand(hex: string): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  if (!m?.[1]) return "#ffffff";
  const v = parseInt(m[1], 16);
  const l = (0.2126 * ((v >> 16) & 255) + 0.7152 * ((v >> 8) & 255) + 0.0722 * (v & 255)) / 255;
  return l > 0.62 ? "#101B32" : "#ffffff";
}

export function CollectionRequestPaper({ r, company }: { r: CollectionRequest; company: Company }) {
  const brand = /^#[0-9a-f]{6}$/i.test(company.brand_color ?? "") ? company.brand_color : "#137C8B";
  const logo = logoUrl(company.logo_path);
  const phones = [company.phone, company.whatsapp].filter(Boolean).join(" · ");
  const by = payBy(r);
  const curs = new Set(r.groups.map((g) => g.currency));
  const banks = company.bank_details.filter((b) => !b.currency || curs.has(b.currency));
  const supplier = r.side === "supplier";
  const many = r.groups.length > 1;
  const credit = r.groups.filter((g) => g.credit > 0);
  const pending = r.groups.filter((g) => g.pending > 0);
  const legal = [
    company.legal_name,
    company.commercial_registration && `سجل تجاري: ${company.commercial_registration}`,
  ]
    .filter(Boolean)
    .join(" | ");
  return (
    <article
      dir="rtl"
      lang="ar"
      className="vx-paper vxc"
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
      <header className="header">
        <div className="identity">
          <div className="logo">
            {logo ? (
              <img src={logo} alt="" crossOrigin="anonymous" />
            ) : (
              company.name.trim().charAt(0)
            )}
          </div>
          <div>
            <div className="company-name">{company.name}</div>
            {legal && <div className="legal">{legal}</div>}
            <div className="contact">
              {company.address && (
                <>
                  {company.address}
                  <br />
                </>
              )}
              {phones && (
                <>
                  هاتف: <span className="ltr">{phones}</span>
                  <br />
                </>
              )}
              {company.email && <span className="ltr">{company.email}</span>}
            </div>
          </div>
        </div>
        <div className="heading">
          <div className="eyebrow">PAYMENT REQUEST</div>
          <h1>مطالبة تحصيل</h1>
          <div className="header-meta">
            <span>
              <span className="meta-label">رقم المطالبة</span>
              <b className="meta-value ltr">{requestNumber(r)}</b>
            </span>
            <span>
              <span className="meta-label">التاريخ</span>
              <b className="meta-value">{longDay(r.today)}</b>
            </span>
          </div>
        </div>
      </header>
      <div className="divider" />
      <section className="client-box">
        <div>
          <div className="section-kicker">إلى السادة /</div>
          <div className="client-name">{r.party.name}</div>
        </div>
        <div className="client-meta">
          <span>
            الكود: <strong className="ltr">{r.party.code}</strong>
          </span>
          {r.party.phone && (
            <span>
              هاتف: <strong className="ltr">{r.party.phone}</strong>
            </span>
          )}
        </div>
      </section>
      <p className="letter">
        السادة / <strong>{r.party.name}</strong>، تحية طيبة وبعد، نود إفادتكم بأن المبلغ المستحق{" "}
        {supplier ? "لنا طرفكم" : "على حسابكم لدينا"} حتى تاريخه كالتالي
        {by.date ? (
          by.late ? (
            <>
              ، وبعض المبالغ فات ميعاد سدادها، برجاء التكرم بالسداد في <strong>أقرب وقت</strong>.
            </>
          ) : (
            <>
              ، برجاء التكرم بالسداد في موعد أقصاه <strong>{longDay(by.date)}</strong>.
            </>
          )
        ) : (
          "، برجاء التكرم بالسداد."
        )}
      </p>
      <section className="amounts">
        {r.groups.map((g) => (
          <div key={g.currency} className="amount-panel">
            <div className="amount-label">إجمالي المستحق</div>
            <div className="amount-value">
              <span className="digits">{num(groupDue(g))}</span>
              <span className="currency">{g.currency}</span>
            </div>
            <div className="amount-words">
              {amountWords(groupDue(g), g.currency)}
              {g.credit > 0 && (
                <span style={{ opacity: 0.82 }}> (بعد خصم الرصيد الدائن الموضح أدناه)</span>
              )}
            </div>
          </div>
        ))}
      </section>
      <section>
        <div className="section-heading">
          <h2>تفاصيل الحجوزات والمبالغ</h2>
          <span className="section-hint">
            {many ? "المبالغ بعملة كل حجز" : `جميع المبالغ بعملة ${r.groups[0]?.currency ?? ""}`}
          </span>
        </div>
        <div className="table-wrap">
          <table>
            <colgroup>
              <col style={{ width: "13%" }} />
              <col style={{ width: "23%" }} />
              <col style={{ width: "16%" }} />
              <col style={{ width: "12%" }} />
              <col style={{ width: "11%" }} />
              <col style={{ width: "13%" }} />
              <col style={{ width: "12%" }} />
            </colgroup>
            <thead>
              <tr>
                <th>رقم الحجز</th>
                <th>الخدمة</th>
                <th>
                  التاريخ<small>دخول ← خروج</small>
                </th>
                <th>{supplier ? "التكلفة" : "الإجمالي"}</th>
                <th>المدفوع</th>
                <th>{supplier ? "المطلوب رده" : "المتبقي"}</th>
                <th>ميعاد السداد</th>
              </tr>
            </thead>
            <tbody>
              {r.groups.flatMap((g) =>
                g.lines.map((l) => {
                  const late = !!l.due_date && l.due_date < r.today;
                  const dates =
                    l.end && l.end !== l.start
                      ? `${short(l.start)} – ${short(l.end)}`
                      : short(l.start);
                  return (
                    <tr key={`${l.reservation_id}${l.currency}`}>
                      <td>
                        <span className="ltr">{l.ref}</span>
                      </td>
                      <td>
                        <span className="hotel">{l.title || "—"}</span>
                        {l.cancelled && <small>ملغي</small>}
                      </td>
                      <td>
                        <span className="ltr">{dates || "—"}</span>
                      </td>
                      <td>
                        <span className="money">{num(l.total)}</span>
                      </td>
                      <td>
                        <span className="money">{num(l.paid)}</span>
                      </td>
                      <td>
                        <strong className="money">
                          {num(l.remaining)}
                          {many ? ` ${l.currency}` : ""}
                        </strong>
                      </td>
                      <td>
                        {l.due_date ? (
                          late ? (
                            <span className="overdue">
                              <span className="ltr">{short(l.due_date)}</span> <small>متأخر</small>
                            </span>
                          ) : (
                            <span className="ltr">{short(l.due_date)}</span>
                          )
                        ) : (
                          "—"
                        )}
                      </td>
                    </tr>
                  );
                }),
              )}
              {r.groups.map((g) => (
                <tr key={`t${g.currency}`} className="total-row">
                  <td colSpan={3}>
                    {credit.length ? "إجمالي الحجوزات قبل الخصم" : "الإجمالي"}{" "}
                    {many ? g.currency : ""}
                  </td>
                  <td>
                    <span className="money">{num(g.lines.reduce((t, l) => t + l.total, 0))}</span>
                  </td>
                  <td>
                    <span className="money">{num(g.lines.reduce((t, l) => t + l.paid, 0))}</span>
                  </td>
                  <td>
                    <span className="money">{num(g.owed)}</span>
                  </td>
                  <td>—</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {(credit.length > 0 || pending.length > 0) && (
          <div className="adjustments">
            {credit.map((g) => (
              <div key={`c${g.currency}`} className="note credit">
                رصيد لكم لدينا يُخصم:{" "}
                <strong className="money">
                  −{num(g.credit)} {g.currency}
                </strong>
              </div>
            ))}
            {pending.map((g) => (
              <div key={`p${g.currency}`} className="note">
                تحويل{" "}
                <strong className="money">
                  {num(g.pending)} {g.currency}
                </strong>{" "}
                تحت المراجعة، لم يُحسب بعد.
              </div>
            ))}
          </div>
        )}
      </section>
      {!supplier && banks.length > 0 && (
        <section>
          <div className="section-heading bank-heading">
            <h2>للتحويل البنكي</h2>
            <span className="section-hint">يرجى اختيار الحساب المطابق لعملة التحويل</span>
          </div>
          <div className="banks">
            {banks.map((x, i) => (
              <div key={i} className="bank-card">
                <div className="bank-top">
                  <span className="bank-name">{x.bank || "حساب بنكي"}</span>
                  {x.currency && <span className="currency-pill">{x.currency}</span>}
                </div>
                <div className="bank-fields">
                  {x.holder && (
                    <>
                      <span className="key">اسم المستفيد</span>
                      <span className="value">{x.holder}</span>
                    </>
                  )}
                  {x.number && (
                    <>
                      <span className="key">رقم الحساب</span>
                      <span className="value ltr">{x.number}</span>
                    </>
                  )}
                  {x.iban && (
                    <>
                      <span className="key">IBAN</span>
                      <span className="value ltr">{x.iban}</span>
                    </>
                  )}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}
      <section className="closing">
        <div className="closing-text">
          في حال تم السداد برجاء إرسال صورة التحويل مع رقم الحجز، وشكرًا لتعاونكم.
        </div>
        <div className="signature">
          <div className="line" />
          إدارة الحسابات
        </div>
      </section>
      <div className="spacer" />
      <footer className="footer">
        <span>
          <strong>{company.name}</strong>
          {phones && (
            <>
              {" · "}
              <span className="ltr">{phones}</span>
            </>
          )}
          {company.website && (
            <>
              {" · "}
              <span className="ltr">{company.website}</span>
            </>
          )}
        </span>
        <span>
          صفحة <span className="ltr">1</span> من <span className="ltr">1</span>
        </span>
      </footer>
    </article>
  );
}
