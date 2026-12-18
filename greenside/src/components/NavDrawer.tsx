import { ReactNode, useRef } from "react";
import { X } from "lucide-react";
import { useScrollLock, useDrawerA11y } from "../lib/useScrollLock";
import { useOverlay } from "../lib/overlay9"; // MODAL9

// Shared navigation-drawer overlay used by every module (everyday golf, course management, …). It owns the
// one visual + interaction contract: the fixed backdrop, the sliding panel, background scroll-lock, and
// keyboard/focus behavior (focus into the panel, Escape to close, focus restored to the trigger, Tab trapped
// inside). Callers supply only the CONTENTS (header / nav / footer) and the open state. This is the shared
// drawer COMPONENT — behavior and structure live here, not duplicated per screen.
export function NavDrawer({ open, onClose, label, children, panelClassName, showClose }: {
  open: boolean;
  onClose: () => void;
  label: string;
  children: ReactNode;
  panelClassName?: string;
  /** MODAL9 — render the shared 44px X (for drawers whose contents have no close control of their own) */
  showClose?: boolean;
}) {
  const panelRef = useRef<HTMLDivElement>(null);
  useScrollLock(open);
  useDrawerA11y(open, onClose, panelRef);
  // MODAL9 — Back closes the drawer (never the screen); Escape goes to the topmost overlay only. Scroll lock and
  // focus trap stay with useScrollLock / useDrawerA11y above.
  useOverlay({ open, onClose: () => onClose(), panel: panelRef, lockScroll: false, trapFocus: false });
  if (!open) return null;
  return (
    <div className="drawer-wrap" onClick={onClose}>
      <div
        className={"drawer" + (panelClassName ? " " + panelClassName : "")}
        role="dialog"
        aria-modal="true"
        aria-label={label}
        tabIndex={-1}
        ref={panelRef}
        onClick={(e) => e.stopPropagation()}
      >
        {showClose && <button type="button" className="m9-x m9-drawer-x" aria-label="Close menu" onClick={onClose}><X size={22} aria-hidden="true" /></button>}
        {children}
      </div>
    </div>
  );
}
