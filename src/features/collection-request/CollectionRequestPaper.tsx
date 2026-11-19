// «مطالبة تحصيل» on A4 (794 × 1123), same family as the invoice (InvoicePaper): brand rule, company block, kicker
// «PAYMENT REQUEST», the «إلى» card, a polite sentence with the pay-by date, the amount due large on the brand colour
// (one box per currency), the bookings table (late due dates in red), balance / pending notes, bank cards, the
// closing line with «إدارة الحسابات» and a footer pinned to the bottom.
import { logoUrl, type Company } from "@/features/company/api";
import { amountWords } from "@/features/documents/model";
import { groupDue, payBy, requestNumber, type CollectionRequest } from "./model";

const num = (v: number) => v.toLocaleString("en-US", { maximumFractionDigits: 2 });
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
.vxc{--navy:#101B32;--ink:#263247;--muted:#778195;--line:#E5E9EF;--danger:#B64A52;--danger-soft:#FBF0F1;
  width:794px;min-height:1123px;padding:38px 42px 26px;background:#fff;color:var(--ink);display:flex;flex-direction:column;position:relative;
  font-family:"Readex Pro Variable","Readex Pro","IBM Plex Sans Arabic","Noto Sans Arabic",Tahoma,sans-serif;line-height:1.5;
  -webkit-print-color-adjust:exact;print-color-adjust:exact;box-sizing:border-box}
.vxc *{box-sizing:border-box}
.vxc p{margin:0}
.vxc .rule{height:5px;background:var(--brand);position:absolute;top:0;left:0;right:0}
.vxc .ltr{direction:ltr;unicode-bidi:isolate;display:inline-block;font-variant-numeric:tabular-nums}
.vxc .hd{display:flex;justify-content:space-between;gap:24px;padding-bottom:20px;border-bottom:1px solid var(--line)}
.vxc .co{display:flex;gap:13px;min-width:0;flex:1}
.vxc .logo{width:66px;height:66px;flex:0 0 66px;border-radius:13px;border:1px solid var(--line);background:#FAFBFC;display:flex;align-items:center;
  justify-content:center;overflow:hidden;font-size:26px;font-weight:700;color:var(--brand)}
