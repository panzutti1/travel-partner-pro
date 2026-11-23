import { describe, expect, it } from "vitest";
import {
  customerKindLabel,
  sameParty,
  serviceKindLabel,
  sheetLines,
  supplierAndService,
  type ManifestRow,
} from "@/features/manifest/model";

const base: ManifestRow = {
  reservation_id: "r1",
  ref: "R1",
  group_id: null,
  kind: "hotel",
  stage: "confirmed",
  service_kind: "hotel",
  external: false,
  provider_id: "h1",
  provider: "رواية ان اكوا بارك",
  provider_phone: null,
  supplier: "رواية اكوا بارك",
  city: "",
  title: "رواية ان اكوا بارك",
  start: "2026-11-23",
  end: "2026-11-26",
  nights: 3,
  meal_plan: "FB",
  details: {},
  persons: null,
  names: null,
  rooms: [
    { code: "DBL", name: "دبل", qty: 2, guest_names: ["أحمد", "منى"] },
    { code: "TRP", name: "تربل", qty: 1, guest_names: ["أحمد"] },
  ],
  confirmation_no: "",
  notes: "",
  customer: "شركة النيل",
  customer_phone: null,
  customer_mode: "cash",
  customer_kind: "company",
  currency: "EGP",
  due: 1,
  paid: 1,
  outstanding: 0,
  at_hotel: 0,
  at_hotel_recorded: false,
  on_arrival: 0,
  arrival_account: null,
  checked_in_at: null,
  no_show_at: null,
  no_show_note: "",
  created_by_name: null,
};

describe("manifest sheet rows (owner 2026-11-23)", () => {
  it("one row per guest and room type, same booking number", () => {
    const l = sheetLines(base);
    expect(l.map((x) => [x.guest, x.type, x.count])).toEqual([
      ["أحمد", "دبل", 1],
      ["منى", "دبل", 1],
      ["أحمد", "تربل", 1],
    ]);
    expect(l.map((x) => x.first)).toEqual([true, false, false]);
    expect(l[1]!.units).toEqual([{ code: "DBL", name: "دبل", idx: 1 }]);
  });

  it("the same guest in two rooms of one type is one row with count 2", () => {
    const r = {
      ...base,
      rooms: [
        { code: "DBL", name: "دبل", qty: 2, guest_names: ["أحمد", "أحمد"] },
        { code: "SGL", name: "سنجل", qty: 1, guest_names: ["منى"] },
      ],
    };
    expect(sheetLines(r).map((x) => [x.guest, x.type, x.count])).toEqual([
      ["أحمد", "دبل", 2],
      ["منى", "سنجل", 1],
    ]);
  });

  it("everything under one name stays one row", () => {
    const r = {
      ...base,
      rooms: [
        { code: "DBL", name: "دبل", qty: 2, guest_names: ["أحمد", "أحمد"] },
        { code: "TRP", name: "تربل", qty: 1, guest_names: ["أحمد"] },
      ],
    };
    const l = sheetLines(r);
    expect(l).toHaveLength(1);
    expect(l[0]).toMatchObject({ guest: "أحمد", count: 3, unit: "غرفة", type: "2 دبل + 1 تربل" });
    expect(l[0]!.units).toHaveLength(3);
  });

  it("services: a row per named traveller, unnamed seats together", () => {
    const bus: ManifestRow = {
      ...base,
      kind: "service",
      service_kind: "transport",
      rooms: null,
      persons: 3,
      names: ["سعيد", "هالة"],
      details: { trip: "round" },
    };
    const l = sheetLines(bus);
    expect(l.map((x) => [x.guest, x.count, x.unit])).toEqual([
      ["سعيد", 1, "كرسي"],
      ["هالة", 1, "كرسي"],
      ["", 1, "كرسي"],
    ]);
    expect(l[0]!.type).toBe("ذهاب وعودة");
  });

  it("supplier is empty when bought direct, the intermediary otherwise", () => {
    expect(supplierAndService(base)).toEqual({ supplier: "", service: "رواية ان اكوا بارك" });
    expect(sameParty("Tolip El Galala Demo (مورد)", "Tolip El Galala Demo")).toBe(true);
    expect(
      supplierAndService({ ...base, provider: "فندق شرم", supplier: "شركة النيل للفنادق" }),
    ).toEqual({ supplier: "شركة النيل للفنادق", service: "فندق شرم" });
    const outside = { ...base, kind: "service" as const, external: true };
    expect(
      supplierAndService({ ...outside, details: { channel: "intermediary" }, supplier: "وسيط" })
        .supplier,
    ).toBe("وسيط");
    expect(
      supplierAndService({ ...outside, details: { channel: "direct" }, supplier: "x" }).supplier,
    ).toBe("");
    expect(serviceKindLabel(outside)).toBe("فندق");
  });

  it("customer kind", () => {
    expect(customerKindLabel(base)).toBe("شركة");
    expect(customerKindLabel({ customer_kind: "authority" })).toBe("هيئة");
    expect(customerKindLabel({ customer_kind: "individual" })).toBe("فرد");
  });
});
