// «المدير العام · مسؤول الحجوزات · المحاسب» of a company / authority customer, a supplier or a hotel (owner 2026-11-30):
// an optional name + phone each, kept in party_contacts with a role (`party_key_contacts` / `_save`). Pure helpers.
export const KEY_ROLES = ["gm", "reservations_head", "accountant"] as const;
export type KeyRole = (typeof KEY_ROLES)[number];
export type KeyPerson = { name: string; phone: string };
export type KeyContacts = Record<KeyRole, KeyPerson>;

export const KEY_LABEL: Record<KeyRole, string> = {
  gm: "المدير العام",
  reservations_head: "مسؤول الحجوزات",
  accountant: "المحاسب",
};

export const emptyKeys = (): KeyContacts => ({
  gm: { name: "", phone: "" },
  reservations_head: { name: "", phone: "" },
  accountant: { name: "", phone: "" },
});

const digits = (v: string) => v.replace(/\D/g, "");

/** the first thing to fix ('' = fine): a typed phone needs 7+ digits */
export function keysProblem(k: KeyContacts): string {
  for (const r of KEY_ROLES) {
    const ph = k[r].phone.trim();
    if (ph && digits(ph).length < 7) return `رقم ${KEY_LABEL[r]} مش صحيح`;
  }
  return "";
}

/** only the people typed (for a new customer / supplier: nothing typed = nothing sent) */
export function typedKeys(k: KeyContacts): Partial<KeyContacts> | null {
  const out: Partial<KeyContacts> = {};
  for (const r of KEY_ROLES) {
    const name = k[r].name.trim();
    const phone = k[r].phone.trim();
    if (name || phone) out[r] = { name, phone };
  }
  return Object.keys(out).length ? out : null;
}

/** every role (editing: an emptied person is cleared) */
export function allKeys(k: KeyContacts): KeyContacts {
  const out = emptyKeys();
  for (const r of KEY_ROLES) out[r] = { name: k[r].name.trim(), phone: k[r].phone.trim() };
  return out;
}

/** the server's answer as a form value (missing parts = empty) */
export function readKeys(v: unknown): KeyContacts {
  const out = emptyKeys();
  const o = (v ?? {}) as Partial<Record<KeyRole, Partial<KeyPerson>>>;
  for (const r of KEY_ROLES) out[r] = { name: o[r]?.name ?? "", phone: o[r]?.phone ?? "" };
  return out;
}

export const keysCount = (k: KeyContacts) =>
  KEY_ROLES.filter((r) => k[r].name.trim() || k[r].phone.trim()).length;
