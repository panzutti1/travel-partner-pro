// The official voucher (owner, 2026-11-15): A4 pages in the company's identity, one layout per
// voucher kind, Arabic (RTL) or English. Content flows over as many pages as it needs; every page
// carries the voucher number, the company's legal line and «page x of y». Never shows money.
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { OffscreenStage } from "@/components/app/OffscreenStage";
import { logoUrl, type Company } from "@/features/company/api";
import {
  KIND_TITLE,
  STATUS,
  TERM_KEYS,
  TERM_TITLE,
  allNames,
  boardText,
  dateText,
  dateTimeText,
  detailRows,
  guestTotals,
  label,
  linesOf,
  num,
  roomName,
  roomRows,
  roomsCount,
  roomsSummary,
  serviceNames,
  str,
  verifyUrl,
  voucherNumber,
  type Lang,
  type VExtras,
  type VLine,
  type Voucher,
  type VoucherKind,
} from "./model";

export const PAGE_W = 794;
export const PAGE_H = 1123;
const PAD_X = 52;
const TOP = 44;
const FOOT = 74;
const RUN_HEAD = 58;

const INK = "#16202A";
const MUTED = "#5D6773";
const RULE = "#DCE1E6";
const PANEL = "#F4F6F8";

// ---------------------------------------------------------------------------------------------
// small parts

function Qr({ text, size }: { text: string; size: number }) {
  const [src, setSrc] = useState("");
  useEffect(() => {
    let alive = true;
    if (!text) return;
    void import("qrcode").then((q) =>
      q
        .toDataURL(text, { margin: 0, width: size * 3, color: { dark: INK, light: "#ffffff" } })
        .then((u) => alive && setSrc(u))
        .catch(() => undefined),
    );
    return () => {
      alive = false;
    };
  }, [text, size]);
  return src ? (
    <img src={src} alt="" width={size} height={size} />
  ) : (
    <div style={{ width: size, height: size, background: PANEL }} />
  );
}

function SectionTitle({ children, brand }: { children: ReactNode; brand: string }) {
  return (
    <div className="mb-2.5 flex items-center gap-3">
      <div className="text-[13px] font-bold tracking-wide" style={{ color: brand }}>
        {children}
      </div>
      <div className="h-px flex-1" style={{ background: RULE }} />
    </div>
  );
}

/** label over value, the basic cell of every section */
function Field({ k, v, wide, ltr }: { k: string; v: ReactNode; wide?: boolean; ltr?: boolean }) {
  return (
    <div className={wide ? "col-span-2" : undefined}>
      <div className="text-[10.5px]" style={{ color: MUTED }}>
        {k}
      </div>
      <div className="text-[13px] font-semibold leading-snug">
        {v === "" || v == null ? (
          "—"
        ) : ltr ? (
          <bdi dir="ltr">{v}</bdi>
        ) : typeof v === "string" ? (
          <bdi>{v}</bdi>
        ) : (
          v
        )}
      </div>
    </div>
  );
}

