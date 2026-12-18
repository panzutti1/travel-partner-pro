// The manifest sent to a hotel / company as PDF. Content (owner's design 2026-11-18, «Hotel operations document»):
// one section per hotel or company with the rooms count, the columns of `supplierSheet` (hotels: `HOTEL_HEAD`), the
// amount to collect at the hotel, a total per hotel and the closing note; no selling prices — only what the guest
// pays at the hotel. Rows are laid out page by page (`manifestPages`): no row is cut, a continued section repeats its
// head («تابع»); «صفحة x من y» on every page. The PDF is one image per page (`[data-pdf-page]` → `pagesToPdf`).
// LOOK (owner 2026-12-18: «ديزاين كشف الوصول يبقى زي ديزاينات كشف الحساب … المحتوى تمام»): the supplier statement's
// paper — deep teal / turquoise / muted gold on white, the sky header with the palm, the brand box, the info bar,
// teal-headed rounded tables, the gold footer line, the umbrella on the last page when there is room. Scoped CSS
// `.vxmf` (its own copy of the palette, so the statement can change without touching this paper). Fixed row heights
// (two lines at most per cell) keep the page layout exact without measuring.
import "@fontsource/inter/400.css";
import "@fontsource/inter/600.css";
import "@fontsource/inter/700.css";
import "@fontsource/cairo/600.css";
import "@fontsource/cairo/700.css";
import {
  BedDouble,
  Building2,
  CalendarRange,
  ClipboardList,
  Coins,
  Info,
  Phone,
  Users,
} from "lucide-react";
import type { ReactNode } from "react";
import { logoUrl, type Company } from "@/features/company/api";
import { dateAr } from "@/features/operations/model";
import {
  HOTEL_HEAD,
  atHotelLeft,
  supplierSheet,
  tabOf,
  type PaperFrom,
  typeLabel,
  type ProviderGroup,
} from "./model";

/** The kind of a group decides its columns (owner 2026-11-25): hotels, transport, flights, the rest. */
const groupSheet = (g: ProviderGroup, ours?: PaperFrom) =>
  supplierSheet(g.rows[0] ? tabOf(g.rows[0]) : "hotel", ours);
/** Our name / phone on the paper in place of the customer's (owner 2026-12-03). */
export const paperFrom = (c: Pick<Company, "name" | "phone" | "whatsapp">): PaperFrom => ({
  name: c.name,
  phone: c.whatsapp || c.phone || "",
});

const PAGE_W = 794;
const PAGE_H = 1123;
const PAD_X = 34;
const PAD_TOP = 28;
const FOOT = 62;
const ART = "/brand/supplier-statement";

/** Heights in px (fixed in the CSS below, so the layout is exact). */
const ROW1 = 30;
const ROW2 = 44;
const GROUP_HEAD = 104; // section title + gap + table head
const TOTAL_BOX = 62;
const CLOSING = 72;
const FIRST_PAGE = PAGE_H - PAD_TOP - FOOT - 196; // sky header + info bar
const NEXT_PAGE = PAGE_H - PAD_TOP - FOOT - 96; // compact header
/** the last page shows the umbrella only when this much is left */
const ART_ROOM = 230;

/** A row whose name, rooms or notes wrap takes two lines (the cells stop at two lines). */
const rowSize = (x: readonly string[]) =>
  (x[0] ?? "").length > 16 || (x[5] ?? "").length > 11 || (x[9] ?? "").length > 16 ? 2 : 1;
const rowPx = (x: readonly string[]) => (rowSize(x) === 2 ? ROW2 : ROW1);

type Piece =
  | { kind: "head"; g: ProviderGroup; more: boolean }
  | { kind: "row"; g: ProviderGroup; x: string[] }
  | { kind: "total"; g: ProviderGroup; text: string }
  | { kind: "closing" };

function groupTotal(g: ProviderGroup): string {
  const left: Record<string, number> = {};
  for (const r of g.rows) {
    const v = atHotelLeft(r);
    if (v > 0) left[r.currency] = (left[r.currency] ?? 0) + v;
  }
  return Object.entries(left)
    .map(([c, v]) => `${c} ${v.toLocaleString("en-US")}`)
    .join(" + ");
}

