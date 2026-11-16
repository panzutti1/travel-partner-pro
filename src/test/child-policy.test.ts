import { describe, expect, it } from "vitest";
import {
  extChildren,
  formPolicy,
  matchRule,
  newRule,
  policyForm,
  policyProblem,
  priceRoom,
  readPolicy,
  ruleLabel,
  type ChildPolicy,
} from "@/features/hotels/child-policy";
import {
  buildPayload,
  extTotals,
  firstProblem,
  type ExternalHotelLine,
} from "@/features/new-booking/model";

const A: ChildPolicy = {
  max_age: 12,
  order: "youngest_first",
  rules: [
    { child_no: 1, age_from: 0, age_to: 6, kind: "free", active: true },
    { child_no: 2, age_from: 0, age_to: 12, kind: "pct", pct: 20, active: true },
  ],
};

describe("child policy: matching", () => {
  it("first free, second 20% even when both are under 6", () => {
    const r = priceRoom(A, [4, 4], 1000);
    expect(r.map((x) => x.nightly)).toEqual([0, 200]);
  });
  it("the spec example: 4 and 8 on a 1,000 room", () => {
    const r = priceRoom(A, [8, 4], 1000);
    expect(r.map((x) => [x.age, x.nightly])).toEqual([
      [4, 0],
      [8, 200],
    ]);
  });
  it("age boundary: [from, to) — a first child of 6 has no rule", () => {
    expect(matchRule(A, 1, 5.99).status).toBe("ok");
    expect(matchRule(A, 1, 6).status).toBe("no_rule");
  });
  it("at or above max_age it is not a child", () => {
    expect(matchRule(A, 1, 12).status).toBe("not_child");
  });
  it("«any additional» covers positions after the specific ones only", () => {
    const D: ChildPolicy = {
      max_age: 12,
      rules: [
        { child_no: 1, age_from: 0, age_to: 6, kind: "free", active: true },
        { child_no: 2, age_from: 0, age_to: 6, kind: "free", active: true },
        { child_no: 0, age_from: 6, age_to: 12, kind: "pct", pct: 50, active: true },
      ],
    };
    expect(matchRule(D, 3, 8).status).toBe("ok");
    expect(matchRule(D, 1, 8).status).toBe("no_rule");
    expect(
      priceRoom({ ...D, order: "youngest_first" }, [2, 3, 8], 1000).map((x) => x.nightly),
    ).toEqual([0, 0, 500]);
  });
  it("only the first child free (example C): a second child has no rule", () => {
    const C: ChildPolicy = {
      max_age: 12,
      rules: [{ child_no: 1, age_from: 0, age_to: 12, kind: "free", active: true }],
    };
    expect(matchRule(C, 2, 5).status).toBe("no_rule");
  });
  it("inactive rules are ignored; full and fixed prices", () => {
    const P: ChildPolicy = {
      max_age: 12,
      rules: [
        { child_no: 1, age_from: 0, age_to: 12, kind: "free", active: false },
        { child_no: 1, age_from: 0, age_to: 12, kind: "full", active: true },
        { child_no: 2, age_from: 0, age_to: 12, kind: "fixed", cost: 100, sell: 150, active: true },
      ],
    };
    expect(priceRoom(P, [5, 7], 900).map((x) => x.nightly)).toEqual([900, 150]);
    expect(ruleLabel(P.rules[2]!)).toContain("150");
  });
});

describe("child policy: the form", () => {
  it("round-trips and checks", () => {
    const f = policyForm(A);
    expect(policyProblem(f)).toBeNull();
    expect(formPolicy(f)).toEqual({ ...A, rules: A.rules });
    const g = { ...f, rules: [...f.rules, { ...newRule(2), age_from: "6", age_to: "10" }] };
    expect(policyProblem(g)).toContain("متداخلين");
    const h = { ...f, rules: [{ ...newRule(1), age_from: "6", age_to: "4" }] };
    expect(policyProblem(h)).toContain("أصغر");
    const k = { ...f, rules: [{ ...newRule(1), age_to: "14" }] };
    expect(policyProblem(k)).toContain("أكبر من سن الطفل");
    expect(readPolicy({ max_age: 12, rules: [] })).toBeNull();
  });
});

describe("outside hotel children", () => {
  const line = (p: Partial<ExternalHotelLine> = {}): ExternalHotelLine => ({
    key: 1,
    type: "external_hotel",
    channel: "intermediary",
    hotelId: "",
    hotelName: "فندق برا",
    city: "",
    address: "",
    checkIn: "2026-12-05",
    checkOut: "2026-12-08",
    meal: "BB",
    rooms: [{ key: 2, room: "دبل", qty: 1, cost: "1000", sell: "1200", children: [[4, 8]] }],
    supplierId: "s1",
    currency: "EGP",
    pax: null,
    weekendDays: [4, 5],
    ...p,
  });
  it("needs the company's policy", () => {
    expect(
      firstProblem({ mode: "existing", id: "c", name: "x", phone: "" } as never, [], [line()]),
    ).toContain("سياسة الأطفال");
  });
  it("prices children from the room's night price, like the server", () => {
    const l = line({
      childPolicy: policyForm({
        max_age: 12,
        order: "youngest_first",
        rules: [
          { child_no: 1, age_from: 0, age_to: 6, kind: "free", active: true },
          { child_no: 2, age_from: 0, age_to: 12, kind: "pct", pct: 25, active: true },
        ],
      }),
    });
    const t = extTotals(l);
    expect(t.sell).toBe(4500);
    expect(t.cost).toBe(3750);
    const p = buildPayload({
      key: "k",
      currency: "EGP",
      notes: "",
      customer: { mode: "existing", id: "c", name: "x", phone: "" } as never,
      pax: [],
      lines: [l],
    }) as { lines: Record<string, unknown>[] };
    const ln = p.lines[0]!;
    expect((ln["room_lines"] as Record<string, unknown>[])[0]!["children"]).toEqual([[4, 8]]);
    expect((ln["child_policy"] as ChildPolicy).rules[1]!.pct).toBe(25);
  });
  it("weekend nights use the weekend room price", () => {
    const k = extChildren(
      {
        max_age: 12,
        rules: [{ child_no: 1, age_from: 0, age_to: 12, kind: "pct", pct: 50, active: true }],
      },
      [
        {
          room: "دبل",
          cost: 1000,
          sell: 1200,
          costWeekend: null,
          sellWeekend: 2000,
          children: [[5]],
        },
      ],
      3,
      1,
    );
    expect(k.sell).toBe(600 * 2 + 1000);
  });
});
