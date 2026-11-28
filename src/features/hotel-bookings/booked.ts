// «المحجوز»: what was booked, in plain lines, for the top of the booking file (every stage).
// Pure: selling-side details only — never costs or prices paid to the supplier.
import { MEAL_PLANS, dateAr } from "@/features/operations/model";
import type { BookingDetail } from "./api";
import { SERVICE_FIELDS, SERVICE_KINDS, type ServiceKindKey } from "./model";

export type Fact = { label: string; value: string; ltr?: boolean };
export type Booked = {
  facts: Fact[];
  /** rooms (hotel) — «2 × دبل» with the receivers */
  rooms: { label: string; names: string[] }[];
  /** travellers / seats (service) */
  names: string[];
  empty: number;
};

/** Details the booking forms keep besides SERVICE_FIELDS (prices and internal keys left out). */
const EXTRA: Record<string, { label: string; date?: boolean; ltr?: boolean }> = {
  seats: { label: "عدد الكراسي" },
  go_place: { label: "مكان التحرك (ذهاب)" },
  go_time: { label: "ميعاد التحرك (ذهاب)", ltr: true },
  go_arrive: { label: "مكان الوصول (ذهاب)" },
  back_place: { label: "مكان التحرك (عودة)" },
  back_time: { label: "ميعاد التحرك (عودة)", ltr: true },
  back_arrive: { label: "مكان الوصول (عودة)" },
  arrival_time: { label: "ساعة الوصول", ltr: true },
  return_flight_no: { label: "رحلة العودة", ltr: true },
  return_time: { label: "ساعة العودة", ltr: true },
  baggage: { label: "الشنط" },
  pnr: { label: "PNR", ltr: true },
  processing: { label: "مدة الاستخراج" },
  ready_date: { label: "جاهزة يوم", date: true },
  option: { label: "الاختيار" },
  stays: { label: "الإقامة" },
  papers_note: { label: "ملاحظة الأوراق" },
};
const TRIP: Record<string, string> = { one: "ذهاب بس", oneway: "ذهاب بس", round: "ذهاب وعودة" };

const isDate = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v);
const nightsWord = (n: number) => (n === 1 ? "ليلة" : n === 2 ? "ليلتين" : `${n} ليالي`);
const meal = (m: string) => MEAL_PLANS[m as keyof typeof MEAL_PLANS] ?? m;

export function bookedDetails(b: BookingDetail): Booked {
  const facts: Fact[] = [];
  const push = (label: string, value: string | null | undefined, ltr = false) => {
    const v = (value ?? "").trim();
    if (v) facts.push(ltr ? { label, value: v, ltr } : { label, value: v });
  };

  const addons = () => {
    const x = b.addons;
    if (!x) return;
    push("الإضافات", (x.extras ?? []).map((e) => e.name).join("، "));
    push("خصم للعميل", Number(x.customer_discount) > 0 ? String(x.customer_discount) : "");
    if (Number(x.customer_discount) > 0) push("سبب الخصم", x.customer_discount_reason ?? "");
  };

  if (b.kind === "hotel" || !b.service) {
    push("الفندق", b.hotel.name);
    push("العنوان", b.hotel.address);
    push("الدخول", dateAr(b.check_in));
    push("الخروج", dateAr(b.check_out));
    push("المدة", b.nights ? nightsWord(b.nights) : "");
    push("الوجبات", b.meal_plan ? meal(b.meal_plan) : "");
    const kids = b.children?.count ?? 0;
    push("الأطفال", kids ? String(kids) : "");
    push("رقم التأكيد", b.hotel_confirmation_no, true);
    push("تليفون الفندق", b.hotel.phone, true);
    const rooms = b.rooms
      .filter((r) => r.qty > 0)
      .map((r) => ({
        label: `${r.qty} × ${r.name}`,
        names: r.guest_names.map((n) => n.trim()).filter(Boolean),
      }));
    const empty = b.rooms.reduce(
      (a, r) => a + Math.max(0, r.qty - r.guest_names.filter((n) => n.trim()).length),
      0,
    );
    addons();
    return { facts, rooms, names: [], empty };
  }

  const s = b.service;
  const d = s.details ?? {};
  const kind = (s.kind in SERVICE_KINDS ? s.kind : "other") as ServiceKindKey;
  push("الخدمة", d["external"] ? "فندق خارجي" : SERVICE_KINDS[kind]);
  push("الوصف", s.title);
  push(kind === "hotel" ? "الدخول" : "التاريخ", dateAr(s.date));
  for (const f of SERVICE_FIELDS[kind]) {
    const v = (d[f.key] ?? "").trim();
    if (!v || (kind === "hotel" && f.key === "check_in")) continue;
    if (f.key === "trip") push(f.label, TRIP[v] ?? v);
    else if (f.key === "meal_plan") push(f.label, meal(v));
    else if (f.type === "date" || isDate(v)) push(f.label, dateAr(v));
    else push(f.label, v, Boolean(f.ltr));
  }
  for (const [k, e] of Object.entries(EXTRA)) {
    const v = (d[k] ?? "").trim();
    if (!v || facts.some((x) => x.label === e.label)) continue;
    push(e.label, e.date ? dateAr(v) : v, Boolean(e.ltr));
  }
  if (d["papers"]) push("الأوراق المطلوبة", d["papers"].split("|").filter(Boolean).join("، "));
  push("عدد الأفراد", s.persons ? String(s.persons) : "");
  push("المورد", s.supplier?.name);
  push("تليفون المورد", s.supplier?.phone, true);
  push("رقم التأكيد", b.hotel_confirmation_no, true);
  const names = s.guest_names.map((n) => n.trim()).filter(Boolean);
  addons();
  return { facts, rooms: [], names, empty: Math.max(0, s.persons - names.length) };
}
