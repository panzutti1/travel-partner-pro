// The manifest sent to a hotel / company as PDF: A4 pages (794×1123), right-to-left, company letterhead, one
// section per hotel or company, one row per booking or per room (rooming lists). Rows are laid out page by page
// (owner 2026-11-18): no row is cut between two pages, every page repeats the table head and carries «صفحة x من
// y»; the PDF is one image per page (`[data-pdf-page]` → `pagesToPdf`). No selling prices — only what the
// guest pays at the hotel.
import { logoUrl, type Company } from "@/features/company/api";
import { dateAr } from "@/features/operations/model";
import { HOTEL_HEAD, atHotelLeft, hotelLines, typeLabel, type ProviderGroup } from "./model";

const INK = "#18231F";
const MUTED = "#5E6B65";
const GOLD = "#A8661B";

/** How much of a page each piece takes, in table rows. */
const FIRST_PAGE = 34;
const NEXT_PAGE = 40;
const GROUP_HEAD = 3;
const TOTAL_LINE = 1.5;

/** A row whose name, rooms or notes wrap takes two lines (the cells stop at two lines). */
const rowSize = (x: readonly string[]) =>
  (x[0] ?? "").length > 24 || (x[5] ?? "").length > 14 || (x[9] ?? "").length > 22 ? 2 : 1;

type Piece =
  | { kind: "head"; g: ProviderGroup; more: boolean }
  | { kind: "row"; g: ProviderGroup; x: string[]; zebra: boolean }
  | { kind: "total"; g: ProviderGroup; text: string };

function groupTotal(g: ProviderGroup): string {
  const left: Record<string, number> = {};
  for (const r of g.rows) {
    const v = atHotelLeft(r);
    if (v > 0) left[r.currency] = (left[r.currency] ?? 0) + v;
  }
  return Object.entries(left)
    .map(([c, v]) => `${v.toLocaleString("en-US")} ${c}`)
    .join(" + ");
}

/** Lay the groups out on pages: a group head is repeated («تابع») when its rows go on to the next page. */
export function manifestPages(groups: readonly ProviderGroup[]): Piece[][] {
  const pages: Piece[][] = [[]];
  let room = FIRST_PAGE;
  const put = (p: Piece, size: number) => {
    if (size > room && pages[pages.length - 1]!.length > 0) {
      pages.push([]);
      room = NEXT_PAGE;
    }
    pages[pages.length - 1]!.push(p);
    room -= size;
  };
  for (const g of groups) {
    const rows = g.rows.flatMap((r) => hotelLines(r));
    // keep the head with at least one row
    if (room < GROUP_HEAD + 1 && pages[pages.length - 1]!.length > 0) {
      pages.push([]);
      room = NEXT_PAGE;
    }
    put({ kind: "head", g, more: false }, GROUP_HEAD);
    rows.forEach((x, i) => {
      if (room < rowSize(x)) {
        pages.push([{ kind: "head", g, more: true }]);
        room = NEXT_PAGE - GROUP_HEAD;
      }
      put({ kind: "row", g, x, zebra: i % 2 === 1 }, rowSize(x));
    });
    const total = groupTotal(g);
    if (total) put({ kind: "total", g, text: total }, TOTAL_LINE);
  }
  return pages;
}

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
  const brand = company.brand_color || "#1F4A33";
  const logo = logoUrl(company.logo_path);
  const contact = company.whatsapp || company.phone;
  const pages = manifestPages(groups);
  const period = from === to ? dateAr(from) : `من ${dateAr(from)} إلى ${dateAr(to)}`;

  return (
    <div className="space-y-4">
      {pages.map((pieces, p) => (
        <div
          key={p}
          data-pdf-page
          dir="rtl"
          className="vx-paper relative flex flex-col overflow-hidden bg-white px-10 py-9"
          style={{ width: 794, height: 1123, color: INK }}
        >
          {p === 0 ? (
            <div
              className="flex items-center justify-between border-b-[3px] pb-4"
              style={{ borderColor: brand }}
            >
              <div className="flex items-center gap-3">
                {logo && (
                  <img
                    src={logo}
                    alt=""
                    className="size-11 rounded-lg object-contain"
                    crossOrigin="anonymous"
                  />
                )}
                <div>
                  <div className="text-[17px] font-bold">{company.name}</div>
                  {contact && (
                    <div className="text-[11px]" style={{ color: MUTED }} dir="ltr">
                      {contact}
                    </div>
                  )}
                </div>
              </div>
              <div className="text-end">
                <div className="text-[22px] font-extrabold" style={{ color: brand }}>
                  كشف وصول
                </div>
                <div className="text-[12px]" style={{ color: MUTED }}>
                  {period}
                </div>
              </div>
            </div>
          ) : (
            <div
              className="flex items-baseline justify-between border-b pb-2 text-[12px]"
              style={{ borderColor: brand, color: MUTED }}
            >
              <span className="font-bold" style={{ color: INK }}>
                {company.name} — كشف وصول
              </span>
              <span>{period}</span>
            </div>
          )}

          <div className="flex-1">
            <Pieces pieces={pieces} brand={brand} />
          </div>

          <div
            className="mt-3 flex items-baseline justify-between border-t pt-2 text-[10.5px]"
            style={{ color: MUTED }}
          >
            <span>
              {p === pages.length - 1
                ? "برجاء مراجعة الكشف وإبلاغنا بأي ملاحظة، وإبلاغنا فورًا لو حد من الضيوف ما وصلش."
                : contact
                  ? `للتواصل ${contact}`
                  : ""}
            </span>
            <span className="tabular-nums">
              صفحة {p + 1} من {pages.length}
            </span>
          </div>
        </div>
      ))}
    </div>
  );
}

