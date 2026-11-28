import { describe, expect, it } from "vitest";
import { manifestBreakdown, type ManifestRow } from "@/features/manifest/model";

const row = (p: Partial<ManifestRow>) =>
  ({ reservation_id: "r", kind: "service", service_kind: "", external: false, nights: 0, details: {}, title: "", ...p }) as ManifestRow;
const unit = (name: string, n: number) => Array.from({ length: n }, (_, idx) => ({ code: name, name, idx }));

describe("manifest breakdown under the table", () => {
  it("hotels: rooms, room-nights and rooms by type", () => {
    const b = manifestBreakdown([
      { r: row({ reservation_id: "a", kind: "hotel", nights: 2 }), l: { count: 3, type: "", units: [...unit("دبل", 2), ...unit("تربل", 1)] } },
      { r: row({ reservation_id: "b", kind: "hotel", nights: 3 }), l: { count: 1, type: "", units: unit("دبل", 1) } },
    ]);
    expect(b).toEqual([
      { tab: "hotel", label: "الفنادق", summary: "4 غرفة · 9 ليلة غرفة · 2 حجوزات", parts: ["3 دبل", "1 تربل"] },
    ]);
  });

  it("services by route / country, a round trip's return counted once", () => {
    const go = row({ reservation_id: "t", service_kind: "transport", details: { from: "القاهرة", to: "الغردقة", trip: "round" } });
    const b = manifestBreakdown([
      { r: go, l: { count: 4, type: "", units: [] } },
      { r: { ...go, leg: "return" }, l: { count: 4, type: "", units: [] } },
      { r: row({ reservation_id: "v", service_kind: "visa", details: { country: "السعودية" } }), l: { count: 2, type: "", units: [] } },
    ]);
    expect(b.map((x) => [x.label, x.summary, x.parts])).toEqual([
      ["النقل", "4 كرسي · 1 حجز", ["القاهرة ← الغردقة (ذهاب وعودة): 4 كرسي"]],
      ["التأشيرات", "2 تأشيرة · 1 حجز", ["السعودية: 2 تأشيرة"]],
    ]);
  });
});
