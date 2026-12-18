// Company profile (إعدادات الشركة): one row read by everyone, saved by settings.edit through
// public.company_profile_save. The logo lives in the public «branding» bucket at company/….
import { queryOptions, useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { Database, Json } from "@/integrations/supabase/types";
import { dbErrorMessage } from "@/features/master-data/model";

export type CompanyRow = Database["public"]["Tables"]["company_profile"]["Row"];
export type BankLine = {
  bank: string;
  holder: string;
  number: string;
  iban: string;
  currency: string;
};
export type Company = Omit<CompanyRow, "bank_details"> & { bank_details: BankLine[] };

/** What the documents fall back to before the profile loads (or if it can't). */
export const DEFAULT_COMPANY: Company = {
  id: true,
  name: "Valley X",
  name_en: "Valley X",
  legal_name: "",
  tagline: "",
  logo_path: null,
  brand_color: "#1F4A33",
  phone: "",
  whatsapp: "",
  email: "",
  website: "",
  address: "",
  tax_id: "",
  commercial_registration: "",
  tourism_license: "",
  bank_details: [],
  voucher_notes: "",
  invoice_notes: "",
  receipt_notes: "",
  wht_notice: {},
  created_at: "",
  created_by: null,
  updated_at: "",
  updated_by: null,
};

export const companyKeys = { profile: ["company", "profile"] as const };

function toCompany(r: CompanyRow): Company {
  const banks = Array.isArray(r.bank_details) ? (r.bank_details as unknown as BankLine[]) : [];
  return { ...r, bank_details: banks };
}

export const companyQuery = queryOptions({
  queryKey: companyKeys.profile,
  queryFn: async (): Promise<Company> => {
    const r = await supabase.from("company_profile").select("*").maybeSingle();
    if (r.error) throw new Error(dbErrorMessage(r.error, "تعذر تحميل بيانات الشركة."));
    return r.data ? toCompany(r.data) : DEFAULT_COMPANY;
  },
  staleTime: 5 * 60_000,
});

/** The profile, or the default while loading — documents never wait on it to render. */
export function useCompany(): Company {
  return useQuery(companyQuery).data ?? DEFAULT_COMPANY;
}

export function logoUrl(path: string | null | undefined): string | null {
  if (!path) return null;
  return supabase.storage.from("branding").getPublicUrl(path).data.publicUrl;
}

/** Is this still the product's own branding (nothing set by the buying company)? */
export const isDefaultBrand = (c: Company) => c.name === "Valley X" && !c.logo_path;

export type CompanyInput = Omit<
  Company,
  "id" | "created_at" | "created_by" | "updated_at" | "updated_by" | "wht_notice"
>;

export async function saveCompany(input: CompanyInput): Promise<Company> {
  const r = await supabase.rpc("company_profile_save", { _p: input as unknown as Json });
  if (r.error) {
    const msg = r.error.message ?? "";
    throw new Error(/[؀-ۿ]/.test(msg) ? msg : dbErrorMessage(r.error, "تعذر حفظ بيانات الشركة."));
  }
  return toCompany(r.data as unknown as CompanyRow);
}

export const LOGO_ACCEPT = "image/png,image/jpeg,image/webp,image/svg+xml";
/** Uploads a new logo file and returns its path (saved with the rest of the form). */
export async function uploadLogo(file: File): Promise<string> {
  if (!LOGO_ACCEPT.split(",").includes(file.type))
    throw new Error("اللوجو لازم يكون PNG أو JPG أو WEBP أو SVG");
  if (file.size > 2 * 1024 * 1024) throw new Error("اللوجو أكبر من 2 ميجا");
  const ext =
    file.type === "image/png"
      ? "png"
      : file.type === "image/webp"
        ? "webp"
        : file.type === "image/svg+xml"
          ? "svg"
          : "jpg";
  const path = `company/logo-${crypto.randomUUID()}.${ext}`;
  const up = await supabase.storage
    .from("branding")
    .upload(path, file, { contentType: file.type, upsert: false });
  if (up.error) throw new Error(`تعذر رفع اللوجو: ${up.error.message}`);
  return path;
}