/** Lay the groups out on pages: a group head is repeated («تابع») when its rows go on to the next page. */
export function manifestPages(groups: readonly ProviderGroup[], ours?: PaperFrom): Piece[][] {
  return layoutPages(groups, ours).pages;
}

function layoutPages(groups: readonly ProviderGroup[], ours?: PaperFrom) {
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
    const sheet = groupSheet(g, ours);
    const rows = g.rows.flatMap((r) => sheet.lines(r));
    // keep the head with at least one row
    if (room < GROUP_HEAD + ROW2 && pages[pages.length - 1]!.length > 0) newPage();
    put({ kind: "head", g, more: false }, GROUP_HEAD);
    for (const x of rows) {
      if (room < rowPx(x)) {
        newPage();
        put({ kind: "head", g, more: true }, GROUP_HEAD);
      }
      put({ kind: "row", g, x }, rowPx(x));
    }
    const total = groupTotal(g);
    if (total) put({ kind: "total", g, text: total }, TOTAL_BOX);
  }
  put({ kind: "closing" }, CLOSING);
  return { pages, roomLeft: room };
}

export const MANIFEST_CSS = `
.vxmf{--teal:#0b4b50;--head:#0d4f54;--gold:#c9a45e;--gold2:#e7cd94;--ink:#1a2b33;--muted:#6b7c82;
 --money:#8a4b12;--moneybg:#fbf2e7;
 font-family:"Cairo","Readex Pro","Noto Sans Arabic",Tahoma,Arial,sans-serif;color:var(--ink);font-size:11px;
 line-height:1.45;font-variant-numeric:tabular-nums;direction:ltr}
.vxmf *{box-sizing:border-box}
.vxmf .page{width:${PAGE_W}px;height:${PAGE_H}px;position:relative;overflow:hidden;background:#fdfdfc;padding:${PAD_TOP}px ${PAD_X}px 0}
.vxmf .ltr{direction:ltr;unicode-bidi:isolate}
.vxmf .num{font-family:"Inter",sans-serif;font-weight:700;direction:ltr;unicode-bidi:isolate;white-space:nowrap}
/* brand */
.vxmf .brand{display:flex;align-items:center;gap:10px;direction:ltr}
.vxmf .brand img{height:42px;width:auto;max-width:110px;object-fit:contain}
.vxmf .brand .mark{width:42px;height:42px;border-radius:10px;background:var(--head);color:#fff;display:flex;align-items:center;
 justify-content:center;font-family:"Inter",sans-serif;font-size:21px;font-weight:700}
.vxmf .brand .wm{display:flex;flex-direction:column;line-height:1.05}
.vxmf .brand .wm b{font-family:"Inter",sans-serif;font-size:23px;font-weight:700;color:#123a44;letter-spacing:-.2px}
.vxmf .brand .wm small{font-size:10px;color:#2b4650;margin-top:3px}
/* header */
.vxmf .sky{position:absolute;left:0;right:0;top:0;height:260px;background:linear-gradient(180deg,#e7f1f5 0%,#f3f7f9 45%,rgba(253,253,252,0) 100%)}
.vxmf .sky.low{height:150px}
.vxmf .palm{position:absolute;left:0;top:0;width:58px;height:auto;opacity:.9}
.vxmf .phead{position:relative;z-index:2;display:flex;justify-content:space-between;align-items:center;direction:rtl;padding:8px 6px 14px;height:84px}
.vxmf .phead .t{display:flex;align-items:center;gap:14px}
.vxmf .phead .t svg{color:var(--gold)}
.vxmf .phead h2{margin:0;font-size:30px;font-weight:700;color:#11262e;line-height:1.15}
.vxmf .phead .t .en{font-family:"Inter",sans-serif;font-size:15px;color:#22343b}
.vxmf .phead .brandBox{direction:ltr;padding-left:26px}
.vxmf .phead.small{height:64px;padding:4px 6px 10px}
.vxmf .phead.small h2{font-size:20px}
.vxmf .phead.small .t .en{font-size:12px}
.vxmf .phead.small .brand img,.vxmf .phead.small .brand .mark{height:32px}
.vxmf .phead.small .brand .mark{width:32px;font-size:16px}
.vxmf .phead.small .brand .wm b{font-size:17px}
.vxmf .hr{position:relative;z-index:2;height:1px;background:#dde4e5}
.vxmf .hrg{position:relative;z-index:2;height:1.5px;background:linear-gradient(270deg,rgba(201,164,94,.2),var(--gold) 30%,var(--gold) 70%,rgba(201,164,94,.2))}
/* info bar */
.vxmf .info{position:relative;z-index:2;display:grid;grid-template-columns:1.3fr 1fr .9fr;direction:rtl;padding:14px 4px 16px;height:78px}
.vxmf .info>div{display:flex;align-items:flex-start;gap:12px;padding:0 16px}
.vxmf .info>div+div{border-right:1px solid #d4dcdd}
.vxmf .info svg{color:var(--teal);flex:none;margin-top:3px}
.vxmf .info label{display:block;font-size:11.5px;color:#263a42}
.vxmf .info b{display:block;font-size:15px;color:#0f2027;line-height:1.35}
.vxmf .info b.phone{direction:ltr;text-align:right;font-family:"Inter",sans-serif;font-size:14px}
/* group */
.vxmf .grp{height:${GROUP_HEAD - 48}px;display:flex;justify-content:space-between;align-items:flex-end;direction:rtl;padding:0 2px 8px}
.vxmf .grp .t{display:flex;align-items:center;gap:11px}
.vxmf .grp .t svg{color:var(--gold);flex:none}
.vxmf .grp h3{margin:0;font-size:19px;font-weight:700;color:#0f2027;line-height:1.2}
.vxmf .grp h3 small{font-size:12px;font-weight:600;color:var(--muted);margin-right:6px}
.vxmf .grp .en{font-family:"Inter",sans-serif;font-size:9px;letter-spacing:.16em;color:#7b8c92;text-transform:uppercase;direction:ltr;text-align:right}
.vxmf .cnt{display:flex;align-items:center;gap:8px;background:#f1f4f5;border-radius:9px;padding:6px 14px;font-size:12px;font-weight:700;color:#1d3038}
.vxmf .cnt svg{color:var(--teal)}
.vxmf .cnt .num{font-size:17px;color:#0f2027}
.vxmf .tw{position:relative;z-index:2;border:1px solid #dfe6e6;border-radius:10px;overflow:hidden;background:#fff}
.vxmf table{width:100%;border-collapse:separate;border-spacing:0;direction:rtl;table-layout:fixed}
.vxmf thead th{background:var(--head);color:#fff;font-weight:700;font-size:10px;padding:0 4px;height:48px;text-align:center;line-height:1.2;vertical-align:middle}
.vxmf thead th:first-child{text-align:right;padding-right:12px}
.vxmf thead th+th{border-right:1px solid rgba(255,255,255,.14)}
.vxmf tbody td{padding:0 4px;border-bottom:1px solid #e9eeee;text-align:center;vertical-align:middle;font-size:10.5px;font-weight:600}
.vxmf tbody tr.r1 td{height:${ROW1}px}
.vxmf tbody tr.r2 td{height:${ROW2}px}
.vxmf tbody tr:nth-child(even) td{background:#f5f8f8}
.vxmf tbody tr:last-child td{border-bottom:0}
.vxmf tbody td+td{border-right:1px solid #e4eaea}
.vxmf tbody td.nm{text-align:right;padding-right:12px;font-weight:700;font-size:11px;color:#0f2027}
.vxmf tbody td.dt{white-space:nowrap}
.vxmf tbody td.note{font-size:9.5px;font-weight:400;color:var(--muted)}
.vxmf tbody td.money{color:var(--money);background:var(--moneybg)!important;font-family:"Inter",sans-serif;font-weight:700;direction:ltr;white-space:nowrap}
.vxmf tbody td .dash{color:#b3c0c4;font-weight:400}
.vxmf .clamp{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;line-height:1.25}
/* total + closing */
.vxmf .total{display:flex;justify-content:space-between;align-items:center;direction:rtl;margin-top:10px;height:${TOTAL_BOX - 14}px;border-radius:9px;
 padding:0 18px;background:linear-gradient(90deg,#0e5a5e,#073f43);color:#fff;box-shadow:0 2px 0 rgba(6,57,61,.15)}
.vxmf .total b{font-size:15px;display:flex;align-items:center;gap:12px}
.vxmf .total svg{color:var(--gold2)}
.vxmf .total .num{font-size:17px;color:#fff}
.vxmf .closing{display:flex;align-items:center;gap:12px;direction:rtl;margin-top:14px;height:${CLOSING - 18}px;border-radius:9px;padding:0 18px;
 background:#f1f4f5;font-size:12px;font-weight:600;color:#33464d}
.vxmf .closing svg{color:var(--gold);flex:none}
/* bottom art + footer */
.vxmf .art{position:absolute;left:0;right:0;bottom:${FOOT}px;height:${ART_ROOM}px;overflow:hidden;pointer-events:none}
.vxmf .art img{display:block;width:100%;height:100%;object-fit:cover;-webkit-mask-image:linear-gradient(180deg,transparent 0%,#000 32%);mask-image:linear-gradient(180deg,transparent 0%,#000 32%)}
.vxmf .foot{position:absolute;left:${PAD_X}px;right:${PAD_X}px;bottom:0;height:${FOOT}px;z-index:3;display:flex;justify-content:space-between;align-items:center;
 direction:rtl;border-top:1.5px solid var(--gold);font-size:13px;font-weight:700;color:#0f2027;background:#fdfdfc}
.vxmf .foot .doc{display:flex;align-items:center;gap:10px}
.vxmf .foot .doc img{height:24px;width:auto;max-width:60px;object-fit:contain}
.vxmf .foot .doc .bn{font-family:"Inter",sans-serif}
.vxmf .foot .ph{font-family:"Inter",sans-serif;font-weight:600;color:#33464d;direction:ltr;border-right:1px solid #cfd8d9;padding-right:10px}
`;

