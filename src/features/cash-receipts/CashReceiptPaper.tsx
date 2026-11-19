// «إيصال استلام نقدية» on paper: 794 px wide, about half an A4 (two fit on one sheet). Same family as the invoice
// (InvoicePaper): brand rule, company block, big amount with the amount in words, the formal sentence, the receipt
// details, signature and stamp boxes, and «لا يُعتد بهذا الإيصال إلا بوجود ختم الشركة».
import { logoUrl, type Company } from "@/features/company/api";
import { amountWords } from "@/features/documents/model";
import { receiptFor, type CashReceipt } from "./model";

const num = (v: number) => v.toLocaleString("en-US", { maximumFractionDigits: 2 });
const date = (v: string) => {
  if (!v) return "—";
  const d = new Date(v.length === 10 ? `${v}T00:00:00` : v);
  return d.toLocaleDateString("ar-EG", { day: "numeric", month: "long", year: "numeric" });
};

const CSS = `
.vxr{--navy:#101B32;--ink:#263247;--muted:#778195;--line:#E5E9EF;width:794px;min-height:560px;padding:30px 40px 20px;
  background:#fff;color:var(--ink);display:flex;flex-direction:column;position:relative;box-sizing:border-box;line-height:1.5;
  font-family:"Readex Pro Variable","Readex Pro","IBM Plex Sans Arabic","Noto Sans Arabic",Tahoma,sans-serif;
  -webkit-print-color-adjust:exact;print-color-adjust:exact;overflow:hidden}
.vxr *{box-sizing:border-box}
.vxr .rule{position:absolute;top:0;left:0;right:0;height:5px;background:var(--brand)}
.vxr .ltr{direction:ltr;unicode-bidi:embed;display:inline-block;font-variant-numeric:tabular-nums}
.vxr .hd{display:flex;justify-content:space-between;align-items:flex-start;gap:20px;padding-bottom:14px;border-bottom:1px solid var(--line)}
.vxr .co{display:flex;gap:12px;align-items:center;min-width:0}
.vxr .logo{width:56px;height:56px;flex:0 0 56px;border-radius:12px;border:1px solid var(--line);background:#FAFBFC;display:flex;
  align-items:center;justify-content:center;overflow:hidden;font-size:22px;font-weight:700;color:var(--brand)}
.vxr .logo img{width:100%;height:100%;object-fit:contain;padding:5px}
.vxr .name{color:var(--navy);font-size:17px;font-weight:700}
.vxr .sub{font-size:9.5px;color:var(--muted)}
.vxr .meta{text-align:left}
.vxr .title{color:var(--navy);font-size:22px;font-weight:700;text-align:right}
.vxr .meta-row{display:flex;justify-content:space-between;gap:14px;font-size:10px;line-height:1.9;min-width:200px}
.vxr .meta-row span:first-child{color:var(--muted)}
.vxr .meta-row strong{color:var(--navy);font-weight:600}
.vxr .body{display:grid;grid-template-columns:220px 1fr;gap:18px;margin-top:16px;align-items:stretch}
.vxr .amount{border-radius:12px;background:var(--brand);color:var(--on-brand);padding:14px 16px;display:flex;flex-direction:column;justify-content:center}
.vxr .amount .lbl{font-size:10px;opacity:.85}
.vxr .amount .big{font-size:28px;font-weight:700;direction:ltr;text-align:right;font-variant-numeric:tabular-nums;line-height:1.35}
.vxr .amount .words{font-size:10px;font-weight:500;margin-top:4px;line-height:1.7}
.vxr .text{font-size:12.5px;line-height:2;color:var(--navy)}
.vxr .text b{font-weight:700}
.vxr .details{display:grid;grid-template-columns:repeat(4,1fr);gap:0;margin-top:14px;border:1px solid var(--line);border-radius:9px;overflow:hidden}
.vxr .cell{padding:8px 10px;border-left:1px solid var(--line)}
.vxr .cell:last-child{border-left:0}
.vxr .cell span{display:block;font-size:8.5px;color:var(--muted)}
.vxr .cell strong{display:block;font-size:10px;color:var(--navy);font-weight:600}
.vxr .sign{display:grid;grid-template-columns:1fr 1fr;gap:40px;margin-top:18px;align-items:end}
.vxr .sig{text-align:center;font-size:10px;color:var(--muted)}
.vxr .sig .line{height:1px;background:#B9C2CF;margin:30px 20px 6px}
.vxr .stamp{width:92px;height:92px;border:1.5px dashed #B9C2CF;border-radius:50%;margin:0 auto 6px;display:flex;align-items:center;
  justify-content:center;color:#B9C2CF;font-size:9px}
.vxr .warn{margin-top:14px;border:1px solid var(--brand);background:var(--brand-soft);color:var(--navy);border-radius:8px;
  padding:7px 12px;font-size:11px;font-weight:700;text-align:center}
.vxr .ft{margin-top:auto;padding-top:10px;display:flex;justify-content:space-between;color:var(--muted);font-size:8.5px}
.vxr .cancel{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;pointer-events:none}
.vxr .cancel span{transform:rotate(-18deg);color:rgba(182,74,82,.22);font-size:96px;font-weight:700;border:6px solid rgba(182,74,82,.22);
  padding:0 30px;border-radius:16px}
`;

