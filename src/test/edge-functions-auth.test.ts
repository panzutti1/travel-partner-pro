// Static checks on every Edge Function's request flow (they run with verify_jwt = false and check the caller
// themselves). Reads the source only — nothing is deployed or called.
import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { join } from "node:path";

const root = join(__dirname, "..", "..", "supabase");
const active = readdirSync(join(root, "functions")).filter((d) =>
  existsSync(join(root, "functions", d, "index.ts")),
);
const retired = existsSync(join(root, "functions-retired"))
  ? readdirSync(join(root, "functions-retired")).filter((d) =>
      existsSync(join(root, "functions-retired", d, "index.ts")),
    )
  : [];
const src = (dir: string, name: string) => readFileSync(join(root, dir, name, "index.ts"), "utf8");

/** Position of the first match, or Infinity. */
const at = (s: string, re: RegExp) => {
  const m = re.exec(s);
  return m ? m.index : Infinity;
};

describe("Edge Functions check the caller before doing anything", () => {
  const all = [
    ...active.map((n) => ["functions", n] as const),
    ...retired.map((n) => ["functions-retired", n] as const),
  ];

  it("the repo has the functions we know are deployed", () => {
    expect(active.sort()).toEqual(["access-admin", "hotel-photo-import"]);
    expect(retired).toContain("send-email");
  });

  it.each(all)("%s/%s refuses a request without a token (401)", (dir, name) => {
    const s = src(dir, name);
    expect(s).toMatch(/if \(!token\) return fail\([^)]*401\)/);
  });

  it.each(all)(
    "%s/%s verifies the session with auth.getUser before reading the body",
    (dir, name) => {
      const s = src(dir, name);
      const getUser = at(s, /auth\.getUser\(token\)/);
      expect(getUser).toBeLessThan(Infinity);
      expect(s).toMatch(/if \(me\.error \|\| !me\.data\.user\) return fail\([^)]*401\)/);
      expect(getUser).toBeLessThan(at(s, /await req\.json\(\)/));
    },
  );

  it.each(all)("%s/%s uses the service key only after the session check", (dir, name) => {
    const s = src(dir, name);
    const firstServiceUse = at(s, /createClient\(url, service/);
    if (firstServiceUse === Infinity) return; // no service key at all (send-email)
    expect(at(s, /auth\.getUser\(token\)/)).toBeLessThan(firstServiceUse);
  });

  it("access-admin checks the permission (as the caller) before each admin call", () => {
    const s = src("functions", "access-admin");
    expect(at(s, /can\("users\.create"\)/)).toBeLessThan(at(s, /admin\.auth\.admin\.createUser/));
    expect(at(s, /can\("users\.reset_password"\)/)).toBeLessThan(
      at(s, /admin\.auth\.admin\.updateUserById/),
    );
    // nobody resets their own password through it, and the audit row is written before the change
    expect(s).toMatch(/userId === me\.data\.user\.id \|\|/);
    expect(at(s, /_action: "password_reset"/)).toBeLessThan(at(s, /updateUserById/));
  });

  it("hotel-photo-import needs hotels.manage and only fetches Booking.com image URLs", () => {
    const s = src("functions", "hotel-photo-import");
    expect(at(s, /_permission: "hotels\.manage"/)).toBeLessThan(
      at(s, /createClient\(url, service/),
    );
    expect(s).toMatch(/const PHOTO =\s*\/\^https:\\\/\\\/cf\\\.bstatic\\\.com\\\//);
    expect(s).toMatch(/urls\.every\(\(u\) => PHOTO\.test\(u\)\)/);
  });

  it.each(all)("%s/%s never logs a password, token or key", (dir, name) => {
    const logs = src(dir, name).match(/console\.(log|error|warn)\([^;]*\)/g) ?? [];
    // labels in quotes are fine; what matters is which values are passed
    for (const l of logs)
      expect(l.replace(/"[^"]*"/g, '""')).not.toMatch(/password|token|service|anon|pass\b/i);
  });

  it("send-email is kept only as retired source, outside supabase/functions/", () => {
    expect(active).not.toContain("send-email");
    expect(src("functions-retired", "send-email")).toMatch(/email_send_begin/);
  });
});