export function ManifestSheet({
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
  const { pages, roomLeft } = layoutPages(groups, paperFrom(company));
  const nameEn = (company.name_en || company.name || "").trim();
  const initial = (nameEn || "L").charAt(0).toUpperCase();
  const fromText = dateAr(from);
  const toText = dateAr(to);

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
    <div className="vxmf" style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <style>{MANIFEST_CSS}</style>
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
                  <h2>كشف وصول</h2>
                  <div className="en">Arrival Manifest</div>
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
                        <b>{fromText}</b>
                      ) : (
                        <>
                          <b>من {fromText}</b>
                          <b>إلى {toText}</b>
                        </>
                      )}
                    </span>
                  </div>
                  <div>
                    <Building2 size={26} strokeWidth={1.5} />
                    <span>
                      <label>من</label>
                      <b>{company.name}</b>
                    </span>
                  </div>
                  <div>
                    <Phone size={24} strokeWidth={1.5} />
                    <span>
                      <label>للتواصل</label>
                      <b className="phone">{contact || "—"}</b>
                    </span>
                  </div>
                </div>
                <div className="hrg" />
              </>
            ) : (
              <div className="hrg" />
            )}
            <div style={{ height: 8 }} />

            <Pieces pieces={pieces} />

            {last && roomLeft >= ART_ROOM && (
              <div className="art" aria-hidden="true">
                <img src={`${ART}/umbrella.jpg`} alt="" />
              </div>
            )}
            <div className="foot">
              <div className="doc">
                {logo && <img src={logo} alt="" crossOrigin="anonymous" />}
                <span>
                  كشف وصول | <span className="bn">{nameEn}</span>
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

