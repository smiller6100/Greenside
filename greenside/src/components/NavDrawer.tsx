import { ReactNode, useRef } from "react";
import { useScrollLock, useDrawerA11y } from "../lib/useScrollLock";

// Shared navigation-drawer overlay used by every module (everyday golf, course management, …). It owns the
// one visual + interaction contract: the fixed backdrop, the sliding panel, background scroll-lock, and
// keyboard/focus behavior (focus into the panel, Escape to close, focus restored to the trigger, Tab trapped
// inside). Callers supply only the CONTENTS (header / nav / footer) and the open state. This is the shared
// drawer COMPONENT — behavior and structure live here, not duplicated per screen.
export function NavDrawer({ open, onClose, label, children, panelClassName }: {
  open: boolean;
  onClose: () => void;
  label: string;
  children: ReactNode;
  panelClassName?: string;
}) {
  const panelRef = useRef<HTMLDivElement>(null);
  useScrollLock(open);
  useDrawerA11y(open, onClose, panelRef);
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
        {children}
      </div>
    </div>
  );
}
