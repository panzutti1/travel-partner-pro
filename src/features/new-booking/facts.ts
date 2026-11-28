// «ملخص الحجز» in «إنشاء حجز»: every service in a few plain lines (hotel name, dates and nights, meal,
// rooms; flight route, dates, airline / flight no., tickets; …) so the agent reads the whole booking
// before pressing «احجز». Selling side only.
import { tripPickText } from "./trip";
import { MEAL_PLANS } from "@/features/operations/model";
import {
  addonsTotals,
  extNights,
  extRoomsText,
  NB_LABEL,
  transportTotals,
  type Line,
  type NbKind,
  type Pax,
} from "./model";

export const shortDay = (d: string) => {
  if (!d) return "";
  const t = Date.parse(`${d}T00:00:00Z`);
  if (!Number.isFinite(t)) return d;
  return new Date(t).toLocaleDateString("ar-EG-u-nu-latn", {
    weekday: "short",
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  });
};

const meal = (m: string) =>
  m ? MEAL_PLANS[(m in MEAL_PLANS ? m : "") as keyof typeof MEAL_PLANS] || m : "";
const join = (xs: (string | false | null | undefined)[], sep = " · ") =>
  xs.filter((x): x is string => Boolean(x && x.trim())).join(sep);
const stay = (a: string, b: string) => {
  const n = extNights(a, b);
  return a && b
    ? `${shortDay(a)} ← ${shortDay(b)}${n ? ` · ${n === 1 ? "ليلة واحدة" : n === 2 ? "ليلتين" : `${n} ليالي`}` : ""}`
    : "";
};
const count = (n: number, one: string, many: string) =>
  n > 0 ? `${n} ${n === 1 ? one : many}` : "";

export type LineFacts = { kind: string; title: string; rows: string[] };

/** `hotelName` = the contracted hotel's name (the line only keeps its id). */
export function lineFacts(l: Line, pax: readonly Pax[], hotelName = ""): LineFacts {
  if (l.type === "hotel" || l.type === "external_hotel") {
    const add = addonsTotals(l.addons);
    const extras = (l.addons?.extras ?? []).map((e) => e.name.trim()).filter(Boolean);
    const rooms =
      l.type === "hotel"
        ? join(
            l.rooms.filter((r) => r.qty > 0).map((r) => `${r.qty} × ${r.name}`),
            " + ",
          )
        : extRoomsText(l.rooms);
    const people =
      l.type === "hotel" ? Object.keys(l.assign).length : (l.pax ?? pax.map((p) => p.key)).length;
    return {
      kind: l.type === "hotel" ? "فندق" : "فندق خارجي",
      title: (l.type === "hotel" ? hotelName : l.hotelName).trim() || "لسه مااخترتش الفندق",
      rows: [
        stay(l.checkIn, l.checkOut),
        join([rooms, meal(l.meal)]),
        join([count(people, "فرد", "أفراد"), l.type === "external_hotel" ? l.city.trim() : ""]),
        extras.length ? `إضافات: ${extras.join("، ")}` : "",
        add.customerDiscount ? "فيه خصم للعميل" : "",
      ].filter(Boolean),
    };
  }
  const d = l.details;
  const seats = l.seatNames?.length ?? (l.pax ?? pax.map((p) => p.key)).length;
  const kind = NB_LABEL[l.kind as NbKind] ?? "خدمة";
  const route = join([d["from"], d["to"]], " ← ");
  const round = d["trip"] === "round";
  const title = l.source === "offer" ? l.title.trim() || kind : transportTotals(l).title || kind;
  if (l.kind === "flight") {
    const go = join([d["airline"], d["flight_no"], d["time"]], " ");
    const back = join(
      [d["return_airline"] || d["airline"], d["return_flight_no"], d["return_time"]],
      " ",
    );
    return {
      kind,
      title: route || title,
      rows: [
        join([round ? "ذهاب وعودة" : "ذهاب بس", d["class"]]),
        join([`ذهاب ${shortDay(l.date)}`, go]),
        round && d["return_date"] ? join([`عودة ${shortDay(d["return_date"])}`, back]) : "",
        join([count(seats, "تذكرة", "تذاكر"), d["baggage"] ? `شنطة ${d["baggage"]}` : ""]),
      ].filter(Boolean),
    };
  }
  if (l.kind === "transport") {
    return {
      kind,
      title: route || title,
      rows: [
        join([round ? "ذهاب وعودة" : "ذهاب بس", count(seats, "كرسي", "كراسي")]),
        join([
          `ذهاب ${shortDay(l.date)}`,
          d["go_place"] && `التحرك ${d["go_place"]}`,
          d["go_time"],
          d["go_arrive"] && `الوصول ${d["go_arrive"]}`,
        ]),
        round && d["return_date"]
          ? join([
              `عودة ${shortDay(d["return_date"])}`,
              d["back_place"] && `التحرك ${d["back_place"]}`,
              d["back_time"],
              d["back_arrive"] && `الوصول ${d["back_arrive"]}`,
            ])
          : "",
      ].filter(Boolean),
    };
  }
  if (l.kind === "visa") {
    return {
      kind,
      title: d["country"]?.trim() ? `تأشيرة ${d["country"].trim()}` : title,
      rows: [
        join([d["visa_type"], d["entries"], d["processing"]]),
        join([
          l.date ? `السفر ${shortDay(l.date)}` : "",
          d["ready_date"] ? `جاهزة ${shortDay(d["ready_date"])}` : "",
        ]),
        count(seats, "تأشيرة", "تأشيرات"),
      ].filter(Boolean),
    };
  }
  if (l.kind === "daytrip") {
    const pk = l.tripPick;
    const opt = l.offer?.trip?.options[pk?.option ?? 0]?.name ?? d["option"];
    const pickup = pk?.pickup || d["pickup"];
    return {
      kind,
      title: l.source === "offer" ? l.title.trim() || kind : (d["trip"] ?? "").trim() || kind,
      rows: [
        join([l.date ? shortDay(l.date) : "", opt, l.source === "offer" ? "" : d["destination"]]),
        pk ? tripPickText(pk) : (d["pax"] ?? ""),
        pickup ? `التحرك: ${pickup}${d["start_time"] && !pk ? ` ${d["start_time"]}` : ""}` : "",
      ].filter(Boolean),
    };
  }
  return {
    kind,
    title,
    rows: [
      join([l.date ? shortDay(l.date) : "", d["room"], d["option"]]),
      count(seats, "فرد", "أفراد"),
    ].filter(Boolean),
  };
}
