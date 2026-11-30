// «إيصال استلام شيكات» (owner 2026-11-30, phase 1 completed): what we give the customer when finance confirms his
// cheques — every cheque of the batch, their total in words, and the usual sentence that cheques pay only once
// cleared. Same family as «إيصال استلام نقدية» (`.vxr`-like look, 794 px wide), with WhatsApp / PDF / print.
import { useQuery } from "@tanstack/react-query";
import { FileText } from "lucide-react";
import { logoUrl, useCompany, type Company } from "@/features/company/api";
import { amountWords } from "@/features/documents/model";
import { PaperPreviewDialog } from "@/features/documents/PaperPreviewDialog";
import { Loading } from "@/components/app/ui";
import { chequesQuery, type Cheque } from "./api";
import { batchReceipt, type BatchReceipt } from "./model";

const num = (v: number) =>
  v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const dateAr = (v: string | null) => {
  if (!v) return "—";
  const d = new Date(v.length === 10 ? `${v}T00:00:00` : v);
  return d.toLocaleDateString("ar-EG", { day: "numeric", month: "long", year: "numeric" });
};

export const CHEQUE_PAPER_CSS = `
.vxq{--navy:#101B32;--ink:#243149;--muted:#66758A;--line:#DFE5ED;--pale:#F5F7FA;width:794px;min-height:600px;padding:0 32px 0;
  background:#fff;color:var(--ink);display:flex;flex-direction:column;box-sizing:border-box;
  font-family:"Readex Pro Variable","Readex Pro","IBM Plex Sans Arabic","Noto Sans Arabic",Tahoma,sans-serif;line-height:1.5;
  -webkit-print-color-adjust:exact;print-color-adjust:exact}
.vxq *{box-sizing:border-box}
.vxq p{margin:0}
.vxq .rule{height:7px;margin:0 -32px;background:linear-gradient(to left,var(--navy) 0%,var(--navy) 80%,var(--brand) 80%,var(--brand) 100%)}
.vxq .head{display:flex;justify-content:space-between;gap:20px;align-items:center;padding:16px 0 14px;border-bottom:1px solid var(--line)}
.vxq .id{display:flex;align-items:center;gap:12px}
.vxq .logo{width:58px;height:58px;display:grid;place-items:center;border:1px solid var(--line);border-radius:8px;background:var(--pale);
  color:var(--brand);font-size:22px;font-weight:800;overflow:hidden}
.vxq .logo img{width:100%;height:100%;object-fit:contain;padding:5px}
.vxq .co{font-size:17px;color:var(--navy);font-weight:800}
.vxq .small{font-size:10px;color:var(--muted)}
.vxq .title{text-align:left}
.vxq .eye{font-size:9px;font-weight:800;color:var(--brand);letter-spacing:.6px}
.vxq h1{margin:2px 0 4px;font-size:22px;color:var(--navy);font-weight:800}
.vxq .ltr{direction:ltr;unicode-bidi:isolate;display:inline-block;font-variant-numeric:tabular-nums}
.vxq .panel{margin-top:14px;display:flex;justify-content:space-between;align-items:center;gap:14px;background:var(--pale);
  border:1px solid var(--line);border-right:4px solid var(--brand);border-radius:8px;padding:12px 18px}
.vxq .big{font-size:32px;font-weight:800;color:var(--navy);line-height:1.2}
.vxq .cur{font-size:14px;color:var(--brand);margin-right:5px}
.vxq .words{max-width:300px;text-align:left;font-size:12px;font-weight:700;color:var(--navy);border-right:1px solid #DCE3EA;padding-right:18px}
.vxq .cap{display:flex;align-items:center;gap:8px;color:var(--brand);font-size:10px;font-weight:800;margin:14px 0 6px}
.vxq .cap:after{content:"";flex:1;height:1px;background:var(--line)}
.vxq .text{font-size:12px;line-height:2}
.vxq .text strong{color:var(--navy)}
.vxq table{width:100%;border-collapse:collapse;font-size:11px;margin-top:4px}
.vxq th{background:var(--navy);color:#fff;font-weight:700;padding:6px 8px;text-align:right}
.vxq td{padding:6px 8px;border-bottom:1px solid var(--line)}
.vxq tr:nth-child(even) td{background:#FAFBFD}
.vxq tfoot td{font-weight:800;color:var(--navy);background:var(--pale)}
.vxq .lower{margin-top:14px;display:grid;grid-template-columns:1fr 1fr;gap:24px;align-items:end;height:64px}
.vxq .line{height:36px;border-bottom:1px solid #ABB7C5}
.vxq .st{text-align:center;margin-top:5px;font-size:10px;font-weight:700;color:var(--navy)}
.vxq .stamp{display:flex;justify-content:center;gap:12px;align-items:center}
.vxq .circle{width:60px;height:60px;border:1.7px dashed #A7B4C3;border-radius:50%}
.vxq .notice{margin-top:12px;padding:7px 10px;border:1px solid #EBD4A8;background:#FFF9EF;color:#83551C;border-radius:5px;
  font-size:10.5px;font-weight:700;text-align:center;line-height:1.8}
.vxq .foot{margin-top:auto;border-top:1px solid var(--line);padding:9px 0 11px;display:flex;justify-content:space-between;font-size:9px;color:var(--muted)}
`;

