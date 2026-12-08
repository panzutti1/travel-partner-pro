import { describe, expect, it } from "vitest";
import {
  accountThemeKey,
  cardLines,
  maskedNumber,
  ACCOUNT_THEMES,
} from "@/features/cash-balances/account-theme";

// the live accounts of 2026-12-08 (code, name, kind, bank name)
const LIVE: [string, string, string, string, string | null][] = [
  ["CAIRO-CASH", "خزينة المكتب الفرعية", "cashbox", "", "safe"],
  ["CAIRO-CASH2", "الخزينة الرئيسية للقاهرة", "cashbox", "", "safe"],
  ["CIB-924", "حساب الشركة CIB", "bank", "بنك CIB", "cib"],
  ["CIB-97", "حساب مستر عاطف الشخصي", "bank", "CIB", "cib_personal"],
  ["HUR-CASH", "خزينة الغردقة ريهام", "cashbox", "", "safe"],
  ["INSTA-010", "انستا 010", "bank", "انستا", "instapay"],
  ["INSTA-011", "انستا 011", "bank", "", "instapay"],
  ["MISR-1841", "حساب بنك مصر الشركة", "bank", "بنك مصر", "misr"],
  ["NET-EGP", "حساب المقاصة الداخلي (EGP)", "bank", "", "clearing"],
  ["NET-WHT-EGP", "خصم تحت حساب الضريبة (EGP) — حساب داخلي", "bank", "", "tax"],
  ["VOD-CASH", "فودافون اسلام", "wallet", "", "vodafone"],
  ["VOD-CASH2", "فودافون ريهام", "wallet", "", "vodafone"],
];

describe("account card themes (owner 2026-12-08)", () => {
  it("every live account gets its look", () => {
    for (const [code, name, kind, bank_name, want] of LIVE)
      expect(accountThemeKey({ code, name, kind, bank_name })).toBe(want);
  });

  it("CIB is personal only when the name says so", () => {
    expect(
      accountThemeKey({ code: "X1", name: "حساب CIB الرئيسي", kind: "bank", bank_name: "CIB" }),
    ).toBe("cib");
    expect(accountThemeKey({ code: "X2", name: "CIB Personal", kind: "bank", bank_name: "" })).toBe(
      "cib_personal",
    );
    expect(
      accountThemeKey({
        code: "X3",
        name: "حساب",
        kind: "bank",
        bank_name: "البنك التجاري الدولي",
      }),
    ).toBe("cib");
  });

  it("names in English and other spellings", () => {
    expect(accountThemeKey({ code: "W1", name: "Vodafone Cash Ahmed", kind: "wallet" })).toBe(
      "vodafone",
    );
    expect(accountThemeKey({ code: "B1", name: "InstaPay", kind: "bank" })).toBe("instapay");
    expect(
      accountThemeKey({ code: "B2", name: "حساب", kind: "bank", bank_name: "Banque Misr" }),
    ).toBe("misr");
    expect(accountThemeKey({ code: "B3", name: "حساب إنستاباي", kind: "bank" })).toBe("instapay");
  });

  it("an unknown bank or wallet keeps the plain card", () => {
    expect(
      accountThemeKey({ code: "QNB-1", name: "حساب QNB", kind: "bank", bank_name: "QNB" }),
    ).toBeNull();
    expect(accountThemeKey({ code: "ET-1", name: "اتصالات كاش", kind: "wallet" })).toBeNull();
  });

  it("masked number and lines", () => {
    expect(maskedNumber("100052825924")).toBe("•••• 5924");
    expect(maskedNumber("")).toBe("");
    expect(maskedNumber("12")).toBe("");
    expect(cardLines(ACCOUNT_THEMES.cib, "حساب الشركة CIB")).toEqual({
      title: "البنك التجاري الدولي - CIB",
      sub: "حساب الشركة CIB",
    });
    expect(cardLines(ACCOUNT_THEMES.safe, "الخزينة الرئيسية")).toEqual({
      title: "الخزينة الرئيسية",
      sub: "Cash Safe",
    });
    expect(cardLines(ACCOUNT_THEMES.misr, "بنك مصر")).toEqual({ title: "بنك مصر", sub: "" });
  });
});
