// MODAL9 (Package 9 A5/A6) — the shared popup / bottom-sheet / dialog component. Every GS2 overlay is built on
// this (or, where a screen keeps bespoke markup, on the same useOverlay contract), so the rules are enforced in
// ONE place rather than remembered per screen:
//   - A clearly visible X close, always in the same place (top-right of a fixed header that never scrolls away),
//     44 x 44 CSS px, accessible name "Close".
//   - Escape, browser / PWA Back, the X and (by default) a tap on the backdrop all CLOSE — and closing only calls
//     onClose. It never starts a round, joins, submits, confirms, grants, deletes or discards anything.
//   - Unsaved changes are handled honestly: with `dirty`, a close first asks "Discard changes?" (Keep editing /
//     Discard) instead of silently losing input or trapping the golfer.
//   - Safe areas, portrait + landscape, and the on-screen keyboard (visualViewport) are handled by the shared CSS
//     (/* MODAL9 */ block in styles.css) using design-system tokens only.
//   - The LOOK comes from DESIGN9's sheet classes (gs-sheet-head / -title / -x / -body / -foot and the --sheet-*
//     tokens, docs/GS2_DESIGN_SYSTEM.md); this component owns the behaviour only. Screens that pass their own
//     panel classes (migrated sheets) keep them as hooks on top.
import { ReactNode, useEffect, useId, useRef, useState } from "react";
import { X } from "lucide-react";
import { useOverlay, type CloseReason } from "../../lib/overlay9";

export type SheetProps = {
  title: ReactNode;
  subtitle?: ReactNode;
  /** return false to stay open (e.g. step back inside the sheet); Back is then re-armed */
  onClose: (reason?: CloseReason) => boolean | void;
  children?: ReactNode;
  /** extra classes for the panel (existing visual classes such as "sheet cp-sheet") */
  className?: string;
  /** extra classes for the backdrop (default "modal") */
  backdropClassName?: string;
  bodyClassName?: string;
  /** extra classes for the fixed header (keeps a migrated sheet's own heading style) */
  headClassName?: string;
  /** extra classes for the X (stable hooks kept from a migrated sheet, e.g. "ag-x") */
  closeClassName?: string;
  /** "sheet" (default) or "dialog" (compact, centred confirmation) */
  variant?: "sheet" | "dialog";
  /** ask before closing when the golfer has unsaved input */
  dirty?: boolean;
  dirtyMessage?: string;
  /** tap outside closes (default true; a dirty sheet still asks first) */
  backdropClose?: boolean;
  /** accessible name when the title is not plain text */
  ariaLabel?: string;
  closeLabel?: string;
  /** leading header control (e.g. an in-sheet Back arrow) */
  headLeading?: ReactNode;
  headExtra?: ReactNode;
  initialFocus?: React.RefObject<HTMLElement>;
  testId?: string;
  role?: "dialog" | "alertdialog";
  /** the h3 is visually hidden (the body supplies its own visual heading) */
  hideTitle?: boolean;
  /** move focus to the first field / button of the body on open (forms); default: the panel itself */
  focusFirst?: boolean;
  /** a fixed footer (primary actions) that stays put while the body scrolls */
  foot?: ReactNode;
  footClassName?: string;
  /** extra classes for the title block (keeps a migrated sheet's heading hook) */
  titleClassName?: string;
};

export function Sheet(p: SheetProps) {
  const id = useId();
  const panel = useRef<HTMLDivElement>(null);
  const backdrop = useRef<HTMLDivElement>(null);
  const [asking, setAsking] = useState(false);
  const down = useRef<EventTarget | null>(null);
  const tryClose = (r: CloseReason): boolean | void => {
    if (p.dirty && !asking) { setAsking(true); return false; }
    if (p.dirty && asking) return false; // the question is showing: Keep editing / Discard decide
    return p.onClose(r);
  };
  useEffect(() => {
    if (!p.focusFirst) return;
    const el = panel.current?.querySelector<HTMLElement>(".m9-body input:not([type=hidden]):not([disabled]), .m9-body textarea, .m9-body select, .m9-body button:not([disabled])");
    el?.focus({ preventScroll: true });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useOverlay({ open: true, onClose: tryClose, panel, backdrop, initialFocus: p.initialFocus });
  const variant = p.variant || "sheet";
  return (
    <div ref={backdrop} className={`${p.backdropClassName || "modal"} m9-backdrop m9-${variant}`}
      onPointerDown={(e) => { down.current = e.target; }}
      onClick={(e) => { if (p.backdropClose !== false && e.target === e.currentTarget && down.current === e.currentTarget) tryClose("backdrop"); }}>
      <div ref={panel} className={`m9-panel ${p.className ?? "sheet"}`} role={p.role || "dialog"} aria-modal="true"
        aria-labelledby={p.ariaLabel ? undefined : id} aria-label={p.ariaLabel} data-m9="sheet" data-testid={p.testId}>
        <div className={`m9-head gs-sheet-head${p.headClassName ? " " + p.headClassName : ""}`}>
          {p.headLeading}
          <div className={`m9-titles${p.hideTitle ? " m9-sr" : ""}${p.titleClassName ? " " + p.titleClassName : ""}`}>
            <h3 id={id} className="gs-sheet-title">{p.title}</h3>
            {p.subtitle ? <span className="m9-sub">{p.subtitle}</span> : null}
          </div>
          {p.headExtra}
          <button type="button" className={`m9-x gs-sheet-x${p.closeClassName ? " " + p.closeClassName : ""}`} aria-label={p.closeLabel || "Close"} onClick={() => tryClose("x")}><X size={22} aria-hidden="true" /></button>
        </div>
        {asking && (
          <div className="m9-ask" role="alertdialog" aria-labelledby={id + "q"}>
            <p id={id + "q"}>{p.dirtyMessage || "Discard your changes?"}</p>
            <div className="m9-ask-row">
              <button type="button" className="ghostbtn m9-keep" onClick={() => setAsking(false)} autoFocus>Keep editing</button>
              <button type="button" className="dangerbtn m9-discard" onClick={() => { setAsking(false); p.onClose("x"); }}>Discard</button>
            </div>
          </div>
        )}
        <div className={`m9-body gs-sheet-body${p.bodyClassName ? " " + p.bodyClassName : ""}`}>{p.children}</div>
        {p.foot ? <div className={`m9-foot gs-sheet-foot${p.footClassName ? " " + p.footClassName : ""}`}>{p.foot}</div> : null}
      </div>
    </div>
  );
}
