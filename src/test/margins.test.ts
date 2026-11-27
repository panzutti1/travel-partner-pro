import { belowIssues, marginIssue, newPax } from "@/features/new-booking/model";
import { emptyExternal } from "@/features/new-booking/HotelLineCard";
import { describe, expect, it } from "vitest";
import {
  changedItems,
  marginUnit,
  readAmount,
  readRules,
  requiredProfit,
} from "@/features/margins/model";

describe("minimum profit on outside services", () => {
  it("counts hotels per person per night, others per person, other per booking", () => {
    expect(marginUnit("hotel")).toBe("room_night");
    expect(marginUnit("flight")).toBe("person");
    expect(marginUnit("transport")).toBe("person");
    expect(marginUnit("other")).toBe("booking");
    expect(requiredProfit({ amount: 100, unit: "room_night" }, 2, 3)).toBe(600);
    expect(requiredProfit({ amount: 50, unit: "person" }, 3, 9)).toBe(150);
    expect(requiredProfit({ amount: 300, unit: "booking" }, 5, 5)).toBe(300);
  });

  it("reads amounts, Arabic digits too", () => {
    expect(readAmount("")).toBe(0);
    expect(readAmount("٢٠٠")).toBe(200);
    expect(readAmount("1,500.5")).toBe(1500.5);
    expect(readAmount("-5")).toBeNull();
    expect(readAmount("abc")).toBeNull();
  });

  it("fills every kind and sends only what changed", () => {
    const r = readRules({ can_edit: true, items: [{ kind: "hotel", amount: "100" }] });
    expect(r.items).toHaveLength(8);
    expect(r.items[0]).toMatchObject({ kind: "hotel", amount: 100, unit: "room_night" });
    expect(changedItems(r.items, { hotel: "100", visa: "50" })).toEqual([
      { kind: "visa", amount: 50 },
    ]);
    expect(() => changedItems(r.items, { visa: "x" })).toThrow(/تأشيرات/);
  });
});

describe("the page checks the minimum profit as the price is typed (owner 2026-11-19)", () => {
  const ext = {
    ...emptyExternal(1, { checkIn: "2026-12-03", checkOut: "2026-12-05", currency: "EGP" }),
    hotelName: "Sea View",
    rooms: [{ key: 2, room: "دبل", qty: 2, cost: "1000", sell: "1050" }],
  };
  const pax = [newPax({ name: "أحمد" })];

  it("outside hotel: per room per night (people don't count)", () => {
    // profit 2 rooms × 2 nights × 50 = 200; need 100 × 2 rooms × 2 nights = 400, whatever the people
    expect(
      marginIssue(ext, [...pax, newPax({ name: "منى" }), newPax({ name: "سارة" })], { hotel: 100 }),
    ).toContain("زوّد البيع 200");
    const m = marginIssue(ext, pax, { hotel: 100 });
    expect(m).toContain("زوّد البيع 200");
    // no profit figures on booking screens (owner 2026-11-27)
    expect(m).not.toContain("المكسب");
    expect(belowIssues([ext], pax, { hotel: 100 })).toHaveLength(1);
    // the price raised enough: nothing left to approve
    const ok = { ...ext, rooms: [{ ...ext.rooms[0]!, sell: "1100" }] };
    expect(marginIssue(ok, pax, { hotel: 100 })).toBeNull();
    expect(belowIssues([ok], pax, { hotel: 100 })).toEqual([]);
  });

  it("no rule, another currency or an offer: nothing on the page", () => {
    expect(marginIssue(ext, pax, {})).toBeNull();
    expect(marginIssue({ ...ext, currency: "USD" }, pax, { hotel: 100 })).toBeNull();
  });
});
