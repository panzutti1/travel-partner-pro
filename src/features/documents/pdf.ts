// Turns a rendered A4 sheet (DOM node) into a PDF: the browser draws the page (so Arabic shaping and
// the company's fonts are right), html-to-image captures it, jsPDF wraps it in A4 pages. Both
// libraries are loaded only when a document is exported.
import { waLink } from "./model";

const A4_W = 210;
const A4_H = 297;

export async function nodeToPdf(node: HTMLElement): Promise<Blob> {
  const [{ toCanvas }, { jsPDF }] = await Promise.all([import("html-to-image"), import("jspdf")]);
  await document.fonts?.ready;
  const canvas = await toCanvas(node, {
    pixelRatio: 2,
    backgroundColor: "#ffffff",
    cacheBust: true,
  });
  const pdf = new jsPDF({ unit: "mm", format: "a4", orientation: "portrait", compress: true });
  // one A4 page = canvas.width * (297/210) pixels tall
  const pageHeightPx = Math.floor((canvas.width * A4_H) / A4_W);
  if (canvas.height <= pageHeightPx * 1.3) {
    // a little longer than A4 (long notes, many payments): shrink onto one page, centred
    const h = Math.min(A4_H, (canvas.height * A4_W) / canvas.width);
    const w = (canvas.width * h) / canvas.height;
    pdf.addImage(canvas.toDataURL("image/jpeg", 0.92), "JPEG", (A4_W - w) / 2, 0, w, h);
    return pdf.output("blob");
  }
  // much longer: continue on the next pages
  const pages = Math.max(1, Math.ceil((canvas.height - 4) / pageHeightPx));
  for (let i = 0; i < pages; i++) {
    const slice = document.createElement("canvas");
    slice.width = canvas.width;
    slice.height = Math.min(pageHeightPx, canvas.height - i * pageHeightPx);
    const ctx = slice.getContext("2d");
    if (!ctx) throw new Error("تعذر تجهيز الملف");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, slice.width, slice.height);
    ctx.drawImage(canvas, 0, -i * pageHeightPx);
    if (i > 0) pdf.addPage();
    const h = (slice.height * A4_W) / slice.width;
    pdf.addImage(slice.toDataURL("image/jpeg", 0.92), "JPEG", 0, 0, A4_W, h);
  }
  return pdf.output("blob");
}

export function downloadBlob(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

/** Opens the PDF in a new tab, where the browser's viewer prints it. */
export function openBlob(blob: Blob) {
  const url = URL.createObjectURL(blob);
  const w = window.open(url, "_blank", "noopener");
  if (!w) downloadBlob(blob, "document.pdf");
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/**
 * Sends the PDF on WhatsApp. On phones the share sheet takes the file itself (pick WhatsApp);
 * elsewhere the PDF is downloaded and WhatsApp opens on the customer's chat with the message ready.
 */
export async function shareOnWhatsApp(
  blob: Blob,
  fileName: string,
  text: string,
  phone: string | null | undefined,
): Promise<"shared" | "downloaded" | "cancelled"> {
  const file = new File([blob], fileName, { type: "application/pdf" });
  const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean };
  const mobile = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
  if (mobile && nav.canShare?.({ files: [file] })) {
    try {
      await nav.share({ files: [file], text });
      return "shared";
    } catch (e) {
      if ((e as Error).name === "AbortError") return "cancelled";
    }
  }
  downloadBlob(blob, fileName);
  window.open(waLink(phone, text), "_blank", "noopener");
  return "downloaded";
}
