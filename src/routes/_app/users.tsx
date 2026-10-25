import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useAuth, ROLE_LABELS, type Role } from "@/lib/auth";
import { useAction, useRows } from "@/lib/data";
import { dateTime } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { DataTable, ErrorBox, Loading, PageHeader } from "@/components/app/ui";
import { FormDialog } from "@/components/app/FormDialog";

export const Route = createFileRoute("/_app/users")({
  head: () => ({ meta: [
    { title: "Users & roles — Valley X" },
    { name: "description", content: "Valley X users & roles workspace for travel operations." },
    { property: "og:title", content: "Users & roles — Valley X" },
    { property: "og:description", content: "Valley X users & roles workspace for travel operations." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary" },
  ] }),
  component: UsersPage,
});

type UserRow = { id: string; full_name: string; email: string; is_active: boolean; created_at: string; roles: { role: Role }[] };

const GROUPS: { label: string; roles: Role[] }[] = [
  { label: "Management", roles: ["owner", "auditor"] },
  { label: "Pricing", roles: ["pricing_manager", "pricing_employee"] },
  { label: "Sales", roles: ["sales_manager", "sales_employee"] },
  { label: "Finance", roles: ["finance_manager", "finance_employee", "accountant"] },
  { label: "Reservations", roles: ["reservation_manager", "reservation_employee"] },
];

function UsersPage() {
  const { can, session } = useAuth();
  const users = useRows<UserRow>("users", "profiles", "select=*,roles:user_roles(role)&order=created_at");
  const [editing, setEditing] = useState<UserRow | null>(null);
  const active = useAction<{ _user: string; _active: boolean }>("set_user_active", { success: "Updated", refresh: ["users"] });
  if (!can("owner")) return <ErrorBox error={new Error("Only the Owner manages users and roles.")} />;
  if (users.isLoading) return <Loading />;
  if (users.error) return <ErrorBox error={users.error} />;
  return (
    <>
      <PageHeader
        title="Users & roles"
        description="People sign up with their work email, then you assign their team here. Someone without a role sees nothing."
      />
      <DataTable
        rows={users.data ?? []}
        search={(u) => `${u.full_name} ${u.email}`}
        columns={[
          {
            key: "name",
            header: "Person",
            cell: (u) => (
              <span>
                {u.full_name || "—"}
                <span className="block text-xs text-muted-foreground">{u.email}</span>
              </span>
            ),
          },
          {
            key: "roles",
            header: "Roles",
            cell: (u) =>
              u.roles.length ? u.roles.map((r) => ROLE_LABELS[r.role]).join(", ") : <span className="text-[oklch(0.45_0.11_65)]">Waiting for a role</span>,
          },
          { key: "since", header: "Joined", cell: (u) => dateTime(u.created_at) },
          { key: "status", header: "Status", cell: (u) => (u.is_active ? "Active" : <span className="text-bad">Deactivated</span>) },
          {
            key: "act",
            header: "",
            cell: (u) => (
              <div className="flex justify-end gap-1.5">
                <Button size="sm" variant="outline" onClick={() => setEditing(u)}>
                  Change roles
                </Button>
                {u.id !== session?.user.id && (
                  <Button size="sm" variant="ghost" onClick={() => active.mutate({ _user: u.id, _active: !u.is_active })}>
                    {u.is_active ? "Deactivate" : "Reactivate"}
                  </Button>
                )}
              </div>
            ),
          },
        ]}
      />
      {editing && <RolesDialog user={editing} onClose={() => setEditing(null)} />}
    </>
  );
}

function RolesDialog({ user, onClose }: { user: UserRow; onClose: () => void }) {
  const [sel, setSel] = useState<Set<Role>>(new Set(user.roles.map((r) => r.role)));
  const save = useAction<{ _user: string; _roles: Role[] }>("set_user_roles", { success: "Roles saved", refresh: ["users"], onDone: onClose });
  const toggle = (r: Role) =>
    setSel((s) => {
      const n = new Set(s);
      if (n.has(r)) n.delete(r);
      else n.add(r);
      return n;
    });
  return (
    <FormDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={`Roles for ${user.full_name || user.email}`}
      description="Managers approve their team's work. Someone can hold more than one role."
      submitLabel="Save roles"
      busy={save.isPending}
      onSubmit={() => save.mutate({ _user: user.id, _roles: [...sel] })}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        {GROUPS.map((g) => (
          <fieldset key={g.label} className="rounded-md border p-3">
            <legend className="px-1 text-xs text-muted-foreground">{g.label}</legend>
            {g.roles.map((r) => (
              <label key={r} className="flex items-center gap-2 py-1 text-sm">
                <input type="checkbox" checked={sel.has(r)} onChange={() => toggle(r)} className="size-4 accent-[var(--color-primary)]" />
                {ROLE_LABELS[r]}
              </label>
            ))}
          </fieldset>
        ))}
      </div>
    </FormDialog>
  );
}
