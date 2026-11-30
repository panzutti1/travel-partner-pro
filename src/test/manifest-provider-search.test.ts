import { describe, expect, it } from "vitest";
import { providerMatches } from "@/features/manifest/provider-search";

const list = [
  { key: "a", provider: "فندق النيل ريتز", hint: "فندق" },
  { key: "b", provider: "نيلي جاردن", hint: "فندق" },
  { key: "c", provider: "شركة الأمل للنقل", hint: "نقل" },
];

describe("manifest hotel search", () => {
  it("finds by any letters of the name, starts-with first", () => {
    expect(providerMatches(list, "نيل").map((x) => x.key)).toEqual(["b", "a"]);
    expect(providerMatches(list, "ريتز النيل").map((x) => x.key)).toEqual(["a"]);
    expect(providerMatches(list, "امل").map((x) => x.key)).toEqual(["c"]);
    expect(providerMatches(list, "").length).toBe(3);
    expect(providerMatches(list, "xyz")).toEqual([]);
  });
});