.vxc .logo img{width:100%;height:100%;object-fit:contain;padding:6px}
.vxc .co-name{color:var(--navy);font-size:19px;font-weight:700;margin-top:-3px}
.vxc .legal{font-size:10px;color:var(--muted);margin-bottom:6px}
.vxc .co-line{font-size:9.5px;line-height:1.9;color:#596579}
.vxc .meta{width:220px;flex:0 0 220px}
.vxc .kicker{font-size:10px;color:var(--brand);font-weight:600;letter-spacing:.5px;direction:ltr;text-align:left}
.vxc .title{color:var(--navy);font-size:29px;line-height:1.4;font-weight:700;margin-bottom:8px}
.vxc .meta-row{display:flex;justify-content:space-between;gap:12px;font-size:10px;line-height:2.05;border-bottom:1px solid #F0F2F5}
.vxc .meta-row span:first-child{color:var(--muted)}
.vxc .meta-row strong{color:var(--navy);font-weight:600}
.vxc .to{display:grid;grid-template-columns:1fr 1.4fr;gap:14px;margin:18px 0 0}
.vxc .card{border:1px solid var(--line);border-radius:10px;padding:11px 14px}
.vxc .label{font-size:11px;color:var(--navy);font-weight:700;margin-bottom:6px;display:flex;align-items:center;gap:8px}
.vxc .label:before{content:"";width:3px;height:14px;border-radius:4px;background:var(--brand)}
.vxc .row{display:flex;gap:8px;font-size:10px;line-height:2}
.vxc .row span:first-child{color:var(--muted);min-width:56px}
.vxc .letter{font-size:11.5px;line-height:2;color:var(--navy);display:flex;align-items:center}
.vxc .dues{display:grid;gap:12px;margin:18px 0}
.vxc .due{display:flex;justify-content:space-between;align-items:center;gap:16px;background:var(--brand);color:var(--on-brand);border-radius:12px;padding:16px 22px}
.vxc .due .lbl{font-size:11px;opacity:.85}
.vxc .due .big{font-size:34px;font-weight:700;line-height:1.2;direction:ltr;font-variant-numeric:tabular-nums}
.vxc .due .cur{font-size:15px;margin-left:6px;opacity:.9}
.vxc .due .words{font-size:11px;font-weight:600;max-width:330px;text-align:left;line-height:1.8}
.vxc table{width:100%;border-collapse:collapse;table-layout:fixed}
.vxc .items thead th{background:var(--navy);color:#fff;font-size:9.5px;font-weight:500;padding:9px 8px;text-align:right}
.vxc .items thead th:first-child{border-radius:0 7px 0 0}
.vxc .items thead th:last-child{border-radius:7px 0 0 0}
.vxc .items tbody tr:nth-child(even){background:#F7F9FB}
.vxc .items td{padding:8px;border-bottom:1px solid var(--line);font-size:9.5px;vertical-align:middle}
.vxc .m{text-align:left!important;direction:ltr;font-variant-numeric:tabular-nums}
.vxc .it{display:block;color:var(--navy);font-weight:600;font-size:10px}
.vxc .is{display:block;color:var(--muted);font-size:8.5px}
.vxc .rem{font-weight:700;color:var(--navy)}
.vxc .late{color:var(--danger);background:var(--danger-soft);border-radius:4px;padding:1px 6px;font-weight:600}
.vxc .tot td{font-weight:700;color:var(--navy);background:#EEF2F6!important;font-size:10.5px}
.vxc .note{font-size:9.5px;color:#687387;margin-top:6px;display:flex;justify-content:space-between}
.vxc .sec{margin-top:18px}
.vxc .banks{display:grid;grid-template-columns:repeat(2,1fr);gap:9px}
.vxc .bank{border:1px solid var(--line);border-radius:8px;padding:9px 11px;background:#FBFCFD}
.vxc .bank-top{display:flex;justify-content:space-between;align-items:center;padding-bottom:6px;margin-bottom:5px;border-bottom:1px solid var(--line)}
.vxc .bank-name{color:var(--navy);font-size:10px;font-weight:700}
.vxc .cur-tag{color:var(--brand);background:var(--brand-soft);padding:2px 7px;border-radius:4px;font-size:8px;font-weight:600}
.vxc .bank-row{display:flex;justify-content:space-between;gap:8px;font-size:8.5px;line-height:1.9}
.vxc .bank-row span:first-child{color:var(--muted)}
.vxc .bank-row strong{font-weight:500;direction:ltr;overflow-wrap:anywhere}
.vxc .close{display:flex;justify-content:space-between;align-items:flex-end;gap:20px;margin-top:18px}
.vxc .close p{font-size:10.5px;color:#4A5568;line-height:1.9;max-width:430px}
.vxc .sign{text-align:center;font-size:10px;color:var(--navy);font-weight:700;width:190px}
.vxc .sign .line{height:1px;background:#B9C2CF;margin-bottom:6px}
.vxc .ft{margin-top:auto;padding-top:11px;border-top:1px solid var(--line);display:flex;justify-content:space-between;align-items:center;gap:12px;
  color:var(--muted);font-size:8.5px}
.vxc .ft strong{color:var(--navy)}
`;

function onBrand(hex: string): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  if (!m?.[1]) return "#ffffff";
  const v = parseInt(m[1], 16);
  const l = (0.2126 * ((v >> 16) & 255) + 0.7152 * ((v >> 8) & 255) + 0.0722 * (v & 255)) / 255;
  return l > 0.62 ? "#101B32" : "#ffffff";
}

export function CollectionRequestPaper({ r, company }: { r: CollectionRequest; company: Company }) {
  const brand = /^#[0-9a-f]{6}$/i.test(company.brand_color ?? "") ? company.brand_color : "#147D78";
  const logo = logoUrl(company.logo_path);
  const phones = [company.phone, company.whatsapp].filter(Boolean).join(" · ");
  const by = payBy(r);
  const curs = new Set(r.groups.map((g) => g.currency));
  const banks = company.bank_details.filter((b) => !b.currency || curs.has(b.currency));
  const supplier = r.side === "supplier";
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
      <div className="rule" />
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
                {phones && company.email && <> &nbsp;|&nbsp; </>}
                {company.email && <span className="ltr">{company.email}</span>}
              </div>
            )}
          </div>
        </div>
        <div className="meta">
          <div className="kicker">PAYMENT REQUEST</div>
          <div className="title">مطالبة تحصيل</div>
          <div className="meta-row">
            <span>رقم المطالبة</span>
            <strong className="ltr">{requestNumber(r)}</strong>
          </div>
          <div className="meta-row">
            <span>التاريخ</span>
            <strong>{longDay(r.today)}</strong>
          </div>
        </div>
      </header>

      <section className="to">
        <div className="card">
          <div className="label">إلى</div>
          <div className="row">
            <span>الاسم</span>
            <strong>{r.party.name}</strong>
          </div>
          <div className="row">
            <span>الكود</span>
            <strong className="ltr">{r.party.code}</strong>
          </div>
          {r.party.phone && (
            <div className="row">
              <span>التليفون</span>
              <strong className="ltr">{r.party.phone}</strong>
            </div>
          )}
        </div>
        <p className="letter">
          السادة / {r.party.name}، تحية طيبة وبعد،
          <br />
          نود إفادتكم بأن المبلغ المستحق {supplier ? "لنا طرفكم" : "على حسابكم لدينا"} حتى تاريخه
          كالتالي
          {by.date
            ? by.late
              ? "، وبعض المبالغ فات ميعاد سدادها، برجاء التكرم بالسداد في أقرب وقت."
              : `، برجاء التكرم بالسداد في موعد أقصاه ${longDay(by.date)}.`
            : "، برجاء التكرم بالسداد."}
        </p>
      </section>

      <section className="dues">
        {r.groups.map((g) => (
          <div key={g.currency} className="due">
            <div>
              <div className="lbl">إجمالي المستحق</div>
              <div className="big">
                {num(groupDue(g))}
                <span className="cur">{g.currency}</span>
              </div>
            </div>
            <div className="words">{amountWords(groupDue(g), g.currency)}</div>
          </div>
        ))}
      </section>

      <section>
        <div className="label">التفاصيل</div>
        <table className="items">
          <thead>
            <tr>
              <th style={{ width: "12%" }}>رقم الحجز</th>
              <th style={{ width: "22%" }}>{supplier ? "الخدمة" : "الخدمة"}</th>
              <th style={{ width: "17%" }}>التاريخ</th>
              <th style={{ width: "12%" }} className="m">
                {supplier ? "التكلفة" : "الإجمالي"}
              </th>
              <th style={{ width: "11%" }} className="m">
                المدفوع
              </th>
              <th style={{ width: "12%" }} className="m">
                {supplier ? "المطلوب رده" : "المتبقي"}
              </th>
              <th style={{ width: "14%" }}>ميعاد السداد</th>
            </tr>
          </thead>
          <tbody>
            {r.groups.flatMap((g) =>
              g.lines.map((l) => {
                const late = !!l.due_date && l.due_date < r.today;
                return (
                  <tr key={`${l.reservation_id}${l.currency}`}>
                    <td>
                      <span className="ltr" style={{ fontWeight: 600, color: "#101B32" }}>
                        {l.ref}
                      </span>
                    </td>
                    <td>
                      <span className="it">{l.title || "—"}</span>
                      {l.cancelled && <span className="is">ملغي</span>}
                    </td>
                    <td>
                      {day(l.start)}
                      {l.end && l.end !== l.start && <span className="is">← {day(l.end)}</span>}
                    </td>
                    <td className="m">{num(l.total)}</td>
                    <td className="m">{num(l.paid)}</td>
                    <td className="m rem">
                      {num(l.remaining)} {r.groups.length > 1 ? l.currency : ""}
                    </td>
                    <td>
                      {l.due_date ? (
                        <span className={late ? "late" : undefined}>
                          {day(l.due_date)}
                          {late ? " · متأخر" : ""}
                        </span>
                      ) : (
                        "—"
                      )}
                    </td>
                  </tr>
                );
              }),
            )}
            {r.groups.map((g) => (
              <tr key={`t${g.currency}`} className="tot">
                <td colSpan={5}>الإجمالي {r.groups.length > 1 ? g.currency : ""}</td>
                <td className="m">
                  {num(g.owed)} {g.currency}
                </td>
                <td />
              </tr>
            ))}
          </tbody>
        </table>
        {r.groups.map((g) => (
          <div key={`n${g.currency}`}>
            {g.credit > 0 && (
              <p className="note">
                <span>رصيد لكم لدينا يُخصم من المستحق</span>
                <span className="ltr">
                  -{num(g.credit)} {g.currency}
                </span>
              </p>
            )}
            {g.pending > 0 && (
              <p className="note">
                <span>تحويل تحت المراجعة لم يُحسب بعد</span>
                <span className="ltr">
                  {num(g.pending)} {g.currency}
                </span>
              </p>
            )}
          </div>
        ))}
      </section>

      {!supplier && banks.length > 0 && (
        <section className="sec">
          <div className="label">للتحويل البنكي</div>
          <div className="banks">
            {banks.map((x, i) => (
              <div key={i} className="bank">
                <div className="bank-top">
                  <span className="bank-name">{x.bank || "حساب بنكي"}</span>
                  {x.currency && <span className="cur-tag">{x.currency}</span>}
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

      <section className="close">
        <p>في حال تم السداد برجاء إرسال صورة التحويل مع رقم الحجز، وشكرًا لتعاونكم.</p>
        <div className="sign">
          <div className="line" />
          إدارة الحسابات
        </div>
      </section>

      <footer className="ft">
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
        <strong>صفحة 1 من 1</strong>
      </footer>
    </article>
  );
}
