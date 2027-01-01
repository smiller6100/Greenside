// Workstream G — one set of QR actions used beside every registration / invitation QR code: download as PNG,
// download as SVG, and share through the phone's own share sheet where it exists. The code is generated on this
// device (qrcode.react); nothing is sent to an outside service. The exported image carries the event name under the
// code so a printed sheet says what it is for.
import { useRef, useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import { Download, Share2 } from "lucide-react";

const xml = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" }[c] as string));
export const qrFileName = (title: string) => (title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "gs2") + "-qr";

/** A standalone SVG document (white card, the code, the caption). Paths and text only: no script, no links. */
export function qrSvgDocument(qrSvg: SVGSVGElement, title: string): string {
  const vb = (qrSvg.getAttribute("viewBox") || "0 0 33 33").split(/\s+/).map(Number);
  const n = vb[2] || 33;
  const paths = Array.from(qrSvg.querySelectorAll("path")).map((p) => `<path fill="${xml(p.getAttribute("fill") || "#000")}" d="${xml(p.getAttribute("d") || "")}" shape-rendering="crispEdges"/>`).join("");
  const W = 1024, pad = 64, side = W - pad * 2, cap = title ? 96 : 0, H = W + cap;
  const text = title ? `<text x="${W / 2}" y="${W + 28}" text-anchor="middle" font-family="-apple-system, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif" font-size="44" font-weight="700" fill="#142640">${xml(title.slice(0, 40))}</text>` : "";
  return `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"><rect width="${W}" height="${H}" fill="#ffffff"/><svg x="${pad}" y="${pad}" width="${side}" height="${side}" viewBox="0 0 ${n} ${n}">${paths}</svg>${text}</svg>`;
}
async function svgToPng(doc: string): Promise<Blob> {
  const url = URL.createObjectURL(new Blob([doc], { type: "image/svg+xml" }));
  try {
    const img = new Image();
    await new Promise<void>((res, rej) => { img.onload = () => res(); img.onerror = () => rej(new Error("render")); img.src = url; });
    const c = document.createElement("canvas"); c.width = img.naturalWidth || 1024; c.height = img.naturalHeight || 1024;
    const g = c.getContext("2d")!; g.imageSmoothingEnabled = false; g.fillStyle = "#ffffff"; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
    return await new Promise<Blob>((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error("encode"))), "image/png"));
  } finally { URL.revokeObjectURL(url); }
}
function save(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob); const a = document.createElement("a");
  a.href = url; a.download = name; a.rel = "noopener"; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export default function QrShare({ value, title, className }: { value: string; title: string; className?: string }) {
  const box = useRef<HTMLSpanElement>(null);
  const [note, setNote] = useState("");
  const canShare = typeof navigator !== "undefined" && typeof (navigator as any).share === "function";
  const doc = () => { const el = box.current?.querySelector("svg"); if (!el) throw new Error("no-qr"); return qrSvgDocument(el as SVGSVGElement, title); };
  const say = (t: string) => { setNote(t); setTimeout(() => setNote(""), 2600); };
  const png = async () => { try { save(await svgToPng(doc()), qrFileName(title) + ".png"); say("PNG saved"); } catch { say("Couldn't create the image on this device."); } };
  const svg = () => { try { save(new Blob([doc()], { type: "image/svg+xml" }), qrFileName(title) + ".svg"); say("SVG saved"); } catch { say("Couldn't create the file on this device."); } };
  const share = async () => {
    const nav = navigator as any;
    try {
      let file: File | null = null;
      try { file = new File([await svgToPng(doc())], qrFileName(title) + ".png", { type: "image/png" }); } catch { file = null; }
      if (file && typeof nav.canShare === "function" && nav.canShare({ files: [file] })) await nav.share({ title, text: title, url: value, files: [file] });
      else await nav.share({ title, text: title, url: value });
    } catch (e: any) { if (!e || e.name !== "AbortError") say("Sharing didn't open. Use Download instead."); }
  };
  return (
    <div className={"qrs" + (className ? " " + className : "")} data-testid="qr-share">
      {/* the export source: an exact-module code with the standard quiet zone, kept out of sight and out of the a11y tree */}
      <span ref={box} className="qrs-src" aria-hidden="true"><QRCodeSVG value={value} size={256} level="M" marginSize={4} bgColor="#ffffff" fgColor="#000000" /></span>
      <div className="qrs-acts">
        <button type="button" className="qrs-btn" onClick={png} data-testid="qr-png"><Download size={16} aria-hidden="true" /><span>PNG</span><span className="sr-only"> download of the QR code</span></button>
        <button type="button" className="qrs-btn" onClick={svg} data-testid="qr-svg"><Download size={16} aria-hidden="true" /><span>SVG</span><span className="sr-only"> download of the QR code</span></button>
        {canShare && <button type="button" className="qrs-btn" onClick={share} data-testid="qr-share-btn"><Share2 size={16} aria-hidden="true" /><span>Share</span><span className="sr-only"> the QR code</span></button>}
      </div>
      <p className="qrs-note" role="status" aria-live="polite">{note}</p>
    </div>
  );
}
