// The customer's voucher for the whole trip, shaped like a travel document: the traveller's name
// set large, the trip as a dated route with one ticket per service (its stub carries the
// confirmation), a QR, and a passport-style machine-readable strip at the foot.
import { useEffect, useState } from "react";
import { BedDouble, Bus, Landmark, MoonStar, Plane, Sailboat, Stamp, Ticket } from "lucide-react";
import { logoUrl, type Company } from "@/features/company/api";
import type { BookingDetail } from "@/features/hotel-bookings/api";
import { SERVICE_KINDS } from "@/features/hotel-bookings/model";
import { formatMoney } from "@/features/operations/model";
import { mealText, paperHotelPhone, receivers, serviceDetails, roomKids } from "./model";

const INK = "#18231F";
const MIST = "#EEF2F1";
const AMBER = "#A8661B";
const W = 794;

const dayParts = (d: string) => {
  const x = new Date(`${d}T00:00:00`);
  return {
    day: x.toLocaleDateString("ar-EG-u-nu-latn", { day: "numeric" }),
    month: x.toLocaleDateString("ar-EG", { month: "long" }),
    weekday: x.toLocaleDateString("ar-EG", { weekday: "long" }),
  };
};
const longDay = (d: string) =>
  new Date(`${d}T00:00:00`).toLocaleDateString("ar-EG", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  });

export const isConfirmed = (b: BookingDetail) =>
  (b.stage === "confirmed" || b.stage === "checked_in") && Boolean(b.hotel_confirmation_no);

const kindOf = (b: BookingDetail) =>
  b.kind === "service" ? (b.service?.kind ?? "other") : "hotel";
const ICON = {
  hotel: BedDouble,
  flight: Plane,
  transport: Bus,
  visa: Stamp,
  umrah: MoonStar,
  hajj: Landmark,
  daytrip: Sailboat,
} as const;
const kindLabel = (k: string) =>
  k === "hotel" ? "إقامة" : (SERVICE_KINDS[k as keyof typeof SERVICE_KINDS] ?? "خدمة");

/** Passport-style lines (A–Z, 0–9, <) — 44 characters each. */
export function mrz(
  refs: readonly string[],
  names: readonly string[],
  issued: string,
): [string, string] {
  const clean = (s: string) =>
    s
      .toUpperCase()
      .normalize("NFKD")
      .replace(/[^A-Z0-9 ]+/g, "")
      .trim()
      .replace(/\s+/g, "<");
  const pad = (s: string) => (s + "<".repeat(44)).slice(0, 44);
  const latin = names.find((n) => /[A-Za-z]/.test(n)) ?? "";
  const parts = clean(latin).split("<").filter(Boolean);
  const person =
    parts.length > 1
      ? `${parts.at(-1)}<<${parts.slice(0, -1).join("<")}`
      : (parts[0] ?? "TRAVELLER");
  return [
    pad(`VX<${refs.map(clean).join("<")}`),
    pad(`${person}<<${issued.replace(/-/g, "")}<${String(names.length).padStart(2, "0")}`),
  ];
}

function Qr({ text, size, color }: { text: string; size: number; color: string }) {
  const [src, setSrc] = useState("");
  useEffect(() => {
    let alive = true;
    void import("qrcode").then((q) =>
      q
        .toDataURL(text, { margin: 0, width: size * 2, color: { dark: color, light: "#ffffff" } })
        .then((u) => alive && setSrc(u))
        .catch(() => undefined),
    );
    return () => {
      alive = false;
    };
  }, [text, size, color]);
  return src ? (
    <img src={src} alt="" width={size} height={size} />
  ) : (
    <div style={{ width: size, height: size }} />
  );
}

