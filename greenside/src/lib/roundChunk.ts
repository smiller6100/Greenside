// PERF8 — the everyday round's code chunk, in one place so the router (App.tsx), the boot path (main.tsx: a
// round deep link starts it in parallel with React) and Home's idle-time warm-up all share ONE import.
import { whenIdle } from "./lazyScreen";

export const loadRound = () => import("../screens/Round");

let warmed = false;
/** Home: warm the round chunk once, when the browser is idle (never during first paint; skipped on Save-Data). */
export function prefetchRound(): () => void {
  if (warmed) return () => {};
  return whenIdle(() => { if (!navigator.onLine) return; warmed = true; loadRound().catch(() => { warmed = false; }); });
}
