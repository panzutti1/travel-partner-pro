// Pure helpers for the login page (owner 2026-11-25): field checks and «تذكرني».
// «تذكرني» keeps the EMAIL only. Passwords are never stored by the app: the browser / password manager saves them
// (autocomplete="username" + "current-password"), and the session itself is Supabase's (persistSession).

export const REMEMBER_KEY = "vx.login.email";

export type LoginErrors = { email?: string; password?: string };

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function validateLogin(
  email: string,
  password: string,
  tr: (ar: string, en: string) => string = (ar) => ar,
): LoginErrors {
  const out: LoginErrors = {};
  const e = email.trim();
  if (!e) out.email = tr("من فضلك أدخل البريد الإلكتروني.", "Please enter your email.");
  else if (!EMAIL_RE.test(e)) out.email = tr("البريد الإلكتروني غير صحيح.", "This email address is not valid.");
  if (!password) out.password = tr("من فضلك أدخل كلمة المرور.", "Please enter your password.");
  return out;
}

type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;

const store = (): Store | null => {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
};

/** the email saved by «تذكرني» on this device, or "" */
export function readRemembered(s: Store | null = store()): string {
  try {
    const v = s?.getItem(REMEMBER_KEY) ?? "";
    return EMAIL_RE.test(v) ? v : "";
  } catch {
    return "";
  }
}

/** keep the email when «تذكرني» is ticked, forget it otherwise */
export function saveRemembered(remember: boolean, email: string, s: Store | null = store()) {
  try {
    if (remember && EMAIL_RE.test(email.trim())) s?.setItem(REMEMBER_KEY, email.trim());
    else s?.removeItem(REMEMBER_KEY);
  } catch {
    /* private mode / storage blocked: nothing to remember */
  }
}
