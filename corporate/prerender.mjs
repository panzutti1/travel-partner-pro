// Link previews for each hotel (owner 2026-12-20: «لما بابعت لينك مش بيجيب صور»). WhatsApp / Facebook read only the
// HTML they download — they don't run the app — so after the build every published hotel gets its own copy of the app
// shell at dist/hotel/<slug>/index.html with its name, area, prices and picture in the og: tags. The app itself is
// unchanged (the shell loads the same scripts). A hotel published after the deploy shares the site's default preview
// until the next deploy. Runs: node corporate/prerender.mjs  (reads VITE_SUPABASE_URL / _PUBLISHABLE_KEY from .env
// or the environment; prints a warning and leaves the site as is when the catalog can't be read).
import { mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import path from "node:path";

const ROOT = path.dirname(new URL(import.meta.url).pathname);
const DIST = path.join(ROOT, "dist");
const SITE = process.env.CORPORATE_SITE_URL || "https://system.alocation.com.eg/corporate";

function env(name) {
  if (process.env[name]) return process.env[name];
  const file = path.join(ROOT, "..", ".env");
  if (!existsSync(file)) return "";
  const m = readFileSync(file, "utf8").match(new RegExp(`^${name}=["']?([^"'\\n]+)`, "m"));
  return m ? m[1] : "";
}

const esc = (s) =>
  String(s ?? "").replace(
    /[&<>"]/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c],
  );
const money = (v) => (v == null ? "" : Math.round(v).toLocaleString("en-US"));

export function hotelMeta(h, base, photoBase) {
  const p = (h.periods || [])[0];
  const prices = p
    ? ["dbl", "sgl", "tpl"]
        .filter((k) => p[k] != null)
        .map((k) => `${k.toUpperCase()} ${money(p[k])}`)
        .join(" · ") + (p.currency === "EGP" ? " ج.م" : ` ${p.currency}`)
    : "";
  const stars = h.stars ? "★".repeat(h.stars) + " " : "";
  const title = `${h.name} ${stars}— ${h.destination} | Location Travel B2B`;
  const desc = [
    h.meal_plan,
    prices && `من ${prices}`,
    "أسعار تعاقدية للشركات — اطلب الحجز على واتساب",
  ]
    .filter(Boolean)
    .join(" · ");
  const pic = h.hero || h.card;
  const image = !pic
    ? `${base}/img/og.jpg`
    : /^https?:/.test(pic)
      ? pic
      : `${photoBase}/${pic.split("/").map(encodeURIComponent).join("/")}`;
  return { title, desc, image, url: `${base}/hotel/${h.slug}` };
}

export function withMeta(shell, m) {
  const set = (html, prop, value) =>
    html.replace(
      new RegExp(`(<meta (?:property|name)="${prop}" content=")[^"]*(")`),
      `$1${esc(value)}$2`,
    );
  let html = shell.replace(/<title>[^<]*<\/title>/, `<title>${esc(m.title)}</title>`);
  html = set(html, "description", m.desc);
  html = set(html, "og:title", m.title);
  html = set(html, "og:description", m.desc);
  html = set(html, "og:url", m.url);
  html = set(html, "og:image", m.image);
  html = set(html, "twitter:image", m.image);
  // a hotel photo isn't 1200×630: drop the fixed size so apps read the real one
  return html.replace(/\s*<meta property="og:image:(width|height)" content="[^"]*" \/>/g, "");
}

async function main() {
  const url = env("VITE_SUPABASE_URL");
  const key = env("VITE_SUPABASE_PUBLISHABLE_KEY");
  const shellPath = path.join(DIST, "index.html");
  if (!existsSync(shellPath)) throw new Error("build corporate/ first");
  if (!url || !key) {
    console.warn("prerender: no Supabase settings — hotel pages keep the default preview");
    return;
  }
  let cat;
  try {
    const r = await fetch(`${url}/rest/v1/rpc/corp_site_catalog`, {
      method: "POST",
      headers: { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: "{}",
    });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    cat = await r.json();
  } catch (e) {
    console.warn(
      `prerender: catalog not read (${e.message}) — hotel pages keep the default preview`,
    );
    return;
  }
  const shell = readFileSync(shellPath, "utf8");
  const photoBase = `${url}/storage/v1/object/public/hotel-photos`;
  let n = 0;
  for (const h of cat.hotels || []) {
    if (!/^[a-z0-9-]+$/.test(h.slug || "")) continue;
    const dir = path.join(DIST, "hotel", h.slug);
    mkdirSync(dir, { recursive: true });
    writeFileSync(path.join(dir, "index.html"), withMeta(shell, hotelMeta(h, SITE, photoBase)));
    n++;
  }
  console.log(`prerender: ${n} hotel pages with their own link preview`);
}

if (process.argv[1] && import.meta.url.endsWith(path.basename(process.argv[1]))) {
  main().catch((e) => {
    console.warn(`prerender failed: ${e.message}`);
  });
}
