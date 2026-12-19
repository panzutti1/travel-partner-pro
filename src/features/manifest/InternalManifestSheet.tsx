// «كشف داخلي» as PDF (owner 2026-12-19: «الإكسل الداخلي … يبقى إكسل داخلي أو PDF داخلي، والديزاين بتاعه يبقى نفس
// الديزاين اللي بنستخدمه لكشف الوصول للفندق PDF … بس بالحاجات بتاعة الداخلي»). Same paper as `ManifestSheet`
// (`MANIFEST_CSS`, `.vxmf`: sky header, brand box, info bar, gold line, teal-headed tables, gold footer) with the
// internal content of `internalXlsx`: one section per hotel / company, the `INTERNAL_HEAD` columns from
// `internalLines` (customer kind and name, paid / unpaid, how the rest is collected), totals of paid / unpaid per
// section and for the whole sheet. A4 LANDSCAPE (14 columns don't fit portrait). For us only — never sent out.
// Fixed row heights (two lines at most per cell) keep the page layout exact without measuring, like the hotel paper.
import {
  BedDouble,
  Building2,
  CalendarRange,
  ClipboardList,
  Coins,
  Lock,
  Users,
  Wallet,
} from "lucide-react";
import type { ReactNode } from "react";
import { logoUrl, type Company } from "@/features/company/api";
import { dateAr } from "@/features/operations/model";
import { MANIFEST_CSS } from "./ManifestSheet";
import {
  INTERNAL_HEAD,
  internalLines,
  leftAll,
  typeLabel,
  type ManifestRow,
  type ProviderGroup,
} from "./model";

const PAGE_W = 1123;
const PAGE_H = 794;
const PAD_TOP = 28;
const FOOT = 62;
const ART = "/brand/supplier-statement";

const ROW1 = 30;
const ROW2 = 44;
const GROUP_HEAD = 104;
const TOTAL_BOX = 62;
const CLOSING = 72;
const FIRST_PAGE = PAGE_H - PAD_TOP - FOOT - 196;
const NEXT_PAGE = PAGE_H - PAD_TOP - FOOT - 96;
const ART_ROOM = 200;

/** Column widths in % (sum 100), in `INTERNAL_HEAD` order. */
const COLS = [11, 4.5, 10, 7.5, 7.5, 4, 4, 8, 4, 5.5, 7.5, 7.5, 11, 8];
/** Letters a cell holds on one line; more → the row takes two lines (cells stop at two). */
const ONE_LINE = [16, 99, 15, 99, 99, 99, 99, 12, 99, 8, 99, 99, 17, 12];
const IDX_UNPAID = 11;

type InternalLine = string[];

const internalCells = (r: ManifestRow): InternalLine[] =>
  internalLines(r).map((l) => l.map((v) => (v === null || v === undefined ? "" : String(v))));

const rowSize = (x: readonly string[]) =>
  x.some((v, i) => v.length > (ONE_LINE[i] ?? 99)) ? 2 : 1;
const rowPx = (x: readonly string[]) => (rowSize(x) === 2 ? ROW2 : ROW1);

const addTo = (m: Record<string, number>, cur: string, v: number) => {
  if (v) m[cur] = (m[cur] ?? 0) + v;
};
const sumText = (m: Record<string, number>) =>
  Object.entries(m)
    .map(([c, v]) => `${v.toLocaleString("en-US", { maximumFractionDigits: 2 })} ${c}`)
    .join(" + ") || "0";

function internalTotals(rows: readonly ManifestRow[]) {
  const paid: Record<string, number> = {};
  const owed: Record<string, number> = {};
  for (const r of rows) {
    addTo(paid, r.currency, r.paid);
    addTo(owed, r.currency, Math.max(0, leftAll(r)));
  }
  return { paid: sumText(paid), owed: sumText(owed), hasOwed: Object.keys(owed).length > 0 };
}

type Piece =
  | { kind: "head"; g: ProviderGroup; more: boolean }
  | { kind: "row"; g: ProviderGroup; x: InternalLine }
  | { kind: "total"; g: ProviderGroup }
  | { kind: "grand" }
  | { kind: "closing" };

function internalPages(groups: readonly ProviderGroup[]) {
  const pages: Piece[][] = [[]];
  let room = FIRST_PAGE;
  const newPage = () => {
    pages.push([]);
    room = NEXT_PAGE;
  };
  const put = (p: Piece, size: number) => {
    if (size > room && pages[pages.length - 1]!.length > 0) newPage();
    pages[pages.length - 1]!.push(p);
    room -= size;
  };
  for (const g of groups) {
    const rows = g.rows.flatMap(internalCells);
    if (room < GROUP_HEAD + ROW2 && pages[pages.length - 1]!.length > 0) newPage();
    put({ kind: "head", g, more: false }, GROUP_HEAD);
    for (const x of rows) {
      if (room < rowPx(x)) {
        newPage();
        put({ kind: "head", g, more: true }, GROUP_HEAD);
      }
      put({ kind: "row", g, x }, rowPx(x));
    }
    put({ kind: "total", g }, TOTAL_BOX);
  }
  if (groups.length > 1) put({ kind: "grand" }, TOTAL_BOX);
  put({ kind: "closing" }, CLOSING);
  return { pages, roomLeft: room };
}

