// The manifest sent to a hotel / company as PDF (owner's design 2026-11-18, «Hotel operations document»):
// A4 pages (794×1123), right-to-left; page 1 = letterhead (eyebrow, big «كشف وصول», period, company block with
// logo / initial), later pages = a slim running head; one section per hotel or company with the rooms count
// chip, a dark table head and zebra rows, the amount to collect at the hotel in amber; a framed total per hotel
// and the closing note on the last page; «صفحة x من y» on every page. Rows are laid out page by page
// (`manifestPages`): no row is cut, a continued section repeats its head («تابع»). The PDF is one image per page
// (`[data-pdf-page]` → `pagesToPdf`). Inline styles only, so the picture never depends on the app's CSS.
// No selling prices — only what the guest pays at the hotel.
import type { CSSProperties, ReactNode } from "react";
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

const INK = "#0F172A";
const MUTED = "#64748B";
const SOFT = "#94A3B8";
const LINE = "#E2E8F0";
const ZEBRA = "#F3F5F7";
const GOLD = "#B07A2A";
const MONEY = "#8A4B12";
const MONEY_BG = "#FBF2E7";
const FONT = "'Readex Pro', 'Readex Pro Variable', sans-serif";

/** How much of a page each piece takes, in table rows (a row is 24px). */
const FIRST_PAGE = 36;
const NEXT_PAGE = 40;
const GROUP_HEAD = 4;
const TOTAL_BOX = 3;
const CLOSING = 3;

/** A row whose name, rooms or notes wrap takes two lines (the cells stop at two lines). */
const rowSize = (x: readonly string[]) =>
  (x[0] ?? "").length > 26 || (x[5] ?? "").length > 16 || (x[9] ?? "").length > 24 ? 2 : 1;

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
    if (room < GROUP_HEAD + 1 && pages[pages.length - 1]!.length > 0) newPage();
    put({ kind: "head", g, more: false }, GROUP_HEAD);
    for (const x of rows) {
      if (room < rowSize(x)) {
        newPage();
        put({ kind: "head", g, more: true }, GROUP_HEAD);
      }
      put({ kind: "row", g, x }, rowSize(x));
    }
    const total = groupTotal(g);
    if (total) put({ kind: "total", g, text: total }, TOTAL_BOX);
  }
  put({ kind: "closing" }, CLOSING);
  return pages;
}

const eyebrow: CSSProperties = {
  fontSize: 8.5,
  letterSpacing: "0.22em",
  color: SOFT,
  fontWeight: 500,
  direction: "ltr",
  textTransform: "uppercase",
};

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
  const brand = company.brand_color || INK;
  const logo = logoUrl(company.logo_path);
  const contact = company.whatsapp || company.phone;
  const pages = manifestPages(groups, paperFrom(company));
  const period = from === to ? dateAr(from) : `من ${dateAr(from)} إلى ${dateAr(to)}`;
  const latin = (company.name_en || "").trim();
  const sub = [latin, (company.tagline || "").trim()].filter(Boolean).join(" · ");
  const initial = (latin || company.name || "L").trim().charAt(0).toUpperCase();

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      {pages.map((pieces, p) => (
        <div
          key={p}
          data-pdf-page
          dir="rtl"
          className="vx-paper"
          style={{
            width: 794,
            height: 1123,
            background: "#FFFFFF",
            position: "relative",
            padding: "38px 40px 64px",
            overflow: "hidden",
            boxSizing: "border-box",
            fontFamily: FONT,
            color: INK,
          }}
        >
          {p === 0 ? (
            <header>
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "flex-start",
                }}
              >
                <div>
                  <div style={eyebrow}>Hotel operations document</div>
                  <div
                    style={{
                      fontSize: 34,
                      fontWeight: 800,
                      lineHeight: 1.15,
                      marginTop: 6,
                      color: brand,
                    }}
                  >
                    كشف وصول
                  </div>
                  <div style={{ fontSize: 12.5, color: MUTED, marginTop: 6 }}>{period}</div>
                </div>
                <div style={{ display: "flex", alignItems: "flex-start", gap: 14 }}>
                  <div style={{ textAlign: "start" }}>
                    <div style={{ fontSize: 19, fontWeight: 700 }}>{company.name}</div>
                    {sub && (
                      <div style={{ ...eyebrow, fontSize: 7.5, marginTop: 6, maxWidth: 170 }}>
                        {sub}
                      </div>
                    )}
                    {contact && (
                      <div style={{ fontSize: 10.5, color: MUTED, marginTop: 8, direction: "ltr" }}>
                        {contact}
                      </div>
                    )}
                  </div>
                  <div style={{ display: "flex", flexDirection: "column", alignItems: "center" }}>
                    {logo ? (
                      <img
                        src={logo}
                        alt=""
                        crossOrigin="anonymous"
                        style={{
                          width: 46,
                          height: 46,
                          borderRadius: 12,
                          objectFit: "contain",
                          background: "#fff",
                        }}
                      />
                    ) : (
                      <div
                        style={{
                          width: 46,
                          height: 46,
                          borderRadius: 12,
                          background: brand,
                          color: "#fff",
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "center",
                          fontSize: 22,
                          fontWeight: 800,
                        }}
                      >
                        {initial}
                      </div>
                    )}
                    <div style={{ color: GOLD, fontSize: 10, marginTop: 4 }}>✦</div>
                  </div>
                </div>
              </div>
              <div style={{ display: "flex", marginTop: 18, height: 3 }}>
                <div style={{ flex: 1, background: brand }} />
                <div style={{ width: 64, background: GOLD }} />
              </div>
            </header>
          ) : (
            <header
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "baseline",
                paddingBottom: 12,
                borderBottom: `1px solid ${LINE}`,
              }}
            >
              <div style={{ fontSize: 13 }}>
                <b style={{ fontWeight: 700 }}>{company.name}</b>
                <span style={{ color: MUTED }}> · كشف وصول</span>
              </div>
              <div style={{ fontSize: 10.5, color: MUTED }}>{period}</div>
            </header>
          )}

          <Pieces pieces={pieces} brand={brand} />

          <footer
            style={{
              position: "absolute",
              left: 40,
              right: 40,
              bottom: 24,
              display: "flex",
              justifyContent: "space-between",
              alignItems: "baseline",
              borderTop: `1px solid ${LINE}`,
              paddingTop: 10,
              fontSize: 9.5,
              color: MUTED,
            }}
          >
            <span style={{ direction: "ltr", letterSpacing: "0.04em" }}>
              {[latin.toUpperCase(), contact].filter(Boolean).join(" · ")}
            </span>
            <span style={{ fontWeight: 700, color: INK }}>
              صفحة {p + 1} من {pages.length}
            </span>
          </footer>
        </div>
      ))}
    </div>
  );
}