function Ticketed({
  b,
  brand,
  last,
  prices,
}: {
  b: BookingDetail;
  brand: string;
  last: boolean;
  prices: boolean;
}) {
  const k = kindOf(b);
  const Icon = ICON[k as keyof typeof ICON] ?? Ticket;
  const ok = isConfirmed(b);
  const d = dayParts(b.check_in);
  const names = receivers(b);
  return (
    <div className="flex items-stretch gap-4">
      {/* the date on the route */}
      <div className="flex w-[78px] shrink-0 flex-col items-center pt-1">
        <div className="text-[30px] font-bold leading-none tabular-nums" style={{ color: brand }}>
          {d.day}
        </div>
        <div className="text-[13px] font-semibold">{d.month}</div>
        <div className="text-[11px] text-[#5E6B65]">{d.weekday}</div>
        {!last && (
          <div className="mt-2 w-[2px] flex-1 rounded-full" style={{ background: `${brand}30` }} />
        )}
      </div>
      {/* the ticket */}
      <div
        className="flex min-w-0 flex-1 overflow-hidden rounded-[14px] border"
        style={{ borderColor: `${brand}33` }}
      >
        <div className="min-w-0 flex-1 px-5 py-4">
          <div
            className="flex items-center gap-2 text-[12px] font-semibold"
            style={{ color: brand }}
          >
            <Icon className="size-4" /> {kindLabel(k)}
          </div>
          <div className="mt-0.5 flex items-baseline justify-between gap-3">
            <div className="min-w-0 text-[19px] font-bold leading-snug" dir="auto">
              {b.kind === "service" ? b.service?.title : b.hotel.name}
            </div>
            {prices && (
              <div className="shrink-0 text-[15px] font-bold tabular-nums" dir="ltr">
                {formatMoney(b.due, b.currency)}
              </div>
            )}
          </div>
          {b.kind === "service" ? (
            <div className="mt-2 grid grid-cols-2 gap-x-5 gap-y-1 text-[13px]">
              {serviceDetails(b).map(([lbl, v]) => (
                <div key={lbl} className="flex gap-1.5">
                  <span className="text-[#5E6B65]">{lbl}:</span>
                  <b className="font-semibold" dir="auto">
                    {v}
                  </b>
                </div>
              ))}
            </div>
          ) : (
            <div className="mt-2 space-y-1.5 text-[13px]">
              <div>
                من <b>{longDay(b.check_in)}</b> إلى <b>{longDay(b.check_out)}</b>{" "}
                <span className="text-[#5E6B65]">
                  ({b.nights} {b.nights === 1 ? "ليلة" : "ليالي"}، {mealText(b.meal_plan)})
                </span>
              </div>
              {b.rooms.map((r, i) => (
                <div key={i}>
                  <b>
                    {r.qty} {r.name}
                  </b>
                  {(r.guest_names ?? []).filter(Boolean).length > 0 && (
                    <span className="text-[#5E6B65]">
                      {": "}
                      {(r.guest_names ?? []).filter(Boolean).map((n, j) => (
                        <bdi key={j} className="me-2">
                          {n}
                        </bdi>
                      ))}
                    </span>
                  )}
                  {roomKids(r.child_ages).length > 0 && (
                    <span className="text-[#5E6B65]"> ({roomKids(r.child_ages).join("، ")})</span>
                  )}
                </div>
              ))}
              {(b.hotel.address || paperHotelPhone(b)) && (
                <div className="text-[12px] text-[#5E6B65]">
                  {b.hotel.address}
                  {b.hotel.address && paperHotelPhone(b) ? "، " : ""}
                  {paperHotelPhone(b) && <bdi dir="ltr">{paperHotelPhone(b)}</bdi>}
                </div>
              )}
            </div>
          )}
          {b.kind === "service" && names.length > 0 && (
            <div className="mt-2 text-[12.5px]">
              <span className="text-[#5E6B65]">الأسماء: </span>
              {names.map((n, j) => (
                <bdi key={j} className="me-3 font-semibold">
                  {n}
                </bdi>
              ))}
            </div>
          )}
        </div>
        {/* the stub, torn along the dotted line */}
        <div
          className="relative flex w-[150px] shrink-0 flex-col items-center justify-center gap-1 px-3 text-center"
          style={{
            background: ok ? `${brand}12` : "#FBF5EC",
            borderInlineStart: `2px dashed ${ok ? `${brand}55` : `${AMBER}66`}`,
          }}
        >
          <span
            className="absolute -top-2 size-4 rounded-full bg-white"
            style={{ insetInlineStart: -9 }}
          />
          <span
            className="absolute -bottom-2 size-4 rounded-full bg-white"
            style={{ insetInlineStart: -9 }}
          />
          {ok ? (
            <>
              <span className="text-[11px] text-[#5E6B65]">رقم التأكيد</span>
              <span className="break-all text-[17px] font-bold" dir="ltr" style={{ color: brand }}>
                {b.hotel_confirmation_no}
              </span>
            </>
          ) : (
            <>
              <span className="text-[13px] font-bold" style={{ color: AMBER }}>
                تحت التأكيد
              </span>
              <span className="text-[11px] text-[#5E6B65]">في انتظار التأكيد</span>
            </>
          )}
          <span className="mt-1 text-[10px] text-[#5E6B65]" dir="ltr">
            {b.ref}
          </span>
        </div>
      </div>
    </div>
  );
}

