// «إشعار خصم» paper — laid out after the company's own notice (owner's photo 2026-11-30): letterhead, «القاهرة في …»,
// the certifying text, the amount in figures AND words (both from the same number), «المدير المالي» signed by hand.
// 794 px wide like the other papers (PaperPreviewDialog makes the PDF). A preliminary notice carries «مبدئي».
import { logoUrl, type Company } from "@/features/company/api";
import { egp, noticeWords, slashDate, type NoticePaperData } from "./model";

const CSS = `
.vxw{width:794px;min-height:1123px;background:#fff;color:#111;font-family:Cairo,'Segoe UI',Tahoma,sans-serif;direction:rtl;
  position:relative;padding:56px 64px 150px;box-sizing:border-box;font-size:17px;line-height:1.9}
.vxw .top{display:flex;align-items:flex-start;justify-content:space-between;gap:24px}
.vxw .co h1{font-size:26px;font-weight:800;margin:0 0 6px;text-decoration:underline;text-underline-offset:8px}
.vxw .co p{margin:0;font-size:16px}
.vxw .co b{font-family:Inter,Arial,sans-serif;direction:ltr;unicode-bidi:isolate}
.vxw .logo{width:190px;height:110px;display:grid;place-items:center}
.vxw .logo img{max-width:100%;max-height:100%;object-fit:contain}
.vxw .date{margin-top:42px;text-align:right}
.vxw .title{text-align:center;margin:38px 0 26px;font-size:22px;font-weight:800}
.vxw .title small{display:block;font-size:13px;font-weight:600;color:#555}
.vxw .body p{margin:0 0 10px}
.vxw .u{text-decoration:underline;text-underline-offset:6px;font-weight:700}
.vxw .num{font-family:Inter,Arial,sans-serif;font-weight:800;font-size:22px;direction:ltr;unicode-bidi:isolate}
.vxw .words{margin-bottom:26px}
.vxw table{width:100%;border-collapse:collapse;margin:14px 0 6px;font-size:13px}
.vxw th,.vxw td{border:1px solid #bbb;padding:4px 8px;text-align:center}
.vxw th{background:#f1f1f1}
.vxw td.n{font-family:Inter,Arial,sans-serif;direction:ltr}
.vxw .sign{margin-top:60px;width:240px;text-align:center}
.vxw .sign .line{margin-top:58px;border-top:1px dashed #888;font-size:12px;color:#777;padding-top:4px}
.vxw .stamp{position:absolute;left:96px;bottom:200px;width:150px;height:150px;border:2px dashed #b8b8b8;border-radius:50%;
  display:grid;place-items:center;color:#aaa;font-size:13px}
.vxw .foot{position:absolute;left:0;right:0;bottom:0;background:#4b4b4b;color:#fff;padding:16px 64px;font-size:13px;line-height:1.7;
  direction:ltr;text-align:left}
.vxw .mark{position:absolute;inset:0;display:grid;place-items:center;pointer-events:none}
.vxw .mark span{transform:rotate(-28deg);font-size:96px;font-weight:900;color:rgba(200,30,30,.13);white-space:nowrap}
`;

export function WhtNoticePaper({
  d,
  company,
  showLines,
}: {
  d: NoticePaperData;
  company: Company;
  /** the bookings under the text (optional, owner) */
  showLines: boolean;
}) {
  const logo = logoUrl(company.logo_path);
  const name = company.legal_name?.trim() || company.name;
  const rateText = `${d.rate ?? 3}%`;
  return (
    <div className="vxw">
      <style>{CSS}</style>
      {(d.preliminary || d.void) && (
        <div className="mark" aria-hidden="true">
          <span>{d.void ? "ملغي" : "مبدئي"}</span>
        </div>
      )}
      <div className="top">
        <div className="co">
          <h1>{name}</h1>
          {company.commercial_registration?.trim() ? (
            <p>
              س.ت :- <b>{company.commercial_registration}</b>
            </p>
          ) : null}
          {company.tax_id?.trim() ? (
            <p>
              ب . ض :- <b>{company.tax_id}</b>
            </p>
          ) : null}
        </div>
        <div className="logo">{logo ? <img src={logo} alt="" crossOrigin="anonymous" /> : null}</div>
      </div>

      <p className="date">
        القاهرة في <span className="num" style={{ fontSize: 17 }}>{slashDate(d.date)}</span>
      </p>

      <div className="title">
        إشعار خصم
        <small>
          {d.preliminary ? "مبدئي — لسه الفلوس ما اتدفعتش للمورد" : <>رقم <span dir="ltr">{d.no}</span></>}
        </small>
      </div>

      <div className="body">
        <p>
          تشهد {name} بأن شركة / <span className="u">{d.supplier}</span>
          {d.supplierTaxId ? (
            <>
              {" "}
              رقم التسجيل الضريبي <span className="num" style={{ fontSize: 17 }}>{d.supplierTaxId}</span>
            </>
          ) : null}
        </p>
        <p>
          {d.preliminary ? "بأنه سيتم خصم مبلغ" : "بأنه تم خصم مبلغ"} <span className="num">{egp(d.amount)}</span> ج
        </p>
        <p className="words">{noticeWords(d.amount)}</p>
        <p>
          وذلك قيمة {rateText} تحت حساب ضرائب الأرباح التجارية والصناعية مع الشركة {d.about}
        </p>
        <p>
          عن إجمالي تعاملات بمبلغ <span className="num">{egp(d.gross)}</span> ج
        </p>
        <p>وسوف يتم توريد هذا المبلغ إلى مصلحة الضرائب لصالح شركتكم</p>

        {showLines && d.entries.length > 0 && (
          <table>
            <thead>
              <tr>
                <th>#</th>
                <th>رقم الحجز</th>
                <th>التاريخ</th>
                <th>قيمة التعامل</th>
                <th>الخصم</th>
              </tr>
            </thead>
            <tbody>
              {d.entries.map((e, i) => (
                <tr key={`${e.document}-${i}`}>
                  <td>{i + 1}</td>
                  <td className="n">{e.ref ?? "—"}</td>
                  <td className="n">{slashDate(e.date)}</td>
                  <td className="n">{egp(e.gross)}</td>
                  <td className="n">{egp(e.amount)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <div className="sign">
        <div>المدير المالي</div>
        <div className="line">التوقيع</div>
      </div>
      <div className="stamp">ختم الشركة</div>

      <div className="foot">
        {company.address ? <div dir="rtl">{company.address}</div> : null}
        {[company.website, company.email].filter(Boolean).join(" / ") || null}
        {company.phone ? <div>Tel: {company.phone}</div> : null}
      </div>
    </div>
  );
}