/** One page's pieces: every run of rows of a group becomes a table under its head. */
function Pieces({ pieces, brand }: { pieces: Piece[]; brand: string }) {
  const out: ReactNode[] = [];
  let i = 0;
  while (i < pieces.length) {
    const p = pieces[i]!;
    if (p.kind === "head") {
      const rows: string[][] = [];
      let j = i + 1;
      for (let q = pieces[j]; q && q.kind === "row" && q.g === p.g; q = pieces[++j]) rows.push(q.x);
      out.push(<Group key={`h${i}`} g={p.g} more={p.more} rows={rows} brand={brand} />);
      i = j;
      continue;
    }
    if (p.kind === "total") {
      out.push(
        <div
          key={`t${i}`}
          style={{
            marginTop: 16,
            padding: "14px 18px",
            borderRadius: 10,
            border: "1px solid #EBD9BE",
            borderInlineStart: `4px solid ${GOLD}`,
            background: "#FBF7F0",
            display: "flex",
            alignItems: "baseline",
            gap: 18,
          }}
        >
          <span style={{ fontSize: 13, fontWeight: 700 }}>إجمالي التحصيل عند الوصول</span>
          <span style={{ fontSize: 16, fontWeight: 800, color: MONEY, direction: "ltr" }}>
            {p.text}
          </span>
        </div>,
      );
    } else if (p.kind === "closing") {
      out.push(
        <div
          key={`c${i}`}
          style={{
            marginTop: 16,
            padding: "14px 18px",
            borderRadius: 10,
            background: ZEBRA,
            fontSize: 10.5,
            color: "#475569",
          }}
        >
          برجاء مراجعة الكشف وإبلاغنا بأي ملاحظة، وإبلاغنا فورًا لو حد من الضيوف ما وصلش.
        </div>,
      );
    }
    i++;
  }
  return <>{out}</>;
}

const COLS = [17, 11.5, 11.5, 6, 6, 10.5, 7, 7.5, 11, 12];

