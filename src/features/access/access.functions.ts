import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { activationSchema, newAccountSchema, resetAccountSchema, rolesSchema } from "./validation";

export const listAccounts = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const check = await context.supabase.rpc("access_can", { _permission: "users.view" });
    if (check.error || !check.data) throw new Error("ليس لديك صلاحية عرض المستخدمين.");
    const rows = await context.supabase
      .from("profiles")
      .select("id,full_name,email,is_active,created_at,access_assignments(role_code)")
      .order("created_at");
    if (rows.error) throw new Error("تعذر تحميل المستخدمين.");
    return rows.data;
  });

export const createAccount = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(newAccountSchema)
  .handler(async ({ data, context }) => {
    const check = await context.supabase.rpc("access_can", { _permission: "users.create" });
    if (check.error || !check.data) throw new Error("ليس لديك صلاحية إنشاء حساب.");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const result = await supabaseAdmin.auth.admin.createUser({
      email: data.email,
      password: data.password,
      email_confirm: true,
      user_metadata: { full_name: data.fullName },
    });
    if (result.error || !result.data.user)
      throw new Error("تعذر إنشاء الحساب. تحقق من البريد الإلكتروني أو سياسة كلمة المرور.");
    const audit = await context.supabase.rpc("access_log_admin", {
      _action: "account_created",
      _user: result.data.user.id,
    });
    if (audit.error)
      throw new Error(
        "تم إنشاء الحساب ولكن تعذر تسجيل الإجراء. راجع سجل المستخدمين قبل إعادة المحاولة.",
      );
    return { id: result.data.user.id };
  });

export const resetAccountPassword = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(resetAccountSchema)
  .handler(async ({ data, context }) => {
    const check = await context.supabase.rpc("access_can", { _permission: "users.reset_password" });
    if (check.error || !check.data || data.userId === context.userId)
      throw new Error("هذا الإجراء متاح لمسؤول مخول على حساب مستخدم آخر فقط.");
    // Require an audit record before changing a credential; never log password input.
    const audit = await context.supabase.rpc("access_log_admin", {
      _action: "password_reset",
      _user: data.userId,
    });
    if (audit.error) throw new Error("تعذر تسجيل طلب إعادة التعيين. لم يتم تغيير كلمة المرور.");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const result = await supabaseAdmin.auth.admin.updateUserById(data.userId, {
      password: data.password,
    });
    if (result.error) throw new Error("تعذر تغيير كلمة المرور. تحقق من سياسة كلمة المرور.");
    return { success: true };
  });

export const setAccountRoles = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(rolesSchema)
  .handler(async ({ data, context }) => {
    const result = await context.supabase.rpc("access_set_roles", {
      _user: data.userId,
      _roles: data.roles,
    });
    if (result.error) throw new Error("تعذر حفظ الأدوار. لا يمكنك تغيير صلاحيات حسابك.");
    return { success: true };
  });
export const setAccountActive = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(activationSchema)
  .handler(async ({ data, context }) => {
    const result = await context.supabase.rpc("access_set_active", {
      _user: data.userId,
      _active: data.active,
    });
    if (result.error) throw new Error("تعذر تحديث حالة الحساب. لا يمكنك تعطيل حسابك.");
    return { success: true };
  });
export const listAudit = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const check = await context.supabase.rpc("access_can", { _permission: "audit.view" });
    if (check.error || !check.data) throw new Error("ليس لديك صلاحية عرض سجل التدقيق.");
    const result = await context.supabase
      .from("audit_log")
      .select(
        "id,action,entity,entity_id,created_at,actor:profiles!audit_log_actor_id_fkey(full_name)",
      )
      .order("created_at", { ascending: false })
      .limit(100);
    if (result.error) throw new Error("تعذر تحميل سجل التدقيق.");
    return result.data;
  });
