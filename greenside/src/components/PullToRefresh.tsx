// [P15-REFRESH] The one refresh gesture of the app, mounted once in App.tsx. Pull down from the very top of a screen;
// a small round indicator follows the finger and spins while the screen's own readers run (lib/refresh.ts). The page
// itself never moves and never reloads. Screens with nothing to read, the hole view, maps, fields and open dialogs do
// not respond (lib/pullGesture.ts). For keyboards, switches and screen readers the same action is the first control on
// the page, seen only while it has focus.
import { useEffect, useRef, useState } from "react";
import { RotateCw, CloudOff, Check } from "lucide-react";
import { canRefresh, onReaders, refreshNow, type RefreshResult } from "../lib/refresh";
import { overlayShown } from "../lib/overlay9";
import { decide, mayPull, pulled, PULL_FIRE } from "../lib/pullGesture";

export default function PullToRefresh() {
  const dot = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<"" | "busy" | Exclude<RefreshResult, "none">>("");
  const [can, setCan] = useState(canRefresh());
  const busy = useRef(false), done = useRef(0);
  useEffect(() => { const f = () => setCan(canRefresh()); f(); return onReaders(f); }, []);

  const move = (y: number, live = false) => { const d = dot.current; if (!d) return; d.style.transition = live ? "none" : ""; d.style.setProperty("--pull", `${y}px`); d.dataset.on = y > 0 ? "1" : ""; d.dataset.ready = y >= PULL_FIRE ? "1" : ""; };
  const go = async () => {
    if (busy.current) return; busy.current = true; window.clearTimeout(done.current);
    setState("busy"); move(PULL_FIRE);
    const t0 = Date.now(), r = await refreshNow();
    await new Promise((z) => setTimeout(z, Math.max(0, 450 - (Date.now() - t0)))); // long enough to be seen
    busy.current = false; setState(r === "none" ? "" : r);
    done.current = window.setTimeout(() => { move(0); setState(""); }, r === "done" || r === "none" ? 250 : 1600);
  };

  useEffect(() => {
    let x0 = 0, y0 = 0, on: boolean | null = false, y = 0;
    const page = () => document.scrollingElement || document.documentElement;
    const stop = () => { document.removeEventListener("touchmove", mv); on = false; };
    const mv = (e: TouchEvent) => {
      if (e.touches.length !== 1) { stop(); move(0); return; }
      const dx = e.touches[0].clientX - x0, dy = e.touches[0].clientY - y0;
      if (on === null) { on = decide(dx, dy); if (on === false) { stop(); return; } }
      if (!on) return;
      if (e.cancelable) e.preventDefault(); // the pull is ours: no rubber band and no browser reload underneath it
      y = pulled(dy); move(y, true);
    };
    const start = (e: TouchEvent) => {
      if (on) return; y = 0;
      if (e.touches.length !== 1 || !canRefresh() || !mayPull(e.target as Element, page(), busy.current || overlayShown())) { on = false; return; }
      x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; on = null;
      document.addEventListener("touchmove", mv, { passive: false }); // only while a pull is possible, so scrolling stays smooth
    };
    const end = () => { const fire = on === true && y >= PULL_FIRE; stop(); if (fire) void go(); else if (!busy.current) move(0); };
    const cancel = () => { stop(); if (!busy.current) move(0); };
    document.addEventListener("touchstart", start, { passive: true });
    document.addEventListener("touchend", end); document.addEventListener("touchcancel", cancel);
    return () => { stop(); document.removeEventListener("touchstart", start); document.removeEventListener("touchend", end); document.removeEventListener("touchcancel", cancel); window.clearTimeout(done.current); };
  }, []);

  return <>
    {can && <button type="button" className="ptr-key" data-testid="refresh-key" onClick={() => void go()}>Refresh</button>}
    <div ref={dot} className="ptr" data-testid="ptr" data-state={state} aria-hidden="true">{state === "offline" ? <CloudOff size={18} /> : state === "done" ? <Check size={18} /> : <RotateCw size={18} />}{state === "offline" ? <span>Offline</span> : state === "failed" ? <span>Could not refresh</span> : null}</div>
    <div className="ptr-say" role="status">{state === "busy" ? "Refreshing" : state === "done" ? "Up to date" : state === "offline" ? "Offline" : state === "failed" ? "Could not refresh" : ""}</div>
  </>;
}
