// One PDF for the supplier: the request sheet (rendered page) followed by every uploaded paper —
// PDFs copied page by page, photos placed on A4 pages. pdf-lib is loaded only when sending.
import { nodeToPdf } from "@/features/documents/pdf";
import { docBlob, type DocFile } from "./api";

const A4: [number, number] = [595.28, 841.89];
const MARGIN = 28;

/** Any browser-readable image → JPEG bytes (≤ 2000 px), so pdf-lib can embed it. */
async function toJpeg(blob: Blob): Promise<Uint8Array> {
  const bmp = await createImageBitmap(blob);
  const scale = Math.min(1, 2000 / Math.max(bmp.width, bmp.height));
  const c = document.createElement("canvas");
  c.width = Math.round(bmp.width * scale);
  c.height = Math.round(bmp.height * scale);
  const ctx = c.getContext("2d");
  if (!ctx) throw new Error("canvas");
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.drawImage(bmp, 0, 0, c.width, c.height);
  const out = await new Promise<Blob | null>((r) => c.toBlob(r, "image/jpeg", 0.9));
  if (!out) throw new Error("jpeg");
  return new Uint8Array(await out.arrayBuffer());
}

export type PackResult = { blob: Blob; skipped: string[] };

export async function buildPack(
  sheet: HTMLElement | Blob,
  files: readonly DocFile[],
): Promise<PackResult> {
  const { PDFDocument } = await import("pdf-lib");
  const head = sheet instanceof Blob ? sheet : await nodeToPdf(sheet);
  const out = await PDFDocument.load(await head.arrayBuffer());
  const skipped: string[] = [];
  for (const f of files) {
    const name = [f.label, f.guest_name].filter(Boolean).join(" — ") || f.file_name;
    try {
      const blob = await docBlob(f.path);
      const pdf = f.mime === "application/pdf" || blob.type === "application/pdf";
      if (pdf) {
        const src = await PDFDocument.load(await blob.arrayBuffer(), { ignoreEncryption: true });
        const pages = await out.copyPages(src, src.getPageIndices());
        for (const p of pages) out.addPage(p);
      } else {
        const img = await out.embedJpg(await toJpeg(blob));
        const page = out.addPage(A4);
        const s = Math.min((A4[0] - MARGIN * 2) / img.width, (A4[1] - MARGIN * 2) / img.height);
        const w = img.width * s;
        const h = img.height * s;
        page.drawImage(img, { x: (A4[0] - w) / 2, y: (A4[1] - h) / 2, width: w, height: h });
      }
    } catch {
      skipped.push(name);
    }
  }
  const bytes = await out.save();
  return {
    blob: new Blob([bytes as BlobPart], { type: "application/pdf" }),
    skipped,
  };
}

/** A file name with the customer's name (Arabic kept; only characters files can't hold go). */
export function nameFile(...parts: string[]): string {
  return `${parts
    .map((p) =>
      p
        .replace(/[\\/:*?"<>|]+/g, " ")
        .replace(/\s+/g, " ")
        .trim(),
    )
    .filter(Boolean)
    .join(" - ")}.pdf`;
}

/** «طلب حجز - R26-00481 - منى علي.pdf» — the GUEST's name, never our customer's (it goes to the supplier; owner
 *  2026-12-02: «ممكن يسرق عملاء مننا»). */
export const packFileName = (ref: string, guest = "") => nameFile("طلب حجز", ref, guest);