const LAND_CSS = `
.vxmf.land .page{width:${PAGE_W}px;height:${PAGE_H}px}
.vxmf.land .info{grid-template-columns:1.3fr 1fr 1fr .9fr}
.vxmf.land thead th{font-size:9.5px;padding:0 3px}
.vxmf.land tbody td{font-size:10px;padding:0 3px}
.vxmf.land tbody td.nm{font-size:10.5px;padding-right:10px}
.vxmf.land tbody td.paid{font-family:"Inter",sans-serif;font-weight:700;direction:ltr;white-space:nowrap;color:#0b6b4f}
.vxmf.land tbody td.owed{font-family:"Inter",sans-serif;font-weight:700;direction:ltr;white-space:nowrap;color:#b42318;background:#fdf0ee!important}
.vxmf.land tbody td.way{font-size:9.5px}
.vxmf.land .total .sp{display:flex;align-items:center;gap:22px}
.vxmf.land .total .sp>span{display:flex;align-items:center;gap:8px;font-size:12px;font-weight:600;color:#d6ecec}
.vxmf.land .total .num.owed{color:#ffd3c9}
.vxmf.land .total.grand{background:linear-gradient(90deg,#173b47,#0b2730)}
.vxmf.land .tag{display:inline-flex;align-items:center;gap:6px;margin-top:6px;border:1px solid #e3c98f;background:#fbf5e8;
 color:#7a5a17;border-radius:999px;padding:2px 10px;font-size:10.5px;font-weight:700}
`;

export function InternalManifestSheet({
  groups,
  company,
  from,
  to,
}: {
  groups: readonly ProviderGroup[];
  company: Company;
  from: string;
  to: string;
}) {
  const logo = logoUrl(company.logo_path);
  const contact = company.whatsapp || company.phone;
  const { pages, roomLeft } = internalPages(groups);
  const nameEn = (company.name_en || company.name || "").trim();
  const initial = (nameEn || "L").charAt(0).toUpperCase();
  const all = groups.flatMap((g) => g.rows);
  const bookings = new Set(all.map((r) => r.reservation_id)).size;
  const grand = internalTotals(all);

  const brand = (
    <span className="brand">
      {logo ? (
        <img src={logo} alt="" crossOrigin="anonymous" />
      ) : (
        <span className="mark">{initial}</span>
      )}
      <span className="wm">
        <b>{nameEn}</b>
        {company.name && company.name !== nameEn && <small>{company.name}</small>}
      </span>
    </span>
  );

  return (
    <div className="vxmf land" style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <style>{MANIFEST_CSS + LAND_CSS}</style>
      {pages.map((pieces, p) => {
        const first = p === 0;
        const last = p === pages.length - 1;
        return (
          <section key={p} className="page vx-paper" data-pdf-page dir="rtl">
            <div className={first ? "sky" : "sky low"} />
            {first && <img className="palm" src={`${ART}/palm.jpg`} alt="" />}
            <div className={first ? "phead" : "phead small"}>
              <div className="t">
                <ClipboardList size={first ? 44 : 30} strokeWidth={1.5} />
                <div>
                  <h2>كشف داخلي</h2>
                  <div className="en">Internal Arrival Manifest</div>
                </div>
              </div>
              <div className="brandBox">{brand}</div>
            </div>
            {first ? (
              <>
                <div className="hr" />
                <div className="info">
                  <div>
                    <CalendarRange size={26} strokeWidth={1.5} />
                    <span>
                      <label>الفترة</label>
                      {from === to ? (
                        <b>{dateAr(from)}</b>
                      ) : (
                        <>
                          <b>من {dateAr(from)}</b>
                          <b>إلى {dateAr(to)}</b>
                        </>
                      )}
                    </span>
                  </div>
                  <div>
                    <Building2 size={26} strokeWidth={1.5} />
                    <span>
                      <label>الحجوزات</label>
                      <b>
                        {bookings} حجز · {groups.length}{" "}
                        {groups.length === 1 ? "فندق / شركة" : "فنادق / شركات"}
                      </b>
                    </span>
                  </div>
                  <div>
                    <Wallet size={24} strokeWidth={1.5} />
                    <span>
                      <label>إجمالي غير مدفوع</label>
                      <b className="phone">{grand.owed}</b>
                    </span>
                  </div>
                  <div>
                    <Lock size={22} strokeWidth={1.5} />
                    <span>
                      <label>{company.name}</label>
                      <span className="tag">للاستخدام الداخلي فقط</span>
                    </span>
                  </div>
                </div>
                <div className="hrg" />
              </>
            ) : (
              <div className="hrg" />
            )}
            <div style={{ height: 8 }} />

            <Pieces pieces={pieces} grand={grand} />

            {last && roomLeft >= ART_ROOM && (
              <div className="art" aria-hidden="true" style={{ height: ART_ROOM }}>
                <img src={`${ART}/umbrella.jpg`} alt="" />
              </div>
            )}
            <div className="foot">
              <div className="doc">
                {logo && <img src={logo} alt="" crossOrigin="anonymous" />}
                <span>
                  كشف داخلي | <span className="bn">{nameEn}</span>
                </span>
                {contact && (
                  <span className="ph">
                    <bdi dir="ltr">{contact}</bdi>
                  </span>
                )}
              </div>
              <div>
                صفحة {p + 1} من {pages.length}
              </div>
            </div>
          </section>
        );
      })}
    </div>
  );
}

