// «إشعار خصم» letterhead (owner 2026-12-18): the notice's own name / س.ت / ب.ض / city / footer / QR and its logo,
// signature and stamp. Kept in company_profile.wht_notice (saved by public.wht_letterhead_save, settings.edit); the
// pictures live in the PRIVATE bucket «wht-letterhead» (notice/…) — read only by who may see a notice.
// Anything not typed falls back to the company profile, so a fresh installation still prints a notice.
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { Json } from "@/integrations/supabase/types";
import { dbErrorMessage } from "@/features/master-data/model";
import { logoUrl, type Company } from "@/features/company/api";

export type WhtLetterheadInput = {
  name: string;
  commercial_registration: string;
  tax_id: string;
  city: string;
  /** one line per row at the bottom of the paper (address, web / e-mail, phones) */
  footer: string;
  /** the QR in the footer opens this (empty = no QR) */
  qr: string;
  logo_path: string;
  signature_path: string;
  stamp_path: string;
};

export const LETTERHEAD_KEYS: (keyof WhtLetterheadInput)[] = [
  "name",
  "commercial_registration",
  "tax_id",
  "city",
  "footer",
  "qr",
  "logo_path",
  "signature_path",
  "stamp_path",
];

/** What was typed for the notice (empty strings for what wasn't). */
export function letterheadInput(c: Pick<Company, "wht_notice">): WhtLetterheadInput {
  const raw = (
    c.wht_notice && typeof c.wht_notice === "object" && !Array.isArray(c.wht_notice)
      ? c.wht_notice
      : {}
  ) as Record<string, unknown>;
  const out = {} as WhtLetterheadInput;
  for (const k of LETTERHEAD_KEYS) out[k] = typeof raw[k] === "string" ? (raw[k] as string) : "";
  return out;
}

/** What the paper prints: the notice's own data, else the company profile's. */
export type Letterhead = {
  name: string;
  cr: string;
  taxId: string;
  city: string;
  footer: string[];
  qr: string;
  logoPath: string;
  /** the company logo (public bucket) when the notice has no logo of its own */
  fallbackLogo: string | null;
  signaturePath: string;
  stampPath: string;
};

export function letterhead(c: Company): Letterhead {
  const n = letterheadInput(c);
  const footer = n.footer.trim()
    ? n.footer
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean)
    : [
        c.address,
        [c.website, c.email].filter((x) => x?.trim()).join(" / "),
        c.phone?.trim() ? `Tel: ${c.phone}` : "",
      ].filter((l) => l?.trim());
  return {
    name: n.name.trim() || c.legal_name?.trim() || c.name,
    cr: n.commercial_registration.trim() || c.commercial_registration?.trim() || "",
    taxId: n.tax_id.trim() || c.tax_id?.trim() || "",
    city: n.city.trim() || "القاهرة",
    footer,
    qr: n.qr.trim(),
    logoPath: n.logo_path,
    fallbackLogo: n.logo_path ? null : logoUrl(c.logo_path),
    signaturePath: n.signature_path,
    stampPath: n.stamp_path,
  };
}

export async function saveLetterhead(p: Partial<WhtLetterheadInput>): Promise<Json> {
  const r = await supabase.rpc("wht_letterhead_save", { _p: p as unknown as Json });
  if (r.error) {
    const msg = r.error.message ?? "";
    throw new Error(/[؀-ۿ]/.test(msg) ? msg : dbErrorMessage(r.error, "تعذر حفظ بيانات الإشعار."));
  }
  return r.data as Json;
}

export const LETTERHEAD_BUCKET = "wht-letterhead";
export const LETTERHEAD_ACCEPT = "image/png,image/jpeg,image/webp";

/** Uploads a picture (logo / signature / stamp) and returns its path — saved with «حفظ» of the panel. */
export async function uploadLetterheadImage(
  file: File,
  kind: "logo" | "signature" | "stamp",
): Promise<string> {
  if (!LETTERHEAD_ACCEPT.split(",").includes(file.type))
    throw new Error("الصورة لازم تكون PNG أو JPG أو WEBP");
  if (file.size > 2 * 1024 * 1024) throw new Error("الصورة أكبر من 2 ميجا");
  const ext = file.type === "image/png" ? "png" : file.type === "image/webp" ? "webp" : "jpg";
  const path = `notice/${kind}-${crypto.randomUUID()}.${ext}`;
  const up = await supabase.storage
    .from(LETTERHEAD_BUCKET)
    .upload(path, file, { contentType: file.type, upsert: false });
  if (up.error) throw new Error(`تعذر رفع الصورة: ${up.error.message}`);
  return path;
}

/** A private picture as a data URL (works inside the PDF / print without CORS). */
async function imageData(path: string): Promise<string | null> {
  if (!path) return null;
  const r = await supabase.storage.from(LETTERHEAD_BUCKET).download(path);
  if (r.error || !r.data) return null;
  const blob = r.data;
  return new Promise((ok) => {
    const fr = new FileReader();
    fr.onload = () => ok(typeof fr.result === "string" ? fr.result : null);
    fr.onerror = () => ok(null);
    fr.readAsDataURL(blob);
  });
}

export type LetterheadImages = {
  logo: string | null;
  signature: string | null;
  stamp: string | null;
};

export function useLetterheadImages(
  l: Pick<Letterhead, "logoPath" | "signaturePath" | "stampPath">,
) {
  return useQuery({
    queryKey: ["wht", "letterhead-images", l.logoPath, l.signaturePath, l.stampPath],
    queryFn: async (): Promise<LetterheadImages> => {
      const [logo, signature, stamp] = await Promise.all([
        imageData(l.logoPath),
        imageData(l.signaturePath),
        imageData(l.stampPath),
      ]);
      return { logo, signature, stamp };
    },
    staleTime: 30 * 60_000,
  });
}

/** QR as an SVG data URL (the repo's `qrcode`, loaded lazily). */
export function useQrData(text: string) {
  return useQuery({
    queryKey: ["wht", "qr", text],
    enabled: !!text,
    queryFn: async () => {
      const q = await import("qrcode");
      return q.toDataURL(text, { margin: 0, width: 220 });
    },
    staleTime: Infinity,
  });
}

export async function fillSupplierTaxId(party: string, taxId: string) {
  const r = await supabase.rpc("wht_supplier_tax_id_fill", { _party: party, _tax_id: taxId });
  if (r.error) {
    const msg = r.error.message ?? "";
    throw new Error(/[؀-ۿ]/.test(msg) ? msg : dbErrorMessage(r.error, "تعذر حفظ الرقم الضريبي."));
  }
  return r.data as { tax_id: string; saved_on_supplier: boolean; notices: number };
}

/** what is missing on our side / the supplier's for a proper notice */
export function letterheadGaps(h: { cr: string; taxId: string }, supplierTaxId: string): string[] {
  const out: string[] = [];
  if (!h.cr.trim()) out.push("السجل التجاري للشركة (إعدادات الشركة)");
  if (!h.taxId.trim()) out.push("البطاقة الضريبية للشركة (إعدادات الشركة)");
  if (!supplierTaxId.trim()) out.push("رقم التسجيل الضريبي للمورد");
  return out;
}