/** Total, paid and remaining per currency (currencies are never added together). */
export function voucherMoney(list: readonly BookingDetail[]) {
  const by: Record<string, { total: number; paid: number; remaining: number }> = {};
  for (const b of list) {
    const t = (by[b.currency] ??= { total: 0, paid: 0, remaining: 0 });
    t.total += b.due;
    t.paid += b.paid;
    t.remaining += b.outstanding;
  }
  return Object.entries(by).map(([currency, t]) => ({
    currency,
    total: Math.round(t.total * 100) / 100,
    paid: Math.round(t.paid * 100) / 100,
    remaining: Math.round(t.remaining * 100) / 100,
  }));
}

export function TripVoucherSheet({
  list,
  company,
  prices = true,
}: {
  list: readonly BookingDetail[];
  company: Company;
  /** price of each service and the trip's total (off when the voucher goes to a hotel / supplier) */
  prices?: boolean;
}) {
  const brand = company.brand_color || "#1F4A33";
  const trip = [...list].sort(
    (a, b) => a.check_in.localeCompare(b.check_in) || a.ref.localeCompare(b.ref),
  );
  const first = trip[0]!;
  const allOk = trip.every(isConfirmed);
  const logo = logoUrl(company.logo_path);
  const people = [
    ...new Set(
      trip
        .flatMap(receivers)
        .map((n) => n.trim())
        .filter(Boolean),
    ),
  ];
  const refs = trip.map((b) => b.ref);
  const [l1, l2] = mrz(refs, people, first.today);
  const contact = company.whatsapp || company.phone;
  const legal = [
    company.commercial_registration && `سجل تجاري ${company.commercial_registration}`,
    company.tax_id && `بطاقة ضريبية ${company.tax_id}`,
    company.tourism_license && `ترخيص سياحة ${company.tourism_license}`,
  ].filter(Boolean);
  const start = trip[0]!.check_in;
  const end = trip.reduce((m, b) => (b.check_out > m ? b.check_out : m), trip[0]!.check_out);

  return (
    <div
      dir="rtl"
      className="vx-paper relative bg-white"
      style={{ width: W, minHeight: 1123, color: INK }}
    >
      {/* top: company and the stamp */}
      <div className="flex items-center justify-between px-12 pt-10">
        <div className="flex items-center gap-3">
          {logo && (
            <img
              src={logo}
              alt=""
              className="size-12 rounded-xl object-contain"
              crossOrigin="anonymous"
            />
          )}
          <div>
            <div className="text-[18px] font-bold">{company.name}</div>
            {company.tagline && <div className="text-[12px] text-[#5E6B65]">{company.tagline}</div>}
          </div>
        </div>
        <div
          className="rotate-[-6deg] rounded-[10px] border-[2.5px] px-4 py-1.5 text-center"
          style={{ borderColor: allOk ? brand : AMBER, color: allOk ? brand : AMBER }}
        >
          <div className="text-[20px] font-extrabold leading-tight">
            {allOk ? "مؤكد" : "تحت التأكيد"}
          </div>
          <div className="text-[10px]">{allOk ? "كل الخدمات اتأكدت" : "فيه خدمات لسه بتتأكد"}</div>
        </div>
      </div>

      {/* the traveller */}
      <div
        className="mx-12 mt-8 flex items-end justify-between gap-6 border-b-[3px] pb-6"
        style={{ borderColor: brand }}
      >
        <div className="min-w-0">
          <div className="text-[13px] text-[#5E6B65]">فاوتشر رحلة</div>
          <div className="mt-1 text-[40px] font-extrabold leading-[1.1]" dir="auto">
            {first.customer.name}
          </div>
          <div className="mt-2 text-[14px]">
            من <b>{longDay(start)}</b> إلى <b>{longDay(end)}</b>
          </div>
          <div className="mt-1 text-[13px] text-[#5E6B65]">
            {trip.length === 1 ? "خدمة واحدة" : `${trip.length} خدمات`}، {people.length || "—"}{" "}
            مسافر، رقم الحجز <bdi dir="ltr">{refs.join(" / ")}</bdi>
          </div>
        </div>
        <div className="shrink-0 rounded-xl p-2" style={{ background: MIST }}>
          <Qr
            text={[company.name, refs.join(" "), first.customer.name, contact]
              .filter(Boolean)
              .join("\n")}
            size={92}
            color={INK}
          />
        </div>
      </div>

      {/* the route */}
      <div className="mx-12 mt-7 space-y-4">
        {trip.map((b, i) => (
          <Ticketed
            key={b.reservation_id}
            b={b}
            brand={brand}
            last={i === trip.length - 1}
            prices={prices}
          />
        ))}
      </div>

      {/* the price of the trip */}
      {prices && (
        <div
          className="mx-12 mt-6 overflow-hidden rounded-[14px] border"
          style={{ borderColor: `${brand}33` }}
        >
          {voucherMoney(trip).map((m) => (
            <div
              key={m.currency}
              className="flex items-center justify-between gap-6 px-5 py-3 [&+&]:border-t"
              style={{ borderColor: `${brand}22` }}
            >
              <div>
                <div className="text-[12px] text-[#5E6B65]">
                  إجمالي الرحلة{trip.length > 1 ? ` (${trip.length} خدمات)` : ""}
                </div>
                <div
                  className="text-[24px] font-extrabold tabular-nums"
                  dir="ltr"
                  style={{ color: brand }}
                >
                  {formatMoney(m.total, m.currency)}
                </div>
              </div>
              <div className="flex gap-6 text-[13px]">
                <div>
                  <div className="text-[#5E6B65]">المدفوع</div>
                  <b className="tabular-nums" dir="ltr">
                    {formatMoney(m.paid, m.currency)}
                  </b>
                </div>
                <div>
                  <div className="text-[#5E6B65]">
                    {m.remaining < 0 ? "زيادة للعميل" : "المتبقي"}
                  </div>
                  <b
                    className="tabular-nums"
                    dir="ltr"
                    style={{ color: m.remaining > 0 ? AMBER : undefined }}
                  >
                    {formatMoney(Math.abs(m.remaining), m.currency)}
                  </b>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* travellers */}
      {people.length > 0 && (
        <div className="mx-12 mt-7 rounded-[14px] px-5 py-4" style={{ background: MIST }}>
          <div className="mb-2 text-[13px] font-bold">المسافرين</div>
          <ol className="grid grid-cols-3 gap-x-4 gap-y-1 text-[13px]">
            {people.map((n, i) => (
              <li key={i} className="flex gap-1.5">
                <span className="text-[#5E6B65] tabular-nums">{i + 1}.</span>
                <bdi className="font-semibold">{n}</bdi>
              </li>
            ))}
          </ol>
        </div>
      )}

      {/* notes and contacts */}
      <div className="mx-12 mt-6 grid grid-cols-[1fr_auto] gap-6 pb-36 text-[12.5px]">
        <div className="whitespace-pre-line text-[#3F4B46]">
          {company.voucher_notes ||
            "اعرض الفاوتشر ده عند الوصول للفندق أو مقدّم الخدمة مع الباسبور أو البطاقة."}
        </div>
        <div className="text-end">
          {(contact || company.email) && <div className="text-[#5E6B65]">لأي مساعدة</div>}
          {contact && (
            <div className="text-[16px] font-bold" dir="ltr" style={{ color: brand }}>
              {contact}
            </div>
          )}
          {company.email && (
            <div dir="ltr" className="text-[#5E6B65]">
              {company.email}
            </div>
          )}
        </div>
      </div>

      {legal.length > 0 && (
        <div className="absolute inset-x-12 bottom-[118px] text-[11px] text-[#5E6B65]">
          {company.legal_name && <span className="me-2 font-semibold">{company.legal_name}</span>}
          {legal.join("، ")}
        </div>
      )}

      {/* passport-style strip */}
      <div className="absolute inset-x-0 bottom-0 px-12 pb-8 pt-4" style={{ background: MIST }}>
        <div
          dir="ltr"
          className="text-[17px] leading-[1.45] tracking-[0.18em]"
          style={{
            fontFamily:
              '"OCR-B", "OCR B", ui-monospace, "SFMono-Regular", Menlo, Consolas, monospace',
          }}
        >
          <div>{l1}</div>
          <div>{l2}</div>
        </div>
      </div>
    </div>
  );
}
