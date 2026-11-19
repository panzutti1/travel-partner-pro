// «كشف حساب» as a document (owner 2026-11-19, the owner's design «Statement of Account»): A4 pages (794×1123)
// built from blocks that are measured off-screen and laid into pages (page 1 with the letterhead, the rest with a
// running head, «صفحة x من y» on each). The customer's paper never shows a booking's stage, whether the hotel is
// contracted or outside, the supplier or a cost; the supplier's never shows a selling price. Scoped CSS `.vxs`.
import { useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { OffscreenStage } from "@/components/app/OffscreenStage";
import { logoUrl, type BankLine, type Company } from "@/features/company/api";
import { amountWords } from "@/features/documents/model";
import { dateAr } from "@/features/operations/model";
import { paginate } from "@/features/vouchers/VoucherSheet";
import type { StatementRow } from "@/features/finance/api";
import type { StatementBooking, StatementDetail } from "./api";
import { bookingPays, leadOf, lineFacts, paperModel, priceLines, type PaperModel } from "./paper";

const W = 794;
const H = 1123;
const TOP = 34;
const SIDE = 38;
const FOOT = 58;

const CSS = `
.vxs{--brand:#14213d;--accent:#c8a24a;--ink:#202b3c;--muted:#778295;--line:#e3e8ef;--soft:#f5f7fa;--red:#bd4545;--green:#28765b;
 font-family:"Readex Pro","Cairo",Tahoma,Arial,sans-serif;color:var(--ink);font-size:10px;line-height:1.65;direction:rtl;font-variant-numeric:tabular-nums}
.vxs *{box-sizing:border-box}
.vxs .page{width:${W}px;height:${H}px;padding:${TOP}px ${SIDE}px 30px;background:#fff;position:relative;overflow:hidden}
.vxs .ltr{direction:ltr;unicode-bidi:isolate}
.vxs .muted{color:var(--muted)} .vxs .red{color:var(--red)} .vxs .green{color:var(--green)} .vxs .brand{color:var(--brand)}
.vxs .topline{height:4px;background:var(--brand);position:absolute;top:0;right:0;left:0}
.vxs .header{display:flex;align-items:center;justify-content:space-between;gap:14px;padding-bottom:13px;border-bottom:1px solid var(--line)}
.vxs .company{display:flex;align-items:center;gap:11px;min-width:0}
.vxs .logo{width:56px;height:48px;border-radius:7px;display:flex;align-items:center;justify-content:center;overflow:hidden;
 background:var(--soft);color:var(--brand);font-size:20px;font-weight:700}
.vxs .logo img{max-width:100%;max-height:100%;object-fit:contain}
.vxs .company-name{font-size:17px;font-weight:700;color:var(--brand)}
.vxs .company-meta{color:var(--muted);font-size:8px;line-height:1.8}
.vxs .doc-heading{text-align:left;flex-shrink:0}
.vxs .doc-heading h1{font-size:23px;color:var(--brand);margin:0;font-weight:700;line-height:1.4;text-align:left}
.vxs .doc-heading .english{font-size:8px;letter-spacing:1.6px;color:var(--muted);direction:ltr;text-align:left;font-weight:600}
.vxs .doc-meta{display:flex;gap:13px;justify-content:flex-end;margin-top:5px;font-size:8px;color:var(--muted)}
.vxs .doc-meta b{color:var(--ink);font-weight:600}
.vxs .running-header{display:flex;align-items:center;justify-content:space-between;border-bottom:1px solid var(--line);padding-bottom:8px;margin-bottom:6px}
.vxs .running-header strong{color:var(--brand);font-size:12px}
.vxs .running-header span{color:var(--muted);font-size:8px}
.vxs .section-title{display:flex;align-items:center;gap:7px;color:var(--brand);font-weight:700;font-size:11px;margin:13px 0 7px}
.vxs .section-title:before{content:"";width:3px;height:13px;border-radius:2px;background:var(--accent)}
.vxs .card{border:1px solid var(--line);border-radius:8px;padding:10px 12px;background:#fff}
.vxs .party-card{display:grid;grid-template-columns:1.4fr 1fr 1fr;gap:8px 16px}
.vxs .field label{display:block;font-size:8px;color:var(--muted);margin-bottom:2px}
.vxs .field strong{font-size:9px;font-weight:600}
.vxs .summary{display:grid;grid-template-columns:repeat(5,1fr);gap:5px}
.vxs .summary.s3{grid-template-columns:repeat(3,1fr)}
.vxs .summary-item{border:1px solid var(--line);border-radius:7px;padding:8px 7px;min-height:54px;background:#fff}
.vxs .summary-item label{display:block;color:var(--muted);font-size:7.5px;margin-bottom:5px}
.vxs .summary-item strong{font-size:11px;font-weight:700;white-space:nowrap}
.vxs .summary-item.hero{background:var(--brand);border-color:var(--brand);color:#fff}
.vxs .summary-item.hero label{color:#d4dbea}
.vxs .summary-item.hero strong{font-size:12.5px;color:#fff}
.vxs .words{margin-top:7px;padding:7px 10px;border-right:3px solid var(--accent);background:#faf8f2;border-radius:4px;font-size:8px;color:#62563d}
.vxs .aging{display:grid;grid-template-columns:repeat(5,1fr);border:1px solid var(--line);border-radius:7px;overflow:hidden}
.vxs .aging-item{padding:7px 8px;border-left:1px solid var(--line)}
.vxs .aging-item:last-child{border-left:0}
.vxs .aging-item label{display:block;color:var(--muted);font-size:7px}
.vxs .aging-item strong{font-size:9px}
.vxs .hero-bar{display:flex;align-items:center;justify-content:space-between;background:var(--brand);color:#fff;border-radius:8px;padding:12px 15px}
.vxs .hero-bar label{display:block;color:#d3dbea;font-size:8px}
.vxs .hero-bar strong{font-size:19px}
.vxs .hero-bar small{font-size:8px;color:#e5eaf2}
.vxs .booking{border:1px solid var(--line);border-radius:8px;overflow:hidden}
.vxs .booking-head{background:var(--soft);padding:7px 10px;display:flex;justify-content:space-between;align-items:center;border-bottom:1px solid var(--line)}
.vxs .booking-head strong{font-size:10px;color:var(--brand)}
.vxs .booking-head span{font-size:8px;color:var(--muted)}
.vxs .booking-body{padding:8px 10px}
.vxs .booking-info{display:grid;grid-template-columns:repeat(4,1fr);gap:6px 10px;margin-bottom:7px}
.vxs .booking-info label{display:block;color:var(--muted);font-size:7px}
.vxs .booking-info strong{font-size:8.5px;font-weight:600}
.vxs .booking-info .wide{grid-column:span 2}
.vxs .line-title{font-size:9px;font-weight:700;color:var(--brand);margin:6px 0 4px}
.vxs table{width:100%;border-collapse:collapse;font-size:8px;table-layout:fixed}
.vxs th{background:var(--brand);color:#fff;font-weight:500;padding:6px 5px;text-align:right;font-size:7.5px}
.vxs td{border-bottom:1px solid var(--line);padding:5px;vertical-align:middle}
.vxs tbody tr:nth-child(even){background:#f8f9fb}
.vxs tfoot td{background:#f1f4f8;font-weight:700}
.vxs td.num,.vxs th.num{text-align:left;direction:ltr}
.vxs .booking-totals{display:flex;justify-content:flex-end;gap:18px;padding:7px 2px 2px;font-size:8px}
.vxs .booking-totals strong{color:var(--brand);font-size:9px}
.vxs .payment-lines{margin-top:6px;padding-top:6px;border-top:1px dashed var(--line)}
.vxs .payment-line{display:flex;align-items:center;justify-content:space-between;padding:3px 0;font-size:7.5px;gap:8px}
.vxs .payment-line span{color:var(--muted)}
.vxs .tag{display:inline-block;color:var(--red);border:1px solid #e5bcbc;border-radius:3px;padding:0 4px;font-size:7px;margin-inline-start:6px}
.vxs .due{display:inline-block;background:#fff8e9;color:#866526;padding:4px 7px;border-radius:4px;font-size:7px;margin-top:5px}
.vxs .ledger td,.vxs .ledger th{padding:5px 6px}
.vxs .ledger .balance{font-weight:700;color:var(--brand)}
.vxs .ledger tr.opening td{background:#f1f4f8}
.vxs .bank-grid{display:grid;grid-template-columns:1fr 1fr;gap:8px}
.vxs .bank-card{border:1px solid var(--line);border-radius:7px;padding:8px 10px;background:#fafbfd}
.vxs .bank-card h4{margin:0 0 5px;color:var(--brand);font-size:9px}
.vxs .bank-card p{margin:2px 0;font-size:7.5px;color:var(--muted)}
.vxs .bank-card b{color:var(--ink);font-weight:500}
.vxs .closing{display:grid;grid-template-columns:1.5fr 1fr 1fr;gap:10px;margin-top:12px;align-items:end}
.vxs .note-box{background:#f7f8fa;border:1px solid var(--line);padding:8px;border-radius:6px;font-size:8px}
.vxs .signature{min-height:66px;border-bottom:1px solid #aeb7c4;text-align:center;padding:8px 4px;color:var(--muted);font-size:8px}
.vxs .stamp{width:65px;height:65px;border:1.5px dashed #aab3c0;border-radius:50%;display:flex;align-items:center;justify-content:center;margin:0 auto;color:#aab3c0;font-size:8px}
.vxs .footer{position:absolute;bottom:22px;right:${SIDE}px;left:${SIDE}px;border-top:1px solid var(--line);padding-top:7px;display:flex;justify-content:space-between;color:var(--muted);font-size:7.5px}
.vxs .blk{padding-top:8px}
`;

const money = (n: number) =>
  new Intl.NumberFormat("en-EG", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n);
const Num = ({ v, cls }: { v: number; cls?: string }) => (
  <span className={`ltr ${cls ?? ""}`}>{money(v)}</span>
);

const PAY_ROWS = 22;
const LEDGER_ROWS = 26;
const chunk = <T,>(a: readonly T[], n: number) =>
  Array.from({ length: Math.ceil(a.length / n) }, (_, i) => a.slice(i * n, i * n + n));

type Block = { key: string; node: ReactNode };

function BookingBlock({
  b,
  d,
  first,
}: {
  b: StatementBooking;
  d: StatementDetail;
  first: boolean;
}) {
  const cust = d.side === "customer";
  const cur = d.currency;
  const pays = bookingPays(b, d);
  const left = Math.round((Number(b.amount) - Number(b.paid)) * 100) / 100;
  const conf = b.lines.map((l) => l.confirmation).find(Boolean);
  const many = b.lines.length > 1;
  return (
    <div className="blk">
      {first && <div className="section-title">تفاصيل الحجوزات</div>}
      <article className="booking">
        <div className="booking-head">
          <strong>
            {cust ? "حجز رقم" : "حجزنا رقم"} <span className="ltr">{b.ref}</span>
            {b.lines.length > 0 && b.lines.every((l) => l.cancelled) && (
              <span className="tag">ملغي</span>
            )}
          </strong>
          <span>
            {cust ? (
              <>تاريخ الحجز: {dateAr(b.created_at)}</>
            ) : (
              <>
                تأكيد المورد: <b className="ltr">{conf || "—"}</b>
              </>
            )}
          </span>
        </div>
        <div className="booking-body">
          <div className="booking-info">
            <div className="wide">
              <label>النزيل / المستلم</label>
              <strong>{leadOf(b)}</strong>
            </div>
            {!cust && b.customer && (
              <div className="wide">
                <label>العميل</label>
                <strong>{b.customer}</strong>
              </div>
            )}
          </div>
          {b.lines.map((l, i) => {
            const f = lineFacts(l);
            const rows = priceLines(l, d.side);
            const hotel = f.rooms !== "" || f.nights !== null;
            return (
              <div key={i}>
                {many && (
                  <div className="line-title">
                    {i + 1}) {f.service}
                    {f.cancelled && <span className="tag">ملغي</span>}
                  </div>
                )}
                <div className="booking-info">
                  <div className="wide">
                    <label>{hotel ? "الفندق" : "الخدمة"}</label>
                    <strong>
                      {f.service}
                      {f.place ? ` · ${f.place}` : ""}
                    </strong>
                  </div>
                  {hotel ? (
                    <>
                      <div>
                        <label>نوع الغرف</label>
                        <strong>{f.rooms || "—"}</strong>
                      </div>
                      <div>
                        <label>عدد الغرف · الليالي</label>
                        <strong>
                          {f.roomCount} غرفة · {f.nights ?? "—"} ليالي
                        </strong>
                      </div>
                      <div>
                        <label>الوصول</label>
                        <strong>{dateAr(f.checkIn)}</strong>
                      </div>
                      <div>
                        <label>المغادرة</label>
                        <strong>{dateAr(f.checkOut)}</strong>
                      </div>
                      <div>
                        <label>الوجبات</label>
                        <strong>{f.meal || "—"}</strong>
                      </div>
                    </>
                  ) : (
                    <>
                      <div>
                        <label>التاريخ</label>
                        <strong>{dateAr(f.checkIn)}</strong>
                      </div>
                      <div>
                        <label>العدد</label>
                        <strong>{f.persons ?? "—"}</strong>
                      </div>
                    </>
                  )}
                </div>
                {rows.length > 0 && (
                  <table>
                    <thead>
                      <tr>
                        <th style={{ width: "40%" }}>{cust ? "البيان" : "بند التكلفة"}</th>
                        <th style={{ width: "11%" }}>العدد</th>
                        <th className="num" style={{ width: "18%" }}>
                          {hotel ? (cust ? "سعر الغرفة / ليلة" : "تكلفة الغرفة / ليلة") : "السعر"}
                        </th>
                        <th style={{ width: "10%" }}>ليالي</th>
                        <th className="num" style={{ width: "21%" }}>
                          الإجمالي
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((r, k) => (
                        <tr key={k}>
                          <td>{r.desc}</td>
                          <td>{r.qty ?? "—"}</td>
                          <td className="num">
                            {r.unit === null ? (
                              "—"
                            ) : (
                              <Num v={r.unit} cls={r.unit < 0 ? "red" : ""} />
                            )}
                          </td>
                          <td>{r.nights ?? "—"}</td>
                          <td className="num">
                            <Num v={r.total} cls={r.total < 0 ? "red" : ""} />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            );
          })}
          <div className="booking-totals">
            <span>
              {cust ? "إجمالي الحجز" : "إجمالي التكلفة"}:{" "}
              <strong className="ltr">
                {money(Number(b.amount))} {cur}
              </strong>
            </span>
            <span>
              المدفوع: <strong className="ltr green">{money(Number(b.paid))}</strong>
            </span>
            <span>
              المتبقي:{" "}
              <strong className={`ltr ${left > 0.005 ? "red" : "green"}`}>{money(left)}</strong>
            </span>
          </div>
          {pays.length > 0 && (
            <div className="payment-lines">
              {pays.map((p, k) => (
                <div key={k} className="payment-line">
                  <span>
                    {pays.length > 1 && <>دفعة {k + 1} · </>}
                    {dateAr(p.date)} · {p.refund ? "مرتجع — " : ""}
                    {p.text} · {cust ? "إيصال" : "سند"} <b className="ltr">{p.ref}</b>
                  </span>
                  <strong className={`ltr ${p.refund ? "red" : ""}`}>
                    {p.refund ? "-" : ""}
                    {money(p.amount)} {cur}
                  </strong>
                </div>
              ))}
            </div>
          )}
          {left > 0.005 && (cust ? b.customer_due_date : b.supplier_due_date) && (
            <div className="due">
              {cust ? "ميعاد السداد" : "ميعاد الدفع للمورد"}:{" "}
              {dateAr((cust ? b.customer_due_date : b.supplier_due_date) ?? "")} · المتبقي{" "}
              {money(left)} {cur}
            </div>
          )}
        </div>
      </article>
    </div>
  );
}

function statementBlocks(
  d: StatementDetail,
  m: PaperModel,
  banks: readonly BankLine[],
  today: string,
): Block[] {
  const cust = d.side === "customer";
  const cur = d.currency;
  const blocks: Block[] = [];
  const terms = cust
    ? d.party.mode === "credit"
      ? `آجل · حد ائتماني ${money(Number(d.party.credit_limit))} ${cur}`
      : "كاش"
    : d.party.payment_days
      ? `الدفع قبل الوصول بـ ${d.party.payment_days} يوم`
      : "—";
  blocks.push({
    key: "party",
    node: (
      <div>
        <div className="section-title">{cust ? "بيانات العميل" : "بيانات المورد"}</div>
        <div className="card party-card">
          <div className="field">
            <label>{cust ? "اسم العميل" : "اسم المورد"}</label>
            <strong>{d.party.name}</strong>
          </div>
          <div className="field">
            <label>الكود</label>
            <strong className="ltr">{d.party.code}</strong>
          </div>
          <div className="field">
            <label>{cust ? "نوع الحساب" : "شروط الدفع"}</label>
            <strong>{terms}</strong>
          </div>
          <div className="field">
            <label>الهاتف</label>
            <strong className="ltr">{d.party.phone || "—"}</strong>
          </div>
          <div className="field">
            <label>البريد الإلكتروني</label>
            <strong className="ltr">{d.party.email || "—"}</strong>
          </div>
          <div className="field">
            <label>عدد الحجوزات في الكشف</label>
            <strong>{d.bookings.length}</strong>
          </div>
        </div>
      </div>
    ),
  });
  const owe = m.closing;
  blocks.push({
    key: "summary",
    node: cust ? (
      <div>
        <div className="section-title">ملخص الحساب</div>
        <div className="summary">
          <div className="summary-item">
            <label>الرصيد أول المدة</label>
            <strong>
              <Num v={m.opening} />
            </strong>
          </div>
          <div className="summary-item">
            <label>إجمالي الحجوزات</label>
            <strong>
              <Num v={m.charged} />
            </strong>
          </div>
          <div className="summary-item">
            <label>إجمالي المدفوع</label>
            <strong>
              <Num v={m.paid} cls="green" />
            </strong>
          </div>
          <div className="summary-item">
            <label>خصومات</label>
            <strong>
              <Num v={m.discounts} cls={m.discounts ? "red" : ""} />
            </strong>
          </div>
          <div className="summary-item hero">
            <label>{owe >= -0.005 ? "الرصيد المستحق" : "رصيدكم لدينا"}</label>
            <strong className="ltr">
              {money(Math.abs(owe))} {cur}
            </strong>
          </div>
        </div>
        <div className="words">
          {owe >= -0.005 ? "الرصيد المستحق" : "رصيدكم لدينا"} كتابةً:{" "}
          {amountWords(Math.abs(owe), cur)}
          {m.pending > 0 && (
            <span className="muted">
              {" "}
              — فيه تحويلات بـ {money(m.pending)} {cur} تحت المراجعة، هتتحسب أول ما توصل.
            </span>
          )}
        </div>
      </div>
    ) : (
      <div>
        <div className="section-title">ملخص حساب المورد</div>
        <div className="hero-bar">
          <div>
            <label>{owe >= -0.005 ? "الرصيد المستحق للمورد" : "رصيدنا لدى المورد"}</label>
            <strong className="ltr">
              {money(Math.abs(owe))} {cur}
            </strong>
            <br />
            <small>{amountWords(Math.abs(owe), cur)}</small>
          </div>
          <div className="ltr" style={{ textAlign: "left" }}>
            <small>{owe >= -0.005 ? "NET PAYABLE BALANCE" : "ADVANCE WITH SUPPLIER"}</small>
          </div>
        </div>
        <div className="summary s3" style={{ marginTop: 8 }}>
          <div className="summary-item">
            <label>الرصيد أول المدة</label>
            <strong>
              <Num v={m.opening} />
            </strong>
          </div>
          <div className="summary-item">
            <label>إجمالي تكلفة الحجوزات</label>
            <strong>
              <Num v={m.charged} />
            </strong>
          </div>
          <div className="summary-item">
            <label>إجمالي المدفوع للمورد</label>
            <strong>
              <Num v={m.paid + m.discounts} cls="green" />
            </strong>
          </div>
        </div>
      </div>
    ),
  });
  if (cust && m.aging.some((a) => a.amount > 0))
    blocks.push({
      key: "aging",
      node: (
        <div>
          <div className="section-title">أعمار المديونية</div>
          <div className="aging">
            {m.aging.map((a) => (
              <div key={a.label} className="aging-item">
                <label>{a.label}</label>
                <strong>
                  <Num v={a.amount} cls={a.amount && a.label !== m.aging[0]!.label ? "red" : ""} />
                </strong>
              </div>
            ))}
          </div>
        </div>
      ),
    });
  d.bookings.forEach((b, i) =>
    blocks.push({ key: `b-${b.id}`, node: <BookingBlock b={b} d={d} first={i === 0} /> }),
  );
  const pc = chunk(m.payments, PAY_ROWS);
  pc.forEach((rows, i) =>
    blocks.push({
      key: `p-${i}`,
      node: (
        <div className="blk">
          {i === 0 && (
            <div className="section-title">{cust ? "سجل المقبوضات" : "سجل المدفوعات للمورد"}</div>
          )}
          <table>
            <thead>
              <tr>
                <th style={{ width: "13%" }}>التاريخ</th>
                <th style={{ width: "13%" }}>{cust ? "رقم الإيصال" : "رقم السند"}</th>
                <th style={{ width: "40%" }}>طريقة الدفع</th>
                <th style={{ width: "16%" }}>الحجوزات</th>
                <th className="num" style={{ width: "18%" }}>
                  المبلغ
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((p) => (
                <tr key={p.id}>
                  <td>{dateAr(p.date)}</td>
                  <td className="ltr">{p.ref}</td>
                  <td>
                    {p.refund ? "مرتجع — " : ""}
                    {p.text}
                  </td>
                  <td className="ltr">{p.bookings.map((x) => x.ref).join(", ") || "—"}</td>
                  <td className="num">
                    <Num
                      v={p.refund ? -Number(p.amount) : Number(p.amount)}
                      cls={p.refund ? "red" : ""}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
            {i === pc.length - 1 && (
              <tfoot>
                <tr>
                  <td colSpan={4}>{cust ? "إجمالي المقبوضات" : "إجمالي المدفوع للمورد"}</td>
                  <td className="num">
                    {money(
                      m.payments.reduce((s, p) => s + (p.refund ? -1 : 1) * Number(p.amount), 0),
                    )}{" "}
                    {cur}
                  </td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      ),
    }),
  );
  const lc = chunk(m.ledger, LEDGER_ROWS);
  lc.forEach((rows, i) =>
    blocks.push({
      key: `l-${i}`,
      node: (
        <div className="blk">
          {i === 0 && <div className="section-title">كشف الحركة والرصيد الجاري</div>}
          <table className="ledger">
            <thead>
              <tr>
                <th style={{ width: "13%" }}>التاريخ</th>
                <th style={{ width: "39%" }}>البيان</th>
                <th className="num" style={{ width: "16%" }}>
                  مدين
                </th>
                <th className="num" style={{ width: "16%" }}>
                  دائن
                </th>
                <th className="num" style={{ width: "16%" }}>
                  الرصيد
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r, k) => (
                <tr key={k} className={r.opening ? "opening" : ""}>
                  <td>{r.opening ? "—" : dateAr(r.date)}</td>
                  <td>
                    {r.text}
                    {r.ref && (
                      <span className="muted">
                        {" "}
                        · <span className="ltr">{r.ref}</span>
                      </span>
                    )}
                  </td>
                  <td className="num">{r.debit ? money(r.debit) : "—"}</td>
                  <td className="num">{r.credit ? money(r.credit) : "—"}</td>
                  <td className="num balance">{money(r.balance)}</td>
                </tr>
              ))}
            </tbody>
            {i === lc.length - 1 && (
              <tfoot>
                <tr>
                  <td colSpan={4}>{cust ? "الرصيد الختامي" : "الرصيد الختامي المستحق للمورد"}</td>
                  <td className="num">{money(m.closing)}</td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      ),
    }),
  );
  if (cust && banks.length && m.closing > 0.005)
    blocks.push({
      key: "banks",
      node: (
        <div className="blk">
          <div className="section-title">بيانات السداد البنكي</div>
          <div className="bank-grid">
            {banks.map((x, i) => (
              <div key={i} className="bank-card">
                <h4>
                  {x.bank || "حساب بنكي"}
                  {x.currency ? ` · ${x.currency}` : ""}
                </h4>
                {x.holder && (
                  <p>
                    اسم الحساب: <b>{x.holder}</b>
                  </p>
                )}
                {x.number && (
                  <p>
                    رقم الحساب: <b className="ltr">{x.number}</b>
                  </p>
                )}
                {x.iban && (
                  <p>
                    IBAN: <b className="ltr">{x.iban}</b>
                  </p>
                )}
              </div>
            ))}
          </div>
        </div>
      ),
    });
  blocks.push({
    key: "closing",
    node: (
      <div className="closing">
        <div className="note-box">
          <b>ملاحظات</b>
          <br />
          {cust
            ? "يرجى ذكر رقم العميل ورقم الكشف في مرجع التحويل البنكي، وإرسال صورة إشعار التحويل لقسم الحسابات."
            : "الكشف ده بيعرض التكاليف والمدفوعات المسجلة على حساب المورد. يرجى إرسال أي فروق أو إشعارات خصم لقسم الحسابات للمراجعة."}
          <p style={{ margin: "6px 0 0", fontWeight: 700 }}>
            يرجى مراجعة الكشف وإبلاغنا بأي ملاحظات خلال 15 يومًا من تاريخه، وإلا يعتبر الكشف صحيحًا.
          </p>
          <p className="muted" style={{ margin: "4px 0 0" }}>
            تاريخ الكشف: {dateAr(today)}
          </p>
        </div>
        <div className="signature">توقيع المحاسب المسؤول</div>
        <div>
          <div className="stamp">ختم الشركة</div>
        </div>
      </div>
    ),
  });
  return blocks;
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
  const brand = /^#[0-9a-f]{6}$/i.test(company.brand_color ?? "") ? company.brand_color : "#14213d";
  const banks = company.bank_details.filter((x) => !x.currency || x.currency === d.currency);
  const blocks = statementBlocks(d, m, banks, today);
  const logo = logoUrl(company.logo_path);
  const phones = [company.phone, company.whatsapp].filter(Boolean).join(" · ");
  const ids = [
    company.tax_id && `الرقم الضريبي: ${company.tax_id}`,
    company.commercial_registration && `السجل التجاري: ${company.commercial_registration}`,
  ]
    .filter(Boolean)
    .join(" · ");
  const period =
    d.from || d.to
      ? `${d.from ? dateAr(d.from) : "البداية"} ← ${d.to ? dateAr(d.to) : dateAr(today)}`
      : "كل الفترة";

  const measure = useRef<HTMLDivElement>(null);
  const head = useRef<HTMLDivElement>(null);
  const [pages, setPages] = useState<number[][]>([blocks.map((_, i) => i)]);
  const sig = JSON.stringify([
    d.generated_at,
    d.party.id,
    d.side,
    d.currency,
    d.from,
    d.to,
    rows.length,
    blocks.length,
  ]);
  useLayoutEffect(() => {
    const box = measure.current;
    if (!box) return;
    const run = () => {
      const hs = Array.from(box.children).map((c) => (c as HTMLElement).offsetHeight);
      const headH = head.current?.offsetHeight ?? 110;
      const body = H - TOP - FOOT;
      setPages(paginate(hs, body - headH, body - 40));
    };
    run();
    void document.fonts?.ready.then(run);
    const t = setTimeout(run, 400);
    return () => clearTimeout(t);
  }, [sig]);

  const header = (
    <header className="header">
      <div className="company">
        <div className="logo">
          {logo ? <img src={logo} alt="" crossOrigin="anonymous" /> : company.name.trim().charAt(0)}
        </div>
        <div>
          <div className="company-name">{company.name}</div>
          <div className="company-meta">
            {company.legal_name || company.name_en}
            {company.address && (
              <>
                <br />
                {company.address}
                {phones ? ` · ${phones}` : ""}
              </>
            )}
            {(company.email || ids) && (
              <>
                <br />
                {company.email && <span className="ltr">{company.email}</span>}
                {company.email && ids ? " · " : ""}
                {ids}
              </>
            )}
          </div>
        </div>
      </div>
      <div className="doc-heading">
        <h1>{cust ? "كشف حساب" : "كشف حساب مورد"}</h1>
        <div className="english">
          {cust ? "STATEMENT OF ACCOUNT" : "SUPPLIER STATEMENT OF ACCOUNT"}
        </div>
        <div className="doc-meta">
          <span>
            رقم الكشف: <b className="ltr">{m.number}</b>
          </span>
          <span>
            تاريخ الإصدار: <b>{dateAr(today)}</b>
          </span>
        </div>
        <div className="doc-meta">
          <span>
            الفترة: <b>{period}</b>
          </span>
          <span>
            العملة: <b className="ltr">{d.currency}</b>
          </span>
        </div>
      </div>
    </header>
  );
  const style = { ["--brand" as string]: brand } as CSSProperties;

  return (
    <div className="vxs" style={style}>
      <style>{CSS}</style>
      <OffscreenStage width={W - 2 * SIDE}>
        <div className="vxs vx-paper" style={style}>
          <style>{CSS}</style>
          <div ref={head}>{header}</div>
          <div ref={measure}>
            {blocks.map((b) => (
              <div key={b.key}>{b.node}</div>
            ))}
          </div>
        </div>
      </OffscreenStage>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 24 }}>
        {pages.map((idx, p) => (
          <section key={p} className="page vx-paper" data-pdf-page>
            <div className="topline" />
            {p === 0 ? (
              header
            ) : (
              <div className="running-header">
                <strong>
                  {cust ? "كشف حساب" : "كشف حساب مورد"} · {d.party.name}
                </strong>
                <span>
                  استكمال الكشف · <span className="ltr">{m.number}</span>
                </span>
              </div>
            )}
            {idx.map((i) => (
              <div key={blocks[i]!.key}>{blocks[i]!.node}</div>
            ))}
            <div className="footer">
              <span>
                {company.name} · {cust ? "كشف حساب عميل" : "كشف حساب مورد"} ·{" "}
                <span className="ltr">{m.number}</span>
              </span>
              <span>
                صفحة {p + 1} من {pages.length}
              </span>
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}
