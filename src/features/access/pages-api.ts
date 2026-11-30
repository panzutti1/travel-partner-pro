// «الصلاحيات» (general manager only): reads and saves pages per role and per-employee exceptions.
import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

export type PagesAdmin = {
  pages: { key: string; grants: string[] }[];
  roles: { code: string; label: string; perms: string[]; pages: string[]; users: { id: string; name: string }[] }[];
  users: { id: string; name: string; job: string | null; roles: string[]; allow: string[]; deny: string[] }[];
  log: { at: string; by: string | null; action: string; details: Record<string, unknown> }[];
};

async function call<T>(fn: string, args: Record<string, unknown> | undefined, fallback: string): Promise<T> {
  const r = await supabase.rpc(fn as never, (args ?? {}) as never);
  if (r.error) throw new Error(r.error.message || fallback);
  return r.data as T;
}

export const pagesAdminKey = ["access-pages-admin"] as const;
export const pagesAdminQuery = queryOptions({
  queryKey: pagesAdminKey,
  queryFn: () => call<PagesAdmin>("access_pages_admin", undefined, "تعذر تحميل الصلاحيات."),
});

export const saveRolePages = (role: string, pages: string[]) =>
  call<{ added: string[]; removed: string[]; users: number }>(
    "access_role_pages_set",
    { _role: role, _pages: pages },
    "تعذر حفظ صفحات الدور.",
  );

export const setUserPage = (user: string, page: string, mode: "allow" | "deny" | null) =>
  call<{ page: string; mode: string | null }>(
    "access_user_page_set",
    { _user: user, _page: page, _mode: mode },
    "تعذر حفظ الاستثناء.",
  );