function TotalBar({
  label,
  t,
  grand,
}: {
  label: string;
  t: ReturnType<typeof internalTotals>;
  grand?: boolean;
}) {
  return (
    <div className={grand ? "total grand" : "total"}>
      <b>
        <Coins size={22} strokeWidth={1.6} />
        {label}
      </b>
      <span className="sp">
        <span>
          المدفوع <span className="num">{t.paid}</span>
        </span>
        <span>
          غير مدفوع <span className={t.hasOwed ? "num owed" : "num"}>{t.owed}</span>
        </span>
      </span>
    </div>
  );
}

function Pieces({ pieces, grand }: { pieces: Piece[]; grand: ReturnType<typeof internalTotals> }) {
  const out: ReactNode[] = [];
  let i = 0;
  while (i < pieces.length) {
    const p = pieces[i]!;
    if (p.kind === "head") {
      const rows: InternalLine[] = [];
      let j = i + 1;
      for (let q = pieces[j]; q && q.kind === "row" && q.g === p.g; q = pieces[++j]) rows.push(q.x);
      out.push(<Group key={`h${i}`} g={p.g} more={p.more} rows={rows} />);
      i = j;
      continue;
    }
    if (p.kind === "total")
      out.push(
        <TotalBar key={`t${i}`} label={`إجمالي ${p.g.provider}`} t={internalTotals(p.g.rows)} />,
      );
    else if (p.kind === "grand")
      out.push(<TotalBar key={`g${i}`} label="الإجمالي الكلي" t={grand} grand />);
    else if (p.kind === "closing")
      out.push(
        <div key={`c${i}`} className="closing">
          <Lock size={20} strokeWidth={1.6} />
          كشف داخلي للمتابعة والتحصيل — فيه بيانات العملاء والمدفوعات، ما يتبعتش للفندق أو لأي حد
          برا الشركة.
        </div>,
      );
    i++;
  }
  return <>{out}</>;
}

const ISO = /^\d{4}-\d{2}-\d{2}$/;

function Group({ g, more, rows }: { g: ProviderGroup; more: boolean; rows: InternalLine[] }) {
  const hotel = g.type.startsWith("hotel");
  const dash = <span className="dash">—</span>;
  const cls = (x: readonly string[]) => (rowSize(x) === 2 ? "r2" : "r1");
  const tdClass = (j: number, v: string): string | undefined => {
    if (j === 0) return "nm";
    if (j === 3 || j === 4) return "dt";
    if (j === 10) return "paid";
    if (j === IDX_UNPAID) return /^0(\s|$)/.test(v) ? undefined : "owed";
    if (j === 12) return "way";
    if (j === 13) return "note";
    return undefined;
  };
  return (
    <section>
      <div className="grp">
        <div className="t">
          {hotel ? (
            <Building2 size={28} strokeWidth={1.5} />
          ) : (
            <Users size={28} strokeWidth={1.5} />
          )}
          <div>
            <div className="en">{more ? "Continued" : "Internal list"}</div>
            <h3>
              {g.provider}
              <small>
                {g.type === "hotel" || g.type === "hotel_external" ? "" : `(${typeLabel(g.type)})`}
                {more ? " — تابع" : ""}
              </small>
            </h3>
          </div>
        </div>
        <div className="cnt">
          {hotel ? (
            <BedDouble size={18} strokeWidth={1.6} />
          ) : (
            <Users size={18} strokeWidth={1.6} />
          )}
          <span className="num">{g.rooms}</span>
          {hotel ? "غرفة" : "فرد"}
        </div>
      </div>
      <div className="tw">
        <table>
          <colgroup>
            {COLS.map((w, k) => (
              <col key={k} style={{ width: `${w}%` }} />
            ))}
          </colgroup>
          <thead>
            <tr>
              {INTERNAL_HEAD.map((h) => (
                <th key={h}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((x, k) => (
              <tr key={k} className={cls(x)}>
                {INTERNAL_HEAD.map((_, j) => {
                  const v = x[j] ?? "";
                  return (
                    <td key={j} className={tdClass(j, v)}>
                      {v ? (
                        j === 3 || j === 4 ? (
                          ISO.test(v) ? (
                            dateAr(v)
                          ) : (
                            v
                          )
                        ) : (
                          <div className="clamp">
                            <bdi>{v}</bdi>
                          </div>
                        )
                      ) : (
                        dash
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
