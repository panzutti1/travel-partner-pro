import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { auth, select, type Session } from "./sb";
import { useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { hasPermission, isAccessRole, type AccessRole } from "@/features/access/model";

export type Role =
  | "owner"
  | "pricing_manager"
  | "pricing_employee"
  | "sales_manager"
  | "sales_employee"
  | "finance_manager"
  | "finance_employee"
  | "accountant"
  | "reservation_manager"
  | "reservation_employee"
  | "auditor";

export const ROLE_LABELS: Record<Role, string> = {
  owner: "Owner",
  pricing_manager: "Pricing manager",
  pricing_employee: "Pricing",
  sales_manager: "Sales manager",
  sales_employee: "Sales",
  finance_manager: "Finance manager",
  finance_employee: "Finance",
  accountant: "Accountant",
  reservation_manager: "Reservations manager",
  reservation_employee: "Reservations",
  auditor: "Auditor (read only)",
};

export type Profile = {
  id: string;
  full_name: string;
  email: string;
  is_active: boolean;
  avatar_path?: string;
  job_title?: string;
};

type AuthState = {
  ready: boolean;
  session: Session | null;
  profile: Profile | null;
  roles: Role[];
  accessRoles: AccessRole[];
  permissions: string[];
  error: string | null;
  allows: (permission: string) => boolean;
  can: (...roles: Role[]) => boolean;
  reload: () => Promise<void>;
  signOut: () => Promise<void>;
};

const Ctx = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient();
  const [ready, setReady] = useState(false);
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [roles, setRoles] = useState<Role[]>([]);
  const [accessRoles, setAccessRoles] = useState<AccessRole[]>([]);
  const [permissions, setPermissions] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);

  const loadUser = useCallback(async (s: Session | null) => {
    setError(null);
    setRoles([]); // Legacy roles never authorize the rebuilt workspace.
    setProfile(null);
    setAccessRoles([]);
    setPermissions([]);
    if (!s) return;
    try {
      const verified = await supabase.auth.getUser();
      if (verified.error || !verified.data.user || verified.data.user.id !== s.user.id) return;
      const [p, a, g] = await Promise.all([
        supabase
          .from("profiles")
          .select("id,full_name,email,is_active,avatar_path,job_title")
          .eq("id", s.user.id)
          .maybeSingle(),
        supabase.from("access_assignments").select("role_code").eq("user_id", s.user.id),
        supabase.from("access_permissions").select("role_code,permission"),
      ]);
      if (p.error || a.error || g.error) throw new Error("تعذر تحميل صلاحيات الحساب.");
      const assigned = (a.data ?? []).map((x) => x.role_code).filter(isAccessRole);
      setProfile(p.data);
      setAccessRoles(assigned);
      setPermissions(
        (g.data ?? [])
          .filter((x) => assigned.some((r) => r === x.role_code))
          .map((x) => x.permission),
      );
    } catch {
      setError("تعذر التحقق من صلاحيات الحساب. أعد المحاولة.");
    }
  }, []);

  useEffect(() => {
    let live = true;
    let revision = 0;
    const synchronize = async (next: Session | null) => {
      const request = ++revision;
      setReady(false);
      setSession(next);
      await loadUser(next);
      if (live && request === revision) setReady(true);
    };
    const off = auth.onChange((next) => {
      void synchronize(next);
    });
    void auth
      .init()
      .then(synchronize)
      .catch(() => synchronize(null));
    return () => {
      live = false;
      revision++;
      off();
    };
  }, [loadUser]);

  const value = useMemo<AuthState>(
    () => ({
      ready,
      session,
      profile,
      roles,
      accessRoles,
      permissions,
      error,
      allows: (permission) => hasPermission(profile?.is_active === true, permissions, permission),
      can: (...want: Role[]) => want.some((r) => roles.includes(r)),
      reload: () => loadUser(auth.session()),
      signOut: async () => {
        await qc.cancelQueries();
        qc.clear();
        await auth.signOut();
      },
    }),
    [ready, session, profile, roles, accessRoles, permissions, error, loadUser, qc],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAuth() {
  const v = useContext(Ctx);
  if (!v) throw new Error("useAuth must be used inside AuthProvider");
  return v;
}

// Role groups used by screens (the database enforces the same rules)
export const TEAM = {
  pricing: ["pricing_manager", "pricing_employee"] as Role[],
  pricingApprove: ["pricing_manager"] as Role[],
  sales: ["sales_manager", "sales_employee"] as Role[],
  salesManager: ["sales_manager"] as Role[],
  finance: ["finance_manager", "finance_employee"] as Role[],
  financeManager: ["finance_manager"] as Role[],
  reservations: ["reservation_manager", "reservation_employee"] as Role[],
  seeAllBookings: [
    "sales_manager",
    "finance_manager",
    "finance_employee",
    "reservation_manager",
    "reservation_employee",
    "pricing_manager",
    "accountant",
    "auditor",
  ] as Role[],
  treasury: ["finance_manager", "finance_employee", "accountant", "auditor"] as Role[],
  accounting: ["finance_manager", "finance_employee", "accountant", "auditor"] as Role[],
  bookkeeping: ["finance_manager", "accountant"] as Role[],
};
