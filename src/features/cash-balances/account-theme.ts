// One look per kind of account on «أرصدة الخزائن والحسابات» (owner 2026-12-08: the cards copied from his picture —
// CIB, CIB personal, Vodafone Cash, InstaPay, بنك مصر, the safe, the internal netting account, the tax account).
// The database has no «brand» field: `cash_accounts.kind` is only cashbox | bank | wallet, so the brand is read from
// the code, the bank name and the account name (Arabic and English). Nothing here touches money or records; an
// account that matches nothing keeps the plain card.

export type AccountThemeKey =
  "cib" | "cib_personal" | "vodafone" | "instapay" | "misr" | "safe" | "clearing" | "tax";

export type AccountTheme = {
  key: AccountThemeKey;
  /** the picture behind the card (logo + illustration on the left), `public/brand/accounts` */
  art: string;
  /** the first line: a fixed title, or null = the account's own name */
  title: string | null;
  /** the second line: a fixed subtitle, or null = the account's own name */
  sub: string | null;
  /** a small icon beside the title */
  icon?: "person" | "safe" | "clearing" | "tax";
  /** show the masked number when the account has one */
  number: boolean;
  /** brand colours: title, subtitle, border */
  ink: string;
  subInk: string;
  edge: string;
};

export const ACCOUNT_THEMES: Record<AccountThemeKey, AccountTheme> = {
  cib: {
    key: "cib",
    art: "/brand/accounts/cib.webp",
    title: "البنك التجاري الدولي - CIB",
    sub: null,
    number: true,
    ink: "#0c2a63",
    subInk: "#36507f",
    edge: "#b9cdf2",
  },
  cib_personal: {
    key: "cib_personal",
    art: "/brand/accounts/cibp.webp",
    title: "حساب بنكي شخصي",
    sub: null,
    icon: "person",
    number: true,
    ink: "#0c2a63",
    subInk: "#1f4fa8",
    edge: "#b9cdf2",
  },
  vodafone: {
    key: "vodafone",
    art: "/brand/accounts/vodafone.webp",
    title: "Vodafone Cash",
    sub: null,
    number: true,
    ink: "#141b3d",
    subInk: "#8a2b2b",
    edge: "#f2c2c6",
  },
  instapay: {
    key: "instapay",
    art: "/brand/accounts/instapay.webp",
    title: "InstaPay",
    sub: null,
    number: true,
    ink: "#141b3d",
    subInk: "#5b3a9b",
    edge: "#d9c9f4",
  },
  misr: {
    key: "misr",
    art: "/brand/accounts/misr.webp",
    title: "بنك مصر",
    sub: null,
    number: true,
    ink: "#141b3d",
    subInk: "#7f2a33",
    edge: "#eec6cb",
  },
  safe: {
    key: "safe",
    art: "/brand/accounts/safe.webp",
    title: null,
    sub: "Cash Safe",
    icon: "safe",
    number: false,
    ink: "#141b3d",
    subInk: "#5a4a2f",
    edge: "#ead8b5",
  },
  clearing: {
    key: "clearing",
    art: "/brand/accounts/net.webp",
    title: "حساب المقاصة الداخلية",
    sub: "Internal Clearing Account",
    icon: "clearing",
    number: false,
    ink: "#141b3d",
    subInk: "#3c4a5a",
    edge: "#bfe3e2",
  },
  tax: {
    key: "tax",
    art: "/brand/accounts/tax.webp",
    title: "خصم تحت حساب الضرائب",
    sub: "Tax Withholding",
    icon: "tax",
    number: false,
    ink: "#141b3d",
    subInk: "#4a3f2a",
    edge: "#efdcb8",
  },
};

export type ThemeInput = {
  code: string;
  name: string;
  kind: string;
  bank_name?: string | null;
};

/** Arabic letters folded (أ إ آ → ا, ة → ه, ى → ي), lower case, one space. */
export function fold(s: string) {
  return s
    .toLowerCase()
    .replace(/[أإآ]/g, "ا")
    .replace(/ة/g, "ه")
    .replace(/ى/g, "ي")
    .replace(/[ً-ْ]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** Which look an account gets, or null for the plain card. */
export function accountThemeKey(a: ThemeInput): AccountThemeKey | null {
  const code = a.code.toUpperCase();
  // the internal accounts are known by their code (made by the system)
  if (code.startsWith("NET-WHT")) return "tax";
  if (code.startsWith("NET-")) return "clearing";
  const text = fold(`${a.bank_name ?? ""} ${a.name} ${a.code}`);
  if (a.kind === "cashbox") return "safe";
  if (/vodafone|فودافون|^vod-|\bvod\b/.test(text) || code.startsWith("VOD")) return "vodafone";
  if (/insta|انستا|انستاباي/.test(text)) return "instapay";
  if (/\bcib\b|cib-|التجاري الدولي/.test(text)) {
    // personal only when the name says so — «CIB» alone is the company's account
    return /شخصي|personal/.test(fold(a.name)) ? "cib_personal" : "cib";
  }
  if (/بنك مصر|banque misr|\bmisr\b|^misr-/.test(text) || code.startsWith("MISR")) return "misr";
  return null;
}

export const accountTheme = (a: ThemeInput): AccountTheme | null => {
  const k = accountThemeKey(a);
  return k ? ACCOUNT_THEMES[k] : null;
};

/** «•••• 5924» from an account / wallet number (the last four only), or "" with none. */
export function maskedNumber(n: string | null | undefined) {
  const d = (n ?? "").replace(/\s+/g, "");
  return d.length >= 4 ? `•••• ${d.slice(-4)}` : "";
}

/** The two text lines of a themed card. */
export function cardLines(t: AccountTheme, name: string) {
  return {
    title: t.title ?? name,
    // the account's own name under a brand title, unless it says the same thing
    sub: t.sub ?? (fold(name) === fold(t.title ?? "") ? "" : name),
  };
}
