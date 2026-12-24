// Workstream G — event branding (title banner, sponsor logos, hole sponsors) is validated on the server before it is
// stored. Pure functions, no storage: unit-testable.
//
// A logo is accepted only as a base64 data URL of a PNG, JPEG or WebP whose BYTES are that format (the declared type
// alone is not believed). SVG is refused outright: an SVG can carry script and external references. Text is plain
// text with control characters and angle brackets removed. Everything is bounded so the branding record always fits
// in the round's own storage.
export const SPONSOR_LOGO_MAX_BYTES = 120 * 1024;        // one logo, decoded
export const SPONSOR_TOTAL_MAX_BYTES = 1200 * 1024;      // all logos together, decoded
export const SPONSOR_NAME_MAX = 60;
export const EVENT_TITLE_MAX = 60;
export const SPONSOR_MAX_HOLE = 36;

export type SponsorEntry = { name: string; img: string };
export type Sponsors = { title: string; banner: SponsorEntry | null; holes: Record<string, SponsorEntry> };
export type SponsorResult = { ok: true; sponsors: Sponsors } | { ok: false; error: "bad-shape" | "logo-type" | "logo-size" | "too-large" | "bad-hole"; detail: string };

export const cleanText = (v: unknown, max: number): string =>
  String(v ?? "").replace(/[\t\n\r]+/g, " ").replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069<>]/g, "").replace(/\s+/g, " ").trim().slice(0, max);

const B64 = /^[A-Za-z0-9+/]+={0,2}$/;
function decodeHead(b64: string, n: number): Uint8Array {
  const take = Math.min(b64.length, Math.ceil(n / 3) * 4);
  const bin = atob(b64.slice(0, take)); const out = new Uint8Array(Math.min(n, bin.length));
  for (let i = 0; i < out.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
function sniff(h: Uint8Array): "png" | "jpeg" | "webp" | null {
  if (h.length >= 8 && h[0] === 0x89 && h[1] === 0x50 && h[2] === 0x4e && h[3] === 0x47 && h[4] === 0x0d && h[5] === 0x0a && h[6] === 0x1a && h[7] === 0x0a) return "png";
  if (h.length >= 3 && h[0] === 0xff && h[1] === 0xd8 && h[2] === 0xff) return "jpeg";
  if (h.length >= 12 && h[0] === 0x52 && h[1] === 0x49 && h[2] === 0x46 && h[3] === 0x46 && h[8] === 0x57 && h[9] === 0x45 && h[10] === 0x42 && h[11] === 0x50) return "webp";
  return null;
}
/** Bytes of a logo data URL, or the reason it is refused. An empty value means "no logo". */
export function checkLogo(v: unknown): { ok: true; img: string; bytes: number } | { ok: false; error: "logo-type" | "logo-size" } {
  if (v == null || v === "") return { ok: true, img: "", bytes: 0 };
  if (typeof v !== "string") return { ok: false, error: "logo-type" };
  const m = /^data:image\/(png|jpeg|webp);base64,(.*)$/s.exec(v);
  if (!m) return { ok: false, error: "logo-type" };
  const b64 = m[2];
  if (b64.length === 0 || b64.length % 4 !== 0 || !B64.test(b64)) return { ok: false, error: "logo-type" };
  const bytes = (b64.length / 4) * 3 - (b64.endsWith("==") ? 2 : b64.endsWith("=") ? 1 : 0);
  if (bytes > SPONSOR_LOGO_MAX_BYTES) return { ok: false, error: "logo-size" };
  let kind: string | null = null; try { kind = sniff(decodeHead(b64, 12)); } catch { kind = null; }
  if (kind !== m[1]) return { ok: false, error: "logo-type" };
  return { ok: true, img: v, bytes };
}

export function sanitizeSponsors(raw: unknown, maxHole = SPONSOR_MAX_HOLE): SponsorResult {
  const src: any = raw == null ? {} : raw;
  if (typeof src !== "object" || Array.isArray(src)) return { ok: false, error: "bad-shape", detail: "sponsors" };
  let total = 0;
  const entry = (e: any, where: string): SponsorEntry | null | SponsorResult => {
    if (e == null) return null;
    if (typeof e !== "object" || Array.isArray(e)) return { ok: false, error: "bad-shape", detail: where };
    const lg = checkLogo(e.img);
    if (!lg.ok) return { ok: false, error: lg.error, detail: where };
    total += lg.bytes;
    const name = cleanText(e.name, SPONSOR_NAME_MAX);
    return name || lg.img ? { name, img: lg.img } : null;
  };
  const isErr = (x: any): x is SponsorResult => !!x && x.ok === false;
  const banner = entry(src.banner, "banner"); if (isErr(banner)) return banner;
  const holes: Record<string, SponsorEntry> = {};
  const hs = src.holes == null ? {} : src.holes;
  if (typeof hs !== "object" || Array.isArray(hs)) return { ok: false, error: "bad-shape", detail: "holes" };
  for (const k of Object.keys(hs)) {
    const n = Number(k);
    if (!/^\d{1,2}$/.test(k) || !Number.isInteger(n) || n < 1 || n > maxHole) return { ok: false, error: "bad-hole", detail: `hole ${String(k).slice(0, 12)}` };
    const e = entry(hs[k], `hole ${n}`); if (isErr(e)) return e;
    if (e) holes[String(n)] = e as SponsorEntry;
  }
  if (total > SPONSOR_TOTAL_MAX_BYTES) return { ok: false, error: "too-large", detail: "all logos together" };
  return { ok: true, sponsors: { title: cleanText(src.title, EVENT_TITLE_MAX), banner: banner as SponsorEntry | null, holes } };
}
