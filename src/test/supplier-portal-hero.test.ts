import { describe, expect, it } from "vitest";
import { chartSteps, dotsAlong, fitPx, gaugeShare } from "@/features/supplier-portal/hero-model";

// The portal hero only lays out the statement's own figures (owner's «trail dashboard» prompt, 2026-12-08).
describe("supplier portal hero", () => {
  it("the movement line is the PDF's reconciliation and ends on its closing balance", () => {
    // روايه ان الغردقه on 2026-12-07: 0 + 36,000 + 7,332 − 42,582 = 750
    const s = chartSteps({
      opening: 0,
      charged: 36000,
      openingDue: 7332,
      additions: 0,
      paid: 42582,
      discounts: 0,
      wht: 0,
      closing: 750,
    });
    expect(s.map((x) => x.v)).toEqual([0, 36000, 43332, 750]);
    // a closing that the steps don't reach is still the last point
    const t = chartSteps({
      opening: 10,
      charged: 0,
      openingDue: 0,
      additions: 0,
      paid: 0,
      discounts: 0,
      wht: 0,
      closing: 25,
    });
    expect(t.map((x) => x.v)).toEqual([10, 25]);
  });
  it("gauge share stays between 0 and 1", () => {
    expect(gaugeShare(36000, 36000)).toBe(1);
    expect(gaugeShare(9000, 36000)).toBe(0.25);
    expect(gaugeShare(5, 0)).toBe(0);
    expect(gaugeShare(50, 40)).toBe(1);
  });
  it("long numbers get a smaller size, short ones keep the base", () => {
    expect(fitPx("19", 74, 220)).toBe(74);
    expect(fitPx("7,607,836.00", 74, 150, 0.6)).toBeLessThan(25);
  });
  it("one dot per booking along the route", () => {
    const d = dotsAlong(
      [
        [0, 0],
        [100, 0],
      ],
      3,
    );
    expect(d).toEqual([
      [25, 0],
      [50, 0],
      [75, 0],
    ]);
    expect(
      dotsAlong(
        [
          [0, 0],
          [1, 1],
        ],
        0,
      ),
    ).toEqual([]);
  });
});
