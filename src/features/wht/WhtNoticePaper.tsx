// «إشعار خصم» paper — copied from the company's own printed notice (owner's photos 2026-12-18): the notice's logo on the
// left with a dark band beside it, the legal name underlined, س.ت / ب.ض, «<city> في <date>», the certifying text with
// the amount in figures and in words (both from the same number), «وذلك قيمة 3% … بإجمالي مبلغ …», «المدير المالي» with
// the signature and stamp pictures, a faded logo behind the text, and the dark footer box with a QR.
// Data comes from `letterhead()` (company_profile.wht_notice, else the profile). 794 px wide like the other papers
// (PaperPreviewDialog makes the PDF). A preliminary notice carries «مبدئي», a voided one «ملغي».
import { egp, noticeWordParts, slashDate, type NoticePaperData } from "./model";
import type { Letterhead, LetterheadImages } from "./letterhead";

const CSS = `
.vxw{width:794px;min-height:1123px;background:#fff;color:#111;font-family:Cairo,'Segoe UI',Tahoma,sans-serif;direction:rtl;
  position:relative;padding:34px 56px 150px;box-sizing:border-box;font-size:17px;line-height:2;overflow:hidden}
.vxw .wm{position:absolute;left:50%;top:470px;width:540px;transform:translateX(-50%);opacity:.07;pointer-events:none}
.vxw .head{display:flex;align-items:center;justify-content:space-between;gap:18px;direction:ltr;min-height:86px}
.vxw .head .logo{width:230px;height:110px;display:flex;align-items:center}
.vxw .head .logo img{max-width:100%;max-height:100%;object-fit:contain}
.vxw .head .band{flex:1;height:58px;background:#4a4d52;border-radius:0 0 0 26px}
.vxw .co{margin-top:16px;position:relative}
.vxw .co h1{font-size:24px;font-weight:800;margin:0 0 4px;text-decoration:underline;text-underline-offset:9px}
.vxw .co p{margin:0;font-size:16px}
.vxw .ltr{font-family:Inter,Arial,sans-serif;direction:ltr;unicode-bidi:isolate}
.vxw .date{margin-top:28px;position:relative}
.vxw .title{text-align:center;margin:24px 0 20px;font-size:22px;font-weight:800;position:relative}
.vxw .title small{display:block;font-size:12.5px;font-weight:600;color:#666;line-height:1.6}
.vxw .body{position:relative}
.vxw .body p{margin:0 0 12px}
.vxw .u{text-decoration:underline;text-underline-offset:6px;font-weight:700}
.vxw .num{font-family:Inter,Arial,sans-serif;font-weight:800;font-size:21px;direction:ltr;unicode-bidi:isolate}
.vxw .blank{display:inline-block;min-width:150px;border-bottom:1px dotted #777}
.vxw table{width:100%;border-collapse:collapse;margin:6px 0 4px;font-size:12.5px;line-height:1.6;position:relative;background:#fff}
.vxw th,.vxw td{border:1px solid #bbb;padding:3px 8px;text-align:center}
.vxw th{background:#f1f1f1}
.vxw td.n{font-family:Inter,Arial,sans-serif;direction:ltr}
.vxw .sig{position:relative;margin:16px auto 0 0;width:380px;height:215px}
.vxw .sig .t{position:absolute;left:200px;top:0;font-weight:700;font-size:16px}
.vxw .sig .stamp{position:absolute;left:10px;top:34px;width:155px;opacity:.88;transform:rotate(-6deg)}
.vxw .sig .hand{position:absolute;left:150px;top:60px;width:200px}
.vxw .sig .line{position:absolute;left:170px;top:150px;width:170px;border-top:1px dashed #999;font-size:12px;color:#777;text-align:center}
.vxw .foot{position:absolute;left:56px;right:56px;bottom:40px;display:flex;align-items:flex-end;gap:26px;direction:ltr}
.vxw .foot .qr{width:72px;height:72px;flex:none}
.vxw .foot .box{flex:1;background:#4a4d52;color:#fff;border-radius:22px 0 0 0;padding:14px 26px;font-family:Inter,Arial,sans-serif;
  font-size:13.5px;line-height:1.75;text-align:left;min-height:40px}
.vxw .mark{position:absolute;inset:0;display:grid;place-items:center;pointer-events:none}
.vxw .mark span{transform:rotate(-28deg);font-size:96px;font-weight:900;color:rgba(200,30,30,.13);white-space:nowrap}
`;

