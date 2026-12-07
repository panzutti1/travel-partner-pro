import { describe, expect, it } from "vitest";
import { detail } from "./statement-fixture";
import { paperModel } from "@/features/statements/paper";
import type { StatementDetail } from "@/features/statements/api";

// owner 2026-12-07: the supplier statement counts what went in, after every payment, without the insurance
describe("supplier statement — after check-in, insurance apart", () => {
  const sup: StatementDetail = { ...detail, side: "supplier" };
  const base = paperModel(sup, [], "2026-11-19");
  it("leaves a statement without the new fields as it was", () => {
    expect(base.insurance).toBe(0);
    expect(base.coming).toBe(0);
  });
  it("takes the insurance out of «المدفوع» and the coming bookings out of «المستحق»", () => {
    const [first, ...rest] = sup.bookings;
    const d: StatementDetail = {
      ...sup,
      insurance: 5000,
      bookings: [
        { ...first!, checked_in: false },
        ...rest.map((b) => ({ ...b, checked_in: true })),
      ],
    };
    const m = paperModel(d, [], "2026-11-19");
    const coming = Number(first!.amount) - Number(first!.at_supplier ?? 0);
    expect(m.insurance).toBe(5000);
    expect(m.coming).toBeCloseTo(coming);
    expect(m.comingRefs).toEqual([first!.ref]);
    expect(m.charged).toBeCloseTo(base.charged - coming);
    expect(m.paid).toBeCloseTo(base.paid - 5000);
    expect(m.closing).toBeCloseTo(base.closing + 5000 - coming);
  });
});
