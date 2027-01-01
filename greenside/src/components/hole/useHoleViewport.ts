// WS-A2 — physical-readiness helpers for the shared personal hole experience.
//
// useFocusReturn: after closing anything opened from the hole view (gear menu, "About distances and shots", shot
// tracking, the outing contest sheet, group chat), keyboard / switch / screen-reader focus goes back to the
// control that opened it. When that control no longer exists (a gear-menu item unmounts with the menu) it goes
// to the fallback, normally the gear button. iOS Safari does not focus a button on tap, so the fallback is also
// what a touch user's assistive tech lands on.
//
// useFillViewportGuard: the hole view is a fixed-height (100dvh) frame. iOS can leave the layout viewport
// scrolled after the on-screen keyboard closes, after rotation, or after a scrollIntoView inside an overlay
// (chat), which shows as a band of dead space under the map. While the satellite hole view is on screen this
// puts the window and the non-scrolling frame containers back at 0 after focus leaves an input, after the
// (visual) viewport resizes and after an orientation change. It never touches a container meant to scroll.
import { useEffect, useLayoutEffect, useRef } from "react";

export function useFocusReturn(open: boolean, fallback?: () => Element | null | undefined) {
  const invoker = useRef<HTMLElement | null>(null);
  const was = useRef(open);
  const fb = useRef(fallback); fb.current = fallback;
  useLayoutEffect(() => {
    if (open && !was.current) {
      const a = document.activeElement;
      invoker.current = a instanceof HTMLElement && a !== document.body ? a : null;
    } else if (!open && was.current) {
      const a = document.activeElement as HTMLElement | null;
      // Only move focus when it was lost with the closed surface (never steal it from wherever the user went).
      if (!a || a === document.body || !a.isConnected) {
        const inv = invoker.current;
        const t = (inv && inv.isConnected && !(inv as HTMLButtonElement).disabled ? inv : (fb.current?.() as HTMLElement | null)) || null;
        try { t?.focus({ preventScroll: true }); } catch { /* */ }
      }
      invoker.current = null;
    }
    was.current = open;
  }, [open]);
}

const FILL_SEL = ".hx .glmap";
function resetFill() {
  if (!document.querySelector(FILL_SEL)) return;
  const a = document.activeElement as HTMLElement | null;
  // While an input still has focus the keyboard may be up; iOS needs the offset to show the field.
  if (a && (a.tagName === "INPUT" || a.tagName === "TEXTAREA" || a.isContentEditable)) return;
  if (window.scrollX !== 0 || window.scrollY !== 0) window.scrollTo(0, 0);
  const se = document.scrollingElement as HTMLElement | null;
  if (se && se.scrollTop !== 0) se.scrollTop = 0;
  document.querySelectorAll<HTMLElement>(".gs, .frame").forEach((el) => {
    if (!el.querySelector(FILL_SEL)) return;
    if (getComputedStyle(el).overflowY !== "hidden") return;      // a real scroll container keeps its position
    if (el.scrollTop !== 0) el.scrollTop = 0;
    if (el.scrollLeft !== 0) el.scrollLeft = 0;
  });
}

export function useFillViewportGuard(active: boolean) {
  useEffect(() => {
    if (!active) return;
    let raf = 0, t = 0;
    const later = () => { cancelAnimationFrame(raf); clearTimeout(t); raf = requestAnimationFrame(resetFill); t = window.setTimeout(resetFill, 350); };
    const vv = window.visualViewport;
    window.addEventListener("focusout", later);
    window.addEventListener("resize", later);
    window.addEventListener("orientationchange", later);
    vv?.addEventListener("resize", later);
    return () => {
      cancelAnimationFrame(raf); clearTimeout(t);
      window.removeEventListener("focusout", later);
      window.removeEventListener("resize", later);
      window.removeEventListener("orientationchange", later);
      vv?.removeEventListener("resize", later);
    };
  }, [active]);
}
