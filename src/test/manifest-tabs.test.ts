import { describe, expect, it } from "vitest";
import {
  FLIGHT_HEAD,
  HOTEL_HEAD,
  TRANSPORT_HEAD,
  inPhases,
  inTab,
  rowWords,
  supplierSheet,
  tabOf,
  transportLines,
  type ManifestRow,
} from "@/features/manifest/model";

const row = (p: Partial<ManifestRow>) =>
  ({
    reservation_id: "r1",
    ref: "R26-00800",
    kind: "service",
    stage: "checked_in",
    service_kind: "transport",
    external: false,
    start: "2026-11-25",
    end: "2026-11-25",
    nights: 0,
    details: {},
    names: [],
    rooms: null,
    notes: "",
    customer: "شركة النيل",
    customer_phone: "01000000101",
    ...p,
  }) as unknown as ManifestRow;

describe("manifest tabs by kind (owner 2026-11-25)", () => {
  it("puts every booking under its kind", () => {
    expect(tabOf(row({ kind: "hotel", service_kind: "" }))).toBe("hotel");
    expect(tabOf(row({ external: true, service_kind: "hotel" }))).toBe("hotel");
    expect(tabOf(row({ service_kind: "transport" }))).toBe("transport");
    expect(tabOf(row({ service_kind: "flight" }))).toBe("flight");
    expect(tabOf(row({ service_kind: "daytrip" }))).toBe("trip");
    expect(tabOf(row({ service_kind: "visa" }))).toBe("visa");
    expect(tabOf(row({ service_kind: "umrah" }))).toBe("pilgrim");
    expect(tabOf(row({ service_kind: "hajj" }))).toBe("pilgrim");
    expect(inTab(row({ service_kind: "other" }), "all")).toBe(true);
    expect(inTab(row({ service_kind: "other" }), "transport")).toBe(false);
  });

  it("a ride / flight / visa / day trip goes straight to «اتنفذت»; umrah stays «قيد التنفيذ» until it ends", () => {
    const today = "2026-11-25";
    expect(inPhases(row({ service_kind: "transport" }), today)).toEqual(["done"]);
    expect(inPhases(row({ service_kind: "visa", end: "2026-12-10" }), today)).toEqual(["done"]);
    expect(inPhases(row({ service_kind: "umrah", end: "2026-12-05" }), today)).toEqual(["running"]);
    expect(inPhases(row({ service_kind: "umrah", end: "2026-11-20" }), today)).toEqual(["done"]);
  });

  it("speaks the kind's words — the same marks underneath", () => {
    expect(rowWords(row({ service_kind: "transport" })).act).toBe("ركب");
    expect(rowWords(row({ service_kind: "flight" })).act).toBe("سافر");
    expect(rowWords(row({ service_kind: "daytrip" })).act).toBe("حضر");
    expect(rowWords(row({ service_kind: "visa" })).act).toBe("اتسلمت");
    expect(rowWords(row({ kind: "hotel", service_kind: "" })).act).toBe("تم التسكين");
    expect(rowWords(row({ service_kind: "transport" })).start).toBe("الذهاب");
  });

  it("gives each supplier its own sheet: seats with the driver for transport", () => {
    expect(supplierSheet("hotel").head).toBe(HOTEL_HEAD);
    expect(supplierSheet("flight").head).toBe(FLIGHT_HEAD);
    expect(supplierSheet("transport").head).toBe(TRANSPORT_HEAD);
    const lines = transportLines(
      row({
        names: ["أحمد", "منى"],
        persons: 2,
        details: {
          from: "القاهرة",
          to: "الغردقة",
          class: "VIP",
          go_place: "التحرير",
          go_time: "06:00",
          driver_name: "حسن",
          driver_phone: "01112223334",
          supervisor_phone: "01005556667",
        },
      }),
    );
    expect(lines).toHaveLength(2);
    expect(lines[0]![0]).toBe("أحمد");
    expect(lines[0]![4]).toBe("القاهرة ← الغردقة");
    expect(lines[0]![6]).toBe("VIP");
    expect(lines[0]![7]).toBe("التحرك التحرير 06:00");
    expect(lines[0]![8]).toContain("حسن 01112223334");
    expect(lines[1]![8]).toBe("");
  });
});

describe("papers we send: guest, else customer, else our company (owner 2026-12-05)", () => {
  const ours = { name: "Location Travel", phone: "0100" };
  it("no guest name → the customer; no customer either → our company", () => {
    const hotel = row({ kind: "hotel", service_kind: "", rooms: null });
    expect(supplierSheet("hotel", ours).lines(hotel)[0]![0]).toBe("شركة النيل");
    expect(supplierSheet("hotel", ours).lines({ ...hotel, customer: "" })[0]![0]).toBe(
      "Location Travel",
    );
    const ride = supplierSheet("transport", ours).lines(row({ customer: "" }))[0]!;
    expect(ride[0]).toBe("Location Travel");
    expect(ride[1]).toBe("0100");
    expect(supplierSheet("transport", ours).lines(row({ names: ["أحمد"] }))[0]![0]).toBe("أحمد");
  });
});