function Group({
  g,
  more,
  rows,
  brand,
}: {
  g: ProviderGroup;
  more: boolean;
  rows: string[][];
  brand: string;
}) {
  const hotel = g.type.startsWith("hotel");
  const sheet = groupSheet(g);
  const cell: CSSProperties = {
    padding: "0 6px",
    height: 24,
    fontSize: 10.5,
    textAlign: "center",
    verticalAlign: "middle",
    borderBottom: `1px solid ${LINE}`,
  };
  const dash = <span style={{ color: SOFT }}>—</span>;
  const clamp: CSSProperties = {
    display: "-webkit-box",
    WebkitLineClamp: 2,
    WebkitBoxOrient: "vertical",
    overflow: "hidden",
    lineHeight: 1.3,
  };
  return (
    <section style={{ marginTop: more ? 20 : 24 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end" }}>
        <div>
          <div style={eyebrow}>{more ? "Hotel / continued" : "Hotel / arrival list"}</div>
          <div style={{ fontSize: 17, fontWeight: 700, marginTop: 6 }}>
            {g.provider}{" "}
            {/* the paper goes to the hotel / customer: a hotel is its name only, never «(فندق خارجي)» (owner 2026-12-02);
                other services keep their kind («(نقل)», «(طيران)») */}
            <span style={{ fontSize: 11.5, fontWeight: 400, color: MUTED }}>
              {g.type === "hotel" || g.type === "hotel_external" ? "" : `(${typeLabel(g.type)})`}
              {more ? " — تابع" : ""}
            </span>
          </div>
        </div>
        <div
          style={{
            background: ZEBRA,
            borderRadius: 10,
            padding: "8px 16px",
            fontSize: 11,
            color: MUTED,
          }}
        >
          <b style={{ fontSize: 15, fontWeight: 800, color: INK }}>{g.rooms}</b>{" "}
          {hotel ? "غرفة" : "فرد"}
        </div>
      </div>
      {sheet.head !== HOTEL_HEAD ? (
        <table
          style={{
            width: "100%",
            borderCollapse: "collapse",
            tableLayout: "fixed",
            marginTop: 12,
            direction: "rtl",
          }}
        >
          <thead>
            <tr style={{ background: brand, color: "#fff" }}>
              {sheet.head.map((h, k) => (
                <th
                  key={h}
                  style={{
                    padding: "8px 6px",
                    fontSize: 9.5,
                    fontWeight: 600,
                    lineHeight: 1.25,
                    textAlign: k === 0 ? "start" : "center",
                  }}
                >
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((x, k) => (
              <tr key={k} style={k % 2 ? { background: ZEBRA } : undefined}>
                {sheet.head.map((_, j) => (
                  <td
                    key={j}
                    style={
                      j === 0
                        ? { ...cell, textAlign: "start", fontWeight: 600, fontSize: 11 }
                        : { ...cell, fontSize: 10 }
                    }
                  >
                    <div style={clamp}>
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
        <table
          style={{
            width: "100%",
            borderCollapse: "collapse",
            tableLayout: "fixed",
            marginTop: 12,
            direction: "rtl",
          }}
        >
          <colgroup>
            {COLS.map((w, k) => (
              <col key={k} style={{ width: `${w}%` }} />
            ))}
          </colgroup>
          <thead>
            <tr style={{ background: brand, color: "#fff" }}>
              {HOTEL_HEAD.map((h, k) => (
                <th
                  key={h}
                  style={{
                    padding: "8px 6px",
                    fontSize: 9.5,
                    fontWeight: 600,
                    lineHeight: 1.25,
                    textAlign: k === 0 ? "start" : "center",
                  }}
                >
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((x, k) => (
              <tr key={k} style={k % 2 ? { background: ZEBRA } : undefined}>
                <td style={{ ...cell, textAlign: "start", fontWeight: 600, fontSize: 11 }}>
                  <div style={clamp}>
                    <bdi>{x[0] || "—"}</bdi>
                  </div>
                </td>
                <td style={{ ...cell, whiteSpace: "nowrap" }}>{dateAr(x[1] ?? "")}</td>
                <td style={{ ...cell, whiteSpace: "nowrap" }}>{dateAr(x[2] ?? "")}</td>
                <td style={cell}>{x[3] || dash}</td>
                <td style={cell}>{x[4] || dash}</td>
                <td style={cell}>
                  <div style={clamp}>{x[5] || dash}</div>
                </td>
                <td style={cell}>{x[6] || dash}</td>
                <td style={cell}>{x[7] || dash}</td>
                <td
                  style={
                    x[8]
                      ? {
                          ...cell,
                          color: MONEY,
                          fontWeight: 700,
                          background: MONEY_BG,
                          direction: "ltr",
                          whiteSpace: "nowrap",
                        }
                      : cell
                  }
                >
                  {x[8] || dash}
                </td>
                <td style={{ ...cell, fontSize: 9.5, color: MUTED }}>
                  <div style={clamp}>{x[9] || dash}</div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
