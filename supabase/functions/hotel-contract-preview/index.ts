import { createClient } from "npm:@supabase/supabase-js@2.118.0";
import { getDocumentProxy } from "npm:unpdf@1.8.1";
import { parsePickalbatros, type Page } from "../_shared/pickalbatros.ts";

const LIMIT = 8 * 1024 * 1024;
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store" },
});

function driveFile(value: string) {
  const url = new URL(value);
  if (url.origin !== "https://drive.google.com" || url.username || url.password) throw Error("الرابط لازم يكون من Google Drive.");
  const id = url.pathname.match(/^\/file\/d\/([A-Za-z0-9_-]{10,150})(?:\/view)?\/?$/)?.[1] ??
    (["/open", "/uc"].includes(url.pathname) ? url.searchParams.get("id") : null);
  const key = url.searchParams.get("resourcekey");
  if (!id || !/^[A-Za-z0-9_-]{10,150}$/.test(id) || (key && !/^[A-Za-z0-9_-]{1,200}$/.test(key))) {
    throw Error("رابط الملف غير صحيح.");
  }
  const download = new URL("https://drive.usercontent.google.com/download");
  download.searchParams.set("id", id);
  download.searchParams.set("export", "download");
  if (key) download.searchParams.set("resourcekey", key);
  return { source: "https://drive.google.com/file/d/" + id + "/view", download };
}

async function boundedBody(body: ReadableStream<Uint8Array> | null, max: number) {
  if (!body) throw Error("الملف فاضي.");
  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let length = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    length += value.length;
    if (length > max) {
      await reader.cancel();
      throw Error("الملف أكبر من 8 ميجابايت.");
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.length;
  }
  return bytes;
}

async function downloadPdf(start: URL) {
  let url = start;
  const signal = AbortSignal.timeout(15_000);
  for (let i = 0; i < 4; i++) {
    // Do not let an external redirect convert the file import into a general URL fetch.
    if (!["https://drive.google.com", "https://drive.usercontent.google.com"].includes(url.origin) ||
      url.username || url.password) throw Error("Drive طلب تسجيل دخول أو حوّل الرابط خارج التنزيل العام.");
    const response = await fetch(url, { redirect: "manual", signal });
    if (response.status >= 300 && response.status < 400) {
      const target = response.headers.get("location");
      await response.body?.cancel();
      if (!target) throw Error("Drive رجّع تحويل غير صالح.");
      url = new URL(target, url);
      continue;
    }
    if (!response.ok) {
      await response.body?.cancel();
      throw Error("تعذّر تنزيل الملف العام من Drive (HTTP " + response.status + ").");
    }
    return boundedBody(response.body, LIMIT);
  }
  throw Error("Drive رجّع تحويلات زيادة. جرّب رفع الـPDF.");
}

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

    const pdf = await getDocumentProxy(bytes, { isEvalSupported: false });
    let snapshot;
    try {
      if (pdf.numPages > 40) throw Error("الحد الأقصى للمعاينة 40 صفحة.");
      const pages: Page[] = [];
      for (let number = 1; number <= pdf.numPages; number++) {
        const p = await pdf.getPage(number);
        const { items } = await p.getTextContent();
        pages.push({ page: number, items: items.flatMap((item) => "str" in item && item.str.trim() ? [{
          text: item.str.trim(), x: item.transform[4], y: p.view[3] - item.transform[5], w: item.width,
        }] : []) });
        p.cleanup();
      }
      snapshot = parsePickalbatros(pages);
    } finally {
      // unpdf's serverless document exposes cleanup, not the loading task's destroy method.
      await pdf.cleanup?.();
    }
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
