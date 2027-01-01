// Workstream G / GAP3 — a sponsor logo chosen on a device, re-encoded as a PNG small enough for the server's per-logo
// limit, and the plain-language refusals. One implementation for the organizer sheet (Round) and the staff branding
// sheet (EventBrand).
const LOGO_TYPES = ["image/png", "image/jpeg", "image/webp"];
const LOGO_SOURCE_MAX = 8 * 1024 * 1024, LOGO_STORED_MAX = 120 * 1024;
export const SPONSOR_ERR: Record<string, string> = {
  "logo-type": "That file can't be used as a logo. Choose a PNG, JPEG or WebP image.",
  "logo-size": "That logo is too large even after resizing. Choose a simpler image.",
  "too-large": "The logos together are too large. Remove one and try again.",
  "bad-hole": "That hole is not on this round's card.",
  "bad-shape": "The sponsor details could not be saved.",
  source: "That image is over 8 MB. Choose a smaller file.",
  offline: "Not saved: you're offline. Try again when you have a connection.",
  denied: "Only the organizer can change the event branding.",
};
export async function fileToPngDataUrl(file: File): Promise<string> {
  if (!LOGO_TYPES.includes(file.type)) throw new Error("logo-type");
  if (file.size > LOGO_SOURCE_MAX) throw new Error("source");
  let img: ImageBitmap; try { img = await createImageBitmap(file); } catch { throw new Error("logo-type"); }
  for (const max of [240, 180, 120, 80]) {
    const scale = Math.min(1, max / Math.max(img.width, img.height));
    const w = Math.max(1, Math.round(img.width * scale)), h = Math.max(1, Math.round(img.height * scale));
    const canvas = document.createElement("canvas"); canvas.width = w; canvas.height = h;
    canvas.getContext("2d")!.drawImage(img, 0, 0, w, h);
    const url = canvas.toDataURL("image/png");
    if ((url.length - 22) * 0.75 <= LOGO_STORED_MAX) return url;
  }
  throw new Error("logo-size");
}

