import { describe, expect, it } from "vitest";
import { WEB_SECTIONS, isWebSection, webSectionOf } from "@/features/website/model";

describe("website department sections", () => {
  it("puts every offer kind in one section", () => {
    expect(webSectionOf("umrah")).toBe("pilgrimage");
    expect(webSectionOf("hajj")).toBe("pilgrimage");
    expect(webSectionOf("daytrip")).toBe("daytrip");
    expect(webSectionOf("transport")).toBe("transport");
    expect(webSectionOf("flight")).toBe("other");
    expect(webSectionOf("visa")).toBe("other");
    expect(webSectionOf("something")).toBe("other");
  });
  it("starts with hotels and validates the tab", () => {
    expect(WEB_SECTIONS[0]!.key).toBe("hotels");
    expect(isWebSection("daytrip")).toBe(true);
    expect(isWebSection("x")).toBe(false);
  });
});

describe("B2B starts from the selling price", () => {
  it("an offer with no B2B price is filled from its own prices", async () => {
    const { offerPriceForm, offerSellPrices } = await import("@/features/website/model");
    const plain = { kind: "transport", sell: 450 } as never;
    expect(offerPriceForm(plain, null).price).toBe("450");
    expect(offerPriceForm(plain, { price: 400 }).price).toBe("400");
    const prog = {
      kind: "umrah",
      sell: 0,
      program: {
        options: [{ name: "5*", prices: { double: 30000, triple: 27000 } }],
        child_price: 15000,
        infant_price: null,
      },
    } as never;
    expect(offerSellPrices(prog)).toEqual({
      options: [{ double: 30000, triple: 27000 }],
      child: 15000,
    });
    const f = offerPriceForm(prog, {});
    expect(f.options[0]!.values).toEqual({ double: "30000", triple: "27000" });
    expect(f.child).toBe("15000");
    const trip = {
      kind: "daytrip",
      sell: 0,
      trip: {
        options: [
          { name: "يخت", per: "booking", prices: { group: 9000 } },
          { name: "عادي", per: "person", prices: { adult: 800, child: 400 } },
        ],
      },
    } as never;
    expect(offerPriceForm(trip, null).options.map((o) => o.values)).toEqual([
      { group: "9000" },
      { adult: "800", child: "400" },
    ]);
  });
});
