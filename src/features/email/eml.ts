// The email leaves from the EMPLOYEE'S OWN mailbox (owner 2026-11-25: «يفتح في الإيميل بتاعه … من الإيميل بتاعي على
// حسب إني موظف»; no company mailbox, no password in the system). Three ways, the employee picks one:
// - Outlook: an unsent message file (.eml with `X-Unsent: 1`) — opening it gives a ready email in Outlook with the
//   addresses, subject, the branded text and the PDFs attached; «Send» goes from his own account.
// - Gmail: Gmail's compose page in a new tab with the addresses, subject and text; the PDFs download to drag in.
// - Any mail program: a mailto: link (the computer's default mail program, or a webmail the browser registered).
// Pure helpers (tested in `src/test/email-eml.test.ts`).

export type MailWay = "outlook" | "gmail" | "mailto";

export const WAY_LABEL: Record<MailWay, string> = {
  outlook: "Outlook",
  gmail: "Gmail",
  mailto: "برنامج الإيميل",
};

const WAY_KEY = "vx.email.way";

/** The way this employee used last on this device (Outlook by default). */
export function readWay(): MailWay {
  try {
    const v = globalThis.localStorage?.getItem(WAY_KEY);
    return v === "gmail" || v === "mailto" || v === "outlook" ? v : "outlook";
  } catch {
    return "outlook";
  }
}

export function saveWay(w: MailWay) {
  try {
    globalThis.localStorage?.setItem(WAY_KEY, w);
  } catch {
    /* private mode: not remembered */
  }
}

// ------------------------------------------------------------------ MIME

const CRLF = "\r\n";

function utf8B64(s: string) {
  const bytes = new TextEncoder().encode(s);
  return bytesB64(bytes);
}

export function bytesB64(bytes: Uint8Array) {
  let bin = "";
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) bin += String.fromCharCode(...bytes.subarray(i, i + step));
  return btoa(bin);
}

/** Base64 in lines of 76 (RFC 2045). */
function wrap(b64: string) {
  return b64.replace(/.{1,76}/g, (l) => l + CRLF).replace(/\r\n$/, "");
}

/** A header word: plain ASCII as is, anything else as RFC 2047 encoded-words (each ≤ 75 chars). */
export function headerWord(s: string) {
  if (/^[\x20-\x7e]*$/.test(s)) return s;
  const words: string[] = [];
  let chunk = "";
  for (const ch of s) {
    // 45 bytes of UTF-8 → 60 chars of base64 → «=?UTF-8?B?…?=» = 72
    if (new TextEncoder().encode(chunk + ch).length > 45) {
      words.push(`=?UTF-8?B?${utf8B64(chunk)}?=`);
      chunk = "";
    }
    chunk += ch;
  }
  if (chunk) words.push(`=?UTF-8?B?${utf8B64(chunk)}?=`);
  return words.join(CRLF + " ");
}

const pct = (s: string) =>
  encodeURIComponent(s).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);

export type EmlFile = { name: string; bytes: Uint8Array; type?: string };

export type EmlArgs = {
  to: string[];
  cc?: string[];
  bcc?: string[];
  subject: string;
  text: string;
  html: string;
  attachments: EmlFile[];
  /** for tests: a fixed boundary */
  boundary?: string;
};

/** An unsent message Outlook (and Apple Mail) opens as a ready email to send from the user's own account. */
export function buildEml(a: EmlArgs) {
  const b = a.boundary ?? `vx-${Math.random().toString(36).slice(2)}${Date.now().toString(36)}`;
  const mixed = `mixed-${b}`;
  const alt = `alt-${b}`;
  const head = [
    "MIME-Version: 1.0",
    "X-Unsent: 1",
    `To: ${a.to.join(", ")}`,
    a.cc?.length ? `Cc: ${a.cc.join(", ")}` : "",
    a.bcc?.length ? `Bcc: ${a.bcc.join(", ")}` : "",
    `Subject: ${headerWord(a.subject)}`,
    `Content-Type: multipart/mixed; boundary="${mixed}"`,
  ].filter(Boolean);
  const parts: string[] = [
    head.join(CRLF),
    "",
    `--${mixed}`,
    `Content-Type: multipart/alternative; boundary="${alt}"`,
    "",
    `--${alt}`,
    "Content-Type: text/plain; charset=UTF-8",
    "Content-Transfer-Encoding: base64",
    "",
    wrap(utf8B64(a.text)),
    `--${alt}`,
    "Content-Type: text/html; charset=UTF-8",
    "Content-Transfer-Encoding: base64",
    "",
    wrap(utf8B64(a.html)),
    `--${alt}--`,
  ];
  for (const f of a.attachments) {
    const enc = headerWord(f.name);
    parts.push(
      `--${mixed}`,
      `Content-Type: ${f.type ?? "application/pdf"}; name="${enc}"`,
      "Content-Transfer-Encoding: base64",
      `Content-Disposition: attachment; filename="${enc}"; filename*=UTF-8''${pct(f.name)}`,
      "",
      wrap(bytesB64(f.bytes)),
    );
  }
  parts.push(`--${mixed}--`, "");
  return parts.join(CRLF);
}

