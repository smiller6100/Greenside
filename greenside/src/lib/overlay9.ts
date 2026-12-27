// MODAL9 (Package 9 A5/A6) — the ONE behaviour contract for every popup, modal, dialog and bottom sheet.
//
// Every overlay registers here (through useOverlay, which the shared <Sheet>/<Dialog> components call) and gets
// the same rules, so no screen has to remember them:
//   - Escape closes the TOPMOST overlay only (desktop keyboards).
//   - Browser / PWA Back closes the topmost overlay instead of leaving the screen (one history entry per open
//     overlay, same URL — no hashchange, so routing never sees it).
//   - Focus moves into the panel on open, Tab is contained, and focus returns to the opener on close.
//   - Background scroll is locked (ref-counted for nested overlays) and restored exactly.
//   - The on-screen keyboard is tracked through visualViewport so the panel (and its X) stay in view.
// Closing an overlay only calls the owner's onClose — this module never performs an action on close.
import { RefObject, useEffect, useRef } from "react";

export type CloseReason = "x" | "escape" | "back" | "backdrop";

type Entry = { id: number; depth: number; close: (r: CloseReason) => void; escape: boolean; url: string };
const stack: Entry[] = [];
let seq = 0;
let backPending = false;
let backTimer: ReturnType<typeof setTimeout> | null = null;
const pushQueue: (() => void)[] = [];
let listening = false;

const KEY = "gsOverlay"; // history.state field (the depth of the overlay that owns this entry)
const stateDepth = (): number => { try { const s = history.state; return s && typeof s[KEY] === "number" ? s[KEY] : 0; } catch { return 0; } };

// A reload while an overlay was open leaves its history entry behind with our depth on it; no overlay is open
// after a reload, so strip the marker (depth math restarts from 0; the entry itself is a same-URL no-op).
try { if (typeof history !== "undefined" && stateDepth() > 0) { const st = { ...(history.state || {}) }; delete st[KEY]; history.replaceState(st, ""); } } catch { /* */ }

// While an overlay owns history entries, the browser must not "restore" a scroll position on our same-URL
// traversals (it would jump the page to wherever it was when the entry was pushed — often 0 under a scroll lock).
// The scroll lock restores the exact position itself, so scroll restoration is manual until the stack is empty.
let savedRestoration: ScrollRestoration | null = null;
function manualScroll() {
  try { if (savedRestoration == null) { savedRestoration = history.scrollRestoration; history.scrollRestoration = "manual"; } } catch { /* */ }
}
function maybeRestoreScrollMode() {
  if (stack.length || backPending || savedRestoration == null) return;
  try { history.scrollRestoration = savedRestoration; } catch { /* */ }
  savedRestoration = null;
}

function flushPushes() {
  backPending = false;
  if (backTimer) { clearTimeout(backTimer); backTimer = null; }
  while (pushQueue.length) pushQueue.shift()!();
  setTimeout(maybeRestoreScrollMode, 0);
}

function onPop() {
  if (backPending) { flushPushes(); }
  // Close every overlay whose history entry we have gone back past (topmost first). Only a pop that lands on
  // the SAME URL is an overlay Back: Chrome also fires popstate for a hash navigation (location.hash = ...), and
  // that is a route change made by the screen, which must never be turned into a "close" (and its onClose).
  const d = stateDepth();
  for (let i = stack.length - 1; i >= 0; i--) {
    const e = stack[i];
    if (e.depth <= d) break;
    if (location.href !== e.url) break;
    e.close("back");
  }
}

function onKey(e: KeyboardEvent) {
  if (e.key !== "Escape" || !stack.length) return;
  const top = stack[stack.length - 1];
  if (!top.escape) return;
  e.preventDefault(); e.stopPropagation();
  top.close("escape");
}

function ensureListeners() {
  if (listening || typeof window === "undefined") return;
  listening = true;
  window.addEventListener("popstate", onPop);
  // capture phase: the topmost overlay wins over any screen-level Escape handler underneath it.
  window.addEventListener("keydown", onKey, true);
}

/** Change the page after a dialog was just answered: a closing overlay is still taking its own history entry back, and a
 *  hash set in that moment is undone by it. */
export function afterOverlay(go: () => void): void { setTimeout(() => (backPending ? pushQueue.push(go) : go()), 0); }

/** Number of overlays currently open (used by tests and by the PWA update prompt). */
export function openOverlayCount(): number { return stack.length; }
/** Something modal is on screen, whether or not it uses this module. */
export function overlayShown(): boolean { return stack.length > 0 || !!document.querySelector("[aria-modal='true']"); }

// ---- ref-counted background scroll lock (iOS-safe: pin the body, restore the exact offset) ----
let lockCount = 0;
let saved: { y: number; s: Partial<CSSStyleDeclaration> } | null = null;
function lockScroll() {
  if (lockCount++ > 0 || typeof document === "undefined") return;
  const b = document.body;
  const y = window.scrollY || document.documentElement.scrollTop || 0;
  // A body already pinned by another lock (e.g. the nav drawer) is left alone.
  if (b.style.position === "fixed") { saved = null; return; }
  const sbw = window.innerWidth - document.documentElement.clientWidth;
  saved = { y, s: { position: b.style.position, top: b.style.top, left: b.style.left, right: b.style.right, width: b.style.width, paddingRight: b.style.paddingRight } };
  b.style.position = "fixed"; b.style.top = `-${y}px`; b.style.left = "0"; b.style.right = "0"; b.style.width = "100%";
  if (sbw > 0) b.style.paddingRight = `${sbw}px`;
}
function unlockScroll() {
  if (--lockCount > 0 || typeof document === "undefined") return;
  lockCount = 0;
  if (!saved) return;
  const b = document.body;
  Object.assign(b.style, saved.s);
  window.scrollTo(0, saved.y);
  saved = null;
}

