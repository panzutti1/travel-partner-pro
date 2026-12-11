import { describe, expect, it } from "vitest";
import {
  cleanSlug,
  offerPriceForm,
  offerPricePayload,
  requestPrefill,
  requestSummary,
  splitRequestRooms,
  waNumber,
  type WebRequest,
} from "@/features/website/model";
import { newPax, nextKey } from "@/features/new-booking/model";
import { emptyHotel } from "@/features/new-booking/HotelLineCard";
import type { Offer } from "@/features/new-booking/api";

const req = (p: Partial<WebRequest>): WebRequest =>
  ({
    id: "r1",
    ref: "WR-26-00001",
    status: "new",
    kind: "hotel",
    item_title: "Jaz",
    offer_kind: null,
    accommodation_id: "h1",
    offer_id: null,
    company_name: "شركة النيل",
    contact_name: "أحمد",
    phone: "01001234567",
    email: "",
    lang: "ar",
    details: {},
    quoted: {},
    party_id: null,
    party_name: null,
    assigned_to: null,
    assigned_name: null,
    assigned_at: null,
    reservation_id: null,
    reservation_ref: null,
    reject_reason: null,
    created_at: "2026-11-17T10:00:00Z",
    events: [],
    ...p,
  }) as WebRequest;

describe("website helpers", () => {
  it("cleans slugs and WhatsApp numbers", () => {
    expect(cleanSlug("  Jaz Little-Venice!! 2 ")).toBe("jaz-little-venice-2");
    expect(cleanSlug("فندق")).toBe("");
    expect(waNumber("010 0123 4567")).toBe("201001234567");
    expect(waNumber("+966 50 123 4567")).toBe("966501234567");
  });

  it("summarises a hotel request", () => {
    const r = req({
      details: {
        nights: 3,
        rooms: [
          { room_type_id: "d", name: "دبل", qty: 2, total: 100 },
          { room_type_id: "t", name: "تربل", qty: 1, total: 50 },
        ],
        adults: 4,
        children: [5],
      },
    });
    expect(requestSummary(r)).toBe("3 ليالي · 2 دبل + 1 تربل · 4 كبار + 1 أطفال (5)");
  });

  it("prefills «إنشاء حجز» from a hotel request", () => {
    const r = req({
      details: {
        check_in: "2026-12-01",
        check_out: "2026-12-04",
        meal_plan: "HB",
        currency: "EGP",
        rooms: [{ room_type_id: "d", name: "دبل", qty: 2, total: null }],
        adults: 3,
        children: [7],
        notes: "دور عالي",
      },
    });
    const p = requestPrefill(r, [{ id: "d", name: "دبل", code: "DBL", occupancy: 2 }], {
      pax: newPax,
      hotel: emptyHotel,
      key: nextKey,
    });
    expect(p.pax.map((x) => [x.name, x.type, x.age])).toEqual([
      ["أحمد", "adult", ""],
      ["", "adult", ""],
      ["", "adult", ""],
      ["", "child", "7"],
    ]);
    expect(p.line).toMatchObject({
      hotelId: "h1",
      checkIn: "2026-12-01",
      checkOut: "2026-12-04",
      meal: "HB",
      rooms: [{ id: "d", code: "DBL", occupancy: 2, qty: 2 }],
    });
    expect(p.notes).toContain("WR-26-00001");
    expect(p.notes).toContain("دور عالي");
  });

  it("offer requests prefill the people only", () => {
    const r = req({
      kind: "offer",
      accommodation_id: null,
      details: { option_name: "5 نجوم", double: 2, child: 1 },
    });
    const p = requestPrefill(r, [], { pax: newPax, hotel: emptyHotel, key: nextKey });
    expect(p.line).toBeNull();
    expect(p.pax.filter((x) => x.type === "child")).toHaveLength(1);
    expect(requestSummary(r)).toBe("5 نجوم · 2 دبل + 1 أطفال");
  });

  it("builds B2B offer prices by kind", () => {
    const umrah = {
      kind: "umrah",
      program: { options: [{ name: "اقتصادي" }, { name: "5 نجوم" }] },
      trip: null,
    } as unknown as Offer;
    const f = offerPriceForm(umrah, { options: [{ double: 9000 }], child: 4000 });
    expect(f.options[0]?.values).toEqual({ double: "9000" });
    f.options[1]!.values = { quad: "12000", triple: "" };
    expect(offerPricePayload("umrah", f)).toEqual({
      options: [{ double: 9000 }, { quad: 12000 }],
      child: 4000,
    });

    const trip = {
      kind: "daytrip",
      program: null,
      trip: {
        options: [
          { name: "باص", per: "person" },
          { name: "يخت خاص", per: "booking" },
        ],
      },
    } as unknown as Offer;
    const t = offerPriceForm(trip, null);
    t.options[0]!.values = { adult: "800", infant: "0" };
    t.options[1]!.values = { group: "15000", adult: "1" };
    expect(offerPricePayload("daytrip", t)).toEqual({
      options: [{ adult: 800, infant: 0 }, { group: 15000 }],
    });

    const visa = { kind: "visa", program: null, trip: null } as unknown as Offer;
    expect(offerPricePayload("visa", { ...offerPriceForm(visa, null), price: "2500" })).toEqual({
      price: 2500,
    });
    expect(offerPricePayload("visa", offerPriceForm(visa, null))).toEqual({});
  });
});

describe("standalone website pricing: booking-request rooms", () => {
  it("keeps system room types and sets site-only rooms aside", () => {
    const rooms = [
      { room_type_id: "sys-1", name: "ثنائية", qty: 2 },
      { room_type_id: "site-9", name: "جناح الموقع", qty: 1 },
    ];
    const r = splitRequestRooms(rooms, [{ id: "sys-1" }]);
    expect(r.known.map((x) => x.room_type_id)).toEqual(["sys-1"]);
    expect(r.siteOnly.map((x) => x.name)).toEqual(["جناح الموقع"]);
  });
});
