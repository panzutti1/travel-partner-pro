import { describe, expect, it } from "vitest";
import {
  dbErrorMessage,
  label,
  nameKey,
  pageCount,
  partyRoleLabel,
  SUPPLIER_TYPES,
  supplierTypesLabel,
} from "@/features/master-data/model";
import {
  cashAccountSchema,
  contactSchema,
  numberOrNull,
  partySchema,
} from "@/features/master-data/validation";

const base = {
  name: "شركة النور",
  legal_name: "",
  category_id: "6f1c2b8e-4c1a-4e7b-9a55-1d2f3a4b5c6d",
  is_customer: true,
  is_supplier: false,
  supplier_types: [] as ("hotel" | "transport" | "agency" | "other")[],
  tax_id: "",
  commercial_registration: "",
  default_currency: "EGP",
  payment_terms_days: 0,
  credit_limit: null,
  address: "",
  notes: "",
  status: "active" as const,
};

describe("Phase 2 name matching", () => {
  it("treats Arabic spelling and spacing variants as the same name (mirrors md_name_key)", () => {
    expect(nameKey("  شركه  النور للسياحه ")).toBe(nameKey("شركة النور للسياحة"));
    expect(nameKey("أحمد")).toBe(nameKey("احمد"));
    expect(nameKey("مصطفى")).toBe(nameKey("مصطفي"));
    expect(nameKey("Tolip TABA")).toBe("tolip taba");
  });
});

describe("Phase 2 party rules", () => {
  it("requires the party to be a customer, a supplier or both", () => {
    expect(partySchema.safeParse({ ...base, is_customer: false }).success).toBe(false);
  });
  it("requires a supplier type for suppliers", () => {
    expect(partySchema.safeParse({ ...base, is_supplier: true }).success).toBe(false);
    expect(
      partySchema.safeParse({ ...base, is_supplier: true, supplier_types: ["agency"] }).success,
    ).toBe(true);
  });
  it("drops supplier types when the party is not a supplier and de-duplicates them", () => {
    const notSupplier = partySchema.parse({ ...base, supplier_types: ["hotel"] });
    expect(notSupplier.supplier_types).toEqual([]);
    const dup = partySchema.parse({
      ...base,
      is_supplier: true,
      supplier_types: ["hotel", "hotel"],
    });
    expect(dup.supplier_types).toEqual(["hotel"]);
  });
  it("rejects negative credit limits and payment terms beyond a year", () => {
    expect(partySchema.safeParse({ ...base, credit_limit: -1 }).success).toBe(false);
    expect(partySchema.safeParse({ ...base, payment_terms_days: 400 }).success).toBe(false);
  });
  it("rejects an unknown supplier type", () => {
    expect(
      partySchema.safeParse({ ...base, is_supplier: true, supplier_types: ["airline"] }).success,
    ).toBe(false);
  });
});

describe("Phase 2 contacts and accounts", () => {
  it("needs at least a name, phone or email", () => {
    const empty = {
      department: "accounts",
      name: "",
      phone: "",
      email: "",
      is_primary: false,
      notes: "",
      is_active: true,
    };
    expect(contactSchema.safeParse(empty).success).toBe(false);
    expect(contactSchema.safeParse({ ...empty, phone: "01001234567" }).success).toBe(true);
    expect(contactSchema.safeParse({ ...empty, email: "not-an-email" }).success).toBe(false);
  });
  it("accepts the cash account codes used in the current Excel", () => {
    const acc = {
      name: "x",
      kind: "bank",
      currency: "EGP",
      bank_name: "",
      account_number: "",
      iban: "",
      holder_name: "",
      notes: "",
      is_active: true,
    };
    for (const code of ["CIB-924", "MISR-1841", "Cash-B"])
      expect(cashAccountSchema.safeParse({ ...acc, code }).success).toBe(true);
    expect(cashAccountSchema.safeParse({ ...acc, code: "خزينة" }).success).toBe(false);
  });
});

describe("Phase 2 helpers", () => {
  it("labels roles and types in Arabic", () => {
    expect(partyRoleLabel({ is_customer: true, is_supplier: true })).toBe("عميل ومورد");
    expect(supplierTypesLabel(["hotel", "agency"])).toBe(
      `${SUPPLIER_TYPES.hotel}، ${SUPPLIER_TYPES.agency}`,
    );
    expect(label(SUPPLIER_TYPES, "unknown")).toBe("unknown");
  });
  it("maps database errors without leaking internals", () => {
    expect(
      dbErrorMessage({
        code: "23505",
        message: 'duplicate key value violates unique constraint "parties_name_key_uq"',
      }),
    ).not.toContain("parties");
    expect(
      dbErrorMessage({ code: "42501", message: "new row violates row-level security policy" }),
    ).toBe("ليس لديك صلاحية تنفيذ هذا الإجراء.");
    expect(dbErrorMessage({ code: "23514", message: "حساب المورد يجب أن يكون موردًا نشطًا" })).toBe(
      "حساب المورد يجب أن يكون موردًا نشطًا",
    );
  });
  it("parses optional numbers and page counts", () => {
    expect(numberOrNull("")).toBeNull();
    expect(numberOrNull(" 12 ")).toBe(12);
    expect(pageCount(0)).toBe(1);
    expect(pageCount(51, 25)).toBe(3);
  });
});
