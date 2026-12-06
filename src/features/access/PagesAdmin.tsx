// «الصلاحيات» — the general manager picks the pages of every role and, for one employee, allows a page from another
// department or denies a page of his role (owner 2026-11-30, phase 1: whole pages; actions keep their permissions).
import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, Lock, LoaderCircle, Save } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ErrorBox, Loading, NativeSelect, PageHeader } from "@/components/app/ui";
import { NoAccess } from "@/features/master-data/components";
import { menuPages } from "@/components/foundation/FoundationShell";
import { useAuth } from "@/lib/auth";
import { cn } from "@/lib/utils";
import { effectivePages, isActionPermission, pageState, pagesDiff } from "./pages";
import { pagesAdminKey, pagesAdminQuery, saveRolePages, setUserPage, type PagesAdmin } from "./pages-api";

const GM = "general_manager";

/** The side menu as the screen shows it: only pages the database knows (the same keys). */
function useMenu(d: PagesAdmin | undefined) {
  return useMemo(() => {
    const known = new Map((d?.pages ?? []).map((p) => [p.key, p.grants] as const));
    const label = new Map<string, string>();
    const groups = menuPages()
      .map((g) => ({ ...g, pages: g.pages.filter((p) => known.has(p.key)) }))
      .filter((g) => g.pages.length > 0);
    for (const g of groups) for (const p of g.pages) label.set(p.key, `${g.label} ← ${p.label}`);
    const acts = (key: string) => (known.get(key) ?? []).some(isActionPermission);
    const grants = (key: string) => known.get(key) ?? [];
    return { groups, label, acts, grants };
  }, [d]);
}

function ActHint() {
  return (
    <span
      className="inline-flex items-center gap-1 text-[11px] text-amber-700 dark:text-amber-400"
      title="الصفحة دي بتشتغل بصلاحية عمل: اللي ياخدها كاستثناء هيقدر كمان يعمل العمليات بتاعتها"
    >
      <AlertTriangle className="size-3" aria-hidden="true" /> فيها عمليات
    </span>
  );
}

