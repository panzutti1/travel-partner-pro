// Staff accounts (owner, 2026-11-14: the app is served as plain files, no app server). Reads and role /
// activation changes go straight to Supabase as the signed-in user (RLS + access_* RPCs decide);
// creating an account and setting another account's password go through the `access-admin` Edge
// Function, the only place that holds the admin key. Same call shape as before: fn({ data }).
import { supabase } from "@/integrations/supabase/client";
import { activationSchema, newAccountSchema, resetAccountSchema, rolesSchema } from "./validation";
import type { z } from "zod";

async function admin(body: Record<string, unknown>) {
  const r = await supabase.functions.invoke("access-admin", { body });
  if (r.error) {
    // the function answers { error } with a 4xx; read it for the message
    const ctx = (r.error as { context?: Response }).context;
    let msg = "";
    try {
      msg = ctx ? (((await ctx.json()) as { error?: string }).error ?? "") : "";
    } catch {
      msg = "";
    }
    throw new Error(msg || "تعذر تنفيذ الطلب. حاول تاني.");
  }
  return r.data as Record<string, unknown>;
}

async function can(permission: string) {
  const r = await supabase.rpc("access_can", { _permission: permission });
  return !r.error && Boolean(r.data);
}

export async function listAccounts() {
  if (!(await can("users.view"))) throw new Error("ليس لديك صلاحية عرض المستخدمين.");
  const rows = await supabase
    .from("profiles")
    .select("id,full_name,email,is_active,created_at,access_assignments(role_code)")
    .order("created_at");
  if (rows.error) throw new Error("تعذر تحميل المستخدمين.");
  return rows.data;
}

export async function createAccount({ data }: { data: z.input<typeof newAccountSchema> }) {
  const d = newAccountSchema.parse(data);
  const r = await admin({ action: "create", ...d });
  return { id: String(r["id"]) };
}

export async function resetAccountPassword({ data }: { data: z.input<typeof resetAccountSchema> }) {
  const d = resetAccountSchema.parse(data);
  await admin({ action: "reset_password", ...d });
  return { success: true };
}

export async function setAccountRoles({ data }: { data: z.input<typeof rolesSchema> }) {
  const d = rolesSchema.parse(data);
  const result = await supabase.rpc("access_set_roles", { _user: d.userId, _roles: d.roles });
  if (result.error) throw new Error("تعذر حفظ الأدوار. لا يمكنك تغيير صلاحيات حسابك.");
  return { success: true };
}

export async function setAccountActive({ data }: { data: z.input<typeof activationSchema> }) {
  const d = activationSchema.parse(data);
  const result = await supabase.rpc("access_set_active", { _user: d.userId, _active: d.active });
  if (result.error) throw new Error("تعذر تحديث حالة الحساب. لا يمكنك تعطيل حسابك.");
  return { success: true };
}

export async function listAudit() {
  if (!(await can("audit.view"))) throw new Error("ليس لديك صلاحية عرض سجل التدقيق.");
  const result = await supabase
    .from("audit_log")
    .select(
      "id,action,entity,entity_id,created_at,actor:profiles!audit_log_actor_id_fkey(full_name)",
    )
    .order("created_at", { ascending: false })
    .limit(100);
  if (result.error) throw new Error("تعذر تحميل سجل التدقيق.");
  return result.data;
}
