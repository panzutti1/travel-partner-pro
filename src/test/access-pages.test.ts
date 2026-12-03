import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import {
  effectivePages,
  isActionPermission,
  pageKey,
  pageState,
  pageVisible,
  pageBlocked,
  pagesDiff,
  readMyPages,
} from "@/features/access/pages";

vi.mock("@/lib/auth", () => ({ useAuth: () => ({}) }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: async () => ({ data: null, error: null }) } }));

describe("page keys", () => {
  it("names a menu entry by group, path and tab", () => {
    expect(pageKey("finance", { to: "/receivables" })).toBe("finance:/receivables");
    expect(pageKey("gm", { to: "/gm-desk", gmTab: "" })).toBe("gm:/gm-desk?gm=");
    expect(pageKey("web", { to: "/website", webTab: "hotels" })).toBe("web:/website?web=hotels");
    expect(pageKey("bookings", { to: "/booking-stages", stage: "price" })).toBe("bookings:/booking-stages?stage=price");
    expect(pageKey("sales", { to: "/booking-stages", offers: true })).toBe("sales:/booking-stages?offers");
  });

  it("every menu page has its row in the migration, and nothing else", async () => {
    const { menuPages } = await import("@/components/foundation/FoundationShell");
    const menu = menuPages().flatMap((g) => g.pages.map((p) => p.key)).sort();
    // the first list + every later migration that adds a page (file name contains «access_pages»)
    const sql = readdirSync("supabase/migrations")
      .filter((f) => f.includes("access_pages"))
      .map((f) => readFileSync(`supabase/migrations/${f}`, "utf8"))
      .join("\n");
    // pages a later migration took out of the menu (DELETE … WHERE key = '…')
    const gone = new Set([...sql.matchAll(/DELETE FROM public\.access_pages WHERE key = '([^']+)'/g)].map((m) => m[1]));
    const db = [...sql.matchAll(/^ {2}\('([^']+)', ARRAY/gm)]
      .map((m) => m[1])
      .filter((k) => !gone.has(k!))
      .sort();
    expect(db).toEqual(menu);
  });
});

describe("what an employee sees", () => {
  const mine = readMyPages({ all: false, known: ["a", "b", "c"], visible: ["a"], extra: ["finance.view"] })!;
  it("known pages follow the general manager, others keep the old rule", () => {
    expect(pageVisible(mine, "a", false)).toBe(true);
    expect(pageVisible(mine, "b", true)).toBe(false);
    expect(pageVisible(mine, "z", true)).toBe(true);
    expect(pageVisible(null, "b", true)).toBe(true);
    expect(pageVisible({ ...mine, all: true }, "b", false)).toBe(false);
    expect(pageVisible({ ...mine, all: true }, "b", true)).toBe(true);
  });
  it("blocks only a page the employee had and lost", () => {
    const can = (p: string) => p === "x.view";
    expect(pageBlocked([{ key: "b", perms: ["x.view"] }], mine, can)).toBe(true);
    // never in his menu (reached by a link): the page keeps its own check
    expect(pageBlocked([{ key: "b", perms: ["y.manage"] }], mine, can)).toBe(false);
    // one entry of the address still visible, or an unknown page
    expect(pageBlocked([{ key: "b", perms: ["x.view"] }, { key: "a", perms: [] }], mine, can)).toBe(false);
    expect(pageBlocked([{ key: "z", perms: ["x.view"] }], mine, can)).toBe(false);
    expect(pageBlocked([{ key: "b", perms: ["x.view"] }], { ...mine, all: true }, can)).toBe(false);
  });
  it("reads the server's answer defensively", () => {
    expect(readMyPages(null)).toBeNull();
    expect(readMyPages({ all: true })).toBeNull();
    expect(mine.extra).toEqual(["finance.view"]);
  });
  it("roles + allowed − denied", () => {
    const s = effectivePages(["a", "b"], ["c"], ["b"]);
    expect([...s].sort()).toEqual(["a", "c"]);
    const role = new Set(["a", "b"]);
    expect(pageState("b", role, new Set(), new Set(["b"]))).toBe("denied");
    expect(pageState("c", role, new Set(["c"]), new Set())).toBe("allowed");
    expect(pageState("a", role, new Set(), new Set())).toBe("role");
    expect(pageState("d", role, new Set(), new Set())).toBe("none");
  });
  it("diff of a role save and action permissions", () => {
    expect(pagesDiff(["a", "b"], ["b", "c"])).toEqual({ added: ["c"], removed: ["a"] });
    expect(isActionPermission("finance.view")).toBe(false);
    expect(isActionPermission("strategy.alerts")).toBe(false);
    expect(isActionPermission("hotel_bookings.manage")).toBe(true);
  });
});
