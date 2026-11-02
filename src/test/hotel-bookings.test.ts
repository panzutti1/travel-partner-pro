import { describe, expect, it } from "vitest";
import {
  arrivalText,
  bookingTotal,
  daysUntil,
  fitNames,
  namesComplete,
  paymentKind,
  roomsText,
  tabOf,
} from "@/features/hotel-bookings/model";
import { sectionCounts } from "@/features/hotel-bookings/Pipeline";

describe("hotel booking helpers", () => {
  it("sizes receiver names to the number of rooms", () => {
    expect(fitNames(["أحمد"], 3)).toEqual(["أحمد", "", ""]);
    expect(fitNames(["a", "b", "c"], 2)).toEqual(["a", "b"]);
    expect(fitNames(undefined, 0)).toEqual([]);
  });

  it("requires a non-empty name for every room", () => {
    expect(namesComplete([{ qty: 2, guest_names: ["a", "b"] }])).toBe(true);
    expect(namesComplete([{ qty: 2, guest_names: ["a", " "] }])).toBe(false);
    expect(namesComplete([{ qty: 2, guest_names: ["a"] }])).toBe(false);
    expect(namesComplete([{ qty: 0, guest_names: [] }])).toBe(true);
  });

  it("totals rooms × price for the whole stay (same figures as the database test)", () => {
    // 2 DBL × 2 nights × 1000 + 1 TBL × 2 nights × 1500 = 7000
    expect(
      bookingTotal([
        { qty: 2, unitTotal: 2000 },
        { qty: 1, unitTotal: 3000 },
        { qty: 0, unitTotal: null },
      ]),
    ).toBe(7000);
    expect(
      roomsText([
        { name: "دبل", qty: 2 },
        { name: "تربل", qty: 1 },
      ]),
    ).toBe("2 × دبل · 1 × تربل");
  });

  it("cashbox payments take a receiver, accounts take a transfer number", () => {
    expect(paymentKind("cashbox")).toBe("cash");
    expect(paymentKind("bank")).toBe("transfer");
    expect(paymentKind("wallet")).toBe("transfer");
  });

  it("describes the arrival day", () => {
    expect(daysUntil("2026-10-27", "2026-10-30")).toBe(3);
    expect(arrivalText("2026-10-27", "2026-10-27")).toBe("الوصول اليوم");
    expect(arrivalText("2026-10-27", "2026-10-28")).toBe("الوصول غدًا");
    expect(arrivalText("2026-10-27", "2026-10-25")).toBe("وصل منذ 2 يوم");
  });

  it("maps board sections to tabs and counts open work", () => {
    expect(tabOf("done")).toBe("done");
    expect(tabOf("cancelled")).toBe("cancelled");
    expect(tabOf("refund")).toBe("refund");
    const rows = ["awaiting", "awaiting", "done", "refund", "cancelled"].map((section, i) => ({
      section,
      stage: section === "cancelled" ? "cancelled" : "confirmed",
      reservation_id: `r${i}`,
      ref: `R${i}`,
      currency: "EGP",
      due: 0,
      paid: 0,
      outstanding: 0,
    }));
    const c = sectionCounts(rows as never);
    expect(c.awaiting).toBe(2);
    expect(c.confirmed).toBe(0);
    expect(c.refund).toBe(1);
    expect(c.done).toBe(0);
  });
});

import {
  kindWords,
  sectionLabel,
  serviceLine,
  serviceSummary,
} from "@/features/hotel-bookings/model";

describe("service bookings wording", () => {
  it("speaks of the supplier and «تنفيذ الخدمة» for services, the hotel for stays", () => {
    expect(kindWords("service").doneStep).toBe("تنفيذ الخدمة");
    expect(kindWords("hotel").doneStep).toBe("تسكين");
    expect(sectionLabel("hotel", "service")).toBe("تأكيد من المورد");
    expect(sectionLabel("checkin", "service")).toBe("تنفيذ الخدمة");
  });

  it("summarises what a supplier offers and what was booked", () => {
    const base = { title: "", countries: [], route_from: "", route_to: "" };
    expect(serviceLine({ ...base, kind: "visa", countries: ["السعودية", "تركيا"] })).toBe(
      "السعودية، تركيا",
    );
    expect(
      serviceLine({ ...base, kind: "transport", route_from: "القاهرة", route_to: "الغردقة" }),
    ).toBe("القاهرة ← الغردقة");
    expect(serviceLine({ ...base, kind: "flight", title: "داخلي" })).toBe("داخلي");
    expect(serviceSummary("transport", { from: "القاهرة", to: "الغردقة", time: "08:00" })).toBe(
      "القاهرة ← الغردقة · 08:00",
    );
    expect(serviceSummary("visa", { country: "تركيا" })).toBe("تركيا");
  });
});
