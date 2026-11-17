// Copies hotel photos from Booking.com's image server into the hotel's gallery (owner 2026-11-17: the
// contracted hotels allow us to use their pictures). Booking.com answers server requests for its pages with a
// bot check, and the browser can't download the images (no CORS), so the signed photo links are read from the
// hotel's page open in the user's own browser and sent here as `urls` (cf.bstatic.com hotel images only, ≤ 30
// per call). The caller needs hotels.manage; hotel_photo_add runs as the caller (audit, cover, ≤ 60 per hotel).
// The service key is used only to write the files into the public hotel-photos bucket.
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
const PHOTO =
  /^https:\/\/cf\.bstatic\.com\/xdata\/images\/hotel\/max\d+(?:x\d+)?\/\d+\.jpg\?k=[0-9a-f]+(?:&o=[A-Za-z0-9_=-]*)?$/;
const BROWSER = {
  "User-Agent":
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36",
  Referer: "https://www.booking.com/",
  Accept: "image/jpeg,image/*;q=0.8",
};
const MAX_BYTES = 8 * 1024 * 1024;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return fail("Method not allowed", 405);
  const url = Deno.env.get("SUPABASE_URL")!;
  const anon = Deno.env.get("SUPABASE_ANON_KEY")!;
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!token) return fail("سجّل الدخول الأول.", 401);
  const user = createClient(url, anon, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const me = await user.auth.getUser(token);
  if (me.error || !me.data.user) return fail("سجّل الدخول الأول.", 401);
  const can = await user.rpc("access_can", { _permission: "hotels.manage" });
  if (can.error || can.data !== true) return fail("صور الفنادق للتعاقدات بس.", 403);

  let body: { hotel?: unknown; urls?: unknown };
  try {
    body = await req.json();
  } catch {
    return fail("طلب غير صالح.");
  }
  const hotel = String(body.hotel ?? "");
  if (!UUID.test(hotel)) return fail("الفندق غير موجود.");
  const urls = Array.isArray(body.urls) ? [...new Set(body.urls.map(String))] : [];
  if (urls.length === 0 || urls.length > 30) return fail("ابعت من صورة لـ 30 صورة.");
  if (!urls.every((u) => PHOTO.test(u))) return fail("الصور لازم تكون من Booking.com.");

  const admin = createClient(url, service, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const added: string[] = [];
  const failed: string[] = [];
  for (const u of urls) {
    try {
      const r = await fetch(u, { headers: BROWSER });
      const type = r.headers.get("content-type") ?? "";
      const buf = new Uint8Array(await r.arrayBuffer());
      if (!r.ok || !type.startsWith("image/") || buf.length < 1000 || buf.length > MAX_BYTES) {
        failed.push(`${r.status} ${type} ${buf.length}`);
        continue;
      }
      const path = `${hotel}/photo-${crypto.randomUUID()}.jpg`;
      const up = await admin.storage
        .from("hotel-photos")
        .upload(path, buf, { contentType: "image/jpeg", upsert: false });
      if (up.error) {
        failed.push(`upload: ${up.error.message}`);
        continue;
      }
      const add = await user.rpc("hotel_photo_add", {
        _hotel: hotel,
        _path: path,
        _caption: "",
        _room: null,
      });
      if (add.error) {
        await admin.storage.from("hotel-photos").remove([path]);
        return json(
          { added: added.length, failed: failed.length + 1, error: add.error.message },
          400,
        );
      }
      added.push(path);
    } catch (e) {
      failed.push(`fetch: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  return json({
    added: added.length,
    failed: failed.length,
    why: [...new Set(failed)].slice(0, 3),
  });
});
