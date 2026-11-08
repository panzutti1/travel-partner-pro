// A profile photo is stored as a centred square JPEG (512 px): phone photos of several MB become
// ~60 KB, any shape fits the round avatar, and the 3 MB storage limit is never hit.

/** The centred square to cut from a w×h picture. */
export function cropBox(w: number, h: number) {
  const side = Math.min(w, h);
  return { sx: Math.round((w - side) / 2), sy: Math.round((h - side) / 2), side };
}

async function decode(file: File): Promise<{ img: CanvasImageSource; w: number; h: number }> {
  if (typeof createImageBitmap === "function") {
    try {
      const bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
      return { img: bmp, w: bmp.width, h: bmp.height };
    } catch {
      /* fall back to <img> */
    }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return { img, w: img.naturalWidth, h: img.naturalHeight };
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Any picture the browser can open → a square JPEG of `size` px (never upscaled). */
export async function squarePhoto(file: File, size = 512): Promise<File> {
  if (!file.type.startsWith("image/")) throw new Error("اختار صورة (JPG أو PNG أو WEBP)");
  let pic;
  try {
    pic = await decode(file);
  } catch {
    throw new Error("الصورة دي مش بتفتح — جرّب صورة JPG أو PNG");
  }
  const { sx, sy, side } = cropBox(pic.w, pic.h);
  const out = Math.min(size, side);
  const canvas = document.createElement("canvas");
  canvas.width = out;
  canvas.height = out;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("تعذر تجهيز الصورة");
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(pic.img, sx, sy, side, side, 0, 0, out, out);
  const blob = await new Promise<Blob | null>((ok) => canvas.toBlob(ok, "image/jpeg", 0.86));
  if (!blob) throw new Error("تعذر تجهيز الصورة");
  return new File([blob], "photo.jpg", { type: "image/jpeg" });
}
