import { supabase } from "@/integrations/supabase/client";
import type { Session } from "@supabase/supabase-js";

let current: Session | null = null;

export const auth = {
  async init() {
    const { data, error } = await supabase.auth.getUser();
    if (error || !data.user) {
      current = null;
      return null;
    }
    const result = await supabase.auth.getSession();
    current = result.data.session;
    return current;
  },
  session: () => current,
  onChange(listener: (session: Session | null) => void) {
    const { data } = supabase.auth.onAuthStateChange((event, session) => {
      current = session;
      if (event !== "SIGNED_IN" && event !== "SIGNED_OUT" && event !== "USER_UPDATED") return;
      // Do not await further Auth calls inside the SDK callback.
      queueMicrotask(() => listener(session));
    });
    return () => data.subscription.unsubscribe();
  },
  async signIn(email: string, password: string) {
    const { data, error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) throw new Error("تعذر تسجيل الدخول. تحقق من البريد الإلكتروني وكلمة المرور.");
    current = data.session;
    return data.session;
  },
  async signOut() {
    const { error } = await supabase.auth.signOut();
    if (error) throw new Error("تعذر تسجيل الخروج. حاول مرة أخرى.");
    current = null;
  },
  async token() {
    const { data, error } = await supabase.auth.getSession();
    if (error) throw new Error("انتهت الجلسة. يرجى تسجيل الدخول مرة أخرى.");
    return data.session?.access_token ?? null;
  },
};

export type { Session };