function RolesTab({ d }: { d: PagesAdmin }) {
  const qc = useQueryClient();
  const menu = useMenu(d);
  const editable = d.roles.filter((r) => r.code !== GM);
  const [code, setCode] = useState(editable[0]?.code ?? "");
  const role = d.roles.find((r) => r.code === code);
  const [draft, setDraft] = useState<Record<string, Set<string>>>({});
  const current = draft[code] ?? new Set(role?.pages ?? []);
  const diff = pagesDiff(role?.pages ?? [], current);
  const changed = diff.added.length + diff.removed.length > 0;
  const [ask, setAsk] = useState(false);
  const set = (next: Set<string>) => setDraft((x) => ({ ...x, [code]: next }));
  const toggle = (key: string, on: boolean) => {
    const n = new Set(current);
    if (on) n.add(key);
    else n.delete(key);
    set(n);
  };
  const save = useMutation({
    mutationFn: () => saveRolePages(code, [...current]),
    onSuccess: (r) => {
      toast.success(`اتحفظ — ${r.added.length} صفحة زيادة، ${r.removed.length} اتشالت (${r.users} موظف)`);
      setDraft((x) => {
        const n = { ...x };
        delete n[code];
        return n;
      });
      setAsk(false);
      void qc.invalidateQueries({ queryKey: pagesAdminKey });
    },
    onError: (e: Error) => toast.error(e.message),
  });
  if (!role) return <p className="py-6 text-muted-foreground">مفيش أدوار.</p>;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <label className="text-xs text-muted-foreground">
          الدور
          <NativeSelect value={code} onChange={(e) => setCode(e.target.value)} className="w-64">
            {editable.map((r) => (
              <option key={r.code} value={r.code}>
                {r.label} {draft[r.code] ? "•" : ""}
              </option>
            ))}
          </NativeSelect>
        </label>
        <p className="text-sm text-muted-foreground">
          {role.users.length ? `فيه ${role.users.length}: ${role.users.map((u) => u.name).join("، ")}` : "مفيش موظفين في الدور ده"}
        </p>
        <div className="ms-auto flex gap-2">
          {changed && (
            <Button variant="ghost" onClick={() => set(new Set(role.pages))}>
              رجّع زي ما كان
            </Button>
          )}
          <Button onClick={() => setAsk(true)} disabled={!changed}>
            <Save className="size-4" /> احفظ
          </Button>
        </div>
      </div>
      <p className="flex items-center gap-1.5 rounded-lg border bg-muted/40 p-2 text-xs text-muted-foreground">
        <Lock className="size-3.5" aria-hidden="true" /> دور «المدير العام» مش بيتعدّل هنا. وعلامة «هتتفتح فاضية» = الدور مالوش الصلاحية اللي الصفحة بتشتغل بيها (اديها لموظف بعينه بـ «زوّد»).
      </p>
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {menu.groups.map((g) => {
          const on = g.pages.filter((p) => current.has(p.key)).length;
          return (
            <div key={g.key} className="rounded-xl border bg-card p-3">
              <label className="mb-2 flex items-center gap-2 font-semibold">
                <Checkbox
                  checked={on === g.pages.length ? true : on === 0 ? false : "indeterminate"}
                  onCheckedChange={(v) => {
                    const n = new Set(current);
                    for (const p of g.pages) {
                      if (v === true) n.add(p.key);
                      else n.delete(p.key);
                    }
                    set(n);
                  }}
                />
                {g.label}
                <span className="ms-auto text-xs font-normal text-muted-foreground">
                  {on} / {g.pages.length}
                </span>
              </label>
              <ul className="space-y-1.5 ps-1">
                {g.pages.map((p) => {
                  const was = role.pages.includes(p.key);
                  const is = current.has(p.key);
                  return (
                    <li key={p.key}>
                      <label className="flex items-center gap-2 text-sm">
                        <Checkbox checked={is} onCheckedChange={(v) => toggle(p.key, v === true)} />
                        <span className={cn(was !== is && "font-semibold text-primary")}>{p.label}</span>
                        {was !== is && <span className="text-[11px] text-primary">{is ? "هتتضاف" : "هتتشال"}</span>}
                        {is && !menu.grants(p.key).some((x) => role.perms.includes(x)) && (
                          <span
                            className="inline-flex items-center gap-1 text-[11px] text-amber-700 dark:text-amber-400"
                            title="الدور ده مالوش الصلاحية اللي الصفحة بتشتغل بيها، فهتتفتح فاضية أو مقفولة. اديها لموظف بعينه بـ «زوّد» من تبويب الموظفين."
                          >
                            <AlertTriangle className="size-3" aria-hidden="true" /> هتتفتح فاضية
                          </span>
                        )}
                      </label>
                    </li>
                  );
                })}
              </ul>
            </div>
          );
        })}
      </div>
      {ask && (
        <Dialog open onOpenChange={(o) => !o && setAsk(false)}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>تحفظ صفحات «{role.label}»؟</DialogTitle>
              <DialogDescription>
                التعديل ده هيأثر على {role.users.length} موظف
                {role.users.length ? `: ${role.users.map((u) => u.name).join("، ")}` : ""}.
              </DialogDescription>
            </DialogHeader>
            <div className="max-h-72 space-y-2 overflow-auto text-sm">
              {diff.added.length > 0 && (
                <div>
                  <p className="font-semibold text-good">هيشوفوا كمان:</p>
                  <ul className="list-inside list-disc">{diff.added.map((k) => <li key={k}>{menu.label.get(k) ?? k}</li>)}</ul>
                </div>
              )}
              {diff.removed.length > 0 && (
                <div>
                  <p className="font-semibold text-bad">مش هيشوفوا:</p>
                  <ul className="list-inside list-disc">{diff.removed.map((k) => <li key={k}>{menu.label.get(k) ?? k}</li>)}</ul>
                </div>
              )}
              <p className="text-xs text-muted-foreground">
                الموظف بيشوف التغيير لما يحدّث الصفحة أو يدخل تاني. الصفحة اللي اتشالت بتختفي من القايمة ورابطها ما بيفتحش؛ زراير العمليات جوه الصفحات زي ما هي.
              </p>
            </div>
            <DialogFooter>
              <Button variant="ghost" onClick={() => setAsk(false)}>
                رجوع
              </Button>
              <Button onClick={() => save.mutate()} disabled={save.isPending}>
                {save.isPending ? <LoaderCircle className="size-4 animate-spin" /> : <Save className="size-4" />} احفظ
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}

const MODES = [
  { mode: null, label: "زي دوره" },
  { mode: "allow", label: "زوّد" },
  { mode: "deny", label: "امنع" },
] as const;

function PeopleTab({ d }: { d: PagesAdmin }) {
  const qc = useQueryClient();
  const menu = useMenu(d);
  const [q, setQ] = useState("");
  const [id, setId] = useState(d.users.find((u) => !u.roles.includes(GM))?.id ?? "");
  const user = d.users.find((u) => u.id === id);
  const people = d.users.filter((u) => !q.trim() || u.name.includes(q.trim()));
  const rolePages = useMemo(
    () => new Set(d.roles.filter((r) => user?.roles.includes(r.code)).flatMap((r) => r.pages)),
    [d, user],
  );
  const allow = new Set(user?.allow ?? []);
  const deny = new Set(user?.deny ?? []);
  const sees = effectivePages(rolePages, allow, deny);
  const roleLabel = (c: string) => d.roles.find((r) => r.code === c)?.label ?? c;
  const go = useMutation({
    mutationFn: (a: { page: string; mode: "allow" | "deny" | null }) => setUserPage(id, a.page, a.mode),
    onSuccess: (_r, a) => {
      toast.success(`${user?.name ?? ""}: ${menu.label.get(a.page) ?? a.page} — ${MODES.find((m) => m.mode === a.mode)?.label}`);
      void qc.invalidateQueries({ queryKey: pagesAdminKey });
    },
    onError: (e: Error) => toast.error(e.message),
  });
  return (
    <div className="grid gap-4 lg:grid-cols-[16rem_minmax(0,1fr)]">
      <div className="space-y-2">
        <Input placeholder="دوّر على موظف" value={q} onChange={(e) => setQ(e.target.value)} />
        <ul className="max-h-[60vh] space-y-1 overflow-auto rounded-xl border p-1">
          {people.map((u) => (
            <li key={u.id}>
              <button
                type="button"
                onClick={() => setId(u.id)}
                className={cn(
                  "w-full rounded-lg px-2 py-1.5 text-start text-sm hover:bg-muted",
                  u.id === id && "bg-primary/10 font-semibold text-primary",
                )}
              >
                {u.name}
                {u.allow.length + u.deny.length > 0 && (
                  <span className="ms-1 text-[11px] text-amber-700 dark:text-amber-400">({u.allow.length + u.deny.length} استثناء)</span>
                )}
                <span className="block text-[11px] font-normal text-muted-foreground">{u.roles.map(roleLabel).join("، ") || "مالوش دور"}</span>
              </button>
            </li>
          ))}
        </ul>
      </div>
      {!user ? (
        <p className="py-6 text-muted-foreground">اختار موظف.</p>
      ) : user.roles.includes(GM) ? (
        <p className="flex items-center gap-1.5 py-6 text-muted-foreground">
          <Lock className="size-4" aria-hidden="true" /> {user.name} مدير عام — صفحاته مش بتتعدّل هنا.
        </p>
      ) : (
        <div className="space-y-3">
          <div className="rounded-xl border bg-card p-3 text-sm">
            <p className="font-semibold">{user.name}</p>
            <p className="text-muted-foreground">
              أدواره: {user.roles.map(roleLabel).join("، ") || "مالوش دور"} · بيشوف {sees.size} صفحة
              {allow.size ? ` · ${allow.size} زيادة` : ""}
              {deny.size ? ` · ${deny.size} ممنوعة` : ""}
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              «زوّد» = يشوف الصفحة دي حتى لو مش في دوره، والسيستم بيديله معاها اللي بتشتغل بيه. «امنع» = تختفي عنده حتى لو في دوره.
            </p>
          </div>
          <div className="grid gap-3 md:grid-cols-2">
            {menu.groups.map((g) => (
              <div key={g.key} className="rounded-xl border bg-card p-3">
                <p className="mb-2 font-semibold">{g.label}</p>
                <ul className="space-y-2">
                  {g.pages.map((p) => {
                    const st = pageState(p.key, rolePages, allow, deny);
                    const mode = st === "allowed" ? "allow" : st === "denied" ? "deny" : null;
                    const visible = sees.has(p.key);
                    return (
                      <li key={p.key} className="flex flex-wrap items-center gap-2 text-sm">
                        <span
                          className={cn(
                            "size-2 shrink-0 rounded-full",
                            visible ? (st === "allowed" ? "bg-primary" : "bg-good") : st === "denied" ? "bg-bad" : "bg-muted-foreground/30",
                          )}
                          aria-hidden="true"
                        />
                        <span className={cn(!visible && "text-muted-foreground")}>{p.label}</span>
                        <span className="text-[11px] text-muted-foreground">
                          {rolePages.has(p.key) ? "في دوره" : "مش في دوره"}
                        </span>
                        {!rolePages.has(p.key) && menu.acts(p.key) && <ActHint />}
                        <span className="ms-auto inline-flex rounded-lg border p-0.5">
                          {MODES.map((m) => (
                            <button
                              key={m.label}
                              type="button"
                              disabled={go.isPending || (m.mode === "allow" && rolePages.has(p.key) && mode !== "allow")}
                              onClick={() => mode !== m.mode && go.mutate({ page: p.key, mode: m.mode })}
                              className={cn(
                                "rounded-md px-2 py-0.5 text-xs disabled:opacity-40",
                                mode === m.mode &&
                                  (m.mode === "deny" ? "bg-bad text-white" : m.mode === "allow" ? "bg-primary-solid text-primary-foreground" : "bg-muted font-semibold"),
                              )}
                            >
                              {m.label}
                            </button>
                          ))}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function LogTab({ d }: { d: PagesAdmin }) {
  const menu = useMenu(d);
  const name = (k: unknown) => (typeof k === "string" ? (menu.label.get(k) ?? k) : "");
  const list = (v: unknown) => (Array.isArray(v) ? v.map(name).join("، ") : "");
  const word = (m: unknown) => (m === "allow" ? "زوّد" : m === "deny" ? "امنع" : "زي دوره");
  if (d.log.length === 0) return <p className="py-6 text-muted-foreground">مفيش تغييرات لسه.</p>;
  return (
    <ul className="space-y-2">
      {d.log.map((l, i) => (
        <li key={i} className="rounded-xl border bg-card p-3 text-sm">
          <p className="text-xs text-muted-foreground" dir="ltr">
            {new Date(l.at).toLocaleString("en-GB", { timeZone: "Africa/Cairo" })} · {l.by ?? ""}
          </p>
          {l.action === "access_role_pages" ? (
            <p>
              دور «{String(l.details["role_label"] ?? l.details["role"])}» ({String(l.details["users"] ?? 0)} موظف)
              {list(l.details["added"]) && <span className="block text-good">زيادة: {list(l.details["added"])}</span>}
              {list(l.details["removed"]) && <span className="block text-bad">اتشال: {list(l.details["removed"])}</span>}
            </p>
          ) : (
            <p>
              {String(l.details["name"] ?? "")}: {name(l.details["page"])} — من «{word(l.details["from"])}» لـ «{word(l.details["to"])}»
            </p>
          )}
        </li>
      ))}
    </ul>
  );
}

export function PagesAdminPage() {
  const { allows } = useAuth();
  const ok = allows("access.manage");
  const q = useQuery({ ...pagesAdminQuery, enabled: ok });
  return (
    <div>
      <PageHeader
        title="الصلاحيات"
        description="مين يشوف أنهي صفحة: صفحات كل دور، واستثناءات لموظف بعينه. المدير العام بس."
      />
      {!ok ? (
        <NoAccess what="الصلاحيات" />
      ) : q.isLoading ? (
        <Loading label="بيحمّل الصلاحيات" />
      ) : q.error ? (
        <ErrorBox error={q.error} />
      ) : q.data ? (
        <Tabs defaultValue="roles">
          <TabsList>
            <TabsTrigger value="roles">الأدوار</TabsTrigger>
            <TabsTrigger value="people">الموظفين</TabsTrigger>
            <TabsTrigger value="log">سجل التغييرات</TabsTrigger>
          </TabsList>
          <TabsContent value="roles" className="pt-4">
            <RolesTab d={q.data} />
          </TabsContent>
          <TabsContent value="people" className="pt-4">
            <PeopleTab d={q.data} />
          </TabsContent>
          <TabsContent value="log" className="pt-4">
            <LogTab d={q.data} />
          </TabsContent>
        </Tabs>
      ) : null}
    </div>
  );
}
