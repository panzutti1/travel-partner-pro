import { describe, expect, it } from "vitest";
import {
  companyFromProfile,
  type RoleContact,
  companyPayload,
  companyProblem,
  confirmText,
  emptyCompany,
  offers,
  toggleOffer,
} from "@/features/suppliers/company";
import type { SupplierProfile } from "@/features/suppliers/model";

const named = (p = emptyCompany()) => ({ ...p, name: "شركة النيل", phone: "01011112222" });

describe("supplier company form", () => {
  it("starts with the service of the «خارجي» step ticked, on «خارجي»", () => {
    const d = emptyCompany("transport", { from: "جدة", to: "مكة" });
    expect(d.deal).toBe("external");
    expect(d.services).toHaveLength(1);
    expect(d.services[0]).toMatchObject({ kind: "transport", from: "جدة", to: "مكة" });
    expect(emptyCompany("agent").agent).toBe(true);
    expect(emptyCompany("agent").services).toHaveLength(0);
  });

  it("toggles offers on and off", () => {
    let d = toggleOffer(named(), "visa", true);
    d = toggleOffer(d, "agent", true);
    expect([...offers(d)].sort()).toEqual(["agent", "visa"]);
    d = toggleOffer(d, "visa", false);
    expect(d.services).toHaveLength(0);
  });

  it("checks what's missing", () => {
    expect(companyProblem(emptyCompany("other"))).toMatch("اسم");
    expect(companyProblem(named())).toMatch("بتقدم إيه");
    expect(companyProblem(named(emptyCompany("transport")))).toMatch("من وإلى");
    expect(companyProblem(named(emptyCompany("visa")))).toMatch("دولة");
    expect(companyProblem({ ...named(emptyCompany("agent")), confirmHours: "1000" })).toMatch(
      "720",
    );
    expect(companyProblem({ ...named(emptyCompany("agent")), contactPhone: "12" })).toMatch(
      "المسؤول",
    );
    expect(companyProblem(named(emptyCompany("daytrip")))).toBeNull();
  });

  it("builds the payload, keeping a service's id", () => {
    const d = named(emptyCompany("visa", { id: "s1", countries: "السعودية، تركيا" }));
    const p = companyPayload({ ...d, confirmVia: "whatsapp", confirmHours: "6.4" });
    expect(p.services[0]).toMatchObject({
      id: "s1",
      kind: "visa",
      countries: ["السعودية", "تركيا"],
    });
    expect(p.confirm_hours).toBe("6");
    expect(p.deal_mode).toBe("external");
    expect(companyPayload(named(emptyCompany("other"))).services[0]).not.toHaveProperty("id");
  });

  it("reads a profile back into the form", () => {
    const prof = {
      party: {
        name: "شركة",
        types: ["agency"],
        is_customer: true,
        notes: "",
        default_currency: "SAR",
        deal_mode: "contracted",
        confirm_via: "email",
        confirm_hours: 12,
      },
      contacts: [
        { name: "", phone: "0101", email: "a@b.co", is_primary: true, department: "", notes: "" },
        { name: "سامي", phone: "0102", email: "", is_primary: false, department: "", notes: "" },
      ],
      services: [
        {
          id: "t1",
          kind: "transport",
          title: "",
          countries: null,
          from: "جدة",
          to: "مكة",
          notes: "",
          stops: [],
          schedules: [],
        },
      ],
    } as unknown as SupplierProfile;
    const d = companyFromProfile(prof);
    expect(d).toMatchObject({
      agent: true,
      phone: "0101",
      contactName: "سامي",
      deal: "contracted",
      currency: "SAR",
      confirmHours: "12",
    });
    expect(d.services[0]).toMatchObject({ id: "t1", from: "جدة" });
    expect(confirmText("whatsapp", 6)).toBe("بيأكد بواتساب في حدود 6 ساعة");
  });

  it("edit form: skips the three key people and finds the real number (owner 2026-12-01)", () => {
    const prof = {
      party: {
        name: "بلاي تريب",
        types: ["agency"],
        is_customer: false,
        notes: "",
        default_currency: "EGP",
      },
      contacts: [],
      services: [],
    } as unknown as SupplierProfile;
    const row = (o: Partial<RoleContact>): RoleContact => ({
      department: "reservations",
      name: "",
      phone: "",
      email: "",
      is_primary: false,
      is_active: true,
      created_at: "2026-11-30T10:00:00Z",
      role: null,
      ...o,
    });
    // only the key people saved: the GM is primary with no number
    const only = companyFromProfile(prof, [
      row({ role: "gm", is_primary: true, name: "مصطفى", department: "management" }),
      row({
        role: "reservations_head",
        name: "أمين",
        phone: "0100",
        created_at: "2026-11-30T11:00:00Z",
      }),
    ]);
    expect(only).toMatchObject({ phone: "0100", contactName: "", contactPhone: "" });
    // the company's own number + a key person + the person we deal with
    const full = companyFromProfile(prof, [
      row({ role: "accountant", name: "محاسب", phone: "0109", is_primary: true }),
      row({ phone: "0101", email: "a@b.co", created_at: "2026-11-01T00:00:00Z" }),
      row({ name: "سامي", phone: "0102", created_at: "2026-11-02T00:00:00Z" }),
      row({ name: "قديم", phone: "0103", is_active: false }),
    ]);
    expect(full).toMatchObject({
      phone: "0101",
      email: "a@b.co",
      contactName: "سامي",
      contactPhone: "0102",
    });
    // a name typed without a number lives on the main contact
    const named = companyFromProfile(prof, [
      row({ name: "استاذ سالم", phone: "0104", is_primary: true }),
    ]);
    expect(named).toMatchObject({ phone: "0104", contactName: "استاذ سالم", contactPhone: "" });
  });

  it("ticking «عميل» on a new supplier asks his kind; the kind is saved apart (owner 2026-12-01)", () => {
    const d = { ...named(), agent: true, isCustomer: true };
    expect(companyProblem(d)).toBe("اختار نوعه كعميل: شركة سياحة / شركة لموظفيها / هيئة");
    const ok = { ...d, customerKind: "staff_travel" as const };
    expect(companyProblem(ok)).toBeNull();
    // a new customer is made by party_make_customer, never by the supplier save
    expect(companyPayload(ok).is_customer).toBe(false);
    // he was a customer already: the tick just keeps it, no kind asked
    const was = { ...named(), agent: true, isCustomer: true, wasCustomer: true };
    expect(companyProblem(was)).toBeNull();
    expect(companyPayload(was).is_customer).toBe(true);
  });
});
