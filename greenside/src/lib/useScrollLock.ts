import { useEffect, useRef, useState, RefObject } from "react";

// Reactive media query. Re-renders when the match changes, so a component can swap between a persistent
// desktop layout and a mobile overlay live — including while a drawer is open (responsive-while-open).
export function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = useState<boolean>(() => typeof window !== "undefined" && window.matchMedia(query).matches);
  useEffect(() => {
    if (typeof window === "undefined") return;
    const mq = window.matchMedia(query);
    const onChange = () => setMatches(mq.matches);
    setMatches(mq.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, [query]);
  return matches;
}

// Shared keyboard/focus behavior for an overlay drawer: when it opens, move focus into the panel; Escape
// closes it; and on close, focus is restored to whatever was focused before (the trigger). One implementation
// for every nav drawer so accessibility behaves identically. `panel` is the drawer panel element.
const FOCUSABLE = 'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export function useDrawerA11y(active: boolean, onClose: () => void, panel: RefObject<HTMLElement>): void {
  // Keep onClose in a ref so re-renders that pass a fresh closure don't re-run the effect (which would
  // steal/reset focus). The effect depends ONLY on `active`, so it runs once per open/close.
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  useEffect(() => {
    if (!active) return;
    const prevFocus = document.activeElement as HTMLElement | null;
    const el = panel.current;
    const list = () => Array.from(el?.querySelectorAll<HTMLElement>(FOCUSABLE) || []).filter((n) => n.offsetParent !== null);
    (list()[0] || el)?.focus?.();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") { e.stopPropagation(); onCloseRef.current(); return; }
      // Focus containment: Tab/Shift+Tab stay within the open panel (no reaching background controls).
      if (e.key === "Tab" && el) {
        const f = list();
        if (!f.length) { e.preventDefault(); el.focus?.(); return; }
        const first = f[0], last = f[f.length - 1], a = document.activeElement;
        if (!el.contains(a)) { e.preventDefault(); first.focus(); }
        else if (e.shiftKey && a === first) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && a === last) { e.preventDefault(); first.focus(); }
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      if (prevFocus && document.contains(prevFocus)) prevFocus.focus?.();
    };
  }, [active, panel]);
}

// Shared background-scroll lock for overlay drawers/modals. One implementation used by every nav drawer so
// the behavior is identical everywhere. iOS-safe: the scroller here is the document element, so overflow:hidden
// on it would reset scroll to 0; instead we pin the body at its current offset (compensating a classic
// scrollbar's width so nothing reflows) and restore the EXACT scroll position on release. Non-sticky content
// stays visually put; nothing is pushed.
export function useScrollLock(active: boolean): void {
  useEffect(() => {
    if (!active) return;
    const y = window.scrollY || document.documentElement.scrollTop || 0;
    const sbw = window.innerWidth - document.documentElement.clientWidth;
    const b = document.body;
    const prev = {
      position: b.style.position, top: b.style.top, left: b.style.left,
      right: b.style.right, width: b.style.width, paddingRight: b.style.paddingRight,
    };
    b.style.position = "fixed";
    b.style.top = `-${y}px`;
    b.style.left = "0";
    b.style.right = "0";
    b.style.width = "100%";
    if (sbw > 0) b.style.paddingRight = `${sbw}px`;
    return () => {
      b.style.position = prev.position;
      b.style.top = prev.top;
      b.style.left = prev.left;
      b.style.right = prev.right;
      b.style.width = prev.width;
      b.style.paddingRight = prev.paddingRight;
      window.scrollTo(0, y);
    };
  }, [active]);
}
