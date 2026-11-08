// KPI dashboards: every number is computed on the server (public.company_dashboard, kpi_team, kpi_person).
import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { Database } from "@/integrations/supabase/types";
import { dbErrorMessage } from "@/features/master-data/model";
import { squarePhoto } from "@/features/profile/photo";

type Fns = Database["public"]["Functions"];
export type TeamRow = Omit<Fns["kpi_team"]["Returns"][number], "metrics"> & { metrics: Metric[] };
export type Unit = "count" | "money" | "percent" | "hours";
export type Metric = {
  key: string;
  label: string;
  unit: Unit;
  lower_better: boolean;
  actual: number | null;
  target: number | null;
  pct: number | null;
};
export type Person = {
  user_id: string;
  full_name: string;
  email: string;
  avatar_path: string;
  job_title: string;
  dept: string | null;
  is_demo: boolean;
  month: string;
  metrics: Metric[];
  score: number | null;
  history: { month: string; actuals: Record<string, number | null>; score: number | null }[];
};
export type TrendPoint = {
  month: string;
  sales: number;
  profit: number;
  collected: number;
  bookings: number;
};
export type Company = {
  month: string;
  kpis: {
    sales: number;
    sales_prev: number;
    profit: number;
    profit_prev: number;
    bookings: number;
    bookings_prev: number;
    collected: number;
    collected_prev: number;
    cancelled: number;
    receivable: number;
    payable: number;
  };
  trend: TrendPoint[];
  stages: Record<string, number> | null;
  kinds: Record<string, number> | null;
  top_customers: { name: string; sales: number; bookings: number }[];
  top_products: { name: string; kind: string; sales: number; bookings: number }[];
  cash: {
    id: string;
    name: string;
    kind: string;
    currency: string;
    balance: number;
    is_demo: boolean;
  }[];
  pending: {
    transfers: number;
    requests_approval: number;
    requests_approval_amount: number;
    requests_payment: number;
    credit_holds: number;
    arrivals_today: number;
  };
  departments: { dept: string; people: number; score: number | null }[];
};

type DbErr = { code?: string; message?: string } | null;
function fail(error: DbErr, fallback: string): never {
  const msg = error?.message ?? "";
  throw new Error(/[؀-ۿ]/.test(msg) ? msg : dbErrorMessage(error, fallback));
}

export const kpiKeys = { all: ["kpi"] as const };

export function companyQuery(month: string, demo: boolean) {
  return queryOptions({
    queryKey: ["kpi", "company", month, demo] as const,
    queryFn: async () => {
      const r = await supabase.rpc("company_dashboard", { _month: month, _demo: demo });
      if (r.error) fail(r.error, "تعذر تحميل لوحة الشركة.");
      return r.data as unknown as Company;
    },
    placeholderData: (prev) => prev,
  });
}

export function teamQuery(dept: string | null, month: string, demo: boolean) {
  return queryOptions({
    queryKey: ["kpi", "team", dept ?? "all", month, demo] as const,
    queryFn: async () => {
      const r = await supabase.rpc("kpi_team", {
        _dept: dept as string,
        _month: month,
        _demo: demo,
      });
      if (r.error) fail(r.error, "تعذر تحميل مؤشرات الإدارة.");
      return (r.data ?? []) as unknown as TeamRow[];
    },
    placeholderData: (prev) => prev,
  });
}

export function personQuery(user: string | null, month: string) {
  return queryOptions({
    queryKey: ["kpi", "person", user ?? "me", month] as const,
    queryFn: async () => {
      const r = await supabase.rpc("kpi_person", {
        ...(user ? { _user: user } : {}),
        _month: month,
        _months: 6,
      });
      if (r.error) fail(r.error, "تعذر تحميل مؤشرات الموظف.");
      return r.data as unknown as Person;
    },
  });
}

export const myDeptQuery = queryOptions({
  queryKey: ["kpi", "my-dept"] as const,
  queryFn: async () => {
    const r = await supabase.rpc("kpi_my_dept");
    if (r.error) fail(r.error, "تعذر تحديد الإدارة.");
    return (r.data as string | null) ?? null;
  },
  staleTime: 300_000,
});

export async function setTarget(
  user: string,
  month: string,
  metric: string,
  target: number | null,
) {
  const r = await supabase.rpc("kpi_set_target", {
    _user: user,
    _month: month,
    _metric: metric,
    _target: target as number,
  });
  if (r.error) fail(r.error, "تعذر حفظ الهدف.");
}

export const AVATAR_ACCEPT = "image/*";
export async function uploadAvatar(userId: string, picked: File, isSelf: boolean) {
  // any picture → centred square JPEG (see features/profile/photo.ts)
  const file = await squarePhoto(picked);
  if (file.size > 3 * 1024 * 1024) throw new Error("الصورة أكبر من 3 ميجا");
  const ext = file.type === "image/png" ? "png" : file.type === "image/webp" ? "webp" : "jpg";
  const path = `${userId}/photo-${crypto.randomUUID()}.${ext}`;
  const up = await supabase.storage
    .from("avatars")
    .upload(path, file, { contentType: file.type, upsert: false });
  if (up.error) throw new Error(`تعذر رفع الصورة: ${up.error.message}`);
  const r = await supabase.rpc("profile_set_avatar", {
    _path: path,
    ...(isSelf ? {} : { _user: userId }),
  });
  if (r.error) fail(r.error, "تعذر حفظ الصورة.");
  return path;
}

/** Back to the initials: an empty path clears the photo (`ops_private.profile_set_avatar`). */
export async function removeAvatar(userId: string, isSelf: boolean) {
  const r = await supabase.rpc("profile_set_avatar", {
    _path: "",
    ...(isSelf ? {} : { _user: userId }),
  });
  if (r.error) fail(r.error, "تعذر شيل الصورة.");
}

export async function setJobTitle(userId: string, title: string, isSelf: boolean) {
  const r = await supabase.rpc("profile_set_avatar", {
    _path: null as unknown as string,
    _job_title: title,
    ...(isSelf ? {} : { _user: userId }),
  });
  if (r.error) fail(r.error, "تعذر حفظ المسمى الوظيفي.");
}
