// Several offer sheets → one PDF (one A4 page each), drawn by the browser so Arabic shaping is right.
export async function nodesToPdf(nodes: readonly HTMLElement[]): Promise<Blob> {
  const [{ toCanvas }, { jsPDF }] = await Promise.all([import("html-to-image"), import("jspdf")]);
  await document.fonts?.ready;
  const pdf = new jsPDF({ unit: "mm", format: "a4", orientation: "portrait", compress: true });
  for (let i = 0; i < nodes.length; i++) {
    const canvas = await toCanvas(nodes[i]!, { pixelRatio: 2, backgroundColor: "#ffffff", cacheBust: true });
    if (i > 0) pdf.addPage();
    pdf.addImage(canvas.toDataURL("image/jpeg", 0.93), "JPEG", 0, 0, 210, 297);
  }
  return pdf.output("blob");
}

/**
 * Removes a flat background from a logo (the colour of its corners) so it sits cleanly on any
 * colour. Returns a PNG data URL, or null when the logo already has transparency / can't be read.
 */
export async function logoWithoutBackground(url: string): Promise<string | null> {
  try {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.src = url;
    await img.decode();
    const w = img.naturalWidth;
    const h = img.naturalHeight;
    if (!w || !h) return null;
    const scale = Math.min(1, 600 / Math.max(w, h));
    const cw = Math.round(w * scale);
    const ch = Math.round(h * scale);
    const canvas = document.createElement("canvas");
    canvas.width = cw;
    canvas.height = ch;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) return null;
    ctx.drawImage(img, 0, 0, cw, ch);
    const data = ctx.getImageData(0, 0, cw, ch);
    const px = data.data;
    const at = (x: number, y: number) => (y * cw + x) * 4;
    const corners = [at(0, 0), at(cw - 1, 0), at(0, ch - 1), at(cw - 1, ch - 1)];
    if (corners.some((i) => px[i + 3]! < 250)) return null; // already transparent
    const bg = [px[corners[0]!]!, px[corners[0]! + 1]!, px[corners[0]! + 2]!];
    const near = (i: number) =>
      Math.abs(px[i]! - bg[0]!) + Math.abs(px[i + 1]! - bg[1]!) + Math.abs(px[i + 2]! - bg[2]!) < 60;
    if (!corners.every(near)) return null; // corners differ: not a flat background
    // flood-fill from the border so only the outside background goes (not white inside the mark)
    const seen = new Uint8Array(cw * ch);
    const stack: number[] = [];
    const push = (x: number, y: number) => {
      if (x < 0 || y < 0 || x >= cw || y >= ch) return;
      const p = y * cw + x;
      if (seen[p] || !near(p * 4)) return;
      seen[p] = 1;
      stack.push(p);
    };
    for (let x = 0; x < cw; x++) {
      push(x, 0);
      push(x, ch - 1);
    }
    for (let y = 0; y < ch; y++) {
      push(0, y);
      push(cw - 1, y);
    }
    while (stack.length) {
      const p = stack.pop()!;
      px[p * 4 + 3] = 0;
      const x = p % cw;
      const y = (p - x) / cw;
      push(x + 1, y);
      push(x - 1, y);
      push(x, y + 1);
      push(x, y - 1);
    }
    ctx.putImageData(data, 0, 0);
    return canvas.toDataURL("image/png");
  } catch {
    return null;
  }
}
