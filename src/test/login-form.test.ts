import { describe, expect, it } from "vitest";
import { REMEMBER_KEY, readRemembered, saveRemembered, validateLogin } from "@/features/auth/login-form";
import { signInMessage } from "@/features/auth/session";

const mem = () => {
  const m = new Map<string, string>();
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
    removeItem: (k: string) => void m.delete(k),
    m,
  };
};

describe("login form", () => {
  it("checks the fields in Arabic", () => {
    expect(validateLogin("", "")).toEqual({
      email: "من فضلك أدخل البريد الإلكتروني.",
      password: "من فضلك أدخل كلمة المرور.",
    });
    expect(validateLogin("ahmed@", "x").email).toBe("البريد الإلكتروني غير صحيح.");
    expect(validateLogin(" a@b.co ", "x")).toEqual({});
  });

  it("remembers the email only, and forgets it when unticked", () => {
    const s = mem();
    saveRemembered(true, " a@b.co ", s);
    expect(s.m.get(REMEMBER_KEY)).toBe("a@b.co");
    expect([...s.m.values()].some((v) => v.includes("pass"))).toBe(false);
    expect(readRemembered(s)).toBe("a@b.co");
    saveRemembered(false, "a@b.co", s);
    expect(readRemembered(s)).toBe("");
  });

  it("ignores junk in storage", () => {
    const s = mem();
    s.setItem(REMEMBER_KEY, "not an email");
    expect(readRemembered(s)).toBe("");
    expect(readRemembered(null)).toBe("");
  });

  it("explains a failed sign-in", () => {
    expect(signInMessage({ code: "invalid_credentials" })).toBe("البريد الإلكتروني أو كلمة المرور غير صحيحة.");
    expect(signInMessage({ message: "Invalid login credentials" })).toBe("البريد الإلكتروني أو كلمة المرور غير صحيحة.");
    expect(signInMessage({ status: 429 })).toContain("استنى دقيقة");
  });
});
