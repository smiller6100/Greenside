// LGSCHED9 — the sheet used by season setup and the event editor. Meets the Package 9 dismissal rules until MODAL9's
// shared component replaces it: a visible 44x44 X ("Close") in a header that stays put while the body scrolls,
// Escape closes, tapping the backdrop closes, focus moves into the sheet and returns to the control that opened it,
// and closing never performs an action (nothing is saved or sent on close).
import { useEffect, useRef } from "react";
import { X } from "lucide-react";

export default function LgSheet({ title, sub, onClose, children, foot, wide, labelId }: { title: string; sub?: string; onClose: () => void; children: React.ReactNode; foot?: React.ReactNode; wide?: boolean; labelId?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const id = labelId || "lgs-sheet-t";
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    ref.current?.focus({ preventScroll: true });
    // Escape closes only the topmost sheet: a course picker opened from this sheet closes first.
    const k = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      const all = document.querySelectorAll(".modal");
      if (all.length && all[all.length - 1] !== ref.current?.parentElement) return;
      e.stopPropagation(); onClose();
    };
    window.addEventListener("keydown", k);
    return () => { window.removeEventListener("keydown", k); try { opener?.focus?.({ preventScroll: true }); } catch { /* */ } };
  }, [onClose]);
  return (
    <div className="modal lgs-modal" onClick={onClose}>
      <div ref={ref} tabIndex={-1} className={`lgs-sheet${wide ? " wide" : ""}`} role="dialog" aria-modal="true" aria-labelledby={id} onClick={(e) => e.stopPropagation()}>
        <div className="lgs-head">
          <div className="lgs-head-t"><h3 id={id}>{title}</h3>{sub && <span>{sub}</span>}</div>
          <button type="button" className="lgs-x" onClick={onClose} aria-label="Close"><X size={20} /></button>
        </div>
        <div className="lgs-body">{children}</div>
        {foot && <div className="lgs-foot">{foot}</div>}
      </div>
    </div>
  );
}
