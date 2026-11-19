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
    expect(marginUnit("hotel")).toBe("person_night");
    expect(marginUnit("flight")).toBe("person");
    expect(marginUnit("transport")).toBe("person");
    expect(marginUnit("other")).toBe("booking");
    expect(requiredProfit({ amount: 100, unit: "person_night" }, 2, 3)).toBe(600);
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
    expect(r.items[0]).toMatchObject({ kind: "hotel", amount: 100, unit: "person_night" });
    expect(changedItems(r.items, { hotel: "100", visa: "50" })).toEqual([
      { kind: "visa", amount: 50 },
    ]);
    expect(() => changedItems(r.items, { visa: "x" })).toThrow(/تأشيرات/);
  });
});