/** One page's pieces: every run of rows of a group becomes a table under its head. */
function Pieces({ pieces }: { pieces: Piece[] }) {
  const out: ReactNode[] = [];
  let i = 0;
  while (i < pieces.length) {
    const p = pieces[i]!;
    if (p.kind === "head") {
      const rows: string[][] = [];
      let j = i + 1;
      for (let q = pieces[j]; q && q.kind === "row" && q.g === p.g; q = pieces[++j]) rows.push(q.x);
      out.push(<Group key={`h${i}`} g={p.g} more={p.more} rows={rows} />);
      i = j;
      continue;
    }
    if (p.kind === "total") {
      out.push(
        <div key={`t${i}`} className="total">
          <b>
            <Coins size={22} strokeWidth={1.6} />
            إجمالي التحصيل عند الوصول
          </b>
          <span className="num">{p.text}</span>
        </div>,
      );
    } else if (p.kind === "closing") {
      out.push(
        <div key={`c${i}`} className="closing">
          <Info size={22} strokeWidth={1.6} />
          برجاء مراجعة الكشف وإبلاغنا بأي ملاحظة، وإبلاغنا فورًا لو حد من الضيوف ما وصلش.
        </div>,
      );
    }
    i++;
  }
  return <>{out}</>;
}

const COLS = [17, 11.5, 11.5, 6, 6, 10.5, 7, 7.5, 11, 12];

