import { describe, expect, it } from "vitest";
import { emptyExternal, externalItem, externalProblem } from "@/features/services/model";

describe("add service — external", () => {
  it("asks for what each kind needs, then the supplier", () => {
    const d = emptyExternal();
    expect(externalProblem("transport", d, "s")).toMatch("من وإلى");
    expect(externalProblem("visa", d, "s")).toMatch("دولة");
    expect(externalProblem("daytrip", d, "s")).toMatch("نوع الرحلة");
    expect(externalProblem("umrah", d, "s")).toBeNull();
    expect(externalProblem("umrah", d, "")).toMatch("المورد");
    expect(externalProblem("flight", d, "s")).toBeNull();
  });

  it("sends only the fields of the kind", () => {
    const d = {
      ...emptyExternal(),
      from: " القاهرة ",
      to: "دهب",
      countries: "تركيا، اليونان",
      title: "x",
    };
    expect(externalItem("transport", d)).toMatchObject({
      route_from: "القاهرة",
      route_to: "دهب",
      countries: [],
      title: "",
      stops: [],
    });
    expect(externalItem("visa", d)).toMatchObject({
      countries: ["تركيا", "اليونان"],
      route_from: "",
    });
    expect(externalItem("flight", d)).toHaveProperty("schedules");
    expect(externalItem("daytrip", d).title).toBe("x");
  });
});
