import { describe, expect, it } from "vitest";
import {
  addonsPayload,
  belowIssues,
  buildPayload,
  emptyAddons,
  firstProblem,
  lineTotal,
  newPax,
  type Addons,
  type Line,
  type ServiceLine,
} from "@/features/new-booking/model";
import { emptyService } from "@/features/new-booking/ServiceLineCard";

// «إضافات وخصومات» on every service (owner 2026-12-11): the page mirrors the server's sums and gates.
const addons: Addons = {
  ...emptyAddons(),
  extras: [{ key: 1, name: "حقيبة زيادة", cost: "100", sell: "200" }],
  customerDiscount: "50",
  supplierDiscount: "30",
};
const flight = (p: Partial<ServiceLine> = {}): ServiceLine => ({
  ...emptyService(1, "flight", "2026-12-20"),
  source: "manual",
  supplierId: "s1",
  title: "القاهرة ⇄ جدة",
  cost: "1000",
  sell: "1500",
  ...p,
});
const pax = [newPax({ name: "Ali Hassan" })];

describe("service extras and discounts", () => {
  it("the line total carries extras and the customer's discount (1500 + 200 − 50)", () => {
    expect(lineTotal(flight({ addons }), pax).amount).toBe(1650);
    expect(lineTotal(flight(), pax).amount).toBe(1500);
  });

  it("the payload sends them for an outside service and for an offer, nothing when empty", () => {
    const base = {
      key: "k",
      currency: "EGP",
      notes: "",
      customer: { mode: "existing", id: "c", name: "x", phone: "" } as const,
      pax,
    };
    const out = buildPayload({ ...base, lines: [flight({ addons })] }) as {
      lines: Record<string, unknown>[];
    };
    expect(out.lines[0]!["addons"]).toEqual({
      extras: [{ name: "حقيبة زيادة", cost: 100, sell: 200 }],
      customer_discount: 50,
      supplier_discount: 30,
    });
    const offer = flight({ source: "offer", offerId: "o1", addons });
    const o = buildPayload({ ...base, lines: [offer] }) as { lines: Record<string, unknown>[] };
    expect(o.lines[0]!["addons"]).toBeDefined();
    const none = buildPayload({ ...base, lines: [flight()] }) as {
      lines: Record<string, unknown>[];
    };
    expect("addons" in none.lines[0]!).toBe(false);
    expect(addonsPayload(undefined)).toBeUndefined();
  });

  it("a discount bigger than the price, or an extra without a name, stops the booking", () => {
    const customer = { mode: "existing", id: "c", name: "x", phone: "" } as const;
    const big = flight({ addons: { ...emptyAddons(), customerDiscount: "2000" } });
    expect(firstProblem(customer, pax, [big])).toMatch(/خصم العميل أكبر/);
    const noName = flight({
      addons: { ...emptyAddons(), extras: [{ key: 1, name: "", cost: "5", sell: "5" }] },
    });
    expect(firstProblem(customer, pax, [noName])).toMatch(/اسم كل إضافة/);
  });

  it("a discount under the cost, and the minimum profit after both discounts, warn", () => {
    const low = flight({ addons: { ...emptyAddons(), customerDiscount: "600" } });
    expect(belowIssues([low], pax)).toEqual([expect.stringMatching(/أقل من التكلفة/)]);
    // minimum profit 200: customer discount 400 → profit 100 (warns); the supplier's 200 brings it to 300
    const margins = { flight: 200 };
    const cd = flight({ addons: { ...emptyAddons(), customerDiscount: "400" } });
    expect(belowIssues([cd], pax, margins)).toHaveLength(1);
    const both = flight({
      addons: { ...emptyAddons(), customerDiscount: "400", supplierDiscount: "200" },
    });
    expect(belowIssues([both] as Line[], pax, margins)).toEqual([]);
  });

  it("an offer's minimum price: the customer's discount lowers the sell, the supplier's discount lowers the floor", () => {
    const offer = (a: Partial<Addons>): ServiceLine =>
      flight({
        source: "offer",
        offerId: "o1",
        cost: "",
        sell: "",
        offer: { sell: 9000, min: 8500, pricing: "person", currency: "EGP" },
        addons: { ...emptyAddons(), ...a },
      });
    expect(belowIssues([offer({ customerDiscount: "600" })], pax)).toHaveLength(1);
    expect(belowIssues([offer({ customerDiscount: "400" })], pax)).toEqual([]);
    expect(belowIssues([offer({ customerDiscount: "600", supplierDiscount: "200" })], pax)).toEqual(
      [],
    );
  });
});

describe("papers of a service with extras and a discount", () => {
  it("the invoice shows the service at its own price, each extra, then «خصم»; the total is what is due", async () => {
    const { docLines } = await import("@/features/documents/model");
    const b = {
      kind: "service",
      due: 1650,
      addons: { extras: [{ name: "حقيبة زيادة", sell: 200 }], customer_discount: 50 },
      addons_cost: { extras: [{ name: "حقيبة زيادة", cost: 100 }], supplier_discount: 30 },
      service: { kind: "flight", title: "القاهرة ⇄ جدة", persons: 1, details: {} },
    } as unknown as Parameters<typeof docLines>[0];
    const lines = docLines(b);
    expect(lines.map((l) => [l.description, l.total])).toEqual([
      [expect.stringContaining("طيران"), 1500],
      ["إضافة — حقيبة زيادة", 200],
      ["خصم", -50],
    ]);
    expect(lines.reduce((t, l) => t + l.total, 0)).toBe(1650);
    // never the supplier's side
    expect(JSON.stringify(lines)).not.toMatch(/100|30|المورد/);
  });
});
