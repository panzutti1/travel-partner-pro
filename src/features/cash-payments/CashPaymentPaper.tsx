// «إيصال صرف نقدية» on paper: 794 px wide, about half an A4 (two fit on one sheet). Same family as the invoice
// (owner's design 2026-11-19 «سند صرف رسمي»): navy / brand rule, company block, the amount panel with the words, the
// «إقرار استلام المبلغ» sentence, details, signature + stamp, the amber «لا يُعتد بهذا الإيصال إلا بوجود ختم الشركة» notice.
import { logoUrl, type Company } from "@/features/company/api";
import { amountWords } from "@/features/documents/model";
import { PAYMENT_KIND, paymentFor, type CashPayment } from "./model";

const num = (v: number) => v.toLocaleString("en-US", { maximumFractionDigits: 2 });
const date = (v: string) => {
  if (!v) return "—";
  const d = new Date(v.length === 10 ? `${v}T00:00:00` : v);
  return d.toLocaleDateString("ar-EG", { day: "numeric", month: "long", year: "numeric" });
};

const CSS = `
.vxr{--navy:#101B32;--ink:#243149;--muted:#66758A;--line:#DFE5ED;--pale:#F5F7FA;width:794px;min-height:560px;padding:0 32px;
  background:#fff;color:var(--ink);display:flex;flex-direction:column;position:relative;overflow:hidden;box-sizing:border-box;
  font-family:"Readex Pro Variable","Readex Pro","IBM Plex Sans Arabic","Noto Sans Arabic",Tahoma,sans-serif;line-height:1.5;
  -webkit-print-color-adjust:exact;print-color-adjust:exact}
.vxr *{box-sizing:border-box}
.vxr p{margin:0}
.vxr .top-rule{height:7px;margin:0 -32px;background:linear-gradient(to left,var(--navy) 0%,var(--navy) 80%,var(--brand) 80%,var(--brand) 100%);flex:none}
.vxr .header{display:flex;justify-content:space-between;gap:20px;align-items:center;padding:17px 0 15px;border-bottom:1px solid var(--line)}
.vxr .identity{display:flex;align-items:center;gap:12px;min-width:0}
.vxr .logo{width:62px;height:62px;flex:none;display:grid;place-items:center;border:1px solid var(--line);border-radius:8px;background:var(--pale);
  color:var(--brand);font-size:24px;font-weight:800;overflow:hidden}
.vxr .logo img{width:100%;height:100%;object-fit:contain;padding:5px}
.vxr .company{margin:0 0 5px;font-size:18px;color:var(--navy);font-weight:800}
.vxr .legal{font-size:10px;line-height:1.9;color:var(--muted)}
.vxr .receipt-title{text-align:left;min-width:278px}
.vxr .eyebrow{display:block;font-size:9px;font-weight:800;letter-spacing:.7px;color:var(--brand);margin-bottom:4px}
.vxr h1{font-size:23px;line-height:1.35;margin:0 0 7px;color:var(--navy);font-weight:800}
.vxr .meta{display:flex;justify-content:flex-start;gap:16px;align-items:center}
.vxr .meta-item{display:flex;gap:5px;align-items:baseline;white-space:nowrap;font-size:10px;color:var(--muted)}
.vxr .meta-item b{font-size:10px;color:var(--navy)}
.vxr .ltr{direction:ltr;unicode-bidi:isolate;display:inline-block;font-variant-numeric:tabular-nums}
.vxr .amount-panel{margin-top:15px;min-height:100px;display:flex;justify-content:space-between;align-items:center;gap:14px;background:var(--pale);
  border:1px solid var(--line);border-right:4px solid var(--brand);border-radius:8px;padding:14px 20px}
.vxr .amount-title{margin:0 0 2px;font-size:11px;color:var(--muted);font-weight:600}
.vxr .amount-number{color:var(--navy);font-size:38px;font-weight:800;line-height:1.2;letter-spacing:-1px}
.vxr .currency{font-size:15px;letter-spacing:.4px;color:var(--brand);vertical-align:4px;margin-right:5px}
.vxr .amount-words-wrap{text-align:left;max-width:290px;border-right:1px solid #DCE3EA;padding-right:20px}
.vxr .words-label{display:block;margin-bottom:7px;font-size:9px;color:var(--muted)}
.vxr .amount-words{font-size:13px;line-height:1.8;font-weight:700;color:var(--navy)}
.vxr .section-caption{display:flex;align-items:center;gap:8px;color:var(--brand);font-size:10px;font-weight:800;margin:17px 0 7px}
.vxr .section-caption:after{content:"";flex:1;height:1px;background:var(--line)}
.vxr .statement{font-size:12px;line-height:2;color:var(--ink)}
.vxr .statement strong{color:var(--navy);font-weight:800}
.vxr .details{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));border:1px solid var(--line);border-radius:7px;overflow:hidden;margin-top:13px}
.vxr .detail{background:#fff;padding:9px 13px 10px;min-width:0}
.vxr .detail:nth-child(even){background:#FAFBFD}
.vxr .detail+.detail{border-right:1px solid var(--line)}
.vxr .detail-label{display:block;color:var(--muted);font-size:9px;margin-bottom:6px}
.vxr .detail-value{display:block;color:var(--navy);font-size:11px;font-weight:800;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.vxr .lower{margin-top:12px;display:grid;grid-template-columns:1fr 1fr;column-gap:24px;align-items:center;height:70px}
.vxr .signature{height:60px;display:flex;flex-direction:column;justify-content:flex-end;padding:0 25px}
.vxr .sign-line{height:37px;border-bottom:1px solid #ABB7C5}
.vxr .sign-title{text-align:center;margin-top:6px;color:var(--navy);font-size:10px;font-weight:700}
.vxr .stamp{display:flex;justify-content:center;gap:14px;align-items:center}
.vxr .stamp-circle{width:64px;height:64px;border:1.7px dashed #A7B4C3;border-radius:50%;background:#fff}
.vxr .stamp-text{font-size:10px;color:var(--navy);font-weight:800}
.vxr .notice{margin-top:11px;min-height:34px;display:flex;justify-content:center;align-items:center;gap:9px;border:1px solid #EBD4A8;
  background:#FFF9EF;color:#83551C;border-radius:5px;font-size:11px;font-weight:800}
.vxr .notice-icon{height:17px;width:17px;border:1.5px solid currentColor;border-radius:50%;display:inline-grid;place-items:center;font-size:11px;line-height:1;font-family:Arial,sans-serif}
.vxr .footer{border-top:1px solid var(--line);margin-top:auto;padding:10px 0 12px;display:flex;align-items:center;justify-content:space-between;
  font-size:9px;color:var(--muted);gap:12px}
.vxr .footer strong{font-size:10px;color:var(--navy)}
.vxr .footer-contact{display:flex;align-items:center;gap:13px}
.vxr .footer-contact span+span:before{content:"•";color:var(--brand);margin-left:13px}
.vxr .cancelled-mark{position:absolute;z-index:20;left:50%;top:47%;transform:translate(-50%,-50%) rotate(-20deg);font-size:62px;color:#c22630;
  border:6px double #c22630;border-radius:8px;padding:4px 34px 10px;font-weight:900;opacity:.74;pointer-events:none}
`;