// ------------------------------------------------------------------ links

/** mailto: — long texts are cut by some programs (Windows ≈ 2,000 characters), so the body may be left out. */
export function mailtoLink(to: string[], cc: string[], bcc: string[], subject: string, body: string | null) {
  const q = [
    cc.length ? `cc=${pct(cc.join(","))}` : "",
    bcc.length ? `bcc=${pct(bcc.join(","))}` : "",
    `subject=${pct(subject)}`,
    body != null ? `body=${pct(body.replace(/\r?\n/g, "\r\n"))}` : "",
  ].filter(Boolean);
  return `mailto:${to.map((e) => encodeURIComponent(e).replace(/%40/g, "@")).join(",")}?${q.join("&")}`;
}

/** The longest mailto: link sent with its text; above it the text goes to the clipboard instead. */
export const MAILTO_MAX = 1900;

/** Gmail's compose window, filled (opened in the account the browser is signed in with). */
export function gmailLink(to: string[], cc: string[], bcc: string[], subject: string, body: string) {
  const q = [
    "view=cm",
    "fs=1",
    `to=${pct(to.join(","))}`,
    cc.length ? `cc=${pct(cc.join(","))}` : "",
    bcc.length ? `bcc=${pct(bcc.join(","))}` : "",
    `su=${pct(subject)}`,
    `body=${pct(body)}`,
  ].filter(Boolean);
  return `https://mail.google.com/mail/?${q.join("&")}`;
}

// ------------------------------------------------------------------ the branded text (Outlook)

export type Brand = {
  name: string;
  name_en: string;
  legal_name: string;
  brand_color: string;
  phone: string;
  email: string;
  website: string;
  address: string;
  logo: string | null;
};

const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Plain text (what the employee reviewed) → paragraphs; links stay clickable. */
export function textToHtml(text: string) {
  return text
    .trim()
    .split(/\n{2,}/)
    .map(
      (p) =>
        `<p style="margin:0 0 14px">${esc(p)
          .replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1" style="color:inherit">$1</a>')
          .replace(/\n/g, "<br>")}</p>`,
    )
    .join("");
}

/** The company header + the text + contacts footer, inline styles only (mail programs drop stylesheets). */
export function brandedHtml(c: Brand, text: string, lang: "ar" | "en") {
  const rtl = lang === "ar";
  const dir = rtl ? "rtl" : "ltr";
  const align = rtl ? "right" : "left";
  const brand = /^#[0-9a-f]{3,8}$/i.test(c.brand_color ?? "") ? c.brand_color : "#15233b";
  const name = rtl ? c.name || c.name_en : c.name_en || c.name;
  const contacts = [c.phone, c.email, c.website].filter(Boolean).map(esc).join(" &nbsp;·&nbsp; ");
  const logo = c.logo
    ? `<img src="${esc(c.logo)}" alt="${esc(name)}" height="40" style="height:40px;max-width:180px;vertical-align:middle;border:0"> `
    : "";
  return `<!doctype html><html lang="${lang}" dir="${dir}"><head><meta charset="utf-8"></head>
<body dir="${dir}" style="margin:0;font:15px/1.8 Tahoma,Arial,sans-serif;color:#222;direction:${dir};text-align:${align}">
<div style="max-width:640px">
<div style="border-top:5px solid ${brand};padding:14px 0 10px;border-bottom:1px solid #eee">${logo}<b style="font-size:17px;color:${brand};vertical-align:middle">${esc(name)}</b></div>
<div style="padding:18px 0 6px">${textToHtml(text)}</div>
<div style="padding:12px 0;border-top:1px solid #eee;font-size:12px;line-height:1.7;color:#777"><b style="color:#444">${esc(c.legal_name || name)}</b><br>${c.address ? `${esc(c.address)}<br>` : ""}${contacts}</div>
</div></body></html>`;
}

/** A safe file name for the message file. */
export function emlFileName(subject: string) {
  const n = subject.replace(/[\\/:*?"<>|\r\n]+/g, "-").replace(/\s+/g, " ").trim().slice(0, 80);
  return `${n || "email"}.eml`;
}