export function WhtNoticePaper({
  d,
  head,
  images,
  qr,
  showLines,
}: {
  d: NoticePaperData;
  head: Letterhead;
  images: LetterheadImages | undefined;
  /** the footer QR as a data URL (null = none) */
  qr: string | null;
  /** the bookings under the text (optional, owner) */
  showLines: boolean;
}) {
  const logo = images?.logo ?? head.fallbackLogo;
  const rateText = `${d.rate ?? 3}%`;
  const words = noticeWordParts(d.amount);
  return (
    <div className="vxw">
      <style>{CSS}</style>
      {logo ? <img className="wm" src={logo} alt="" crossOrigin="anonymous" /> : null}
      {(d.preliminary || d.void) && (
        <div className="mark" aria-hidden="true">
          <span>{d.void ? "ملغي" : "مبدئي"}</span>
        </div>
      )}
      <div className="head">
        <div className="logo">
          {logo ? <img src={logo} alt="" crossOrigin="anonymous" /> : null}
        </div>
        <div className="band" />
      </div>

      <div className="co">
        <h1>{head.name}</h1>
        {head.cr ? (
          <p>
            س.ت :- <b className="ltr">{head.cr}</b>
          </p>
        ) : null}
        {head.taxId ? (
          <p>
            ب . ض :- <b className="ltr">{head.taxId}</b>
          </p>
        ) : null}
      </div>

      <p className="date">
        {head.city} في{" "}
        <span className="ltr" style={{ fontWeight: 700 }}>
          {slashDate(d.date)}
        </span>
      </p>

      <div className="title">
        إشعار خصم
        <small>
          {d.preliminary ? (
            "مبدئي — لسه الفلوس ما اتدفعتش للمورد"
          ) : (
            <>
              رقم <span className="ltr">{d.no}</span>
            </>
          )}
          {d.about ? <> · {d.about}</> : null}
        </small>
      </div>

      <div className="body">
        <p>
          تشهد {head.name} بأن شركة / <span className="u">{d.supplier}</span> رقم التسجيل الضريبي{" "}
          {d.supplierTaxId ? (
            <span className="num" style={{ fontSize: 17 }}>
              {d.supplierTaxId}
            </span>
          ) : (
            <span className="blank" />
          )}
        </p>
        <p>
          {d.preliminary ? "بأنه سيتم خصم مبلغ" : "بأنه تم خصم مبلغ"}{" "}
          <span className="num">{egp(d.amount)}</span> ج
        </p>
        <p>
          {words.pounds}
          {words.piasters ? (
            <>
              {" "}
              و<span className="ltr">{words.piasters}</span> قرشاً
            </>
          ) : null}{" "}
          لا غير .
        </p>
        <p>
          وذلك قيمة <span className="ltr">{rateText}</span> تحت حساب ضرائب الأرباح التجارية
          والصناعية عن التعاملات مع الشركة بإجمالي مبلغ <span className="num">{egp(d.gross)}</span>{" "}
          ج .
        </p>
        <p>وسوف يتم توريد هذا المبلغ إلى مصلحة الضرائب لصالح شركتكم .</p>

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

      <div className="sig">
        <div className="t">المدير المالي</div>
        {images?.stamp ? <img className="stamp" src={images.stamp} alt="" /> : null}
        {images?.signature ? (
          <img className="hand" src={images.signature} alt="" />
        ) : (
          <div className="line">التوقيع</div>
        )}
      </div>

      <div className="foot">
        {qr ? <img className="qr" src={qr} alt="" /> : null}
        <div className="box">
          {head.footer.map((l, i) => (
            <div key={i} dir="auto">
              {l}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
