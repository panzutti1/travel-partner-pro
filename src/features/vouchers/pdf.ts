// The voucher is already laid out as A4 pages: each page node becomes one PDF page.
const A4_W = 210;
const A4_H = 297;

export async function pagesToPdf(
  nodes: readonly HTMLElement[],
  opts: { landscape?: boolean } = {},
): Promise<Blob> {
  if (!nodes.length) throw new Error("الفاوتشر لسه بيتجهز — جرّب كمان ثانية");
  const [{ toCanvas }, { jsPDF }] = await Promise.all([import("html-to-image"), import("jspdf")]);
  await document.fonts?.ready;
  const land = Boolean(opts.landscape);
  const pdf = new jsPDF({
    unit: "mm",
    format: "a4",
    orientation: land ? "landscape" : "portrait",
    compress: true,
  });
  for (let i = 0; i < nodes.length; i++) {
    const canvas = await toCanvas(nodes[i]!, {
      pixelRatio: 2,
      backgroundColor: "#ffffff",
      cacheBust: true,
    });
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
