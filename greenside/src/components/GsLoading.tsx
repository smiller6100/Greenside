// LOAD9 (Package 9 §4) — THE branded GS2 loading state. One component for every wait on ESSENTIAL content: a route's
// code arriving (RouteFallback), a round connecting with nothing cached, Course Management's first read, a Ryder Cup /
// league / tournament opening, and the hole map being framed (inline variant). Never for background work (syncing,
// saving, refreshing data already on screen) and never for optional content (weather, sponsors, stats panels).
//
// Rules it enforces so screens don't have to remember them:
//  - No flash and no artificial minimum: it is invisible for the first 150 ms (a warm or fast load never shows it)
//    and disappears the moment the screen has its content.
//  - A subtle premium hand-off: when a loader that was actually SEEN is replaced, the new screen fades/settles in
//    (220 ms). A loader that was never seen causes no animation.
//  - Honest waits: after `timeoutMs` (default 12 s) the copy changes to say it is taking longer than it should, with
//    Retry (and Home on full-screen waits). Offline, it says so plainly and offers Retry as soon as the
//    connection returns (it retries by itself once when the device comes back online).
//  - prefers-reduced-motion: the mark is static and the hand-off is an instant swap (styles.css LOAD9 block).
//  - The actual GS2 G-mark (components/Logo.tsx, the same paths as the favicon and the boot splash) in the theme's
//    tokens, so the Coastal / Apex design system re-skins it.
import { useEffect, useRef, useState } from "react";
import { RefreshCw, WifiOff, Home as HomeIcon } from "lucide-react";
import { LogoMark } from "./Logo";

export interface GsLoadingProps {
  /** What is being opened, shown under the mark ("Opening round"). Keep it short; no trailing ellipsis needed. */
  label?: string;
  /** Inline: sits inside an existing frame (map cover, panel). Otherwise it fills the screen's content area. */
  inline?: boolean;
  /** After this long the wait is called out with Retry. 0 disables (inline map cover uses the map's own failure state). */
  timeoutMs?: number;
  /** Retry action. Defaults to reloading the page (device data and queued scores are kept in storage). */
  onRetry?: () => void;
  /** Offer a Home action on the timeout/offline state (full-screen waits). */
  home?: boolean;
}

let shownAt = 0;   // when the last visible loader appeared (drives the hand-off animation)

/** A loader that was visible hands off to the next screen with the reveal animation (see styles.css LOAD9). */
function handOff() {
  try {
    const el = document.documentElement;
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    el.classList.remove("gsl-reveal"); void el.offsetWidth; el.classList.add("gsl-reveal");
    setTimeout(() => el.classList.remove("gsl-reveal"), 320);
  } catch { /* */ }
}

export default function GsLoading({ label = "Opening", inline = false, timeoutMs = 12000, onRetry, home = false }: GsLoadingProps) {
  const [visible, setVisible] = useState(false);
  const [late, setLate] = useState(false);
  const [waited, setWaited] = useState(false);   // PREM — a noticeable full-screen wait offers Home (no dead end)
  const [online, setOnline] = useState(() => (typeof navigator === "undefined" ? true : navigator.onLine !== false));
  const seen = useRef(false);
  const retry = () => { if (onRetry) { setLate(false); onRetry(); } else location.reload(); };
  const retryRef = useRef(retry); retryRef.current = retry;

  useEffect(() => {
    const t = setTimeout(() => { setVisible(true); seen.current = true; shownAt = performance.now(); }, 150);
    const l = timeoutMs > 0 ? setTimeout(() => setLate(true), timeoutMs) : 0;
    const w = home && !inline ? setTimeout(() => setWaited(true), 3000) : 0;
    let wasOff = navigator.onLine === false;
    const on = () => { setOnline(true); if (wasOff && onRetry) { wasOff = false; retryRef.current(); } };
    const off = () => { wasOff = true; setOnline(false); };
    addEventListener("online", on); addEventListener("offline", off);
    return () => {
      clearTimeout(t); if (l) clearTimeout(l); if (w) clearTimeout(w);
      removeEventListener("online", on); removeEventListener("offline", off);
      if (seen.current && !inline && performance.now() - shownAt < 60000) handOff();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const problem = !inline && (!online || late);
  return (
    <div className={`gsl${inline ? " gsl-inline" : ""}${visible ? " on" : ""}${problem ? " gsl-problem" : ""}`} role="status" aria-live="polite" aria-busy={!problem}>
      <div className="gsl-mark" aria-hidden="true">
        <span className="gsl-halo" />
        <LogoMark size={inline ? 40 : 64} className="gsl-g" />
      </div>
      {!problem && <div className="gsl-label">{label}</div>}
      {!problem && waited && <div className="gsl-early"><button type="button" className="ghostbtn" onClick={() => { location.hash = "#/"; }}><HomeIcon size={16} aria-hidden="true" /> Home</button></div>}
      {problem && (
        <div className="gsl-msg">
          {!online ? <>
            <b><WifiOff size={16} aria-hidden="true" /> You're offline</b>
            <span>This opens as soon as you're back online. Anything you've scored stays on this device.</span>
          </> : <>
            <b>This is taking longer than usual</b>
            <span>The connection looks slow. Your scores are safe on this device.</span>
          </>}
          <div className="gsl-acts">
            <button type="button" className="primary" onClick={retry} disabled={!online}><RefreshCw size={16} aria-hidden="true" /> Retry</button>
            {home && <button type="button" className="ghostbtn" onClick={() => { location.hash = "#/"; }}><HomeIcon size={16} aria-hidden="true" /> Home</button>}
          </div>
        </div>
      )}
    </div>
  );
}