const FOCUSABLE = 'button:not([disabled]), [href], input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export type OverlayOpts = {
  open: boolean;
  onClose: (r: CloseReason) => boolean | void;
  panel: RefObject<HTMLElement>;
  /** backdrop element: receives --m9-vvh / --m9-vvtop while the on-screen keyboard is open */
  backdrop?: RefObject<HTMLElement>;
  escape?: boolean;   // default true
  history?: boolean;  // default true (Back closes)
  lockScroll?: boolean; // default true (modal); false for non-modal popovers
  trapFocus?: boolean;  // default true (modal)
  /** element to focus first; default: keep focus a child already placed in the panel, else the panel itself */
  initialFocus?: RefObject<HTMLElement>;
};

export function useOverlay(o: OverlayOpts): void {
  const closeRef = useRef(o.onClose);
  closeRef.current = o.onClose;
  const { open } = o;
  // The opener is read during render — before any child effect has moved focus into the panel.
  const openerRef = useRef<HTMLElement | null>(null);
  const wasOpen = useRef(false);
  if (open && !wasOpen.current) { openerRef.current = (typeof document !== "undefined" ? document.activeElement : null) as HTMLElement | null; }
  wasOpen.current = open;
  useEffect(() => {
    if (!open) return;
    ensureListeners();
    const id = ++seq;
    const depth = stack.length + 1;
    let closed = false;
    let pushed = false;
    // history entry: Back closes this overlay
    const doPush = () => {
      if (closed) return;
      try { history.pushState({ ...(history.state || {}), [KEY]: depth }, ""); pushed = true; } catch { /* */ }
    };
    // onClose may return false = "stayed open" (e.g. an unsaved-changes question is now showing); after a Back
    // press the entry is then re-armed so the NEXT Back still belongs to this overlay, never to the screen.
    const entry: Entry = { id, depth, escape: o.escape !== false, url: location.href, close: (r) => {
      if (closed) return;
      if (r === "back") pushed = false;
      const kept = closeRef.current(r) === false;
      if (kept && r === "back" && o.history !== false) doPush();
    } };
    stack.push(entry);
    if (o.history !== false) { manualScroll(); if (backPending) pushQueue.push(doPush); else doPush(); }

    if (o.lockScroll !== false) lockScroll();

    // focus: remember the opener, move focus inside the panel
    const opener = openerRef.current;
    const panel = o.panel.current;
    const focusIn = () => {
      const p = o.panel.current; if (!p) return;
      if (o.initialFocus?.current) { o.initialFocus.current.focus({ preventScroll: true }); return; }
      if (p.contains(document.activeElement)) return; // a child chose its own initial focus
      if (!p.hasAttribute("tabindex")) p.setAttribute("tabindex", "-1");
      p.focus({ preventScroll: true });
    };
    focusIn();

    const onTab = (e: KeyboardEvent) => {
      if (e.key !== "Tab" || o.trapFocus === false) return;
      if (stack[stack.length - 1]?.id !== id) return; // only the topmost overlay traps
      const p = o.panel.current; if (!p) return;
      const f = Array.from(p.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((n) => n.offsetParent !== null || n === document.activeElement);
      if (!f.length) { e.preventDefault(); p.focus(); return; }
      const first = f[0], last = f[f.length - 1], a = document.activeElement;
      if (!p.contains(a)) { e.preventDefault(); first.focus(); }
      else if (e.shiftKey && (a === first || a === p)) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && a === last) { e.preventDefault(); first.focus(); }
    };
    document.addEventListener("keydown", onTab);

    // on-screen keyboard: size the backdrop to the visual viewport so the panel + X stay reachable
    const vv = typeof window !== "undefined" ? window.visualViewport : null;
    const onVV = () => {
      const b = o.backdrop?.current; if (!b || !vv) return;
      const kb = window.innerHeight - vv.height > 80; // keyboard (or pinch zoom) is reducing the viewport
      if (kb) { b.style.setProperty("--m9-vvh", `${Math.round(vv.height)}px`); b.style.setProperty("--m9-vvtop", `${Math.round(vv.offsetTop)}px`); b.classList.add("m9-kb"); }
      else { b.style.removeProperty("--m9-vvh"); b.style.removeProperty("--m9-vvtop"); b.classList.remove("m9-kb"); }
    };
    vv?.addEventListener("resize", onVV); vv?.addEventListener("scroll", onVV); onVV();

    return () => {
      closed = true;
      const i = stack.findIndex((e) => e.id === id);
      if (i >= 0) stack.splice(i, 1);
      document.removeEventListener("keydown", onTab);
      vv?.removeEventListener("resize", onVV); vv?.removeEventListener("scroll", onVV);
      if (o.lockScroll !== false) unlockScroll();
      // Closed by X / Escape / backdrop / the owner: consume our own history entry, but only if it is still the
      // current one (a close that navigated elsewhere has already replaced it — never go back past a route).
      if (pushed && stateDepth() === depth) {
        backPending = true;
        if (backTimer) clearTimeout(backTimer);
        backTimer = setTimeout(flushPushes, 400);
        try { history.back(); } catch { flushPushes(); }
      } else setTimeout(maybeRestoreScrollMode, 0);
      // focus returns to the control that opened the overlay
      if (opener && opener !== document.body && document.contains(opener)) { try { opener.focus({ preventScroll: true }); } catch { /* */ } }
      void panel;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
}