function Grid({ children, cols = 4 }: { children: ReactNode; cols?: number }) {
  return (
    <div
      className="grid gap-x-5 gap-y-3 rounded-[6px] border px-4 py-3"
      style={{ borderColor: RULE, gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}
    >
      {children}
    </div>
  );
}

function Para({ k, v }: { k: string; v: string }) {
  if (!v.trim()) return null;
  return (
    <div className="mt-2.5">
      <div className="text-[10.5px] font-semibold" style={{ color: MUTED }}>
        {k}
      </div>
      <div className="whitespace-pre-line text-[12.5px] leading-relaxed">
        <bdi>{v}</bdi>
      </div>
    </div>
  );
}

function Names({ names, lang }: { names: string[]; lang: Lang }) {
  if (!names.length) return null;
  return (
    <div className="mt-2.5">
      <div className="text-[10.5px] font-semibold" style={{ color: MUTED }}>
        {label("names", lang)}
      </div>
      <ol className="mt-1 grid grid-cols-3 gap-x-4 gap-y-0.5 text-[12.5px]">
        {names.map((n, i) => (
          <li key={i} className="flex gap-1.5">
            <span className="tabular-nums" style={{ color: MUTED }}>
              {i + 1}.
            </span>
            <bdi className="font-medium">{n}</bdi>
          </li>
        ))}
      </ol>
    </div>
  );
}

const time = (t: string) => (t && /^\d{1,2}:\d{2}/.test(t) ? t.slice(0, 5) : t);
const dateAt = (d: string | null | undefined, t: string, lang: Lang) =>
  `${dateText(d, lang)}${t ? ` · ${time(t)}` : ""}`;

// ---------------------------------------------------------------------------------------------
// the service blocks (each returns one or more blocks so long tables can break between pages)

type Block = { key: string; node: ReactNode };

function hotelBlocks(
  l: VLine,
  x: VExtras,
  lang: Lang,
  brand: string,
  i: number,
  many: boolean,
): Block[] {
  const h = l.hotel;
  const rows = roomRows(l.rooms, lang);
  const out: Block[] = [];
  out.push({
    key: `h${i}`,
    node: (
      <div>
        <SectionTitle brand={brand}>
          {many ? `${i + 1}. ` : ""}
          {lang === "ar" ? "الإقامة" : "Accommodation"}
        </SectionTitle>
        <div className="mb-3 flex items-baseline justify-between gap-4">
          <div className="min-w-0">
            <div className="text-[19px] font-bold leading-tight">
              <bdi>{h?.name ?? "—"}</bdi>
              {h?.stars ? (
                <span className="ms-2 text-[12px] font-medium" style={{ color: MUTED }}>
                  {"★".repeat(Math.min(7, h.stars))}
                </span>
              ) : null}
            </div>
            <div className="mt-0.5 text-[12px]" style={{ color: MUTED }}>
              <bdi>{[h?.address, h?.city].filter(Boolean).join("، ") || "—"}</bdi>
              {h?.phone ? (
                <>
                  {"  ·  "}
                  {label("phone", lang)} <bdi dir="ltr">{h.phone}</bdi>
                </>
              ) : null}
            </div>
          </div>
          <div className="shrink-0 text-end">
            <div className="text-[10.5px]" style={{ color: MUTED }}>
              {label("confirmation", lang)}
            </div>
            <div className="text-[15px] font-bold" dir="ltr">
              {l.confirmation_no || "—"}
            </div>
          </div>
        </div>
        <Grid cols={5}>
          <Field k={label("checkIn", lang)} v={dateAt(l.start, h?.check_in_time ?? "", lang)} />
          <Field k={label("checkOut", lang)} v={dateAt(l.end, h?.check_out_time ?? "", lang)} />
          <Field k={label("nights", lang)} v={num(l.nights)} />
          <Field
            k={`${label("rooms", lang)}${l.rooms.length ? ` (${num(roomsCount(l.rooms))})` : ""}`}
            v={
              l.rooms.length ? (
                <span className="block">
                  {l.rooms.map((r, k) => (
                    <span key={k} className="block">
                      <bdi>{`${r.qty} × ${roomName(r, lang)}`}</bdi>
                    </span>
                  ))}
                </span>
              ) : (
                roomsSummary(l, lang)
              )
            }
          />
          <Field k={label("board", lang)} v={boardText(l.meal_plan, lang)} />
        </Grid>
      </div>
    ),
  });
  // room-by-room allocation, in chunks so a big group breaks cleanly between pages
  const CH = 14;
  for (let s = 0; s < rows.length; s += CH) {
    const part = rows.slice(s, s + CH);
    out.push({
      key: `h${i}r${s}`,
      node: (
        <div>
          {s === 0 && (
            <div className="mb-1.5 text-[11px] font-semibold" style={{ color: MUTED }}>
              {label("roomAllocation", lang)}
            </div>
          )}
          <table className="w-full border-collapse text-[12px]">
            <thead>
              <tr style={{ background: PANEL }}>
                {[
                  label("room", lang),
                  label("roomType", lang),
                  label("guests", lang),
                  label("children", lang),
                  label("notes", lang),
                ].map((t, k) => (
                  <th
                    key={k}
                    className="border px-2.5 py-1.5 text-start text-[10.5px] font-semibold"
                    style={{
                      borderColor: RULE,
                      color: MUTED,
                      width: k === 0 ? 46 : k === 3 ? 92 : undefined,
                    }}
                  >
                    {t}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {part.map((r) => (
                <tr key={r.no}>
                  <td className="border px-2.5 py-1.5 tabular-nums" style={{ borderColor: RULE }}>
                    {r.no}
                  </td>
                  <td className="border px-2.5 py-1.5" style={{ borderColor: RULE }}>
                    {r.room}
                  </td>
                  <td className="border px-2.5 py-1.5 font-medium" style={{ borderColor: RULE }}>
                    <bdi>{r.guests || "—"}</bdi>
                  </td>
                  <td className="border px-2.5 py-1.5 tabular-nums" style={{ borderColor: RULE }}>
                    {r.kids.length
                      ? `${r.kids.length} (${r.kids.join(lang === "ar" ? "، " : ", ")})`
                      : "—"}
                  </td>
                  <td className="border px-2.5 py-1.5" style={{ borderColor: RULE }}>
                    <bdi>{r.notes || ""}</bdi>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ),
    });
  }
  const included = l.included.join(lang === "ar" ? "، " : ", ");
  if (included || str(x.special_requests) || str(x.instructions))
    out.push({
      key: `h${i}x`,
      node: (
        <div>
          <Para k={label("included", lang)} v={included} />
          {!many && <Para k={label("specialRequests", lang)} v={str(x.special_requests)} />}
          {!many && <Para k={label("hotelInstructions", lang)} v={str(x.instructions)} />}
        </div>
      ),
    });
  return out;
}

const detail = (l: VLine, k: string) => str(l.service?.details?.[k]);
/** «from → to»; the arrow follows the script of the place names, not the voucher's language */
const routeText = (from: string, to: string) =>
  [from, to].filter(Boolean).join(/[\u0600-\u06FF]/.test(from + to) ? " ← " : " → ");

function transportBlocks(
  l: VLine,
  x: VExtras,
  lang: Lang,
  brand: string,
  i: number,
  many: boolean,
  airport: boolean,
): Block[] {
  const d = l.service?.details ?? {};
  const round = str(d["trip"]) === "round";
  const names = serviceNames(l);
  const flightNo = detail(l, "flight_no");
  const provider = l.service?.provider;
  return [
    {
      key: `t${i}`,
      node: (
        <div>
          <SectionTitle brand={brand}>
            {many ? `${i + 1}. ` : ""}
            {airport
              ? lang === "ar"
                ? "استقبال وتوصيل"
                : "Transfer"
              : lang === "ar"
                ? "النقل"
                : "Transportation"}
          </SectionTitle>
          <div className="mb-3 flex items-baseline justify-between gap-4">
            <div className="text-[17px] font-bold">
              <bdi>{routeText(detail(l, "from"), detail(l, "to")) || l.service?.title || "—"}</bdi>
            </div>
            <div className="shrink-0 text-end">
              <div className="text-[10.5px]" style={{ color: MUTED }}>
                {label("confirmation", lang)}
              </div>
              <div className="text-[15px] font-bold" dir="ltr">
                {l.confirmation_no || "—"}
              </div>
            </div>
          </div>
          <Grid cols={4}>
            <Field
              k={label("pickup", lang)}
              v={detail(l, "go_place") || str(x.meeting_point) || detail(l, "from")}
            />
            <Field k={label("dropoff", lang)} v={detail(l, "go_arrive") || detail(l, "to")} />
            <Field
              k={label("pickupTime", lang)}
              v={dateAt(l.start, detail(l, "go_time") || detail(l, "time"), lang)}
            />
            <Field
              k={label("passengers", lang)}
              v={num(l.service?.persons ?? (l.adults + l.children || null))}
            />
            <Field k={label("vehicle", lang)} v={str(x.vehicle) || detail(l, "vehicle_type")} />
            {detail(l, "class") && <Field k={label("serviceClass", lang)} v={detail(l, "class")} />}
            {(detail(l, "driver_name") || detail(l, "driver_phone")) && (
              <Field
                k={label("driver", lang)}
                v={
                  <span>
                    <bdi>{detail(l, "driver_name")}</bdi>
                    {detail(l, "driver_name") && detail(l, "driver_phone") ? " · " : ""}
                    {detail(l, "driver_phone") && <bdi dir="ltr">{detail(l, "driver_phone")}</bdi>}
                  </span>
                }
              />
            )}
            {detail(l, "supervisor_phone") && (
              <Field k={label("supervisor", lang)} v={detail(l, "supervisor_phone")} ltr />
            )}
            <Field k={label("luggage", lang)} v={str(x.luggage)} />
            <Field k={label("flight", lang)} v={flightNo} ltr />
            <Field k={label("meetingPoint", lang)} v={str(x.meeting_point)} />
            {round && (
              <Field
                wide
                k={label("returnTrip", lang)}
                v={`${dateAt(detail(l, "return_date") || l.end, detail(l, "back_time"), lang)}${
                  detail(l, "back_place") || detail(l, "back_arrive")
                    ? ` · ${[detail(l, "back_place") || detail(l, "to"), detail(l, "back_arrive") || detail(l, "from")]
                        .filter(Boolean)
                        .join(" ← ")}`
                    : ""
                }`}
              />
            )}
            {provider && (
              <Field
                wide={!round}
                k={label("provider", lang)}
                v={
                  <span>
                    <bdi>{provider.name}</bdi>
                    {provider.phone ? (
                      <>
                        {" · "}
                        <bdi dir="ltr">{provider.phone}</bdi>
                      </>
                    ) : null}
                  </span>
                }
              />
            )}
          </Grid>
          <Names names={names} lang={lang} />
          {!many && <Para k={label("specialRequests", lang)} v={str(x.special_requests)} />}
          {!many && <Para k={label("instructions", lang)} v={str(x.instructions)} />}
        </div>
      ),
    },
  ];
}

function tourBlocks(
  l: VLine,
  x: VExtras,
  lang: Lang,
  brand: string,
  i: number,
  many: boolean,
  kind: VoucherKind,
): Block[] {
  const names = serviceNames(l);
  const provider = l.service?.provider;
  return [
    {
      key: `a${i}`,
      node: (
        <div>
          <SectionTitle brand={brand}>
            {many ? `${i + 1}. ` : ""}
            {kind === "tour"
              ? lang === "ar"
                ? "الرحلة"
                : "Tour & Excursion"
              : lang === "ar"
                ? "النشاط"
                : "Activity"}
          </SectionTitle>
          <div className="mb-3 flex items-baseline justify-between gap-4">
            <div className="text-[17px] font-bold">
              <bdi>{l.service?.title || "—"}</bdi>
            </div>
            <div className="shrink-0 text-end">
              <div className="text-[10.5px]" style={{ color: MUTED }}>
                {label("confirmation", lang)}
              </div>
              <div className="text-[15px] font-bold" dir="ltr">
                {l.confirmation_no || "—"}
              </div>
            </div>
          </div>
          <Grid cols={4}>
            <Field k={label("serviceDate", lang)} v={dateText(l.start, lang)} />
            <Field
              k={label("startTime", lang)}
              v={
                str(x.start_time) ||
                detail(l, "pickup_time") ||
                detail(l, "start_time") ||
                detail(l, "time")
              }
            />
            <Field k={label("duration", lang)} v={str(x.duration) || detail(l, "duration")} />
            <Field k={label("backTime", lang)} v={detail(l, "end_time")} />
            <Field k={label("tripPlace", lang)} v={detail(l, "destination")} />
            <Field
              k={label("participants", lang)}
              v={num(l.service?.persons ?? (l.adults + l.children || null))}
            />
            <Field
              wide
              k={label("meetingPoint", lang)}
              v={str(x.meeting_point) || detail(l, "pickup") || detail(l, "meeting_point")}
            />
            <Field
              wide
              k={label("operator", lang)}
              v={
                str(x.guide) ||
                (provider ? `${provider.name}${provider.phone ? ` · ${provider.phone}` : ""}` : "")
              }
            />
          </Grid>
          <Para k={label("tripAbout", lang)} v={detail(l, "description")} />
          <Para
            k={label("included", lang)}
            v={
              str(x.included) ||
              l.included.join(lang === "ar" ? "، " : ", ") ||
              detail(l, "includes")
            }
          />
          <Para k={label("excluded", lang)} v={str(x.excluded) || detail(l, "excludes")} />
          <Names names={names} lang={lang} />
          {!many && <Para k={label("instructions", lang)} v={str(x.instructions)} />}
        </div>
      ),
    },
  ];
}

function serviceBlocks(
  l: VLine,
  x: VExtras,
  lang: Lang,
  brand: string,
  i: number,
  many: boolean,
): Block[] {
  const rows = detailRows(l.service?.details ?? {}, lang, ["from", "to"]);
  const route = routeText(detail(l, "from"), detail(l, "to"));
  return [
    {
      key: `s${i}`,
      node: (
        <div>
          <SectionTitle brand={brand}>
            {many ? `${i + 1}. ` : ""}
            {label("service", lang)}
          </SectionTitle>
          <div className="mb-3 flex items-baseline justify-between gap-4">
            <div className="min-w-0">
              <div className="text-[17px] font-bold">
                <bdi>{l.service?.title || "—"}</bdi>
              </div>
              {route && (
                <div className="text-[12px]" style={{ color: MUTED }}>
                  <bdi>{route}</bdi>
                </div>
              )}
            </div>
            <div className="shrink-0 text-end">
              <div className="text-[10.5px]" style={{ color: MUTED }}>
                {label("confirmation", lang)}
              </div>
              <div className="text-[15px] font-bold" dir="ltr">
                {l.confirmation_no || "—"}
              </div>
            </div>
          </div>
          <Grid cols={4}>
            <Field k={label("serviceDate", lang)} v={dateText(l.start, lang)} />
            {l.end && l.end !== l.start ? (
              <Field k={label("checkOut", lang)} v={dateText(l.end, lang)} />
            ) : null}
            <Field k={label("participants", lang)} v={num(l.service?.persons ?? null)} />
            {rows.map(([k, v]) => (
              <Field key={k} k={k} v={v} wide={v.length > 28} />
            ))}
          </Grid>
          <Names names={serviceNames(l)} lang={lang} />
          {!many && <Para k={label("specialRequests", lang)} v={str(x.special_requests)} />}
          {!many && <Para k={label("instructions", lang)} v={str(x.instructions)} />}
        </div>
      ),
    },
  ];
}

/** The voucher kind a single line is drawn with inside a package. */
function lineKind(l: VLine): VoucherKind {
  if (l.booking_kind === "hotel" || l.service_kind === "hotel") return "hotel";
  if (l.service_kind === "transport") return "transport";
  if (l.service_kind === "transfer") return "transfer";
  return "service";
}

function lineBlocks(
  l: VLine,
  kind: VoucherKind,
  x: VExtras,
  lang: Lang,
  brand: string,
  i: number,
  many: boolean,
) {
  switch (kind) {
    case "hotel":
      return hotelBlocks(l, x, lang, brand, i, many);
    case "transport":
      return transportBlocks(l, x, lang, brand, i, many, false);
    case "transfer":
      return transportBlocks(l, x, lang, brand, i, many, true);
    case "tour":
    case "activity":
      return tourBlocks(l, x, lang, brand, i, many, kind);
    default:
      return serviceBlocks(l, x, lang, brand, i, many);
  }
}

// ---------------------------------------------------------------------------------------------
// the page frame

type Props = {
  voucher: Voucher;
  company: Company;
  emergency?: string;
  /** a preview that has not been issued yet */
  draft?: boolean;
  /** collects the page nodes (for the PDF) */
  pagesRef?: (nodes: HTMLDivElement[]) => void;
  /** origin used in the QR (defaults to this site) */
  origin?: string;
};

function Letterhead({
  v,
  company,
  lang,
  brand,
}: {
  v: Voucher;
  company: Company;
  lang: Lang;
  brand: string;
}) {
  const logo = logoUrl(company.logo_path);
  // the voucher shows no booking status (owner, 2026-11-16) — only «ملغي» on a cancelled one
  const trade = lang === "en" ? company.name_en || company.name : company.name;
  const other = lang === "en" ? company.name : company.name_en;
  const contact = [
    company.phone,
    company.whatsapp && company.whatsapp !== company.phone ? company.whatsapp : "",
  ]
    .filter(Boolean)
    .join(" / ");
  return (
    <div>
      <div className="flex items-start justify-between gap-6">
        <div className="flex min-w-0 items-start gap-3">
          {logo && (
            <img
              src={logo}
              alt=""
              crossOrigin="anonymous"
              className="size-14 shrink-0 object-contain"
            />
          )}
          <div className="min-w-0">
            <div className="text-[17px] font-bold leading-tight">{trade}</div>
            {other && other !== trade && (
              <div className="text-[11.5px]" style={{ color: MUTED }}>
                <bdi>{other}</bdi>
              </div>
            )}
            {company.legal_name && (
              <div className="text-[11px]" style={{ color: MUTED }}>
                <bdi>{company.legal_name}</bdi>
              </div>
            )}
            <div className="mt-1 space-y-px text-[10.5px] leading-snug" style={{ color: MUTED }}>
              {company.address && (
                <div>
                  <bdi>{company.address}</bdi>
                </div>
              )}
              <div dir="ltr" className={lang === "ar" ? "text-end" : undefined}>
                {[contact, company.email, company.website].filter(Boolean).join("  ·  ")}
              </div>
            </div>
          </div>
        </div>
        <div className="shrink-0 text-end">
          <div
            className="text-[10px] font-semibold uppercase tracking-[0.12em]"
            style={{ color: MUTED }}
          >
            {lang === "ar" ? "مستند رسمي" : "Official document"}
          </div>
          <div className="text-[20px] font-bold leading-tight" style={{ color: brand }}>
            {KIND_TITLE[v.kind][lang]}
          </div>
        </div>
      </div>
      <div className="mt-4 h-[3px] w-full" style={{ background: brand }} />
    </div>
  );
}

function MetaBand({ v, lang, qr }: { v: Voucher; lang: Lang; qr: string }) {
  const lines = linesOf(v);
  const refs = [...new Set(lines.map((l) => l.ref))].join(" / ");
  const conf = lines.length === 1 ? lines[0]!.confirmation_no : "";
  return (
    <div className="mt-4 flex items-stretch gap-5">
      <div
        className="grid flex-1 grid-cols-2 gap-x-5 gap-y-3 rounded-[6px] px-4 py-3"
        style={{ background: PANEL }}
      >
        <Field k={label("voucherNo", lang)} v={voucherNumber(v, lang)} ltr />
        <Field k={label("bookingRef", lang)} v={refs || v.ref || "—"} ltr />
        <Field k={label("issued", lang)} v={v.issued_at ? dateTimeText(v.issued_at, lang) : "—"} />
        <Field
          k={label("confirmation", lang)}
          v={conf || (lines.length > 1 ? (lang === "ar" ? "في كل خدمة" : "See each service") : "—")}
          ltr={!!conf}
        />
      </div>
      <div
        className="flex w-[118px] shrink-0 flex-col items-center justify-center rounded-[6px] border px-2 py-2"
        style={{ borderColor: RULE }}
      >
        <Qr text={qr} size={84} />
        <div className="mt-1 text-center text-[9px] leading-tight" style={{ color: MUTED }}>
          {label("verify", lang)}
        </div>
      </div>
    </div>
  );
}

function GuestBlock({ v, lang, brand }: { v: Voucher; lang: Lang; brand: string }) {
  const lines = linesOf(v);
  const t = guestTotals(lines);
  const lead = v.lead_guest || lines[0]?.lead_guest || "";
  const phone = v.extras.show_phone ? (lines[0]?.customer.phone ?? "") : "";
  const names = allNames(lines);
  // the customer (a company or a person) shows too when it isn't the receiver himself
  const client = (lines[0]?.customer.name ?? "").trim();
  const showClient = client !== "" && client !== lead.trim();
  return (
    <div>
      <SectionTitle brand={brand}>{label("guestInfo", lang)}</SectionTitle>
      <Grid cols={4}>
        <Field
          wide
          k={label("leadGuest", lang)}
          v={<bdi className="text-[15px]">{lead || "—"}</bdi>}
        />
        {showClient ? <Field wide k={label("client", lang)} v={<bdi>{client}</bdi>} /> : null}
        <Field k={label("nationality", lang)} v={str(v.extras.nationality)} />
        <Field k={label("totalGuests", lang)} v={num(t.total || names.length || null)} />
        <Field k={label("adults", lang)} v={num(t.adults || null)} />
        <Field
          k={label("children", lang)}
          v={
            t.children
              ? `${num(t.children)}${t.ages.length ? ` (${label("ages", lang)}: ${t.ages.join(lang === "ar" ? "، " : ", ")})` : ""}`
              : "0"
          }
        />
        {phone ? <Field k={label("contact", lang)} v={phone} ltr /> : null}
      </Grid>
    </div>
  );
}

function PackageNotes({ v, lang }: { v: Voucher; lang: Lang }) {
  const x = v.extras;
  if (!str(x.special_requests) && !str(x.instructions)) return null;
  return (
    <div>
      <Para k={label("specialRequests", lang)} v={str(x.special_requests)} />
      <Para k={label("instructions", lang)} v={str(x.instructions)} />
    </div>
  );
}

function termBlocks(v: Voucher, lang: Lang, brand: string, emergency: string): Block[] {
  const items = TERM_KEYS.map((k) => [k, str(v.terms[k])] as const).filter(([, t]) => t);
  const out: Block[] = [];
  if (items.length || emergency)
    out.push({
      key: "terms-h",
      node: <SectionTitle brand={brand}>{label("terms", lang)}</SectionTitle>,
    });
  items.forEach(([k, t], i) =>
    out.push({
      key: `term-${k}`,
      node: (
        <div className="flex gap-2.5 text-[11.5px] leading-relaxed">
          <span className="w-4 shrink-0 tabular-nums" style={{ color: MUTED }}>
            {i + 1}.
          </span>
          <div>
            <span className="font-semibold">{TERM_TITLE[k][lang]}: </span>
            <span style={{ color: "#2C3640" }}>{t}</span>
          </div>
        </div>
      ),
    }),
  );
  return out;
}

function Footer({
  v,
  company,
  lang,
  page,
  pages,
  emergency,
}: {
  v: Voucher;
  company: Company;
  lang: Lang;
  page: number;
  pages: number;
  emergency: string;
}) {
  const legal = [
    company.commercial_registration &&
      `${lang === "ar" ? "سجل تجاري" : "C.R."} ${company.commercial_registration}`,
    company.tax_id && `${lang === "ar" ? "بطاقة ضريبية" : "Tax ID"} ${company.tax_id}`,
    company.tourism_license &&
      `${lang === "ar" ? "ترخيص سياحة" : "Tourism licence"} ${company.tourism_license}`,
  ].filter(Boolean);
  return (
    <div className="absolute inset-x-0 bottom-0" style={{ height: FOOT, paddingInline: PAD_X }}>
      <div className="h-px w-full" style={{ background: RULE }} />
      <div
        className="flex items-start justify-between gap-6 pt-2.5 text-[10px] leading-snug"
        style={{ color: MUTED }}
      >
        <div className="min-w-0">
          {emergency && (
            <div className="font-semibold" style={{ color: INK }}>
              {label("emergency", lang)}: <bdi dir="ltr">{emergency}</bdi>
            </div>
          )}
          <div>
            <bdi>{[company.legal_name, ...legal].filter(Boolean).join("  ·  ")}</bdi>
          </div>
          {v.version > 1 && <div>{label("replaces", lang)}</div>}
        </div>
        <div className="shrink-0 text-end">
          <div dir="ltr">{voucherNumber(v, lang)}</div>
          <div>
            {label("page", lang)} {page} {label("of", lang)} {pages}
          </div>
        </div>
      </div>
    </div>
  );
}

function RunningHead({
  v,
  company,
  lang,
  brand,
}: {
  v: Voucher;
  company: Company;
  lang: Lang;
  brand: string;
}) {
  return (
    <div
      className="flex items-center justify-between border-b-2 pb-2"
      style={{ borderColor: brand }}
    >
      <div className="text-[13px] font-bold">
        {lang === "en" ? company.name_en || company.name : company.name}
      </div>
      <div className="text-[12px]" style={{ color: MUTED }}>
        {KIND_TITLE[v.kind][lang]} · <bdi dir="ltr">{voucherNumber(v, lang)}</bdi> ·{" "}
        {label("continued", lang)}
      </div>
    </div>
  );
}

function Watermark({ text, tone }: { text: string; tone: string }) {
  return (
    <div className="pointer-events-none absolute inset-0 flex items-center justify-center overflow-hidden">
      <div
        className="rotate-[-28deg] select-none whitespace-nowrap text-[120px] font-black"
        style={{ color: tone, opacity: 0.08, letterSpacing: "0.04em" }}
      >
        {text}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// the voucher

/** Every block of the voucher, in reading order (the letterhead is page 1's frame). */
export function voucherBlocks(v: Voucher, lang: Lang, brand: string, emergency: string): Block[] {
  const lines = linesOf(v);
  const many = v.kind === "package" || lines.length > 1;
  const blocks: Block[] = [{ key: "guests", node: <GuestBlock v={v} lang={lang} brand={brand} /> }];
  lines.forEach((l, i) => {
    const kind = many ? lineKind(l) : v.kind;
    blocks.push(...lineBlocks(l, kind, v.extras, lang, brand, i, many));
  });
  if (many) blocks.push({ key: "pk", node: <PackageNotes v={v} lang={lang} /> });
  blocks.push(...termBlocks(v, lang, brand, emergency));
  return blocks;
}

const GAP = 18;

/** Splits measured blocks into pages: page 1 has the letterhead, later pages a running head. */
export function paginate(heights: number[], first: number, rest: number): number[][] {
  const pages: number[][] = [[]];
  let left = first;
  heights.forEach((h, i) => {
    const need = h + (pages.at(-1)!.length ? GAP : 0);
    if (need > left && pages.at(-1)!.length) {
      pages.push([]);
      left = rest;
      left -= h;
    } else left -= need;
    pages.at(-1)!.push(i);
  });
  return pages;
}

export function VoucherSheet({
  voucher: v,
  company,
  emergency = "",
  draft,
  pagesRef,
  origin,
}: Props) {
  const lang = v.lang;
  const brand = company.brand_color || "#1F4A33";
  const qr = verifyUrl(v.token, origin);
  const blocks = voucherBlocks(
    v,
    lang,
    brand,
    emergency || company.whatsapp || company.phone || "",
  );
  const measure = useRef<HTMLDivElement>(null);
  const head = useRef<HTMLDivElement>(null);
  const pageEls = useRef<HTMLDivElement[]>([]);
  const [pages, setPages] = useState<number[][]>([blocks.map((_, i) => i)]);
  const sig =
    blocks.map((b) => b.key).join("|") +
    JSON.stringify([v.extras, v.terms, v.status, lang, v.data]);

  useLayoutEffect(() => {
    const box = measure.current;
    if (!box) return;
    const run = () => {
      const hs = Array.from(box.children).map((c) => (c as HTMLElement).offsetHeight);
      const headH = head.current?.offsetHeight ?? 260;
      const body = PAGE_H - TOP - FOOT - 18;
      setPages(paginate(hs, body - headH - 22, body - RUN_HEAD));
    };
    run();
    // fonts and images change heights once they arrive
    void document.fonts?.ready.then(run);
    const t = setTimeout(run, 400);
    return () => clearTimeout(t);
  }, [sig]);

  useEffect(() => {
    pagesRef?.(pageEls.current.slice(0, pages.length));
  }, [pages, pagesRef]);

  const total = pages.length;
  const mark =
    v.status === "cancelled"
      ? { text: lang === "ar" ? "ملغي" : "CANCELLED", tone: STATUS.cancelled.tone }
      : draft
        ? { text: lang === "ar" ? "مسودة" : "DRAFT", tone: MUTED }
        : null;

  return (
    <div dir={lang === "ar" ? "rtl" : "ltr"} lang={lang} style={{ color: INK }}>
      {/* invisible measuring column */}
      <OffscreenStage width={PAGE_W - 2 * PAD_X}>
        <div className="vx-paper" dir={lang === "ar" ? "rtl" : "ltr"} style={{ color: INK }}>
          <div ref={head}>
            <Letterhead v={v} company={company} lang={lang} brand={brand} />
            <MetaBand v={v} lang={lang} qr={qr} />
          </div>
          <div ref={measure}>
            {blocks.map((b) => (
              <div key={b.key}>{b.node}</div>
            ))}
          </div>
        </div>
      </OffscreenStage>

      <div className="flex flex-col items-center gap-6">
        {pages.map((idx, p) => (
          <div
            key={p}
            ref={(el) => {
              if (el) pageEls.current[p] = el;
            }}
            className="vx-paper relative overflow-hidden bg-white shadow-sm"
            style={{ width: PAGE_W, height: PAGE_H, paddingInline: PAD_X, paddingTop: TOP }}
          >
            {mark && <Watermark text={mark.text} tone={mark.tone} />}
            {p === 0 ? (
              <>
                <Letterhead v={v} company={company} lang={lang} brand={brand} />
                <MetaBand v={v} lang={lang} qr={qr} />
                {v.status === "cancelled" && (
                  <div
                    className="mt-3 rounded-[6px] px-3 py-2 text-[12.5px] font-bold text-white"
                    style={{ background: STATUS.cancelled.tone }}
                  >
                    {label("cancelledNote", lang)}
                    {v.cancel_reason ? ` — ${v.cancel_reason}` : ""}
                  </div>
                )}
                <div className="h-[22px]" />
              </>
            ) : (
              <div style={{ height: RUN_HEAD }}>
                <RunningHead v={v} company={company} lang={lang} brand={brand} />
              </div>
            )}
            <div className="flex flex-col" style={{ gap: GAP }}>
              {idx.map((i) => (
                <div key={blocks[i]!.key}>{blocks[i]!.node}</div>
              ))}
            </div>
            <Footer
              v={v}
              company={company}
              lang={lang}
              page={p + 1}
              pages={total}
              emergency={emergency || company.whatsapp || company.phone || ""}
            />
          </div>
        ))}
      </div>
    </div>
  );
}
