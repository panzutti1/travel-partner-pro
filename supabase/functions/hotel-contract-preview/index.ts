import { createClient } from "npm:@supabase/supabase-js@2.118.0";
import { LIMIT, boundedBody, downloadPdf, driveFile, readContract } from "../_shared/contractReader.ts";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store" },
});

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  if (req.method !== "POST") return json({ error: "طريقة طلب غير متاحة." }, 405);
  const authorization = req.headers.get("authorization");
  if (!authorization?.startsWith("Bearer ")) return json({ error: "سجّل الدخول الأول." }, 401);
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!,
    { global: { headers: { Authorization: authorization } }, auth: { persistSession: false, autoRefreshToken: false } });
  const [{ data: user }, permission] = await Promise.all([
    db.auth.getUser(), db.rpc("access_can", { _permission: "corporate.manage" }),
  ]);
  if (!user.user) return json({ error: "جلسة الدخول غير صالحة." }, 401);
  if (permission.error || permission.data !== true) return json({ error: "صلاحية إدارة أسعار الشركات مطلوبة." }, 403);

  try {
    const max = LIMIT + 65_536;
    const body = await boundedBody(req.body, max);
    const form = await new Response(body, {
      headers: { "Content-Type": req.headers.get("content-type") ?? "" },
    }).formData();
    const file = form.get("file");
    const link = form.get("url");
    let bytes: Uint8Array;
    let source: string;
    let source_kind: "upload" | "drive";
    if (file instanceof File && !link) {
      if (file.size > LIMIT) throw Error("الملف أكبر من 8 ميجابايت.");
      bytes = new Uint8Array(await file.arrayBuffer());
      source = file.name.slice(0, 500);
      source_kind = "upload";
    } else if (typeof link === "string" && link && !file) {
      const drive = driveFile(link);
      bytes = await downloadPdf(drive.download);
      source = drive.source;
      source_kind = "drive";
    } else throw Error("ارفع ملف أو أدخل رابط واحد.");

    if (new TextDecoder().decode(bytes.subarray(0, 5)) !== "%PDF-") {
      throw Error("المصدر رجّع صفحة عرض أو محتوى مختلف عن PDF.");
    }
    const digest = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)),
      (b) => b.toString(16).padStart(2, "0")).join("");
    const template = "pickalbatros-hrg";
    const lookup = () => db.from("hotel_contract_previews").select("*")
      .eq("template", template).eq("digest", digest).maybeSingle();
    const existing = await lookup();
    if (existing.error) return json({ error: "تعذّر فتح سجل المعاينات." }, 500);
    if (existing.data) return json({ batch: existing.data, duplicate: true });

    const snapshot = await readContract(bytes);
    const insert = await db.from("hotel_contract_previews")
      .upsert({ source, source_kind, digest, template, snapshot }, { onConflict: "template,digest", ignoreDuplicates: true })
      .select("*").maybeSingle();
    if (insert.error) return json({ error: "تعذّر حفظ سجل المعاينة." }, 500);
    if (insert.data) return json({ batch: insert.data, duplicate: false });
    const concurrent = await lookup();
    return concurrent.data ? json({ batch: concurrent.data, duplicate: true }) : json({ error: "تعذّر فتح المعاينة المحفوظة." }, 500);
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    if (error instanceof DOMException && error.name === "TimeoutError") {
      return json({ error: "انتهت مهلة تنزيل Drive. جرّب رفع الـPDF." }, 422);
    }
    return json({ error: /[\u0600-\u06ff]/.test(message) ? message : "تعذّر تنزيل الملف أو قراءة الـPDF. جرّب نسخة محلية." }, 422);
  }
});