export function ChequeReceiptPaper({ r, company }: { r: BatchReceipt; company: Company }) {
  const brand = /^#[0-9a-f]{6}$/i.test(company.brand_color ?? "") ? company.brand_color : "#168E91";
  const logo = logoUrl(company.logo_path);
  const phones = [company.phone, company.whatsapp].filter(Boolean).join(" · ");
  return (
    <article
      dir="rtl"
      lang="ar"
      className="vx-paper vxq"
      style={{ "--brand": brand } as React.CSSProperties}
    >
      <style>{CHEQUE_PAPER_CSS}</style>
      <div className="rule" />
      <header className="head">
        <div className="id">
          <div className="logo">
            {logo ? <img src={logo} alt="" crossOrigin="anonymous" /> : company.name.charAt(0)}
          </div>
          <div>
            <p className="co">{company.name}</p>
            {(company.legal_name || company.tagline) && (
              <p className="small">{company.legal_name || company.tagline}</p>
            )}
            {phones && (
              <p className="small">
                هاتف: <span className="ltr">{phones}</span>
              </p>
            )}
          </div>
        </div>
        <div className="title">
          <span className="eye">CHEQUES RECEIPT</span>
          <h1>إيصال استلام شيكات</h1>
          <p className="small">
            رقم <b className="ltr">{r.number}</b> · {dateAr(r.date)}
          </p>
        </div>
      </header>

      <section className="panel">
        <div>
          <p className="small">إجمالي الشيكات ({r.cheques.length})</p>
          <p className="big">
            <span className="ltr">{num(r.total)}</span>
            <span className="cur ltr">{r.currency}</span>
          </p>
        </div>
        <div className="words">{amountWords(r.total, r.currency)}</div>
      </section>

      <div className="cap">إقرار استلام</div>
      <p className="text">
        استلمنا من السيد/ <strong>{r.party}</strong> عدد <strong>{r.cheques.length}</strong>{" "}
        {r.cheques.length > 2 && r.cheques.length < 11 ? "شيكات" : "شيك"} بإجمالي{" "}
        <strong>
          <span className="ltr">{num(r.total)}</span> {r.currency}
        </strong>
        ، وذلك{" "}
        {r.booking ? (
          <>
            عن حجز رقم <strong className="ltr">{r.booking}</strong>
          </>
        ) : (
          <>من المديونية المستحقة عليه</>
        )}
        ، حسب البيان التالي:
      </p>

      <table>
        <thead>
          <tr>
            <th>م</th>
            <th>رقم الشيك</th>
            <th>البنك</th>
            <th>الساحب</th>
            <th>تاريخ الاستحقاق</th>
            <th>المبلغ</th>
          </tr>
        </thead>
        <tbody>
          {r.cheques.map((c, i) => (
            <tr key={c.id}>
              <td>{i + 1}</td>
              <td>
                <span className="ltr">{c.cheque_no}</span>
                {c.crossed ? " (مسطّر)" : ""}
              </td>
              <td>{c.bank}</td>
              <td>{c.drawer || r.party}</td>
              <td>{dateAr(c.due_date)}</td>
              <td>
                <span className="ltr">{num(c.amount)}</span>
              </td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <td colSpan={5}>الإجمالي</td>
            <td>
              <span className="ltr">{num(r.total)}</span> {r.currency}
            </td>
          </tr>
        </tfoot>
      </table>

      <div className="notice">
        الشيكات دي مستلمة تحت التحصيل، ولا تُعتبر سدادًا إلا بعد صرف قيمتها فعليًا من البنك. لا
        يُعتد بهذا الإيصال إلا بوجود ختم الشركة.
      </div>

      <section className="lower">
        <div>
          <div className="line" />
          <div className="st">توقيع المستلم</div>
        </div>
        <div className="stamp">
          <div className="circle" />
          <span className="st">ختم الشركة</span>
        </div>
      </section>
      <footer className="foot">
        <strong>{company.name}</strong>
        <span className="ltr">{company.website || phones}</span>
      </footer>
    </article>
  );
}

/** The receipt of the batch the cheque came in (every cheque finance confirmed with it). */
export function ChequeReceiptDialog({ c, onClose }: { c: Cheque; onClose: () => void }) {
  const company = useCompany();
  const all = useQuery(chequesQuery("all", c.party_id));
  const r = all.data ? batchReceipt(all.data, c.batch_id) : null;
  if (!r)
    return (
      <PaperPreviewDialog
        title="إيصال استلام شيكات"
        icon={<FileText className="size-5 text-primary" />}
        number={c.ref}
        subtitle={c.party}
        fileName="Cheques-Receipt.pdf"
        message=""
        phone=""
        onClose={onClose}
      >
        <Loading label="بنجيب الشيكات" />
      </PaperPreviewDialog>
    );
  return (
    <PaperPreviewDialog
      title="إيصال استلام شيكات"
      icon={<FileText className="size-5 text-primary" />}
      number={r.number}
      subtitle={`${r.party} · ${r.cheques.length} شيك`}
      fileName={`Cheques-Receipt-${r.number}.pdf`.replace(/[^A-Za-z0-9._-]+/g, "-")}
      message={`${company.name}\nإيصال استلام شيكات رقم ${r.number}\nعدد ${r.cheques.length} شيك بإجمالي ${num(r.total)} ${r.currency}`}
      phone=""
      onClose={onClose}
    >
      <ChequeReceiptPaper r={r} company={company} />
    </PaperPreviewDialog>
  );
}
