import { getDocumentProxy } from "npm:unpdf@1.8.1";
import { parsePickalbatros, type Page } from "./pickalbatros.ts";

export const LIMIT = 8 * 1024 * 1024;
export function driveFile(value: string) {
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

export async function boundedBody(body: ReadableStream<Uint8Array> | null, max: number) {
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

export async function downloadPdf(start: URL) {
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

export async function readContract(bytes: Uint8Array) {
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
    if (typeof pdf.destroy === "function") await pdf.destroy();
    else await pdf.cleanup();
  }
  return snapshot;
}
