// GAP1(b) — "Map diagnostics" for the mapping workspace: what the map is doing on THIS device, in plain text an
// administrator can copy and send. It exists because a blank map on one phone cannot be reproduced on another engine:
// the report states the container size, pixel ratio, what the tiles did, where the camera is, what the geometry holds
// and what the browser is, and it probes one tile two ways (as an image, and as a network request) so a network
// failure can be told apart from a drawing failure. Read-only: it changes nothing and sends nothing to GS2.
import { useEffect, useRef, useState } from "react";
import { Copy, RefreshCw } from "lucide-react";
import { Dialog } from "../ui/Dialog";

export type DiagSnapshot = {
  /** label -> value, in the order shown */
  rows: [string, string][];
  /** one tile of the current layer and view to probe (null: no reference layer is shown) */
  probeUrl: string | null;
};
const host = (u: string) => { try { return new URL(u).host; } catch { return "?"; } };
const tail = (u: string) => { try { return new URL(u).pathname.split("/").slice(-3).join("/"); } catch { return "?"; } };

/** Load the tile as an image: what an <img> tile does, with the outcome the browser reports (it gives no reason). */
function probeImage(url: string, ms = 9000): Promise<string> {
  return new Promise((res) => {
    const t0 = performance.now(), im = new Image(); let done = false;
    const end = (s: string) => { if (done) return; done = true; res(`${s} after ${Math.round(performance.now() - t0)} ms`); };
    im.onload = () => end(im.naturalWidth > 0 ? `loaded ${im.naturalWidth}x${im.naturalHeight}` : "loaded with no pixels");
    im.onerror = () => end("failed (the browser reports no reason for an image)");
    setTimeout(() => end("no answer"), ms);
    im.src = url + (url.includes("?") ? "&" : "?") + "gs2diag=" + Date.now();
  });
}
/** Ask for the same tile as a network request (no-cors: the body is not readable, but a refusal has a message). */
async function probeFetch(url: string, ms = 9000): Promise<string> {
  const t0 = performance.now(); const ctl = typeof AbortController !== "undefined" ? new AbortController() : null;
  const timer = setTimeout(() => ctl?.abort(), ms);
  try { const r = await fetch(url + (url.includes("?") ? "&" : "?") + "gs2diag=" + Date.now(), { mode: "no-cors", cache: "no-store", signal: ctl?.signal });
    return `answered (${r.type}${r.status ? " " + r.status : ""}) after ${Math.round(performance.now() - t0)} ms`; }
  catch (e: any) { return `failed: ${String(e?.name || "Error")}: ${String(e?.message || e).slice(0, 120)} after ${Math.round(performance.now() - t0)} ms`; }
  finally { clearTimeout(timer); }
}

export default function MapDiagnostics({ snapshot, onClose }: { snapshot: () => DiagSnapshot; onClose: () => void }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const box = useRef<HTMLTextAreaElement>(null);
  const alive = useRef(true);
  const run = async () => {
    const s = snapshot(); setBusy(true); setNote("");
    const head = [`GS2 map diagnostics · ${new Date().toISOString()}`, ...s.rows.map(([k, v]) => `${k}: ${v}`)];
    const env = [
      `Online (browser says): ${typeof navigator !== "undefined" && "onLine" in navigator ? (navigator.onLine ? "yes" : "no") : "unknown"}`,
      `Installed app (standalone): ${(() => { try { return (window.matchMedia && window.matchMedia("(display-mode: standalone)").matches) || (navigator as any).standalone === true ? "yes" : "no"; } catch { return "unknown"; } })()}`,
      `Service worker controlling this page: ${(() => { try { return navigator.serviceWorker && navigator.serviceWorker.controller ? "yes" : "no"; } catch { return "unknown"; } })()}`,
      `User agent: ${typeof navigator !== "undefined" ? navigator.userAgent : "unknown"}`,
    ];
    setText([...head, s.probeUrl ? `Tile probe (${host(s.probeUrl)} ${tail(s.probeUrl)}): running…` : "Tile probe: not run (no reference layer is shown)", ...env].join("\n"));
    let probe: string[] = ["Tile probe: not run (no reference layer is shown)"];
    if (s.probeUrl) { const [a, b] = await Promise.all([probeImage(s.probeUrl), probeFetch(s.probeUrl)]);
      const imgOk = a.startsWith("loaded ") && !a.startsWith("loaded with no"), netOk = b.startsWith("answered");
      const reading = imgOk ? "the tile host is reachable and a tile decodes on this device. If the map is still blank, the fault is in drawing it, not in the network."
        : netOk ? "the tile host answered, but not with a picture this device could show (an error page, or a blocked or empty response)."
        : "the tile host could not be reached from this device (offline, or blocked by the network, a content blocker or a private relay).";
      probe = [`Tile probe (${host(s.probeUrl)} ${tail(s.probeUrl)}) as an image: ${a}`, `Tile probe as a network request: ${b}`, `Reading of the probe: ${reading}`]; }
    if (!alive.current) return;
    setText([...head, ...probe, ...env].join("\n")); setBusy(false);
  };
  useEffect(() => { alive.current = true; void run(); return () => { alive.current = false; }; /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, []);
  const copy = async () => {
    try { if (navigator.clipboard && navigator.clipboard.writeText) { await navigator.clipboard.writeText(text); setNote("Copied."); return; } } catch { /* fall through to selection */ }
    try { const el = box.current; if (el) { el.focus(); el.select(); el.setSelectionRange(0, text.length); if (document.execCommand && document.execCommand("copy")) { setNote("Copied."); return; } } } catch { /* */ }
    setNote("Couldn't copy automatically. The text is selected: copy it from here.");
  };
  return (
    <Dialog title="Map diagnostics" subtitle="What the map is doing on this device. Nothing here is sent anywhere." onClose={() => { onClose(); }} className="sheet m9-dialog mw-diag" testId="mw-diag"
      foot={<div className="mw-diag-foot">
        <button type="button" className="ghostbtn" onClick={() => void run()} disabled={busy} data-testid="mw-diag-again"><RefreshCw size={16} /> Run again</button>
        <button type="button" className="primary" onClick={() => void copy()} disabled={busy || !text} data-testid="mw-diag-copy"><Copy size={16} /> Copy</button>
      </div>}>
      <textarea ref={box} className="mw-diag-text" readOnly value={text} rows={16} aria-label="Map diagnostics report" data-testid="mw-diag-text" data-busy={busy ? "1" : undefined} />
      <p className="mw-diag-note" role="status" data-testid="mw-diag-note">{note || (busy ? "Testing a tile…" : "Copy this and send it to whoever looks after GS2.")}</p>
    </Dialog>
  );
}
