// The voucher is already laid out as A4 pages: each page node becomes one PDF page.
const A4_W = 210;
const A4_H = 297;

export async function pagesToPdf(
  nodes: readonly HTMLElement[],
  opts: { landscape?: boolean } = {},
): Promise<Blob> {
  if (!nodes.length) throw new Error("الفاوتشر لسه بيتجهز — جرّب كمان ثانية");
  const [{ toCanvas }, { jsPDF }] = await Promise.all([import("html-to-image"), import("jspdf")]);
  // a font host that never answers must not hold the PDF: wait for the fonts a few seconds at most
  await fontsReady();
  const land = Boolean(opts.landscape);
  const pdf = new jsPDF({
    unit: "mm",
    format: "a4",
    orientation: land ? "landscape" : "portrait",
    compress: true,
  });
  // the fonts the pages use, read once from this site's own stylesheets (html-to-image would otherwise fetch every
  // face of every stylesheet — Google Fonts and other hosts included — again for every page, and one slow host kept
  // the supplier portal's «تحميل PDF» waiting for ever)
  const fontEmbedCSS = await localFontCss(nodes);
  for (let i = 0; i < nodes.length; i++) {
    const canvas = await withTimeout(
      toCanvas(nodes[i]!, {
        pixelRatio: 2,
        backgroundColor: "#ffffff",
        cacheBust: true,
        fontEmbedCSS,
        fetchRequestInit: { cache: "no-cache" },
        imagePlaceholder: BLANK,
      }),
      45_000,
      "تجهيز الـ PDF أخد وقت أكتر من اللازم — جرّب تاني",
    );
    if (i > 0) pdf.addPage();
    pdf.addImage(
      canvas.toDataURL("image/jpeg", 0.93),
      "JPEG",
      0,
      0,
      land ? A4_H : A4_W,
      land ? A4_W : A4_H,
    );
  }
  return pdf.output("blob");
}

const BLANK = "data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==";

function withTimeout<T>(p: Promise<T>, ms: number, message: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(message)), ms);
    p.then(
      (v) => {
        clearTimeout(t);
        resolve(v);
      },
      (e) => {
        clearTimeout(t);
        reject(e);
      },
    );
  });
}

const fontData = new Map<string, Promise<string | null>>();

/** `@font-face` rules of the families the pages use, from same-origin stylesheets only, their files inlined. */
async function localFontCss(nodes: readonly HTMLElement[]): Promise<string> {
  const used = new Set<string>();
  for (const n of nodes)
    for (const el of [n, ...Array.from(n.querySelectorAll<HTMLElement>("*"))])
      for (const f of getComputedStyle(el).fontFamily.split(","))
        used.add(
          f
            .trim()
            .replace(/^["']|["']$/g, "")
            .toLowerCase(),
        );
  const faces: { rule: CSSFontFaceRule; base: string }[] = [];
  const walk = (rules: CSSRuleList, base: string) => {
    for (const r of Array.from(rules)) {
      if (r instanceof CSSFontFaceRule) faces.push({ rule: r, base });
      else if ("cssRules" in r && (r as CSSGroupingRule).cssRules)
        walk((r as CSSGroupingRule).cssRules, base);
    }
  };
  for (const sheet of Array.from(document.styleSheets)) {
    let rules: CSSRuleList;
    try {
      rules = sheet.cssRules;
    } catch {
      continue; // another host's stylesheet: not readable, not needed
    }
    walk(rules, sheet.href ?? location.href);
  }
  const out = await Promise.all(
    faces.map(async ({ rule, base }) => {
      const family = rule.style
        .getPropertyValue("font-family")
        .trim()
        .replace(/^["']|["']$/g, "");
      if (!used.has(family.toLowerCase())) return "";
      const src = rule.style.getPropertyValue("src");
      const m = /url\(\s*["']?([^"')]+)["']?\s*\)\s*format\(\s*["']?(woff2|woff)["']?\s*\)/i.exec(
        src,
      );
      if (!m) return "";
      let url: URL;
      try {
        url = new URL(m[1]!, base);
      } catch {
        return "";
      }
      if (url.origin !== location.origin && url.protocol !== "data:") return "";
      let data = fontData.get(url.href);
      if (!data) {
        data = fetchDataUrl(url.href);
        fontData.set(url.href, data);
      }
      const inline = await data;
      if (!inline) return "";
      return rule.cssText.replace(
        /src\s*:[^;]+;/i,
        `src: url("${inline}") format("${m[2]!.toLowerCase()}");`,
      );
    }),
  );
  return out.filter(Boolean).join("\n");
}

async function fetchDataUrl(href: string): Promise<string | null> {
  if (href.startsWith("data:")) return href;
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 15_000);
  try {
    const res = await fetch(href, { signal: ctl.signal });
    if (!res.ok) return null;
    const blob = await res.blob();
    return await new Promise<string>((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(String(r.result));
      r.onerror = () => reject(r.error);
      r.readAsDataURL(blob);
    });
  } catch {
    return null;
  } finally {
    clearTimeout(t);
  }
}

/** `document.fonts.ready`, but never longer than `ms`. */
export function fontsReady(ms = 4000): Promise<void> {
  const ready = document.fonts?.ready;
  if (!ready) return Promise.resolve();
  return new Promise((resolve) => {
    const t = setTimeout(resolve, ms);
    ready.then(
      () => {
        clearTimeout(t);
        resolve();
      },
      () => {
        clearTimeout(t);
        resolve();
      },
    );
  });
}
