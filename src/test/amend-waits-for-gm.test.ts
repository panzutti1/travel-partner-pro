import { describe, expect, it } from "vitest";
import { addonsFromPayload } from "@/features/new-booking/amend";

describe("«عدّل الخصم» opens with what was asked", () => {
  it("turns the stored addons back into the card's fields", () => {
    const a = addonsFromPayload({
      extras: [{ name: "قاعة", cost: 0, sell: 20000 }],
      customer_discount: 30000,
      supplier_discount: 0,
      customer_discount_reason: "عميل مهم",
    });
    expect(a.extras.map((e) => [e.name, e.cost, e.sell])).toEqual([["قاعة", "0", "20000"]]);
    expect(a.customerDiscount).toBe("30000");
    expect(a.supplierDiscount).toBe("");
    expect(a.customerDiscountReason).toBe("عميل مهم");
  });
  it("copes with an empty request", () => {
    const a = addonsFromPayload({});
    expect(a.extras).toEqual([]);
    expect(a.customerDiscount).toBe("");
  });
});
