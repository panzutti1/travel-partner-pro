import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { queryOptions, useSuspenseQuery, useQueryClient, useMutation } from "@tanstack/react-query";
import { Plus, KeyRound, UserCog, Power } from "lucide-react";
import { toast } from "sonner";
import {
  listAccounts,
  createAccount,
  resetAccountPassword,
  setAccountRoles,
  setAccountActive,
} from "@/features/access/access.functions";
import { ACCESS_ROLES, isAccessRole } from "@/features/access/model";
import { useAuth } from "@/lib/auth";
import { Button } from "@/components/ui/button";
import { DataTable, TextField } from "@/components/app/ui";
import { FormDialog } from "@/components/app/FormDialog";

const options = queryOptions({ queryKey: ["access-accounts"], queryFn: () => listAccounts() });
type Account = Awaited<ReturnType<typeof listAccounts>>[number];
export const Route = createFileRoute("/_authenticated/accounts")({
  loader: ({ context }) => context.queryClient.ensureQueryData(options),
  head: () => ({
    meta: [
      { title: "إدارة المستخدمين — Valley X" },
      { name: "description", content: "إدارة حسابات الموظفين والأدوار بأمان." },
      { property: "og:title", content: "إدارة المستخدمين — Valley X" },
      { property: "og:description", content: "إدارة حسابات الموظفين والأدوار بأمان." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Accounts,
});
function Accounts() {
  const { data } = useSuspenseQuery(options);
  const { session, allows } = useAuth();
  const qc = useQueryClient();
  const create = useServerFn(createAccount);
  const reset = useServerFn(resetAccountPassword);
  const roles = useServerFn(setAccountRoles);
  const active = useServerFn(setAccountActive);
  const [dialog, setDialog] = useState<{
    type: "new" | "reset" | "roles" | "active";
    user?: Account;
  } | null>(null);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [selection, setSelection] = useState<string[]>([]);
  const [error, setError] = useState("");
  const action = useMutation({
    mutationFn: async () => {
      if (!dialog) return;
      if (dialog.type === "new") await create({ data: { fullName: name, email, password } });
      else if (dialog.user) {
        if (dialog.type === "reset") await reset({ data: { userId: dialog.user.id, password } });
        if (dialog.type === "roles")
          await roles({ data: { userId: dialog.user.id, roles: selection } });
        if (dialog.type === "active")
          await active({ data: { userId: dialog.user.id, active: !dialog.user.is_active } });
      }
    },
    onSuccess: () => {
      setDialog(null);
      setPassword("");
      toast.success("تم حفظ الإجراء");
      qc.invalidateQueries({ queryKey: ["access-accounts"] });
      qc.invalidateQueries({ queryKey: ["access-audit"] });
    },
    onError: (e) => setError(e instanceof Error ? e.message : "تعذر حفظ الإجراء"),
  });
  const open = (type: "new" | "reset" | "roles" | "active", user?: Account) => {
    setError("");
    setName("");
    setEmail("");
    setPassword("");
    setSelection(user?.access_assignments.map((x) => x.role_code) ?? []);
    setDialog(user ? { type, user } : { type });
  };
  const title =
    dialog?.type === "new"
      ? "إنشاء حساب موظف"
      : dialog?.type === "reset"
        ? "إعادة تعيين كلمة المرور"
        : dialog?.type === "roles"
          ? "تعيين الأدوار"
          : "تأكيد تغيير حالة الحساب";
  return (
    <>
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold">المستخدمون والأدوار</h1>
        {allows("users.create") && (
          <Button onClick={() => open("new")}>
            <Plus className="size-4" />
            إضافة مستخدم
          </Button>
        )}
      </div>
      <DataTable
        rows={data}
        search={(u) => `${u.full_name} ${u.email}`}
        empty={<p className="py-8 text-muted-foreground">لا يوجد مستخدمون.</p>}
        columns={[
          {
            key: "name",
            header: "المستخدم",
            cell: (u) => (
              <div>
                {u.full_name}
                <div dir="ltr" className="mt-1 text-xs text-muted-foreground">
                  {u.email}
                </div>
              </div>
            ),
          },
          {
            key: "roles",
            header: "الأدوار",
            cell: (u) =>
              u.access_assignments
                .map((x) => (isAccessRole(x.role_code) ? ACCESS_ROLES[x.role_code] : x.role_code))
                .join("، ") || "لم يتم تعيين دور",
          },
          {
            key: "active",
            header: "الحالة",
            cell: (u) => (
              <span className={u.is_active ? "text-good" : "text-bad"}>
                {u.is_active ? "نشط" : "غير نشط"}
              </span>
            ),
          },
          {
            key: "actions",
            header: "الإجراءات",
            cell: (u) =>
              u.id === session?.user.id ? (
                <span className="text-xs text-muted-foreground">حسابك الحالي</span>
              ) : (
                <div className="flex gap-1">
                  {allows("users.roles") && (
                    <Button
                      variant="ghost"
                      size="icon"
                      title="تعيين الأدوار"
                      aria-label={`تعيين الأدوار: ${u.full_name}`}
                      onClick={() => open("roles", u)}
                    >
                      <UserCog className="size-4" />
                    </Button>
                  )}
                  {allows("users.reset_password") && (
                    <Button
                      variant="ghost"
                      size="icon"
                      title="إعادة تعيين كلمة المرور"
                      aria-label={`إعادة تعيين كلمة المرور: ${u.full_name}`}
                      onClick={() => open("reset", u)}
                    >
                      <KeyRound className="size-4" />
                    </Button>
                  )}
                  {allows("users.edit") && (
                    <Button
                      variant="ghost"
                      size="icon"
                      title="تغيير حالة الحساب"
                      aria-label={`تغيير حالة الحساب: ${u.full_name}`}
                      onClick={() => open("active", u)}
                    >
                      <Power className="size-4" />
                    </Button>
                  )}
                </div>
              ),
          },
        ]}
      />
      {dialog && (
        <FormDialog
          open
          onOpenChange={(value) => {
            if (!value && !action.isPending) {
              setDialog(null);
              setPassword("");
            }
          }}
          title={title}
          submitLabel="تأكيد"
          busy={action.isPending}
          destructive={dialog.type === "active" && dialog.user?.is_active === true}
          onSubmit={() => action.mutate()}
        >
          {dialog.user && <p className="text-sm text-muted-foreground">{dialog.user.full_name}</p>}
          {dialog.type === "new" && (
            <>
              <TextField
                label="الاسم الكامل"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
                maxLength={120}
              />
              <TextField
                label="البريد الإلكتروني"
                type="email"
                dir="ltr"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
              />
            </>
          )}
          {(dialog.type === "new" || dialog.type === "reset") && (
            <TextField
              label="كلمة المرور الجديدة"
              type="password"
              dir="ltr"
              minLength={12}
              maxLength={128}
              autoComplete="new-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              hint="12 حرفاً على الأقل"
            />
          )}
          {dialog.type === "roles" && (
            <fieldset className="space-y-3">
              {Object.entries(ACCESS_ROLES).map(([code, label]) => (
                <label key={code} className="flex items-center gap-3 text-sm">
                  <input
                    type="checkbox"
                    checked={selection.includes(code)}
                    onChange={(e) =>
                      setSelection((s) =>
                        e.target.checked ? [...s, code] : s.filter((x) => x !== code),
                      )
                    }
                  />
                  {label}
                </label>
              ))}
            </fieldset>
          )}
          {dialog.type === "active" && (
            <p>
              {dialog.user?.is_active
                ? "هل تريد تعطيل هذا الحساب ومنع وصوله إلى النظام؟"
                : "هل تريد تفعيل هذا الحساب؟"}
            </p>
          )}
          {error && (
            <p role="alert" className="text-sm text-bad">
              {error}
            </p>
          )}
        </FormDialog>
      )}
    </>
  );
}
