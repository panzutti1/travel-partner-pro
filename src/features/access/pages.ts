// Pages per role + per-employee exceptions (owner 2026-11-30, «الصلاحيات» phase 1). Pure helpers shared by the side
// menu (FoundationShell) and the general manager's screen. A page key = `<menu group>:<path>[?tab]`, the same keys the
// migration 20261201170000_access_pages put in public.access_pages.

/** What the signed-in employee may see, from public.access_my_pages (null = not loaded: the menu keeps its old rule). */
export type MyPages = { all: boolean; known: ReadonlySet<string>; visible: ReadonlySet<string>; extra: string[] };

export type MenuItemLike = { to: string; gmTab?: string; webTab?: string; stage?: string; offers?: boolean };

/** The page key of a side-menu item. */
export function pageKey(group: string, item: MenuItemLike): string {
  const tab =
    item.gmTab !== undefined
      ? `?gm=${item.gmTab}`
      : item.webTab !== undefined
        ? `?web=${item.webTab}`
        : item.stage
          ? `?stage=${item.stage}`
          : item.offers
            ? "?offers"
            : "";
  return `${group}:${item.to}${tab}`;
}

/** Shown in the menu? Pages the database knows follow the general manager's choice; any other page keeps its old rule,
 *  and so does the general manager himself (his menu follows his permissions, as before). */
export function pageVisible(pages: MyPages | null, key: string, oldRule: boolean): boolean {
  if (!pages || pages.all || !pages.known.has(key)) return oldRule;
  return pages.visible.has(key);
}

/** Is this address taken away from the employee? Only when one of its menu entries was his by the old rule (or the
 *  general manager denied it to him) and none is visible now; an address he never had in the menu keeps its own check. */
export function pageBlocked(
  entries: { key: string; perms: readonly string[] }[],
  pages: MyPages,
  allows: (p: string) => boolean,
): boolean {
  if (pages.all || entries.length === 0) return false;
  if (entries.some((e) => !pages.known.has(e.key) || pages.visible.has(e.key))) return false;
  return entries.some((e) => e.perms.some((p) => allows(p)));
}

export function readMyPages(v: unknown): MyPages | null {
  if (!v || typeof v !== "object") return null;
  const o = v as { all?: unknown; known?: unknown; visible?: unknown; extra?: unknown };
  const list = (x: unknown) => (Array.isArray(x) ? x.filter((s): s is string => typeof s === "string") : []);
  if (!Array.isArray(o.known)) return null;
  return { all: o.all === true, known: new Set(list(o.known)), visible: new Set(list(o.visible)), extra: list(o.extra) };
}

/** An employee's pages: his roles' pages, plus the pages allowed to him, minus the pages denied to him. */
export function effectivePages(rolePages: Iterable<string>, allow: Iterable<string>, deny: Iterable<string>): Set<string> {
  const out = new Set(rolePages);
  for (const k of allow) out.add(k);
  for (const k of deny) out.delete(k);
  return out;
}

/** Where a page comes from for one employee (the screen's colour). */
export type PageState = "role" | "allowed" | "denied" | "none";
export function pageState(key: string, rolePages: ReadonlySet<string>, allow: ReadonlySet<string>, deny: ReadonlySet<string>): PageState {
  if (deny.has(key)) return "denied";
  if (allow.has(key)) return "allowed";
  return rolePages.has(key) ? "role" : "none";
}

/** What a save of a role's pages adds and removes. */
export function pagesDiff(before: Iterable<string>, after: Iterable<string>): { added: string[]; removed: string[] } {
  const b = new Set(before);
  const a = new Set(after);
  return { added: [...a].filter((k) => !b.has(k)).sort(), removed: [...b].filter((k) => !a.has(k)).sort() };
}

/** A permission that lets the employee DO something, not only see (the screen warns before allowing such a page). */
export const isActionPermission = (p: string) => !(p.endsWith(".view") || p === "crm.use" || p.startsWith("strategy."));
