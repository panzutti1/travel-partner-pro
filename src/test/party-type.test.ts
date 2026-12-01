import { describe, expect, it } from "vitest";
import {
  anyTypeAction,
  kindOf,
  sidesLabel,
  typeActions,
  type TypeParty,
} from "@/features/customers/party-type";

const p = (o: Partial<TypeParty> = {}): TypeParty => ({
  is_customer: true,
  is_supplier: false,
  is_individual: false,
  org_kind: "company",
  company_type: "travel_agency",
  ...o,
});
const GM = { classify: true, supplierEdit: true, customerAdd: true };
const CONTRACTING = { classify: false, supplierEdit: true, customerAdd: true };
const SALES = { classify: false, supplierEdit: false, customerAdd: true };

describe("«غيّر النوع» (owner 2026-12-01)", () => {
  it("reads the kind and the sides", () => {
    expect(kindOf(p())).toBe("travel_agency");
    expect(kindOf(p({ org_kind: "authority", company_type: null }))).toBe("authority");
    expect(kindOf(p({ company_type: null }))).toBeNull();
    expect(kindOf(p({ is_individual: true }))).toBeNull();
    expect(sidesLabel(p({ is_supplier: true }))).toBe("عميل ومورد");
    expect(sidesLabel(p({ is_customer: false, is_supplier: true }))).toBe("مورد");
    expect(sidesLabel(p({ is_individual: true }))).toBe("عميل (فرد)");
  });

  it("the kind is the GM's; a supplier is added by contracting / the GM", () => {
    expect(typeActions(p(), GM)).toMatchObject({
      changeKind: true,
      makeSupplier: true,
      dropCustomer: false,
    });
    expect(typeActions(p(), CONTRACTING)).toMatchObject({ changeKind: false, makeSupplier: true });
    expect(typeActions(p(), SALES)).toMatchObject({ changeKind: false, makeSupplier: false });
    expect(anyTypeAction(p(), SALES)).toBe(false);
  });

  it("a supplier becomes a customer; a side goes only when he has the other one, GM only", () => {
    const sup = p({ is_customer: false, is_supplier: true, org_kind: null, company_type: null });
    expect(typeActions(sup, SALES)).toMatchObject({ makeCustomer: true, dropSupplier: false });
    const both = p({ is_supplier: true });
    expect(typeActions(both, GM)).toMatchObject({ dropCustomer: true, dropSupplier: true });
    expect(typeActions(both, CONTRACTING)).toMatchObject({
      dropCustomer: false,
      dropSupplier: false,
    });
  });

  it("a person stays a person: no kind, never a supplier from here", () => {
    const ind = p({ is_individual: true, org_kind: null, company_type: null });
    expect(typeActions(ind, GM)).toEqual({
      changeKind: false,
      makeCustomer: false,
      makeSupplier: false,
      dropCustomer: false,
      dropSupplier: false,
    });
  });
});