function onBrand(hex: string): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  if (!m?.[1]) return "#ffffff";
  const n = parseInt(m[1], 16);
  const l = (0.2126 * ((n >> 16) & 255) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255)) / 255;
  return l > 0.62 ? "#101B32" : "#ffffff";
}

export function CashReceiptPaper({ r, company }: { r: CashReceipt; company: Company }) {
  const brand = /^#[0-9a-f]{6}$/i.test(company.brand_color ?? "") ? company.brand_color : "#147D78";
  const logo = logoUrl(company.logo_path);
  const phones = [company.phone, company.whatsapp].filter(Boolean).join(" · ");
  const firstRef = r.bookings[0]?.ref ?? "—";
  return (
    <article
      dir="rtl"
      lang="ar"
      className="vx-paper vxr"
      style={
        {
          "--brand": brand,
          "--brand-soft": `${brand}14`,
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
            <div className="name">{company.name}</div>
            {(company.legal_name || company.tagline) && (
              <div className="sub">{company.legal_name || company.tagline}</div>
            )}
            {phones && (
              <div className="sub">
                تليفون: <span className="ltr">{phones}</span>
              </div>
            )}
          </div>
        </div>
        <div className="meta">
          <div className="title">إيصال استلام نقدية</div>
          <div className="meta-row">
            <span>رقم الإيصال</span>
            <strong className="ltr">{r.ref}</strong>
          </div>
          <div className="meta-row">
            <span>التاريخ</span>
            <strong>{date(r.date)}</strong>
          </div>
        </div>
      </header>

      <section className="body">
        <div className="amount">
          <div className="lbl">المبلغ</div>
          <div className="big">
            {num(r.amount)} {r.currency}
          </div>
          <div className="words">{amountWords(r.amount, r.currency)}</div>
        </div>
        <p className="text" style={{ margin: 0, alignSelf: "center" }}>
          استلمنا من السيد/ <b>{r.payer || r.customer?.name || "—"}</b> مبلغًا وقدره{" "}
          <b className="ltr">
            {num(r.amount)} {r.currency}
          </b>{" "}
          نقدًا، وذلك عن {receiptFor(r).replace(/-/g, "\u2011")}.
        </p>
      </section>

      <section className="details">
        <div className="cell">
          <span>طريقة الدفع</span>
          <strong>نقدي</strong>
        </div>
        <div className="cell">
          <span>الخزنة</span>
          <strong>{r.account || "—"}</strong>
        </div>
        <div className="cell">
          <span>استلمه</span>
          <strong>{r.by ?? "—"}</strong>
        </div>
        <div className="cell">
          <span>رقم الحجز</span>
          <strong className="ltr">
            {r.bookings.length > 1 ? `${firstRef} +${r.bookings.length - 1}` : firstRef}
          </strong>
        </div>
      </section>

      <section className="sign">
        <div className="sig">
          <div className="line" />
          توقيع المستلم
        </div>
        <div className="sig">
          <div className="stamp">مكان الختم</div>
          ختم الشركة
        </div>
      </section>

      <div className="warn">لا يُعتد بهذا الإيصال إلا بوجود ختم الشركة</div>

      <footer className="ft">
        <span>
          {company.name}
          {phones && (
            <>
              {" · "}
              <span className="ltr">{phones}</span>
            </>
          )}
        </span>
        {company.website && <span className="ltr">{company.website}</span>}
      </footer>

      {r.status === "reversed" && (
        <div className="cancel" aria-hidden>
          <span>ملغي</span>
        </div>
      )}
    </article>
  );
}
