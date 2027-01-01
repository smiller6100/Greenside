// GAMES9 — the bottom sheet used by the format picker and game settings. MODAL9: built on the shared <Sheet>
// (src/components/ui/Sheet.tsx), so it carries the one popup contract: a visible 44 x 44 "Close" X in a fixed
// header, Escape / Back / backdrop close, Tab stays inside, focus returns to the control that opened it, safe
// areas, landscape and keyboard handling — and closing NEVER performs an action (a picker closed without a choice
// changes nothing). The gp-* classes are kept as visual / test hooks. An optional in-sheet Back steps back.
import { useEffect, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { ChevronLeft } from "lucide-react";
import { Sheet } from "../ui/Sheet";

export default function GameSheet({ open, title, onClose, onBack, children, footer, label }: {
  open: boolean; title: string; onClose: () => void; onBack?: () => void; children: ReactNode; footer?: ReactNode; label?: string;
}) {
  const wrap = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    // a field marked data-autofocus (the picker's search) takes focus once the sheet is open
    const t = setTimeout(() => { wrap.current?.querySelector<HTMLElement>("[data-autofocus]")?.focus(); }, 40);
    return () => clearTimeout(t);
  }, [open]);
  if (!open) return null;
  // Portalled to <body>: a sheet opened from inside another dialog (Edit round) is never clipped by it. React
  // events still bubble through the portal, so the wrapper keeps clicks from reaching the parent dialog.
  return createPortal(
    <div ref={wrap} style={{ display: "contents" }} onClick={(e) => e.stopPropagation()}>
      <Sheet title={title} ariaLabel={label} onClose={() => { onClose(); }}
        backdropClassName="modal gp-modal" className="gp-sheet" headClassName="gp-head" closeClassName="gp-x" bodyClassName="gp-body"
        headLeading={onBack ? <button type="button" className="gp-back" onClick={onBack} aria-label="Back"><ChevronLeft size={22} /></button> : <span className="gp-sp" />}
        foot={footer} footClassName="gp-foot">
        {children}
      </Sheet>
    </div>,
    document.body,
  );
}