function onBrand(hex: string): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  if (!m?.[1]) return "#ffffff";
  const n = parseInt(m[1], 16);
  const l = (0.2126 * ((n >> 16) & 255) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255)) / 255;
  return l > 0.62 ? "#101B32" : "#ffffff";
}

export function CashPaymentPaper({ r, company }: { r: CashPayment; company: Company }) {
  const brand = /^#[0-9a-f]{6}$/i.test(company.brand_color ?? "") ? company.brand_color : "#168E91";
  const logo = logoUrl(company.logo_path);
  const phones = [company.phone, company.whatsapp].filter(Boolean).join(" · ");
  const firstRef = r.bookings[0]?.ref ?? "—";
  const payee = r.payee || r.party?.name || "—";
  return (
    <article
      dir="rtl"
      lang="ar"
      className="vx-paper vxr"
      style={{ "--brand": brand } as React.CSSProperties}
    >
      <style>{CSS}</style>
      <div className="top-rule" />
      {r.status === "reversed" && (
        <div className="cancelled-mark" aria-label="ملغي">
          ملغي
        </div>
      )}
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
            <p className="company">{company.name}</p>
            {(company.legal_name || company.tagline) && (
              <p className="legal">{company.legal_name || company.tagline}</p>
            )}
            {phones && (
              <p className="legal">
                هاتف: <span className="ltr">{phones}</span>
              </p>
            )}
          </div>
        </div>
        <div className="receipt-title">
          <span className="eyebrow">سند صرف رسمي</span>
          <h1>إيصال صرف نقدية</h1>
          <div className="meta">
            <div className="meta-item">
              رقم الإيصال <b className="ltr">{r.ref}</b>
            </div>
            <div className="meta-item">
              التاريخ <b>{date(r.date)}</b>
            </div>
          </div>
        </div>
      </header>

      <section className="amount-panel">
        <div>
          <p className="amount-title">المبلغ المصروف</p>
          <p className="amount-number">
            <span className="ltr">{num(r.amount)}</span>
            <span className="currency ltr">{r.currency}</span>
          </p>
        </div>
        <div className="amount-words-wrap">
          <span className="words-label">المبلغ بالحروف</span>
          <span className="amount-words">{amountWords(r.amount, r.currency)}</span>
        </div>
      </section>

      <div className="section-caption">إقرار استلام المبلغ</div>
      <p className="statement">
        أقر أنا/ <strong>{payee}</strong> بأنني استلمت من {company.name} مبلغًا وقدره{" "}
        <strong>
          <span className="ltr">{num(r.amount)}</span> {r.currency}
        </strong>{" "}
        نقدًا، وذلك عن{" "}
        {r.bookings.length ? (
          r.bookings.map((b, i) => (
            <span key={b.reservation_id || i}>
              {i > 0 && "، و"}حجز رقم <strong className="ltr">{b.ref}</strong>
              {b.title && (
                <>
                  {" "}
                  — <strong>{b.title}</strong>
                </>
              )}
            </span>
          ))
        ) : (
          <strong>{paymentFor(r)}</strong>
        )}
        ، وأن لا مطالبة لي بعد ذلك بهذا المبلغ.
      </p>

      <section className="details">
        <div className="detail">
          <span className="detail-label">نوع الصرف</span>
          <span className="detail-value">{PAYMENT_KIND[r.kind]}</span>
        </div>
        <div className="detail">
          <span className="detail-label">الخزنة</span>
          <span className="detail-value">{r.account || "—"}</span>
        </div>
        <div className="detail">
          <span className="detail-label">صرفه</span>
          <span className="detail-value">{r.by ?? "—"}</span>
        </div>
        <div className="detail">
          <span className="detail-label">رقم الحجز</span>
          <span className="detail-value ltr">
            {r.bookings.length > 1 ? `${firstRef} +${r.bookings.length - 1}` : firstRef}
          </span>
        </div>
      </section>

      <section className="lower">
        <div className="signature">
          <div className="sign-line" />
          <div className="sign-title">توقيع المستلم (المدفوع له)</div>
        </div>
        <div className="stamp">
          <div className="stamp-circle" aria-label="مساحة فارغة لختم الشركة" />
          <span className="stamp-text">ختم الشركة</span>
        </div>
      </section>
      <div className="notice">
        <span className="notice-icon" aria-hidden>
          !
        </span>{" "}
        لا يُعتد بهذا الإيصال إلا بوجود ختم الشركة
      </div>
      <footer className="footer">
        <strong>{company.name}</strong>
        <div className="footer-contact">
          {phones && <span className="ltr">{phones}</span>}
          {company.website && <span className="ltr">{company.website}</span>}
        </div>
      </footer>
    </article>
  );
}
