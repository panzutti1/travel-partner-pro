import { describe, expect, it } from "vitest";
import {
  allKeys,
  emptyKeys,
  keysCount,
  keysProblem,
  readKeys,
  typedKeys,
} from "@/features/customers/key-contacts";
import { EMPTY_EXTRA, extraKeys, extraPayload, extraProblem } from "@/features/customers/create";

describe("key contacts (المدير العام · مسؤول الحجوزات · المحاسب)", () => {
  it("nothing typed = nothing sent, and fine", () => {
    expect(typedKeys(emptyKeys())).toBe(null);
    expect(keysProblem(emptyKeys())).toBe("");
    expect(keysCount(emptyKeys())).toBe(0);
  });
  it("sends only the people typed, trimmed", () => {
    const k = emptyKeys();
    k.gm = { name: " أ. هشام ", phone: "" };
    k.accountant = { name: "", phone: " 0100 111 2222 " };
    expect(typedKeys(k)).toEqual({
      gm: { name: "أ. هشام", phone: "" },
      accountant: { name: "", phone: "0100 111 2222" },
    });
    expect(keysCount(k)).toBe(2);
  });
  it("editing sends every role so an emptied one is cleared", () => {
    const k = emptyKeys();
    k.reservations_head = { name: "منى", phone: "01222333444" };
    expect(Object.keys(allKeys(k))).toEqual(["gm", "reservations_head", "accountant"]);
    expect(allKeys(k).gm).toEqual({ name: "", phone: "" });
  });
  it("a short phone is refused by the person's title", () => {
    const k = emptyKeys();
    k.accountant = { name: "سامي", phone: "123" };
    expect(keysProblem(k)).toBe("رقم المحاسب مش صحيح");
  });
  it("reads the server's answer, missing parts empty", () => {
    expect(readKeys({ gm: { name: "x", phone: "1" } }).accountant).toEqual({ name: "", phone: "" });
    expect(readKeys(null).gm.name).toBe("");
  });
});

describe("a new customer's extra data", () => {
  const x = { ...EMPTY_EXTRA, gm_name: "أ. هشام", gm_phone: "01001112222", acc_phone: "12" };
  it("companies / authorities carry the three people, individuals never", () => {
    expect(extraKeys("company", x).gm).toEqual({ name: "أ. هشام", phone: "01001112222" });
    expect(extraKeys("individual", x).gm).toEqual({ name: "", phone: "" });
    expect(extraPayload("individual", x)).toEqual({});
    expect(extraPayload("authority", x).gm_name).toBe("أ. هشام");
  });
  it("a bad phone of one of them stops the form", () => {
    expect(extraProblem("company", x)).toBe("رقم المحاسب مش صحيح");
    expect(extraProblem("individual", x)).toBe("");
  });
});