function Group({ g, more, rows }: { g: ProviderGroup; more: boolean; rows: string[][] }) {
  const hotel = g.type.startsWith("hotel");
  const sheet = groupSheet(g);
  const dash = <span className="dash">—</span>;
  const cls = (x: readonly string[]) => (rowSize(x) === 2 ? "r2" : "r1");
  return (
    <section style={{ marginTop: 0 }}>
      <div className="grp">
        <div className="t">
          {hotel ? (
            <Building2 size={28} strokeWidth={1.5} />
          ) : (
            <Users size={28} strokeWidth={1.5} />
          )}
          <div>
            <div className="en">
              {more ? "Continued" : hotel ? "Hotel arrival list" : "Arrival list"}
            </div>
            <h3>
              {g.provider}
              {/* the paper goes to the hotel / customer: a hotel is its name only, never «(فندق خارجي)» (owner
                  2026-12-02); other services keep their kind («(نقل)», «(طيران)») */}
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
        {sheet.head !== HOTEL_HEAD ? (
          <table>
            <thead>
              <tr>
                {sheet.head.map((h) => (
                  <th key={h}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((x, k) => (
                <tr key={k} className={cls(x)}>
                  {sheet.head.map((_, j) => (
                    <td key={j} className={j === 0 ? "nm" : undefined}>
                      <div className="clamp">
                        {x[j] ? (
                          <bdi>{/^\d{4}-\d{2}-\d{2}$/.test(x[j]!) ? dateAr(x[j]!) : x[j]}</bdi>
                        ) : (
                          dash
                        )}
                      </div>
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <table>
            <colgroup>
              {COLS.map((w, k) => (
                <col key={k} style={{ width: `${w}%` }} />
              ))}
            </colgroup>
            <thead>
              <tr>
                {HOTEL_HEAD.map((h) => (
                  <th key={h}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((x, k) => (
                <tr key={k} className={cls(x)}>
                  <td className="nm">
                    <div className="clamp">
                      <bdi>{x[0] || "—"}</bdi>
                    </div>
                  </td>
                  <td className="dt">{dateAr(x[1] ?? "")}</td>
                  <td className="dt">{dateAr(x[2] ?? "")}</td>
                  <td>{x[3] || dash}</td>
                  <td>{x[4] || dash}</td>
                  <td>
                    <div className="clamp">{x[5] || dash}</div>
                  </td>
                  <td>{x[6] || dash}</td>
                  <td>{x[7] || dash}</td>
                  <td className={x[8] ? "money" : undefined}>{x[8] || dash}</td>
                  <td className="note">
                    <div className="clamp">{x[9] || dash}</div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </section>
  );
}
