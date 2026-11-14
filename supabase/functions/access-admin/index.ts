// Staff accounts that need the admin key (create an account, set another account's password).
// Replaces the TanStack server functions so the app can be served as plain files (owner, 2026-11-14).
// The caller's own session decides everything: access_can(...) and access_log_admin(...) run as the
// caller; only the auth admin call uses the service key, which never leaves this function.
import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, "Content-Type": "application/json" },
  });
const fail = (message: string, status = 400) => json({ error: message }, status);

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return fail("Method not allowed", 405);
  const url = Deno.env.get("SUPABASE_URL")!;
  const anon = Deno.env.get("SUPABASE_ANON_KEY")!;
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const auth = req.headers.get("Authorization") ?? "";
  const token = auth.replace(/^Bearer\s+/i, "");
  if (!token) return fail("سجّل الدخول الأول.", 401);
  const user = createClient(url, anon, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const me = await user.auth.getUser(token);
  if (me.error || !me.data.user) return fail("سجّل الدخول الأول.", 401);
  const admin = createClient(url, service, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return fail("طلب غير صالح.");
  }
  const can = async (p: string) => {
    const r = await user.rpc("access_can", { _permission: p });
    return !r.error && r.data === true;
  };

  if (body.action === "create") {
    const email = String(body.email ?? "").trim();
    const fullName = String(body.fullName ?? "").trim();
    const password = String(body.password ?? "");
    if (
      !EMAIL.test(email) ||
      fullName.length < 1 ||
      fullName.length > 120 ||
      password.length < 12 ||
      password.length > 128
    )
      return fail("بيانات الحساب غير مكتملة (كلمة المرور 12 حرف على الأقل).");
    if (!(await can("users.create"))) return fail("ليس لديك صلاحية إنشاء حساب.", 403);
    const r = await admin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { full_name: fullName },
    });
    if (r.error || !r.data.user) {
      console.error("create", r.error?.status, r.error?.code, r.error?.message);
      const code = r.error?.code ?? "";
      return fail(
        code === "email_exists" || code === "user_already_exists"
          ? "الإيميل ده عليه حساب بالفعل."
          : code === "weak_password"
            ? "كلمة المرور ضعيفة أو متسربة قبل كده — جرّب كلمة أطول فيها حروف وأرقام."
            : "تعذر إنشاء الحساب. تحقق من البريد الإلكتروني.",
      );
    }
    const audit = await user.rpc("access_log_admin", {
      _action: "account_created",
      _user: r.data.user.id,
    });
    if (audit.error)
      return fail(
        "تم إنشاء الحساب ولكن تعذر تسجيل الإجراء. راجع سجل المستخدمين قبل إعادة المحاولة.",
      );
    return json({ id: r.data.user.id });
  }

  if (body.action === "reset_password") {
    const userId = String(body.userId ?? "");
    const password = String(body.password ?? "");
    if (!UUID.test(userId) || password.length < 12 || password.length > 128)
      return fail("كلمة المرور لازم تكون 12 حرف على الأقل.");
    if (userId === me.data.user.id || !(await can("users.reset_password")))
      return fail("هذا الإجراء متاح لمسؤول مخول على حساب مستخدم آخر فقط.", 403);
    // the audit record first; never log the password
    const audit = await user.rpc("access_log_admin", { _action: "password_reset", _user: userId });
    if (audit.error) return fail("تعذر تسجيل طلب إعادة التعيين. لم يتم تغيير كلمة المرور.");
    const r = await admin.auth.admin.updateUserById(userId, { password });
    if (r.error) {
      console.error("reset_password", r.error.status, r.error.code, r.error.message);
      const weak = r.error.code === "weak_password" || /password/i.test(r.error.message);
      return fail(
        weak
          ? "كلمة المرور ضعيفة أو متسربة قبل كده — جرّب كلمة أطول فيها حروف وأرقام."
          : "تعذر تغيير كلمة المرور بسبب مشكلة في حساب الموظف نفسه، مش في الكلمة.",
      );
    }
    return json({ success: true });
  }

  return fail("إجراء غير معروف.");
});
