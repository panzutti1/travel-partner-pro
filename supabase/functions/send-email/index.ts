// Sends one email from the company's own mailbox (owner 2026-11-25: a «إيميل» button beside every document —
// the employee picks what to send, the PDFs go attached, the text is written for the case).
// The caller's own session decides everything: `email_send_begin` / `email_send_finish` run as the caller
// (rights, addresses, the outbox row). The SMTP password lives only in this function's secrets.
// Secrets: SMTP_HOST, SMTP_PORT (465 — Supabase blocks 25 / 587), SMTP_USER, SMTP_PASS, SMTP_FROM (optional,
// e.g. «LOCATION TRAVEL <reservation@alocation.com.eg>»).
import { createClient } from "npm:@supabase/supabase-js@2";
import nodemailer from "npm:nodemailer@6.9.16";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });
const fail = (message: string, status = 400) => json({ error: message }, status);

const MAX_ATTACHMENT = 15 * 1024 * 1024; // all attachments, bytes after decoding
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Company = {
  name: string;
  name_en: string;
  legal_name: string;
  logo_path: string;
  brand_color: string;
  phone: string;
  whatsapp: string;
  email: string;
  website: string;
  address: string;
};

const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Plain text (what the employee reviewed) → paragraphs; links stay clickable. */
function textToHtml(text: string) {
  return text
    .trim()
    .split(/\n{2,}/)
    .map((p) =>
      `<p style="margin:0 0 14px">${esc(p)
        .replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1" style="color:inherit">$1</a>')
        .replace(/\n/g, "<br>")}</p>`,
    )
    .join("");
}

function color(c: string) {
  return /^#[0-9a-f]{3,8}$/i.test(c ?? "") ? c : "#15233b";
}

/** The branded frame around the message: company header, the text, contacts footer. Inline styles only. */
function frame(c: Company, body: string, lang: "ar" | "en", logo: string | null, attachments: string[]) {
  const rtl = lang === "ar";
  const brand = color(c.brand_color);
  const name = rtl ? c.name || c.name_en : c.name_en || c.name;
  const contacts = [c.phone, c.email, c.website].filter(Boolean).map(esc).join(" &nbsp;·&nbsp; ");
  const att = attachments.length
    ? `<div style="margin:18px 0 0;padding:10px 14px;border:1px solid #e6e1d6;border-radius:8px;background:#faf8f3;font-size:13px;color:#555">
         📎 ${rtl ? "المرفقات" : "Attachments"}:<br>${attachments.map((n) => `<b dir="ltr">${esc(n)}</b>`).join("<br>")}</div>`
    : "";
  return `<!doctype html><html lang="${lang}" dir="${rtl ? "rtl" : "ltr"}"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(name)}</title></head>
<body style="margin:0;padding:0;background:#f3f1ec">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f3f1ec;padding:24px 12px">
<tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:640px;background:#ffffff;border-radius:12px;overflow:hidden;border:1px solid #e6e1d6">
<tr><td style="height:6px;background:${brand}"></td></tr>
<tr><td style="padding:22px 28px 14px;border-bottom:1px solid #eee;direction:${rtl ? "rtl" : "ltr"};text-align:${rtl ? "right" : "left"}">
  ${logo ? `<img src="${esc(logo)}" alt="${esc(name)}" height="44" style="height:44px;max-width:200px;vertical-align:middle;border:0">` : ""}
  <span style="font:700 18px Tahoma,Arial,sans-serif;color:${brand};vertical-align:middle;${logo ? (rtl ? "margin-right:10px" : "margin-left:10px") : ""}">${esc(name)}</span>
</td></tr>
<tr><td style="padding:24px 28px 8px;font:15px/1.8 Tahoma,Arial,sans-serif;color:#222;direction:${rtl ? "rtl" : "ltr"};text-align:${rtl ? "right" : "left"}">
  ${body}${att}
</td></tr>
<tr><td style="padding:18px 28px 22px;background:#faf8f3;border-top:1px solid #eee;font:12px/1.7 Tahoma,Arial,sans-serif;color:#777;direction:${rtl ? "rtl" : "ltr"};text-align:${rtl ? "right" : "left"}">
  <b style="color:#444">${esc(c.legal_name || name)}</b><br>
  ${c.address ? `${esc(c.address)}<br>` : ""}${contacts}
</td></tr>
</table></td></tr></table></body></html>`;
}

