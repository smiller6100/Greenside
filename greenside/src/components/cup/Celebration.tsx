// A tasteful ONE-SHOT celebration for a won match or a won Cup. Shown once per device per event
// (remembered in localStorage), auto-dismisses, never blocks the board. Reduced motion: a still
// banner with no particles. Battery Saver: nothing animated at all (banner only, flat).
import { useEffect, useState } from "react";
import { Trophy, X } from "lucide-react";
import { inkOn } from "../competition/teamColor";

const seenKey = (code: string, key: string) => `gs:cup:${code}:celebrated:${key}`;
export function alreadyCelebrated(code: string, key: string): boolean { try { return !!localStorage.getItem(seenKey(code, key)); } catch { return true; } }

export default function Celebration({ code, eventKey, title, sub, color, onDone }: { code: string; eventKey: string; title: string; sub?: string; color: string; onDone?: () => void }) {
  const [open, setOpen] = useState(true);
  const quiet = (() => {
    try {
      if (document.documentElement.getAttribute("data-appearance") === "apex-low") return true; // DESIGN9 low-power variant
      return window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    } catch { return true; }
  })();
  useEffect(() => {
    try { localStorage.setItem(seenKey(code, eventKey), String(Date.now())); } catch { /* */ }
    const t = setTimeout(() => { setOpen(false); onDone?.(); }, quiet ? 6000 : 4200);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  if (!open) return null;
  const ink = inkOn(color);
  return (
    <div className={`cupcel ${quiet ? "is-quiet" : ""}`} role="status" aria-live="polite">
      {!quiet && (
        <div className="cupcel-burst" aria-hidden="true">
          {Array.from({ length: 18 }, (_, i) => <i key={i} style={{ ["--i" as any]: i, background: i % 3 === 0 ? "var(--select)" : i % 3 === 1 ? color : "var(--primary)" }} />)}
        </div>
      )}
      <div className="cupcel-card" style={{ background: color, color: ink }}>
        <Trophy size={22} aria-hidden="true" />
        <div className="cupcel-tx"><b>{title}</b>{sub && <span>{sub}</span>}</div>
        <button className="cupcel-x" style={{ color: ink }} onClick={() => { setOpen(false); onDone?.(); }} aria-label="Dismiss"><X size={16} /></button>
      </div>
    </div>
  );
}
