import { describe, expect, it } from "vitest";
import {
  EMPTY_EXTRA,
  customerFormFrom,
  extraForUpdate,
  type SavedContact,
  type SavedParty,
} from "@/features/customers/create";

const party = (o: Partial<SavedParty> = {}): SavedParty => ({
  name: "روز ترافيل",
  is_individual: false,
  org_kind: null,
  company_type: "travel_agency",
  legal_name: "روز",
  tax_id: "111",
  commercial_registration: "222",
  address: "القاهرة",
  notes: "ن",
  ...o,
});
const c = (o: Partial<SavedContact>): SavedContact => ({
  department: "reservations",
  name: "",
  phone: "",
  email: "",
  notes: "",
  is_primary: false,
  is_active: true,
  created_at: "2026-12-01T10:00:00Z",
  role: null,
  ...o,
});

describe("«تعديل بيانات العميل» = the «عميل جديد» form filled from what is saved", () => {
  it("reads back what customer_create wrote", () => {
    const f = customerFormFrom(party(), [
      c({ phone: "01011112222", is_primary: true }),
      c({ email: "a@x.com", department: "other", created_at: "2026-12-01T10:00:01Z" }),
      c({ phone: "01033334444", department: "other", notes: "رقم تاني / واتساب" }),
      c({ name: "سامي", phone: "01055556666", notes: "مدير", department: "management" }),
      c({ role: "gm", name: "المدير", phone: "01077778888", department: "management" }),
      c({ role: "accountant", name: "محاسب", phone: "", department: "accounts", is_active: false }),
    ]);
    expect(f).toMatchObject({
      kind: "company",
      ctype: "travel_agency",
      name: "روز ترافيل",
      phone: "01011112222",
    });
    expect(f.extra).toMatchObject({
      phone2: "01033334444",
      email: "a@x.com",
      address: "القاهرة",
      legal_name: "روز",
      tax_id: "111",
      commercial_registration: "222",
      contact_name: "سامي",
      contact_phone: "01055556666",
      contact_job: "مدير",
      notes: "ن",
      gm_name: "المدير",
      gm_phone: "01077778888",
      acc_name: "",
    });
  });

  it("a key person who happens to be primary is never the main number", () => {
    const f = customerFormFrom(party({ org_kind: "authority", company_type: null }), [
      c({ role: "gm", name: "المدير", is_primary: true, department: "management" }),
      c({ phone: "0100", created_at: "2026-12-01T11:00:00Z" }),
    ]);
    expect(f).toMatchObject({ kind: "authority", ctype: null, phone: "0100" });
    expect(f.extra.contact_name).toBe("");
  });

  it("a person: no company fields, the contact person is not read", () => {
    const f = customerFormFrom(party({ is_individual: true, legal_name: "x" }), [
      c({ name: "أحمد", phone: "0111", is_primary: true }),
      c({ name: "أخوه", phone: "0112", department: "management" }),
    ]);
    expect(f.kind).toBe("individual");
    expect(f.extra.legal_name).toBe("");
    expect(f.extra.contact_name).toBe("");
  });

  it("the update sends every field, empty ones too, and no company fields for a person", () => {
    const x = { ...EMPTY_EXTRA, email: " A@X.com ", legal_name: "ق" };
    const org = extraForUpdate("company", x);
    expect(org.email).toBe("a@x.com");
    expect(org.phone2).toBe("");
    expect(org.gm_name).toBe("");
    expect(Object.keys(org).length).toBe(Object.keys(EMPTY_EXTRA).length);
    const ind = extraForUpdate("individual", x);
    expect(ind.legal_name).toBeUndefined();
    expect(ind.gm_name).toBeUndefined();
    expect(ind.address).toBe("");
  });
});
