// «غيّر النوع» (owner 2026-12-01): what one party is (customer / supplier / both, and his kind as a customer) and
// which changes this employee may make. Pure; the server checks every one of them again.
import type { ClassifyKind } from "./api";

export type TypeParty = {
  is_customer: boolean;
  is_supplier: boolean;
  is_individual: boolean;
  org_kind: string | null;
  company_type: string | null;
};

export const KIND_CHOICES: { k: ClassifyKind; label: string; hint: string }[] = [
  { k: "travel_agency", label: "شركة سياحة", hint: "بتبيع لعملائها" },
  { k: "staff_travel", label: "شركة لموظفيها", hint: "رحلات وإقامة لموظفيها" },
  { k: "authority", label: "هيئة", hint: "جهة حكومية / هيئة" },
];

/** his kind as a customer, or null (not classified yet / a person) */
export function kindOf(p: TypeParty): ClassifyKind | null {
  if (p.is_individual) return null;
  if (p.org_kind === "authority") return "authority";
  return p.company_type === "travel_agency" || p.company_type === "staff_travel"
    ? p.company_type
    : null;
}

export function sidesLabel(p: TypeParty): string {
  if (p.is_customer && p.is_supplier) return "عميل ومورد";
  if (p.is_customer) return p.is_individual ? "عميل (فرد)" : "عميل";
  if (p.is_supplier) return "مورد";
  return "من غير صفة";
}

export type TypePerms = { classify: boolean; supplierEdit: boolean; customerAdd: boolean };

/** what the dialog offers */
export function typeActions(p: TypeParty, can: TypePerms) {
  return {
    changeKind: p.is_customer && !p.is_individual && can.classify,
    makeCustomer: !p.is_customer && !p.is_individual && can.customerAdd,
    makeSupplier: !p.is_supplier && !p.is_individual && can.supplierEdit,
    dropCustomer: p.is_customer && p.is_supplier && can.classify,
    dropSupplier: p.is_supplier && p.is_customer && can.classify,
  };
}

/** the button shows only when one of them is possible */
export const anyTypeAction = (p: TypeParty, can: TypePerms) =>
  Object.values(typeActions(p, can)).some(Boolean);