/** One page's pieces: every run of rows of a group becomes a table under its head. */
function Pieces({ pieces, brand }: { pieces: Piece[]; brand: string }) {
  const out: React.ReactNode[] = [];
  let i = 0;
  while (i < pieces.length) {
    const p = pieces[i]!;
    if (p.kind === "head") {
      const rows: Extract<Piece, { kind: "row" }>[] = [];
      let j = i + 1;
      while (j < pieces.length && pieces[j]!.kind === "row" && pieces[j]!.g === p.g) {
        rows.push(pieces[j] as Extract<Piece, { kind: "row" }>);
        j++;
      }
      out.push(<Group key={`h${i}`} g={p.g} more={p.more} rows={rows} brand={brand} />);
      i = j;
    } else if (p.kind === "total") {
      out.push(
        <div key={`t${i}`} className="mt-1.5 text-end text-[12px] font-bold">
          إجمالي التحصيل عند الوصول:{" "}
          <span className="tabular-nums" style={{ color: GOLD }}>
            {p.text}
          </span>
        </div>,
      );
      i++;
    } else {
      i++;
    }
  }
  return <>{out}</>;
}

function Group({
  g,
  more,
  rows,
  brand,
}: {
  g: ProviderGroup;
  more: boolean;
  rows: Extract<Piece, { kind: "row" }>[];
  brand: string;
}) {
  return (
    <section className="mt-5">
      <div className="mb-2 flex items-baseline justify-between">
        <div className="text-[16px] font-bold">
          {g.provider}{" "}
          <span className="text-[12px] font-normal" style={{ color: MUTED }}>
            (
            {typeLabel(g.type === "hotel_external" ? "hotel" : g.type, g.type === "hotel_external")}
            ){more ? " — تابع" : ""}
          </span>
        </div>
        {!more && (
          <div className="text-[12px]" style={{ color: MUTED }}>
            {g.rows.length} حجز · {g.rooms} {g.type.startsWith("hotel") ? "غرفة" : "فرد"}
          </div>
        )}
      </div>
      <table className="w-full border-collapse text-[12px] leading-snug">
        <thead>
          <tr style={{ background: brand, color: "#fff" }}>
            {HOTEL_HEAD.map((h) => (
              <th key={h} className="px-1.5 py-1.5 text-start text-[11px] font-semibold">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map(({ x, zebra }, k) => (
            <tr key={k} style={zebra ? { background: "#F4F6F5" } : undefined}>
              <td className="min-w-[130px] max-w-[180px] px-1.5 py-1 font-semibold">
                <div className="line-clamp-2">
                  <bdi>{x[0] || "—"}</bdi>
                </div>
              </td>
              <td className="whitespace-nowrap px-1.5 py-1 tabular-nums">{dateAr(x[1] ?? "")}</td>
              <td className="whitespace-nowrap px-1.5 py-1 tabular-nums">{dateAr(x[2] ?? "")}</td>
              <td className="px-1.5 py-1 text-center tabular-nums">{x[3]}</td>
              <td className="px-1.5 py-1 text-center tabular-nums">{x[4]}</td>
              <td className="max-w-[110px] px-1.5 py-1">
                <div className="line-clamp-2">{x[5]}</div>
              </td>
              <td className="px-1.5 py-1 text-center tabular-nums">{x[6]}</td>
              <td className="px-1.5 py-1 tabular-nums">{x[7]}</td>
              <td
                className="whitespace-nowrap px-1.5 py-1 font-bold tabular-nums"
                style={{ color: GOLD }}
              >
                {x[8]}
              </td>
              <td className="max-w-[140px] px-1.5 py-1 text-[11px]">
                <div className="line-clamp-2">{x[9]}</div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