function b64ToBytes(b64: string) {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return fail("Method not allowed", 405);
  const url = Deno.env.get("SUPABASE_URL")!;
  const anon = Deno.env.get("SUPABASE_ANON_KEY")!;
  const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!token) return fail("سجّل الدخول الأول.", 401);
  const user = createClient(url, anon, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const me = await user.auth.getUser(token);
  if (me.error || !me.data.user) return fail("سجّل الدخول الأول.", 401);

  let b: Record<string, unknown>;
  try {
    b = await req.json();
  } catch {
    return fail("طلب غير صالح.");
  }
  const str = (v: unknown, max = 20000) => (typeof v === "string" ? v.slice(0, max) : "");
  const list = (v: unknown) =>
    Array.isArray(v) ? v.filter((x): x is string => typeof x === "string").slice(0, 10) : [];
  const uuid = (v: unknown) => (typeof v === "string" && UUID.test(v) ? v : null);
  const lang: "ar" | "en" = b.lang === "en" ? "en" : "ar";
  const subject = str(b.subject, 300).trim();
  const body = str(b.body);
  // several documents in one email (voucher + statement + quote…)
  const raw = Array.isArray(b.attachments) ? (b.attachments as { name?: unknown; base64?: unknown }[]).slice(0, 10) : [];
  const files: { name: string; bytes: Uint8Array }[] = [];
  let total = 0;
  for (const a of raw) {
    if (typeof a?.base64 !== "string" || !a.base64) continue;
    let bytes: Uint8Array;
    try {
      bytes = b64ToBytes(a.base64);
    } catch {
      return fail("ملف من المرفقات بايظ.");
    }
    total += bytes.length;
    if (total > MAX_ATTACHMENT) return fail("المرفقات أكبر من 15 ميجا — ابعت مستندات أقل في الإيميل الواحد.");
    const name = str(a.name, 200).replace(/[\\/:*?"<>|\r\n]/g, "-") || "document.pdf";
    files.push({ name: /\.pdf$/i.test(name) ? name : `${name}.pdf`, bytes });
  }

  // 1) checks + the record, as the employee
  const begin = await user.rpc("email_send_begin", {
    _kind: str(b.kind, 40),
    _side: str(b.side, 20),
    _reservation: uuid(b.reservation_id),
    _party: uuid(b.party_id),
    _hotel: uuid(b.hotel_id),
    _doc_ref: str(b.doc_ref, 400),
    _to: list(b.to),
    _cc: list(b.cc),
    _subject: subject,
    _body: body,
    _lang: lang,
    _attachments: files.map((f) => f.name),
    _attachment_bytes: total,
  });
  if (begin.error) return fail(begin.error.message || "تعذر تجهيز الإيميل.");
  const id = begin.data as string;
  const finish = (ok: boolean, error = "", messageId = "") =>
    user.rpc("email_send_finish", { _id: id, _ok: ok, _error: error, _message_id: messageId });

  // 2) the mail server
  const host = Deno.env.get("SMTP_HOST") ?? "";
  const port = Number(Deno.env.get("SMTP_PORT") ?? "465");
  const smtpUser = Deno.env.get("SMTP_USER") ?? "";
  const pass = Deno.env.get("SMTP_PASS") ?? "";
  if (!host || !smtpUser || !pass) {
    await finish(false, "إعدادات السيرفر بتاع الإيميل لسه ما اتضافتش (SMTP).");
    return fail("إعدادات السيرفر بتاع الإيميل لسه ما اتضافتش — كلّم المسؤول عن السيستم.", 503);
  }
  const companyQ = await user.from("company_profile").select("*").limit(1).maybeSingle();
  const c = (companyQ.data ?? {}) as Company;
  const settingsQ = await user.rpc("email_settings_get");
  const s = (settingsQ.data ?? {}) as { reply_to?: string; bcc?: string };
  const from =
    Deno.env.get("SMTP_FROM") || `"${(c.name_en || c.name || "").replace(/"/g, "")}" <${smtpUser}>`;
  const logo =
    c.logo_path && !c.logo_path.startsWith("static:")
      ? `${url}/storage/v1/object/public/branding/${c.logo_path}`
      : null;

  const to = list(b.to).map((x) => x.trim().toLowerCase());
  const cc = list(b.cc).map((x) => x.trim().toLowerCase());
  try {
    const transport = nodemailer.createTransport({
      host,
      port,
      secure: port === 465,
      auth: { user: smtpUser, pass },
      connectionTimeout: 15000,
      greetingTimeout: 15000,
      socketTimeout: 30000,
    });
    const info = await transport.sendMail({
      from,
      to,
      cc: cc.length ? cc : undefined,
      bcc: s.bcc || undefined,
      replyTo: s.reply_to || c.email || undefined,
      subject,
      text: body,
      html: frame(c, textToHtml(body), lang, logo, files.map((f) => f.name)),
      attachments: files.map((f) => ({ filename: f.name, content: f.bytes, contentType: "application/pdf" })),
      headers: { "X-Mailer": "Valley X" },
    });
    await finish(true, "", String(info.messageId ?? ""));
    return json({ ok: true, id });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    console.error("smtp", msg);
    await finish(false, msg.slice(0, 900));
    const friendly = /auth|535|login/i.test(msg)
      ? "السيرفر رفض اسم المستخدم أو الباسورد بتاع الإيميل."
      : /timeout|ECONN|ENOTFOUND|getaddrinfo/i.test(msg)
        ? "مش قادر يوصل لسيرفر الإيميل — اتأكد من اسم السيرفر والبورت 465."
        : "السيرفر رفض الإيميل: " + msg.slice(0, 200);
    return fail(friendly, 502);
  }
});
