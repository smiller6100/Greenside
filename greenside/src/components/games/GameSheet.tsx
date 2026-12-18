// GAMES9 — the bottom sheet used by the format picker and game settings. Follows the Package 9 popup rules (MODAL9
// will migrate it to the shared Sheet at integration): a visible 44 x 44 "Close" X in a header that stays put while
// the body scrolls, Escape closes, Tab stays inside, focus returns to the control that opened it, safe-area padding,
// and closing NEVER performs an action (a picker closed without a choice changes nothing).
import { useEffect, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { X, ChevronLeft } from "lucide-react";

export default function GameSheet({ open, title, onClose, onBack, children, footer, label }: {
  open: boolean; title: string; onClose: () => void; onBack?: () => void; children: ReactNode; footer?: ReactNode; label?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const opener = useRef<Element | null>(null);
  const closeRef = useRef(onClose); closeRef.current = onClose;
  useEffect(() => {
    if (!open) return;
    opener.current = document.activeElement;
    const t = setTimeout(() => { const el = ref.current?.querySelector<HTMLElement>("[data-autofocus]") || ref.current?.querySelector<HTMLElement>(".gp-x"); el?.focus(); }, 40);
    const prev = document.body.style.overflow; document.body.style.overflow = "hidden";
    return () => { clearTimeout(t); document.body.style.overflow = prev; const o = opener.current; if (o instanceof HTMLElement && document.contains(o)) o.focus(); };
  }, [open]);
  if (!open) return null;
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") { e.stopPropagation(); closeRef.current(); return; }
    if (e.key !== "Tab" || !ref.current) return;
    const f = Array.from(ref.current.querySelectorAll<HTMLElement>("button:not([disabled]),input:not([disabled]),select,[tabindex]:not([tabindex='-1'])")).filter((el) => el.offsetParent !== null);
    if (!f.length) return;
    const first = f[0], last = f[f.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  };
  // Portalled to <body>: a sheet opened from inside another dialog (Edit round) is never clipped by it.
  return createPortal(
    <div className="modal gp-modal" onClick={(e) => { e.stopPropagation(); onClose(); }} onKeyDown={onKey}>
      <div className="gp-sheet" ref={ref} role="dialog" aria-modal="true" aria-label={label || title} onClick={(e) => e.stopPropagation()}>
        <div className="gp-head">
          {onBack ? <button className="gp-back" onClick={onBack} aria-label="Back"><ChevronLeft size={22} /></button> : <span className="gp-sp" />}
          <h3>{title}</h3>
          <button className="gp-x" onClick={onClose} aria-label="Close"><X size={22} /></button>
        </div>
        <div className="gp-body">{children}</div>
        {footer && <div className="gp-foot">{footer}</div>}
      </div>
    </div>,
    document.body,
  );
}
