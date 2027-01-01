// A photo, a screenshot or a PDF of a scorecard, read by the scorecard reader GS2 already has (for administrators and for a club that may edit the course). What comes back is only what the
// reader could see: an unread par, stroke index or yardage stays empty, never guessed. The PDF reader is loaded when a PDF is chosen, not before.
import { fileToJpeg } from "./imageFile";
import { askText } from "../components/ui/ask9";
import { foldTwice, sameNineTwice } from "./cardScope";

type H = { num: number; nine?: string | null; par?: number | null; si?: number | null; yards?: number | null; [k: string]: any };
export type ReadCard = { name: string; holes: H[]; tees: { name: string; holes: H[]; [k: string]: any }[]; defaultTee: string | null; rowsOpen?: string[]; twice?: boolean };
export const isPdf = (f: File) => f.type === "application/pdf" || /\.pdf$/i.test(f.name);

/** One page of a PDF as a picture. null = the person closed the question. */
export async function pdfPage(file: File): Promise<Blob | null> {
  const [lib, worker] = await Promise.all([import("pdfjs-dist/legacy/build/pdf.min.mjs"), import("pdfjs-dist/legacy/build/pdf.worker.min.mjs?url")]);
  (lib as any).GlobalWorkerOptions.workerSrc = (worker as any).default;
  const doc = await (lib as any).getDocument({ data: new Uint8Array(await file.arrayBuffer()), isEvalSupported: false }).promise;
  try {
    let n = 1; if (doc.numPages > 1) { const a = await askText(`This PDF has ${doc.numPages} pages. Which one is the scorecard?`, { title: "Page", placeholder: "1", required: true, confirmLabel: "Read this page" }); if (a == null) return null; n = Math.min(doc.numPages, Math.max(1, parseInt(a, 10) || 1)); }
    const page = await doc.getPage(n), one = page.getViewport({ scale: 1 }), view = page.getViewport({ scale: 2200 / Math.max(one.width, one.height) }), canvas = document.createElement("canvas"); canvas.width = Math.round(view.width); canvas.height = Math.round(view.height);
    const ctx = canvas.getContext("2d")!; ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, canvas.width, canvas.height); await page.render({ canvasContext: ctx, viewport: view }).promise;
    return await new Promise<Blob>((ok, no) => canvas.toBlob((b) => (b ? ok(b) : no(new Error("encode"))), "image/jpeg", 0.88));
  } finally { void doc.destroy(); }
}

const n0 = (v: any) => (Number(v) > 0 ? Number(v) : null);
export async function readScorecard(file: File, kind: "18" | "9" | "nines", url: string, who: Record<string, string>): Promise<ReadCard | null> {
  const pic = isPdf(file) ? await pdfPage(file) : await fileToJpeg(file); if (!pic) return null;
  const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 90000); let d: any;
  try { const r = await fetch(`${url}${kind === "nines" ? "?nines=3" : kind === "9" ? "?holes=9" : ""}`, { method: "POST", headers: { ...who, "content-type": "image/jpeg" }, body: pic, signal: ctl.signal }); if (!r.ok) throw new Error(r.status === 429 ? "busy" : "unreadable"); d = await r.json(); } finally { clearTimeout(t); }
  if (d.multiNine && Array.isArray(d.nines)) {
    const nines = d.nines.map((n: any, i: number) => ({ ...n, name: String(n.name || `Nine ${i + 1}`).trim() })), names: string[] = [...new Set<string>(nines.flatMap((n: any) => (n.tees || []).map((x: any) => String(x.name))))];
    const rows = (f: (n: any, i: number) => number | null): H[] => nines.flatMap((n: any) => Array.from({ length: 9 }, (_, i) => ({ num: i + 1, nine: n.name, par: n0(n.par?.[i]), si: n0(n.si?.[i]), yards: f(n, i) })));
    return { name: String(d.name || ""), holes: rows(() => null), tees: names.map((nm) => ({ name: nm, ...((d.pairs || []).some((p: any) => p.tee === nm) ? { pairs: d.pairs.filter((p: any) => p.tee === nm).map(({ tee: _t, ...p }: any) => p) } : {}), holes: rows((n, i) => n0((n.tees || []).find((x: any) => String(x.name) === nm)?.yards?.[i])) })), defaultTee: names[0] || null };
  }
  const row = (h: any): H => ({ num: h.num, nine: h.nine ?? null, par: n0(h.par), si: n0(h.si), yards: n0(h.yards), ...(h.byCat ? { byCat: h.byCat } : {}), ...(h.alt ? { alt: h.alt } : {}) });
  const tees = (d.tees || []).map((x: any) => ({ name: String(x.name), ...(x.rating != null ? { rating: x.rating } : {}), ...(x.slope != null ? { slope: x.slope } : {}), ...(x.ratings ? { ratings: x.ratings } : {}), ...(x.printed ? { printed: x.printed } : {}), holes: (x.holes || []).map(row) }));
  const read: ReadCard = { name: String(d.name || ""), holes: (d.holes || []).map(row), tees, defaultTee: d.defaultTee || tees[0]?.name || null, ...(d.rowsOpen?.length ? { rowsOpen: d.rowsOpen } : {}) };
  if (!sameNineTwice(read)) return read; // an 18-column card of a nine-hole course: nine holes, and what is printed for 18 kept as that
  const f = foldTwice(read); return { ...f, holes: f.holes.map(row), tees: f.tees.map((t) => ({ ...t, holes: t.holes.map(row) })), twice: true };
}
