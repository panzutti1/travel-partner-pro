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
