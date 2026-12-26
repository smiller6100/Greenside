export async function fileToJpeg(file: File, max = 2200, q = 0.85): Promise<Blob> {
  // Decode to something drawable. createImageBitmap is fastest but throws on some iPhone HEIC photos,
  // so fall back to an <img> element (Safari can render HEIC that way).
  let src: CanvasImageSource; let iw: number; let ih: number;
  try {
    const bmp = await createImageBitmap(file);
    src = bmp; iw = bmp.width; ih = bmp.height;
  } catch {
    const el = await new Promise<HTMLImageElement>((res, rej) => {
      const im = new Image(); const url = URL.createObjectURL(file);
      im.onload = () => { URL.revokeObjectURL(url); res(im); };
      im.onerror = () => { URL.revokeObjectURL(url); rej(new Error("decode")); };
      im.src = url;
    });
    src = el; iw = el.naturalWidth; ih = el.naturalHeight;
  }
  if (!iw || !ih) throw new Error("empty");
  const scale = Math.min(1, max / Math.max(iw, ih));
  const w = Math.round(iw * scale), h = Math.round(ih * scale);
  const canvas = document.createElement("canvas");
  canvas.width = w; canvas.height = h;
  canvas.getContext("2d")!.drawImage(src, 0, 0, w, h);
  return await new Promise<Blob>((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error("encode"))), "image/jpeg", q));
}
